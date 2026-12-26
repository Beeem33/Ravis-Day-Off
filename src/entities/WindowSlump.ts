import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import type { CarRig } from '../scenes/Level8Contracts';
import { MODELS, halfBody } from '../environment/VehicleProps';
import type { Enemy } from './Enemy';
import { CarPose, SOLE } from './CarMan';

/**
 * WindowSlump — the boss's passenger shot dead at his window: he folds over
 * the sill of it, his belly on the door, his legs still in the car and the
 * rest of him hanging down outside, his head and arms swinging with the car.
 *
 * It's his ragdoll, in a little world that goes along with the car: the door
 * and the road are there for him to hang against, the car speeding up,
 * swerving and braking throws him about, and the wind drags at what's out in
 * it. Only his hips are held, over the sill. Kicked, they're let go of, and
 * the whole of him goes over into a world that stays where it is.
 */

const m = MODELS.exec;
const SILL = m.belt;
const SIDE = halfBody(m);
/** His hips over the sill (car-local, y up from the ground), front down and out, head and shoulders lower than the rest. */
const HIPS = new THREE.Vector3(SIDE - 0.075, SILL + 0.125, -0.04);
const TIPPED = 1.82;
const STEP = 1 / 120;
const PARTS_OUT = ['head', 'torso', 'armL', 'armR', 'foreL', 'foreR'];

const sm = (x: number): number => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

export class WindowSlump {
  private readonly stage = new THREE.Group();
  private readonly world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
  private readonly hips: CANNON.Body;
  private readonly fixed: CANNON.Body[] = [];
  private readonly from: { p: THREE.Vector3; q: THREE.Quaternion };
  private readonly to = new THREE.Quaternion();
  /** How far he's been shoved out so far, eased toward. */
  private shoved = 0;
  private shove = 0;
  private t = 0;
  private acc = 0;
  private readonly g = new THREE.Vector3(0, -9.8, 0);
  private readonly prev = new THREE.Vector3();
  private started = false;
  gone = false;

  /** `at`/`dir`: where the round hit him and the way it was going, in the world. */
  constructor(
    private readonly rig: CarRig,
    readonly man: Enemy,
    at: THREE.Vector3,
    dir: THREE.Vector3
  ) {
    const body = rig.body;
    // Out of the car's frame into one stood still, the same place in it, for the ragdoll to be made in
    man.root.updateWorldMatrix(true, true);
    body.updateWorldMatrix(true, false);
    const inv = new THREE.Matrix4().makeTranslation(0, m.R, 0).multiply(body.matrixWorld.clone().invert());
    const local = inv.clone().multiply(man.root.matrixWorld);
    this.stage.add(man.root);
    local.decompose(man.root.position, man.root.quaternion, man.root.scale);
    this.stage.updateMatrixWorld(true);
    const hit = at.clone().applyMatrix4(inv);
    const way = dir.clone().transformDirection(inv);

    this.world.defaultContactMaterial.friction = 0.5;
    this.world.defaultContactMaterial.restitution = 0.02;
    (this.world.solver as CANNON.GSSolver).iterations = 24;
    man.ragdollFromPose = true;
    man.ragdollKeepBends = true;
    man.pose = null;
    man.animator = null;
    man.die(hit, way, this.world, 'torso', 0.35, { keepWeapon: true, noDrop: true });
    // His back, his shoulders and his neck as slack as they'd be: he hangs upside down from the waist
    const parts = man.ragdollParts();
    const slack = (a: string, b: string, angle: number, twist: number): void => {
      const A = parts.get(a);
      const B = parts.get(b);
      for (const c of this.world.constraints as (CANNON.ConeTwistConstraint & { angle?: number })[]) {
        if (c.angle === undefined || !((c.bodyA === A && c.bodyB === B) || (c.bodyA === B && c.bodyB === A))) continue;
        c.angle = Math.max(c.angle, angle);
        c.twistAngle = Math.max(c.twistAngle, twist);
      }
    };
    slack('torso', 'pelvis', 0.95, 0.5);
    slack('torso', 'armL', 2.75, 1.4);
    slack('torso', 'armR', 2.75, 1.4);
    slack('armL', 'foreL', 1.2, 0.5);
    slack('armR', 'foreR', 1.2, 0.5);

    const wall = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => {
      const b = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Box(new CANNON.Vec3((x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2)) });
      b.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      this.world.addBody(b);
      this.fixed.push(b);
    };
    // The door and the body behind it, the seat, the floor; and the road going by under his hands
    wall(SIDE - 0.09, SIDE + 0.008, 0.2, SILL - 0.01, -2.4, 2.4);
    wall(0.14, 0.7, 0.34, 0.47, -0.1, 0.45);
    wall(-0.9, 0.86, 0.2, 0.35, -1, 1);
    const road = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    road.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(road);
    this.fixed.push(road);

