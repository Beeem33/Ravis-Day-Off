import * as THREE from 'three';
import * as CANNON from 'cannon-es';

/**
 * The dead kept out of each other: bodies that fall across bodies land on
 * them and lie there. Like the limb contacts (see LimbContacts), it's done
 * apart from cannon's own collision, on the limbs as they're drawn: a man's
 * boxes overlap at every joint, and are fatter than he looks.
 *
 * One of these is in each physics world, as a constraint with as many
 * equations as there are places the dead touch this step.
 */

/** One of the dead, as the pile sees him: his limbs as capsules. */
export interface PileBody {
  bodies: ReadonlyMap<string, CANNON.Body>;
  /** Work his limbs out for this step (once, however often it's asked). */
  refresh(step: number): void;
  parts: PilePart[];
  /** Limbs that have come off him. */
  loose: ReadonlySet<string>;
  /** Somebody's landed on him as he lies: whether he moves for it (he's about to be woken). */
  onWake?: () => boolean;
  /** Out of the world only for now. */
  kept?: () => boolean;
}
export interface PilePart {
  body: string;
  p0: THREE.Vector3;
  p1: THREE.Vector3;
  r: number;
}

/** Further apart than this (hips to hips), two men can't touch. */
const REACH = 2.1;
/** Landed on harder than this (m/s), one lying still is moved by it. */
const WAKE = 0.7;
/** How well cloth holds on cloth. */
const GRIP = 0.6;

interface Hit {
  a: CANNON.Body;
  b: CANNON.Body;
  over: number;
  ra: number;
  rb: number;
  pa: THREE.Vector3;
  pb: THREE.Vector3;
}

const _d1 = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _r = new THREE.Vector3();
const _pa = new THREE.Vector3();
const _pb = new THREE.Vector3();
const _n = new CANNON.Vec3();
const _va = new CANNON.Vec3();
const _vb = new CANNON.Vec3();

/** The nearest points of two segments. */
export function nearest(a0: THREE.Vector3, a1: THREE.Vector3, b0: THREE.Vector3, b1: THREE.Vector3, pa: THREE.Vector3, pb: THREE.Vector3): number {
  _d1.subVectors(a1, a0);
  _d2.subVectors(b1, b0);
  _r.subVectors(a0, b0);
  const a = Math.max(1e-8, _d1.lengthSq());
  const e = Math.max(1e-8, _d2.lengthSq());
  const f = _d2.dot(_r);
  const c = _d1.dot(_r);
  const b = _d1.dot(_d2);
  const den = a * e - b * b;
  const clamp = THREE.MathUtils.clamp;
  // (side by side, anywhere along them is as near: the middle, rather than flicking end to end)
  let s = den > 1e-5 * a * e ? clamp((b * f - c * e) / den, 0, 1) : 0.5;
  let t = (b * s + f) / e;
  if (t < 0 || t > 1) {
    t = clamp(t, 0, 1);
    s = clamp((b * t - c) / a, 0, 1);
  }
  pa.copy(a0).addScaledVector(_d1, s);
  pb.copy(b0).addScaledVector(_d2, t);
  return pa.distanceTo(pb);
}

const asleep = (b: CANNON.Body): boolean => b.sleepState === CANNON.Body.SLEEPING;

export class BodyPile extends CANNON.Constraint {
  private static of = new WeakMap<CANNON.World, BodyPile>();
  private static off = new WeakSet<CANNON.World>();
  private dead: PileBody[] = [];
  private touch: CANNON.ContactEquation[] = [];
  private grip: CANNON.FrictionEquation[] = [];
  private hits = new Map<number, Hit>();
  private spare: Hit[] = [];
  /** How far two limbs were into each other when they met: let out gradually, not fired apart. */
  private slack = new Map<string, { s: number; step: number }>();
  private ids = new WeakMap<PileBody, number>();
  private nextId = 1;
  private up: boolean[] = [];

  private constructor(private world: CANNON.World) {
    // (joined to nobody: whoever takes a man's joints out of the world leaves this in it)
    super(new CANNON.Body(), new CANNON.Body(), { collideConnected: true, wakeUpBodies: false });
  }

  /** `man` can be fallen on, and lies on whoever he falls on. */
  static add(world: CANNON.World, man: PileBody): void {
    if (BodyPile.off.has(world)) return;
    let p = BodyPile.of.get(world);
    if (!p) {
      BodyPile.of.set(world, (p = new BodyPile(world)));
      world.addConstraint(p);
    }
    // (taken out of the world for good since: a level that clears its dead away goes on making more)
    if (p.dead.length > 60) p.dead = p.dead.filter((d) => d.bodies.get('pelvis')?.world || d.kept?.());
    p.dead.push(man);
    p.ids.set(man, p.nextId++);
  }

  /** A world where the dead are laid out by hand. */
  static leaveOut(world: CANNON.World): void {
    BodyPile.off.add(world);
  }

