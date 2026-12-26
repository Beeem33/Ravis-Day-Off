import * as THREE from 'three';
import type { FPSPlayer } from './FPSPlayer';
import { HAND, RaviRig, RaviVisual, elbowToward, type Side } from './RaviVisual';

/**
 * DropKickV2 — Ravi's drop kick (Q), in every level (the range can swap it for
 * the first one, on Z), seen from outside: the camera swings out to his side and you watch all of Ravi do
 * it. A dip, a jump, both knees tucked up to his chest at the top of it,
 * then both legs fired out straight together — fast — into the man in front
 * of him, who goes a good deal further than the first kick ever sent anyone.
 * Ravi drops flat on his back off it, rocks back onto his shoulders and
 * kips up onto his feet, and the camera comes back behind his eyes.
 *
 * It has the same face to the scene as DropKickViewmodel (engaged, lunge,
 * pastImpact, travel, shake, the events), so the scene's run-up and its
 * contact work the same; on top of that it puts his whole body in the
 * world (place) and the camera on it (applyCamera).
 *
 * Every pose is keyed: the pelvis (its height, how far forward of his feet,
 * its pitch — + forward, − back), how curled his spine is, the legs (hip
 * flex: 0 hanging, 90 straight out in front of his hips; knee bend: 0
 * straight) or, with `plant`, the feet planted under him, and where his
 * hands are from his shoulders. Model space throughout: Y up, he faces +Z,
 * his left on +X.
 */
type Ev = 'launch' | 'impact' | 'land' | 'up' | 'done';

interface Key {
  t: number;
  /** Pelvis height above the floor (m), forward of his feet (m), pitch (deg, + forward). */
  hy: number;
  hz: number;
  pitch: number;
  /** Spine curled forward (deg, shared out down it), and the head (deg, + chin down). */
  curl: number;
  head: number;
  /** Hip flex and knee bend (deg), each leg; legs apart (deg). */
  flex: number;
  knee: number;
  splay: number;
  /** 0 the legs as flex/knee say, 1 the feet planted on the floor under him. */
  plant: number;
  /** Each wrist from its shoulder in the body's own frame (x out to that side, y up, z forward). */
  arm: [number, number, number];
  /** Getting into this key: eased both ends, or fast out of the last (a snap). */
  ease?: 'smooth' | 'snap' | 'fall';
}

/** The pelvis's rest height; filled once the model is in. */
let H = 0.95;

function keys(): Key[] {
  const k = (t: number, o: Omit<Key, 't'>): Key => ({ t, ...o });
  return [
    k(0, { hy: H, hz: 0, pitch: 0, curl: 0, head: 0, flex: 0, knee: 0, splay: 4, plant: 1, arm: [0.02, -0.2, 0.26] }),
    // The dip: weight down, chest over his knees, fists up
    k(0.14, { hy: H - 0.2, hz: 0.06, pitch: 16, curl: 6, head: -6, flex: 0, knee: 0, splay: 5, plant: 1, arm: [0.0, -0.16, 0.3] }),
    // Off the floor, knees already on their way up
    k(0.26, { hy: H + 0.32, hz: 0.04, pitch: -12, curl: 12, head: 4, flex: 72, knee: 100, splay: 6, plant: 0, arm: [0.08, -0.12, 0.3] }),
    // The tuck: knees pulled right up to his chest, curled round them, leaning back into the kick
    k(0.37, { hy: H + 0.46, hz: 0.0, pitch: -28, curl: 28, head: 18, flex: 128, knee: 152, splay: 8, plant: 0, arm: [0.1, -0.2, 0.34] }),
    // Held there, coiled, for a beat at the top
    k(0.44, { hy: H + 0.44, hz: 0.0, pitch: -36, curl: 30, head: 20, flex: 130, knee: 154, splay: 9, plant: 0, arm: [0.12, -0.22, 0.35] }),
    // Both legs out at once — fast
    k(0.49, { hy: H + 0.26, hz: 0.04, pitch: -70, curl: -6, head: 24, flex: 22, knee: 0, splay: 3, plant: 0, arm: [0.38, -0.36, -0.12], ease: 'snap' }),
    // Held a breath on the chest
    k(0.57, { hy: H + 0.14, hz: 0.0, pitch: -78, curl: -4, head: 22, flex: 30, knee: 8, splay: 4, plant: 0, arm: [0.42, -0.3, -0.12] }),
    // Down onto his back, legs bouncing up off the floor
    k(0.82, { hy: 0.17, hz: -0.32, pitch: -92, curl: 4, head: 12, flex: 58, knee: 42, splay: 10, plant: 0, arm: [0.46, -0.22, 0.02], ease: 'fall' }),
    // Lying there a moment
    k(1.08, { hy: 0.15, hz: -0.34, pitch: -90, curl: 2, head: 8, flex: 34, knee: 26, splay: 12, plant: 0, arm: [0.44, -0.2, 0.06] }),
    // Rocking back onto his shoulders, knees over his face, hands by his ears
    k(1.3, { hy: 0.3, hz: -0.42, pitch: -122, curl: 22, head: 26, flex: 130, knee: 118, splay: 8, plant: 0, arm: [0.1, 0.1, -0.08] }),
    // The kip: legs whipped down under him, landing in a crouch
    k(1.5, { hy: H - 0.36, hz: -0.06, pitch: 26, curl: 12, head: -4, flex: 0, knee: 0, splay: 8, plant: 1, arm: [0.12, -0.22, 0.28], ease: 'snap' }),
    // Up
    k(1.84, { hy: H, hz: 0, pitch: 0, curl: 0, head: 0, flex: 0, knee: 0, splay: 4, plant: 1, arm: [0.02, -0.2, 0.26] }),
    k(2.06, { hy: H, hz: 0, pitch: 0, curl: 0, head: 0, flex: 0, knee: 0, splay: 4, plant: 1, arm: [0.02, -0.2, 0.26] })
  ];
}