    const hips = parts.get('pelvis')!;
    this.hips = hips;
    hips.type = CANNON.Body.KINEMATIC;
    hips.mass = 0;
    hips.updateMassProperties();
    this.from = { p: new THREE.Vector3().copy(hips.position as unknown as THREE.Vector3), q: new THREE.Quaternion().copy(hips.quaternion as unknown as THREE.Quaternion) };
    this.to.setFromEuler(new THREE.Euler(-TIPPED, -Math.PI / 2 + 0.12, 0, 'YXZ'));
    if (this.to.dot(this.from.q) < 0) this.to.set(-this.to.x, -this.to.y, -this.to.z, -this.to.w);

    body.add(this.stage);
    this.stage.position.set(0, -m.R, 0);
  }

  /** The seat of him, where a boot would go; and which way's out along him. Car-local, y from the ground. */
  seat(out: THREE.Vector3): THREE.Vector3 {
    const q = this.hips.quaternion;
    out.set(0, -0.15, 0.06).applyQuaternion(WindowSlump.q.set(q.x, q.y, q.z, q.w));
    const p = this.hips.position;
    return out.add(WindowSlump.a.set(p.x, p.y, p.z));
  }

  /** A boot in the back of him: shifted further out over the sill by `d` metres, everything loose on him thrown. */
  jolt(d: number): void {
    this.shove += d;
    for (const [name, b] of this.man.ragdollParts()) {
      if (b === this.hips) continue;
      const k = name.startsWith('leg') || name.startsWith('shin') ? 0.5 : 1;
      b.wakeUp();
      b.velocity.x += 1.5 * k;
      b.velocity.y += 1.1 * k;
    }
  }

  /** `vel` the car's velocity in the world. */
  update(dt: number, vel: THREE.Vector3): void {
    if (this.gone || dt <= 0) return;
    this.t += dt;
    const q = this.rig.group.getWorldQuaternion(WindowSlump.q).invert();
    // What the car's doing, as everything loose in it feels it
    if (!this.started) {
      this.started = true;
      this.prev.copy(vel);
    }
    const a = WindowSlump.a.subVectors(vel, this.prev).divideScalar(dt).clampLength(0, 9).applyQuaternion(q);
    this.prev.copy(vel);
    this.g.lerp(WindowSlump.b.set(-a.x, -9.8 - a.y * 0.5, -a.z), Math.min(1, dt * 10));
    this.world.gravity.set(this.g.x, this.g.y, this.g.z);
    const wind = Math.min(1.3, (vel.length() / 38) ** 2);
    this.shoved += (this.shove - this.shoved) * Math.min(1, dt * 26);

    // Over he goes: his hips onto the sill as his weight takes them, and working on it after
    const k = sm(this.t / 0.62);
    const slide = 0.035 * sm((this.t - 0.6) / 2.5);
    const shake = 0.004 * Math.sin(this.t * 23) + 0.003 * Math.sin(this.t * 37);
    const P = WindowSlump.p.copy(HIPS);
    P.x += slide + this.shoved;
    P.y += shake + this.shoved * 0.25 + 0.06 * Math.sin(Math.PI * k);
    P.lerpVectors(this.from.p, P, k);
    const Q = WindowSlump.q2.slerpQuaternions(this.from.q, this.to, k);
    Q.multiply(WindowSlump.q3.setFromEuler(WindowSlump.e.set(-this.shoved * 0.9, 0.03 * Math.sin(this.t * 3.1), 0.03 * Math.sin(this.t * 2.3))));

    this.acc = Math.min(0.06, this.acc + dt);
    const n = Math.floor(this.acc / STEP);
    this.acc -= n * STEP;
    const h = this.hips;
    for (let i = 0; i < n; i++) {
      const left = (n - i) * STEP;
      h.velocity.set((P.x - h.position.x) / left, (P.y - h.position.y) / left, (P.z - h.position.z) / left);
      const d = WindowSlump.q3.set(-h.quaternion.x, -h.quaternion.y, -h.quaternion.z, h.quaternion.w).premultiply(Q);
      const s = d.w < 0 ? -2 / left : 2 / left;
      h.angularVelocity.set(d.x * s, d.y * s, d.z * s);
      for (const name of PARTS_OUT) {
        const b = this.man.ragdollParts().get(name)!;
        if (b.position.x < SIDE - 0.05) continue;
        // The wind along the car, gusting, on what's out in it
        const gust = 0.75 + 0.35 * Math.sin(this.t * 7.3 + name.length) + 0.25 * Math.sin(this.t * 17.1 + name.charCodeAt(0));
        const f = b.mass * wind * gust * (name === 'torso' ? 1.6 : name === 'head' ? 3 : 4.2);
        b.force.z += f;
        b.force.x += b.mass * wind * 0.8 * Math.sin(this.t * 11 + name.charCodeAt(name.length - 1));
      }
      this.world.step(STEP);
    }
    this.man.keepLimp(dt);
    this.man.update(dt);
  }

  /**
   * Kicked clean out: his hips let go of and the whole of him sent, out of
   * the car's frame and into the world at the car's speed plus the boot's.
   * Returns the world he's in, with the road in it.
   */
  kickOut(scene: THREE.Scene, vel: THREE.Vector3, roadY: number, rail: (at: CANNON.Vec3, wall: CANNON.Body) => void): { world: CANNON.World; step(dt: number): void } {
    this.gone = true;
    const { man, world, hips } = this;
    this.stage.updateWorldMatrix(true, true);
    const M = this.stage.matrixWorld;
    const q = M.decompose(new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()) && new THREE.Quaternion().setFromRotationMatrix(M);
    for (const o of [...this.stage.children]) scene.attach(o);
    this.stage.removeFromParent();
    for (const b of this.fixed) world.removeBody(b);
    world.gravity.set(0, -9.8, 0);
    world.defaultContactMaterial.friction = 0.42;
    world.defaultContactMaterial.restitution = 0.14;
    hips.type = CANNON.Body.DYNAMIC;
    hips.mass = 14;
    hips.updateMassProperties();
    const v = new THREE.Vector3();
    const r = new THREE.Quaternion();
    for (const [name, b] of man.ragdollParts()) {
      const low = name.startsWith('leg') || name.startsWith('shin');
      v.set(b.position.x, b.position.y, b.position.z).applyMatrix4(M);
      b.position.set(v.x, v.y, v.z);
      r.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w).premultiply(q);
      b.quaternion.set(r.x, r.y, r.z, r.w);
      // The boot: hips first, out and up over the sill, his legs drawn out after them
      const k = b === hips ? 1 : low ? 0.92 : 0.72;
      v.set(b.velocity.x * 0.4 + 4.6 * k, b.velocity.y * 0.4 + (low ? 2.6 : b === hips ? 2.3 : 1.2), b.velocity.z * 0.4).applyQuaternion(q);
      b.velocity.set(v.x + vel.x * 0.985, v.y, v.z + vel.z * 0.985);
      v.set(b.angularVelocity.x, b.angularVelocity.y, b.angularVelocity.z).multiplyScalar(0.5).applyQuaternion(q);
      b.angularVelocity.set(v.x, v.y, v.z);
      b.linearDamping = 0.06;
      b.wakeUp();
    }
    man.unleash(6, 70);
    const road = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    road.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    road.position.y = roadY;
    world.addBody(road);
    // The sill he's going out over, going along with the car till he's clear of it
    const sill = new CANNON.Body({ type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(0.04, (SILL - 0.25) / 2, 1.1)) });
    v.set(SIDE - 0.045, (SILL + 0.21) / 2, 0).applyMatrix4(M);
    sill.position.set(v.x, v.y, v.z);
    sill.quaternion.set(q.x, q.y, q.z, q.w);
    sill.velocity.set(vel.x, 0, vel.z);
    world.addBody(sill);
    // The barrier along the edge of the road, wherever it is by him as he goes along it
    const wall = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    rail(hips.position, wall);
    world.addBody(wall);
    let t = 0;
    return {
      world,
      step: (dt: number): void => {
        t += dt;
        if (t > 0.45 && sill.world) world.removeBody(sill);
        rail(hips.position, wall);
        world.step(STEP, dt, 8);
      }
    };
  }

  private static readonly a = new THREE.Vector3();
  private static readonly b = new THREE.Vector3();
  private static readonly p = new THREE.Vector3();
  private static readonly q = new THREE.Quaternion();
  private static readonly q2 = new THREE.Quaternion();
  private static readonly q3 = new THREE.Quaternion();
  private static readonly e = new THREE.Euler();
}