  update(): void {
    this.equations.length = 0;
    const W = this.world;
    const step = W.stepnumber;
    const D = this.dead;
    let any = false;
    for (let i = 0; i < D.length; i++) {
      let up = false;
      if (D[i].bodies.get('pelvis')?.world === W) for (const b of D[i].bodies.values()) if (!asleep(b)) up = true;
      this.up[i] = up;
      any ||= up;
    }
    if (!any) return;
    let used = 0;
    for (let i = 0; i < D.length; i++) {
      if (!this.up[i]) continue;
      const A = D[i].bodies.get('pelvis')!;
      for (let j = 0; j < D.length; j++) {
        // (two on the move are looked at once)
        if (j === i || (this.up[j] && j < i)) continue;
        const B = D[j].bodies.get('pelvis');
        if (!B || B.world !== W || A.position.distanceSquared(B.position) > REACH * REACH) continue;
        used = this.meet(D[i], D[j], step, used);
      }
    }
    if (this.slack.size > 400) for (const [k, s] of this.slack) if (s.step < step - 2) this.slack.delete(k);
  }

  private meet(X: PileBody, Y: PileBody, step: number, used: number): number {
    X.refresh(step);
    Y.refresh(step);
    const hits = this.hits;
    hits.clear();
    let free = 0;
    for (const p of X.parts) {
      if (X.loose.has(p.body)) continue;
      const a = X.bodies.get(p.body)!;
      for (const q of Y.parts) {
        const rr = p.r + q.r;
        // (nowhere near: most of them)
        const mx = p.p0.x + p.p1.x - q.p0.x - q.p1.x, my = p.p0.y + p.p1.y - q.p0.y - q.p1.y, mz = p.p0.z + p.p1.z - q.p0.z - q.p1.z;
        const far = (rr + 0.45) * 2;
        if (mx * mx + my * my + mz * mz > far * far || Y.loose.has(q.body)) continue;
        const over = rr - nearest(p.p0, p.p1, q.p0, q.p1, _pa, _pb);
        if (over <= 0) continue;
        const b = Y.bodies.get(q.body)!;
        if (asleep(a) && asleep(b)) continue;
        // One place for each two limbs: the deepest
        const key = a.id * 100003 + b.id;
        let h = hits.get(key);
        if (h && h.over >= over) continue;
        if (!h) {
          h = this.spare[free] ??= { a, b, over, ra: 0, rb: 0, pa: new THREE.Vector3(), pb: new THREE.Vector3() };
          free++;
          hits.set(key, h);
        }
        h.a = a;
        h.b = b;
        h.over = over;
        h.ra = p.r;
        h.rb = q.r;
        h.pa.copy(_pa);
        h.pb.copy(_pb);
      }
    }
    if (!hits.size) return used;
    const dt = this.world.dt > 0 ? this.world.dt : 1 / 60;
    let hard = false;
    for (const h of hits.values()) {
      const { a, b } = h;
      const key = `${a.id},${b.id}`;
      let s = this.slack.get(key);
      if (!s || s.step < step - 2) this.slack.set(key, (s = { s: h.over, step }));
      else s.s = Math.min(h.over, Math.max(0, s.s - dt * 0.3));
      s.step = step;
      _n.set(h.pb.x - h.pa.x, h.pb.y - h.pa.y, h.pb.z - h.pa.z);
      // (dead centre through each other: whoever's higher goes up)
      if (_n.lengthSquared() < 1e-8) _n.set(0, b.position.y >= a.position.y ? 1 : -1, 0);
      _n.normalize();
      const eq = (this.touch[used] ??= new CANNON.ContactEquation(a, b, 4e3));
      const ra = h.ra - s.s * 0.5;
      const rb = h.rb - s.s * 0.5;
      eq.bi = a;
      eq.bj = b;
      eq.ni.copy(_n);
      eq.ri.set(h.pa.x + _n.x * ra - a.position.x, h.pa.y + _n.y * ra - a.position.y, h.pa.z + _n.z * ra - a.position.z);
      eq.rj.set(h.pb.x - _n.x * rb - b.position.x, h.pb.y - _n.y * rb - b.position.y, h.pb.z - _n.z * rb - b.position.z);
      eq.setSpookParams(1e5, 4, dt);
      this.equations.push(eq);
      a.getVelocityAtWorldPoint(_va.copy(a.position).vadd(eq.ri), _va);
      b.getVelocityAtWorldPoint(_vb.copy(b.position).vadd(eq.rj), _vb);
      if (_n.dot(_va) - _n.dot(_vb) > WAKE && (asleep(a) || asleep(b))) hard = true;
      // And cloth on cloth: they don't slide off each other
      const hold = GRIP * 9.8 * 0.5 * Math.min(a.mass, b.mass);
      const f0 = (this.grip[used * 2] ??= new CANNON.FrictionEquation(a, b, hold));
      const f1 = (this.grip[used * 2 + 1] ??= new CANNON.FrictionEquation(a, b, hold));
      _n.tangents(f0.t, f1.t);
      for (const f of [f0, f1]) {
        f.bi = a;
        f.bj = b;
        f.ri.copy(eq.ri);
        f.rj.copy(eq.rj);
        f.maxForce = hold;
        f.minForce = -hold;
        f.setSpookParams(1e7, 3, dt);
        this.equations.push(f);
      }
      used++;
    }
    // Landed on hard enough to feel it: he's moved
    if (hard) {
      for (const m of [X, Y]) {
        let still = false;
        for (const b of m.bodies.values()) still ||= asleep(b);
        if (still && (!m.onWake || m.onWake())) for (const b of m.bodies.values()) if (asleep(b)) b.wakeUp();
      }
    }
    return used;
  }
}