/** Where the outside view can be from: metres to his right, ahead of him, and up off the floor (higher: over the desks). */
type Spot = [number, number, number];
const SPOTS: Spot[] = [
  [3.1, -0.9, 1.45],
  [-3.1, -0.9, 1.45],
  [2.5, -1, 2.15],
  [-2.5, -1, 2.15],
  [2.3, -2.1, 1.6],
  [-2.3, -2.1, 1.6],
  [1.4, -2.2, 2.2],
  [-1.4, -2.2, 2.2],
  [2.2, 1.6, 1.6],
  [-2.2, 1.6, 1.6]
];
const from0 = (feet: THREE.Vector3): THREE.Vector3 => new THREE.Vector3(feet.x, feet.y + 1.3, feet.z);

const c01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => x * x * (3 - 2 * x);
const D2R = THREE.MathUtils.DEG2RAD;
const X = new THREE.Vector3(1, 0, 0);

/** The knee of a two-bone limb from `root` to `end` (bones `a`, `b`), bending toward `pole`. */
function kneeAt(root: THREE.Vector3, end: THREE.Vector3, a: number, b: number, pole: THREE.Vector3): THREE.Vector3 {
  const w = end.clone().sub(root);
  const d = THREE.MathUtils.clamp(w.length(), Math.abs(a - b) + 1e-3, (a + b) * 0.999);
  w.normalize();
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const n = pole.clone().addScaledVector(w, -pole.dot(w)).normalize();
  return root.clone().addScaledVector(w, x).addScaledVector(n, h);
}

export class DropKickV2 {
  /** In the world: at his feet, turned the way he kicks. */
  readonly root = new THREE.Group();
  private rig: RaviRig | null = null;
  private keys: Key[] = keys();
  active = false;
  /** Did the boots find anybody? (set by the scene on impact) */
  hit = false;
  private t = 0;
  private fired = new Set<Ev>();
  private yaw = 0;
  /** The camera's outside view, eased after him so it doesn't jerk with each pose. */
  private camAt = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camSet = false;
  onEvent: ((e: Ev) => void) | null = null;
  /** Keeps the outside camera off the walls (world point in, clamped out). */
  clampCam: ((p: THREE.Vector3) => void) | null = null;
  /** How far it is from one point towards another before there's something in the way (the whole of it: nothing is). */
  clear: ((from: THREE.Vector3, to: THREE.Vector3, people?: boolean) => number) | null = null;
  /** Where the outside view's from this time: the side with the room for it. */
  private spot: Spot | null = null;

  static readonly LAUNCH_T = 0.14;
  static readonly IMPACT_T = 0.48;
  static readonly LAND_T = 0.8;
  static readonly UP_T = 1.3;
  static readonly TOTAL_T = 2.06;
  /** The hop itself, m/s. */
  private static readonly PUSH = 2.2;