/**
 * The next man over from the back seat, getting rid of him: down between the
 * front seats side-on, hands braced behind him and on the dash, his knee up
 * to his chest; one boot in the back of the dead man to shift him, the knee
 * drawn back, and a second that sends him; his leg out of the window after
 * it, and in; and round into the seat.
 */
export const KICK = { sat: 0.95, one: 1.42, back: 1.62, cock: 1.9, two: 2.12, thru: 2.28, in: 2.75, turn: 2.85, done: 3.7 };

export class KickMan {
  private readonly pose = new CarPose();
  private kneeling: boolean | null = null;
  private readonly foot = new THREE.Vector3();
  /** Where his boot was against the dead man when he sent him. */
  private readonly sent = new THREE.Vector3();

  /** `t`: seconds since he started over. `dead`: who's in his way, while he is. `end`: where he'll kneel in the seat (his hips, body frame) and turned which way. */
  place(e: Enemy, t: number, dt: number, dead: WindowSlump | null, end: { hips: THREE.Vector3; turn: THREE.Quaternion }): void {
    const P = this.pose;
    // (down on his knees only as he comes round into the seat)
    const kneel = t > KICK.turn - 0.1;
    if (kneel !== this.kneeling) {
      this.kneeling = kneel;
      e.setKneeling(kneel);
    }
    const over = (a: number, b: number): number => sm((t - a) / (b - a));
    const sat = over(0, KICK.sat);
    const turn = over(KICK.turn, KICK.done);
    const R = m.R;
    // ---- His boot: tucked, driven, drawn back, driven through
    const seat = KickMan.a;
    if (dead && !dead.gone) {
      dead.seat(seat);
      this.sent.copy(seat);
    } else seat.copy(this.sent);
    // (the sole's a bit past the end of the shin)
    seat.x -= SOLE;
    const tuck = KickMan.b.set(0.33, 1.02, 0.0);
    const hit = (a: number, b: number): number => {
      const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
      return u * u * u;
    };
    const f = this.foot;
    if (t < KICK.one) f.lerpVectors(tuck, seat, hit(KICK.one - 0.2, KICK.one));
    else if (t < KICK.back) f.copy(seat);
    else if (t < KICK.two) f.lerpVectors(seat, tuck, over(KICK.back, KICK.cock) * (1 - hit(KICK.two - 0.18, KICK.two)));
    else {
      // Through after him, out of the window to the knee, held there a beat, and in
      const out = 1 - (1 - Math.min(1, (t - KICK.two) / (KICK.thru - KICK.two))) ** 2;
      const back = over(KICK.thru + 0.12, KICK.in);
      f.copy(seat).lerp(KickMan.c.set(1.12, 1.17, 0.02), out).lerp(KickMan.c.set(0.42, 0.72, 0.05), back);
    }
    // ---- Him: his weight thrown behind each
    const push = hit(KICK.one - 0.2, KICK.one) * (1 - over(KICK.back, KICK.cock)) + hit(KICK.two - 0.18, KICK.thru) * (1 - over(KICK.thru + 0.12, KICK.in));
    const hips = KickMan.d.set(-0.07 + 0.2 * push + (t > KICK.two ? 0.15 * push : 0), 0.7 + 0.1 * push, 0.02);
    // From the back seat: up between the seats, stooped under the roof
    hips.lerp(KickMan.c.set(0.02, 0.74, 0.95), 1 - sat);
    hips.y -= 0.1 * Math.sin(Math.PI * sat);
    const lean = 0.78 + 0.16 * push;
    P.hips.copy(hips).setY(hips.y - R);
    P.turn.setFromEuler(KickMan.e.set(THREE.MathUtils.lerp(-0.85, lean, sat), THREE.MathUtils.lerp(0, -Math.PI / 2, over(0.25, KICK.sat)), 0, 'YXZ'));
    P.hips.lerp(end.hips, turn);
    P.turn.slerp(end.turn, turn);
    P.lean = -0.15 * (1 - push) * (1 - turn);
    P.head.set(-0.5 * sat * (1 - turn), 0, 0);
    P.placedR = P.placedL = true;
    P.footR.copy(f).setY(f.y - R);
    P.kneeR.set(0.2, 1, -0.15);
    P.footL.set(0.36, 0.44 - R, -0.42);
    P.kneeL.set(0.2, 1, 0);
    // (still coming over the seat, or on round onto his knees: his legs his own)
    P.k = over(0.35, KICK.sat) * (1 - over(KICK.turn - 0.05, KICK.turn + 0.45));
    // ---- Hands: one on the dash, one on the seat back behind him; then to the tube
    const settle = over(KICK.turn, KICK.done - 0.1);
    const q = end.turn;
    P.L.at.set(0.02, 0.99 - R, -0.4).lerp(KickMan.c.set(-0.2, -0.01, -0.24).applyQuaternion(q).add(end.hips), settle);
    P.R.at.set(-0.28, 1.0 - R, 0.42).lerp(KickMan.c.set(-0.06, 0.04, -0.42).applyQuaternion(q).add(end.hips), settle);
    P.L.palm.set(0, -1, 0);
    P.L.thumb.set(1, 0, 0);
    P.R.palm.set(0, -1, 0.3).normalize();
    P.R.thumb.set(-1, 0, 0);
    P.L.elbow.set(0.1, -0.6, -0.6);
    P.R.elbow.set(-0.3, -0.7, 0.4);
    P.L.curl = P.R.curl = 0.8;
    P.place(e, dt);
  }

  private static readonly a = new THREE.Vector3();
  private static readonly b = new THREE.Vector3();
  private static readonly c = new THREE.Vector3();
  private static readonly d = new THREE.Vector3();
  private static readonly e = new THREE.Euler();
}