  constructor(
    scene: THREE.Scene,
    /** The way he's facing, for a start that doesn't say. */
    private readonly facing: () => number = () => 0
  ) {
    scene.add(this.root);
    this.root.visible = false;
    RaviVisual.whenReady(() => {
      H = RaviVisual.restBone('pelvis').modelP.y;
      this.keys = keys();
      this.rig = RaviVisual.rig('body');
      RaviVisual.dressBody?.(this.rig);
      for (const m of this.rig.meshes) m.castShadow = true;
      this.root.add(this.rig.root);
    });
  }

  start(yaw = this.facing()): boolean {
    if (this.active) return false;
    this.active = true;
    this.hit = false;
    this.t = 0;
    this.yaw = yaw;
    this.camSet = false;
    this.spot = null;
    this.fired.clear();
    return true;
  }

  /** Turned to face the man he's kicking, on the way there. */
  face(yaw: number): void {
    this.yaw = yaw;
  }

  abort(): void {
    this.active = false;
    this.root.visible = false;
  }

  get engaged(): boolean {
    return this.active;
  }

  /** 0..1 from the dip to the boots landing (the scene's run-up arrives on it). */
  get lunge(): number {
    if (!this.active) return 0;
    const D = DropKickV2;
    return smooth(c01((this.t - D.LAUNCH_T) / (D.IMPACT_T - D.LAUNCH_T)));
  }

  get pastImpact(): boolean {
    return this.active && this.t >= DropKickV2.IMPACT_T;
  }

  /** How much of the outside view there is: 0 behind his eyes, 1 out at his side. */
  get outside(): number {
    if (!this.active) return 0;
    return smooth(c01(this.t / 0.2)) * smooth(c01((DropKickV2.TOTAL_T - this.t) / 0.26));
  }

  /** Forward speed (m/s), given the speed he came in at. */
  travel(entry: number): number {
    if (!this.active) return 0;
    const D = DropKickV2;
    const P = DropKickV2.PUSH;
    const t = this.t;
    if (t < D.LAUNCH_T) return entry * (1 - 0.3 * smooth(c01(t / D.LAUNCH_T)));
    if (t < D.IMPACT_T) {
      const k = smooth(c01((t - D.LAUNCH_T) / (D.IMPACT_T - D.LAUNCH_T)));
      return entry * (0.7 + 0.15 * k) + P * k;
    }
    const air = (this.hit ? 0.2 : 0.75) * (entry + P);
    if (t < D.LAND_T) return air;
    if (t < 1.08) return air * Math.exp(-8 * (t - D.LAND_T));
    return 0;
  }

  /** 0..1 shake: the boots landing, then his back. */
  get shake(): number {
    if (!this.active) return 0;
    const D = DropKickV2;
    const a = this.t - D.IMPACT_T;
    const b = this.t - D.LAND_T;
    let s = 0;
    if (a >= 0 && a < 0.3) s = (1 - a / 0.3) * (this.hit ? 1 : 0.15);
    if (b >= 0 && b < 0.2) s = Math.max(s, 0.4 * (1 - b / 0.2));
    return s;
  }

  private event(e: Ev): void {
    if (this.fired.has(e)) return;
    this.fired.add(e);
    this.onEvent?.(e);
  }

  /** The pose at time t, blended between its keys. */
  private at(t: number): Key {
    const ks = this.keys;
    let i = 1;
    while (i < ks.length - 1 && ks[i].t <= t) i++;
    const a = ks[i - 1];
    const b = ks[i];
    const x = c01((t - a.t) / (b.t - a.t));
    const k = b.ease === 'snap' ? 1 - (1 - x) * (1 - x) * (1 - x) : b.ease === 'fall' ? x * x : smooth(x);
    const m = (p: number, q: number): number => p + (q - p) * k;
    return {
      t,
      hy: m(a.hy, b.hy),
      hz: m(a.hz, b.hz),
      pitch: m(a.pitch, b.pitch),
      curl: m(a.curl, b.curl),
      head: m(a.head, b.head),
      flex: m(a.flex, b.flex),
      knee: m(a.knee, b.knee),
      splay: m(a.splay, b.splay),
      plant: m(a.plant, b.plant),
      arm: [m(a.arm[0], b.arm[0]), m(a.arm[1], b.arm[1]), m(a.arm[2], b.arm[2])]
    };
  }

  update(dt: number): void {
    if (!this.active) return;
    this.t += dt;
    const D = DropKickV2;
    const t = this.t;
    if (t >= D.LAUNCH_T) this.event('launch');
    if (t >= D.IMPACT_T) this.event('impact');
    if (t >= D.LAND_T) this.event('land');
    if (t >= D.UP_T) this.event('up');
    if (t >= D.TOTAL_T) {
      this.active = false;
      this.root.visible = false;
      this.event('done');
    }
  }

  /**
   * The spot for the outside view with the most room, his right shoulder for choice: from where he is, and where
   * he'll land — on his back too, so there's no desk in front of him down there, and nobody stood in the way.
   */
  private roomiest(feet: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3): Spot {
    if (!this.clear) return SPOTS[0];
    let best = SPOTS[0];
    let bestD = -Infinity;
    for (const s of SPOTS) {
      const full = Math.hypot(s[0], s[1], s[2] - 1.3);
      let d = Infinity;
      let seen = 0;
      for (const on of [0, 1.1]) {
        const from = feet.clone().addScaledVector(fwd, on);
        from.y = feet.y + 1.3;
        const to = from.clone().addScaledVector(right, s[0]).addScaledVector(fwd, s[1]);
        to.y = feet.y + s[2];
        d = Math.min(d, this.clear(from, to));
        if (this.clear(from, to, true) >= full - 0.05) seen++;
        from.y = feet.y + 0.35;
        const low = from.distanceTo(to);
        if (this.clear(from, to, true) >= low - 0.05) seen++;
      }
      // And the man he's kicking, and past him: the other side of the picture
      const cam = feet.clone().addScaledVector(right, s[0]).addScaledVector(fwd, s[1] + 0.6);
      cam.y = feet.y + s[2];
      for (const [on, y] of [
        [2, 1.1],
        [3.4, 0.9]
      ]) {
        const at = feet.clone().addScaledVector(fwd, on);
        at.y = feet.y + y;
        if (this.clear(cam, at) >= cam.distanceTo(at) - 0.05) seen++;
      }
      if (d >= full - 0.05 && seen === 6) return s;
      d += seen * 0.6;
      if (d > bestD + 0.2) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  /** Put his body where he is (at his feet) and pose it for now. */
  place(player: FPSPlayer): void {
    if (!this.active || !this.rig) {
      this.root.visible = false;
      return;
    }
    this.root.visible = this.outside > 0.3;
    this.root.position.copy(player.position);
    this.root.rotation.set(0, this.yaw + Math.PI, 0);
    this.pose(this.at(this.t));
  }

  private pose(p: Key): void {
    const rig = this.rig!;
    rig.clear();
    // ---- The trunk: the pelvis pitched and moved, the spine curled up off it, the head
    const pelvisRest = RaviVisual.restBone('pelvis').modelP;
    rig.move('pelvis', new THREE.Vector3(0, p.hy - pelvisRest.y, p.hz));
    rig.rel('pelvis', new THREE.Quaternion().setFromAxisAngle(X, p.pitch * D2R));
    for (const n of ['spine_01', 'spine_02', 'spine_03']) rig.rel(n, new THREE.Quaternion().setFromAxisAngle(X, (p.curl / 3) * D2R));
    rig.rel('neck_01', new THREE.Quaternion().setFromAxisAngle(X, p.head * 0.4 * D2R));
    rig.rel('head', new THREE.Quaternion().setFromAxisAngle(X, p.head * 0.6 * D2R));
    rig.apply();

    // ---- The legs
    const pq = new THREE.Quaternion().setFromAxisAngle(X, p.pitch * D2R);
    const hinge = new THREE.Vector3(-1, 0, 0);
    for (const side of ['l', 'r'] as Side[]) {
      const sx = side === 'l' ? 1 : -1;
      const hip = rig.at(`thigh_${side}`);
      const a = RaviRig.len(`thigh_${side}`, `calf_${side}`);
      const b = RaviRig.len(`calf_${side}`, `foot_${side}`);
      // In the air: flexed and bent, in the pelvis's frame, then pitched with it
      const f = p.flex * D2R;
      const sp = p.splay * D2R * sx;
      const thighA = new THREE.Vector3(Math.sin(sp), -Math.cos(f) * Math.cos(sp), Math.sin(f) * Math.cos(sp)).normalize().applyQuaternion(pq);
      const frontA = new THREE.Vector3().crossVectors(hinge.clone().applyQuaternion(pq), thighA).normalize();
      const kk = p.knee * D2R;
      const shinA = thighA.clone().multiplyScalar(Math.cos(kk)).addScaledVector(frontA, -Math.sin(kk)).normalize();
      // On the floor: the ankle under the hip, the knee forward over the toes
      const ankle = new THREE.Vector3(hip.x + sx * 0.05, RaviVisual.restBone(`foot_${side}`).modelP.y, 0.02);
      const knee = kneeAt(hip, ankle, a, b, new THREE.Vector3(sx * 0.12, 0, 1));
      const thighP = knee.clone().sub(hip).normalize();
      const shinP = ankle.clone().sub(knee).normalize();
      const w = c01(p.plant);
      const thigh = thighA.clone().lerp(thighP, w).normalize();
      const shin = shinA.clone().lerp(shinP, w).normalize();
      // The kneecap: square to the thigh, toward where the knee points
      const kneeDir = thighP.clone().add(shinP.clone().negate()).normalize();
      const frontP = kneeDir.addScaledVector(thighP, -kneeDir.dot(thighP));
      if (frontP.lengthSq() < 1e-4) frontP.set(0, 0, 1).addScaledVector(thighP, -thighP.z);
      frontP.normalize();
      const front = frontA.clone().lerp(frontP, w);
      front.addScaledVector(thigh, -front.dot(thigh)).normalize();
      rig.leg(side, hip, thigh, shin, front, false);
      if (w > 0.5) rig.abs(`foot_${side}`, new THREE.Quaternion());
    }
    rig.apply();

    // ---- The arms: each wrist off its shoulder, in the body's frame turned with the pelvis
    const bq = pq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, p.curl * D2R));
    for (const side of ['l', 'r'] as Side[]) {
      const sx = side === 'l' ? 1 : -1;
      const S = rig.at(`upperarm_${side}`);
      const off = new THREE.Vector3(p.arm[0] * sx, p.arm[1], p.arm[2]).applyQuaternion(bq);
      const wrist = S.clone().add(off);
      const pole = new THREE.Vector3(sx * 0.7, -0.4, -0.5).applyQuaternion(bq);
      const elbowDir = elbowToward(wrist, S, pole);
      const along = elbowDir.clone().negate();
      const palm = new THREE.Vector3(-sx, 0, 0).applyQuaternion(bq);
      palm.addScaledVector(along, -palm.dot(along)).normalize();
      rig.reach(side, wrist, along, palm, elbowDir, S, 0.5, false).hand(side, HAND.fist);
    }
    rig.apply();
  }

  /**
   * Out to his side: called after player.update() (which has put the camera
   * at his eyes), it eases the camera out to a spot off his right shoulder
   * (or wherever there's room for it: his left, or behind him in a corridor),
   * a little behind, looking across him at the man he's kicking, and back
   * again at the end.
   */
  applyCamera(player: FPSPlayer): void {
    this.place(player);
    if (!this.active) return;
    const w = this.outside;
    const cam = player.camera;
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const feet = player.position;
    const spot = (this.spot ??= this.roomiest(feet, fwd, right));
    const want = feet.clone().addScaledVector(right, spot[0]).addScaledVector(fwd, spot[1]);
    want.y = feet.y + spot[2];
    this.clampCam?.(want);
    if (this.clear) {
      const from = feet.clone().setY(feet.y + 1.3);
      const way = want.clone().sub(from);
      const full = way.length();
      const d = this.clear(from, want);
      if (d < full) want.copy(from).addScaledVector(way, Math.max(0.3, d - 0.25) / full);
    }
    const look = feet.clone().addScaledVector(fwd, 1.1);
    look.y = feet.y + 0.85;
    if (!this.camSet) {
      this.camAt.copy(want);
      this.camLook.copy(look);
      this.camSet = true;
    }
    // (in off a wall at once: easing in would go through it)
    const near = want.distanceTo(from0(feet)) < this.camAt.distanceTo(from0(feet)) - 0.3;
    this.camAt.lerp(want, near && this.clear ? 0.5 : 0.2);
    this.camLook.lerp(look, 0.2);
    const outQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(this.camAt, this.camLook, new THREE.Vector3(0, 1, 0)));
    const s = this.shake;
    cam.position.lerp(this.camAt, w);
    if (s > 0) {
      const j = s * s * 0.07;
      cam.position.x += (Math.sin(this.t * 71) * 0.6 + Math.sin(this.t * 43.3) * 0.4) * j;
      cam.position.y += (Math.sin(this.t * 63.7) * 0.6 + Math.sin(this.t * 39.1) * 0.4) * j;
    }
    cam.quaternion.slerp(outQ, w);
  }
}
