import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';
import { ANKLE, BodyActor, acting, grip, onFace, onThigh, prone, working, type Posture } from '../entities/BodyActor';
import type { SodaMachine } from '../environment/SodaMachine';
import { SODA_FRONT } from '../environment/SodaMachine';
import { CEIL, PLAN } from '../environment/Level5Halls';
import { drinkCan } from '../environment/DrinkCans';
import type { Post, Tumbler } from '../fx/Tumble';
import { Tumble } from '../fx/Tumble';
import type { LifeHost } from './Level5Life';
import { handPhone } from './StaffPoses';

/**
 * Level5Shows — two of the staff having a worse time of it than the rest: one
 * who thought he'd get out through the ducts, and one who only wanted a drink.
 */
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const X = V(1, 0, 0);
const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const smooth = (x: number): number => {
  const u = clamp(x);
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
/** A shake that's the same however often it's asked. */
const jit = (t: number, k: number): number => Math.sin(t * (71 + k * 13)) * 0.6 + Math.sin(t * (113 + k * 7) + k) * 0.4;

/** Where the ducting's end is, and which way it runs (toward its open end), in the world. */
export interface Mouth {
  at: THREE.Vector3;
  dir: THREE.Vector3;
}

// ------------------------------------------------------------------ the vents

/** When the ducting gives, and when it's hanging; when the strap goes; when it's down. */
export const VENT = { give: 0.16, hang: 0.46, snap: 1.5, land: 1.84 };

/**
 * Along over the ceiling on his elbows, telling himself it's going well; out
 * of the end of it on his face when it drops; and the duct down behind him.
 */
export class VentMan {
  readonly a: BodyActor;
  /** How far he's got before it goes: seconds. −1: not set off. */
  crawl = -1;
  private lastX: number | null = null;
  private pace = 0;
  private puff = 0;
  /** Since he started sliding; since he was out of it; since he was down. */
  private slideT = -1;
  private outT = -1;
  private downT = -1;
  private readonly hips = V(0, 0, 0);
  private readonly v = V(0, 0, 0);
  private skid = 0;
  private stage = 0;
  private landed = V(0, 0, 0);
  /** The cover off the end of it. */
  private readonly bits = new Tumble();
  private readonly loose: { b: Tumbler; o: THREE.Object3D }[] = [];
  /** What he's been seeing his way by. It gets there before he does. */
  private readonly phone: { b: Tumbler; o: THREE.Object3D };

  constructor(private h: LifeHost, person: (at: THREE.Vector3, yaw: number, seed: number) => Enemy) {
    this.a = new BodyActor(person(V(-7, 0, 13.1), Math.PI / 2, 61));
    // (nowhere anybody could hit him, till he's to be seen)
    this.a.e.root.visible = false;
    this.a.e.root.position.y = -40;
    const D = h.halls.vent;
    for (const o of [D.grille, ...D.panels]) {
      const s = o.userData.size as [number, number, number];
      this.loose.push({ b: this.bits.plate(o.position, ...s), o });
    }
    const ph = handPhone();
    ph.visible = false;
    h.halls.live.add(ph);
    this.phone = { b: this.bits.plate(ph.position, 0.148, 0.012, 0.072), o: ph };
    this.loose.push(this.phone);
    this.bits.onKnock = (_, v) => {
      if (v > 1.6) h.audio.canClatter(6);
    };
    // The floor's things it could skid into
    this.bits.boxes.push(new THREE.Box3(V(-13.95, 0, 11.65), V(-12.45, 0.85, 12.4)));
  }

  /** Set off along it, and then let down: `ductT` is how long since it gave (−1: it hasn't). Whether it should now. */
  before(dt: number, x: number, eye: THREE.Vector3): boolean {
    const v = this.lastX === null || dt <= 0 ? 0 : clamp((x - this.lastX) / dt, 0, 8);
    this.lastX = x;
    this.pace += (v - this.pace) * Math.min(1, dt * 4);
    const due = x + this.pace * 1.6;
    if (this.crawl < 0) {
      if (x < -28.5) return false;
      this.crawl = 0;
      const d = eye.distanceTo(V(-6, CEIL, 13.1));
      this.h.audio.ventRattle(d, true);
      this.h.say('SOMEBODY OVERHEAD', "In through the vents, out by the lift. Easy. It's easy.", 2.6);
    }
    this.crawl += dt * (due > -16.5 ? 2.4 : 1);
    const k = clamp(this.crawl / 1.9);
    const at = lerp(-4.4, PLAN.duct.x + 0.3, k);
    // (what light there is comes down through the gaps ahead of him)
    const l = this.h.halls.vent.torch;
    l.position.set(at - 0.7, CEIL - 0.12, 13.1);
    l.intensity = 1.5 + 0.5 * Math.sin(this.crawl * 9);
    this.puff -= dt;
    if (this.puff <= 0) {
      // An elbow, a knee: a bit more of the ceiling's dust each time
      this.puff = 0.24;
      this.h.particles.dustPuff(V(at + (Math.random() - 0.5) * 0.5, CEIL - 0.04, 13.1 + (Math.random() - 0.5) * 0.5), V(0, -1, 0), 0.35, 0);
      this.h.particles.concreteChips(V(at, CEIL - 0.03, 13.1), V(0, -1, 0), 0xb8b4a6);
    }
    return k >= 1 ? due > -14.6 && x > -25.5 : x > -17.4;
  }
  /** How hard the tiles under him are jumping (0..1), at `x`. */
  weight(x: number): number {
    if (this.crawl < 0) return 0;
    const at = lerp(-4.4, PLAN.duct.x + 0.3, clamp(this.crawl / 1.9));
    return Math.max(0, 1 - Math.abs(at - x) / 0.9) * (0.5 + 0.5 * Math.sin(this.crawl * 26));
  }

  update(dt: number, ductT: number, mouth: Mouth, eye: THREE.Vector3, shown: (e: Enemy) => boolean): void {
    const e = this.a.e;
    for (const { b, o } of this.loose) {
      if (b.off) continue;
      o.position.copy(b.p);
      o.quaternion.copy(b.q);
    }
    this.bits.update(dt);
    if (ductT < 0) return;
    const l = this.h.halls.vent.torch;
    if (this.phone.b.off) l.position.copy(mouth.at).addScaledVector(mouth.dir, 0.3);
    else l.position.copy(this.phone.b.p).addScaledVector(UP, 0.45);
    // (it's cracked: it'll last)
    l.intensity = lerp(2.6, 1.15, smooth(this.outT / 0.35)) * (Math.sin(this.downT * 1.7) + Math.sin(this.downT * 4.1) > 1.75 ? 0.55 + 0.3 * Math.sin(this.downT * 60) : 1);
    if (ductT < VENT.give) return;
    if (ductT > VENT.land && this.loose[1]?.b.off) this.panelsOff(mouth);
    if (!e.alive) {
      e.update(dt);
      return;
    }
    const f = mouth.dir.clone().setY(0).normalize();
    const yaw = Math.atan2(-f.x, -f.z);
    if (this.outT < 0) {
      // Down the inside of it on his front, arms out ahead of him
      if (this.slideT < 0) {
        if (ductT < VENT.hang - 0.1) return;
        this.slideT = 0;
        e.root.visible = true;
        this.grilleOff(mouth);
      }
      this.slideT += dt;
      const s = this.slideT;
      const d = -1.05 + 1.3 * s + 2.4 * s * s;
      this.hips.copy(mouth.at).addScaledVector(mouth.dir, d);
      if (d >= -0.1) {
        this.outT = 0;
        this.v.copy(mouth.dir).multiplyScalar(Math.min(2.7, 1.3 + 4.8 * s));
      }
    } else if (this.downT < 0) {
      this.outT += dt;
      // (his hands are down before the rest of him: they take some of it)
      const held = this.hips.y < 0.85 ? 0.45 : 1;
      this.v.y -= 9.8 * held * dt;
      this.hips.addScaledVector(this.v, dt);
      if (this.hips.y < 0.13) {
        this.hips.y = 0.13;
        this.downT = 0;
        this.skid = this.v.x * f.x + this.v.z * f.z;
        this.h.audio.bodyThud(eye.distanceTo(this.hips));
        this.h.shake(0.3);
        for (let i = 0; i < 4; i++) this.h.particles.dustPuff(V(this.hips.x + f.x * 0.3 * i, 0.06, this.hips.z + (Math.random() - 0.5) * 0.7), V(f.x, 0.1, (Math.random() - 0.5) * 2), 0.5, 0);
      }
    } else {
      this.downT += dt;
      this.skid *= Math.exp(-dt * 7);
      this.hips.addScaledVector(f, this.skid * dt);
    }
    e.root.position.copy(this.hips).setY(0);
    if (this.downT < 0) e.root.visible = true;
    else if (!shown(e)) return;
    const slope = Math.asin(clamp(-mouth.dir.y));
    if (this.downT < 1.15) {
      // Head down, as steep as it takes to have his hands on the floor
      const t = Math.max(0, this.downT);
      const tip = this.outT < 0 ? slope : Math.min(lerp(slope, 0.95, smooth(this.outT / 0.22)), Math.asin(clamp((this.hips.y - 0.12) / 0.95)));
      const flat = smooth(1 - (this.hips.y - 0.13) / 0.5) * (this.outT >= 0 ? 1 : 0);
      const lie = new THREE.Quaternion().setFromAxisAngle(X, -(Math.PI / 2 + tip));
      const kick = this.outT >= 0 && this.downT < 0 ? Math.sin(this.outT * 30) * 0.35 : 0;
      const rest = onFace(0);
      const mix = (a: number[], b: number[]): [number, number, number] => [0, 1, 2].map((i) => lerp(a[i], b[i], flat)) as [number, number, number];
      // His legs come over after him, and down
      const over = flat * Math.max(0, 1 - t * 5) * 0.55;
      const p: Posture = {
        hips: 0,
        pelvis: mix([0, 1, 0.05], [0, 1, 0]),
        torso: mix([0, 1, 0.16], [0, 1, 0.04]),
        head: mix([0, 1, 0.55], rest.head!),
        face: flat > 0.6 ? rest.face : undefined,
        armL: mix([-0.35, 0.95, -0.2], rest.armL!),
        foreL: mix([0.2, 1, -0.3], rest.foreL!),
        armR: mix([0.35, 0.95, -0.2], rest.armR!),
        foreR: mix([-0.2, 1, -0.3], rest.foreR!),
        legL: mix([-0.12, -1, kick], rest.legL!),
        shinL: mix([-0.05, -1, 0.3 - kick], rest.shinL!),
        legR: mix([0.12, -1, -kick], rest.legR!),
        shinR: mix([0.05, -1, 0.3 + kick], rest.shinR!)
      };
      for (const l of ['legL', 'legR', 'shinL', 'shinR'] as const) p[l] = [p[l]![0], p[l]![1], p[l]![2] + over];
      this.a.set(prone(p, this.hips, yaw, lie, flat), dt);
      e.setMood(this.downT < 0 ? 1 : 0.2, this.downT < 0 ? 1.6 : 0.1, 0, 0.7);
      this.landed.copy(this.hips);
      return;
    }
    // Up on his hands and knees; and back on his heels, to see how much of him there is
    const t = this.downT - 1.15;
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const near = eye.distanceTo(this.landed) < 6;
    if (this.stage === 0) {
      this.stage = 1;
      this.a.ease(0.75);
    }
    if (t > 1.5 && this.stage === 1) {
      this.stage = 2;
      this.a.ease(0.8);
      this.h.say('STAFF', near ? 'Ow. …Do not go in the vents.' : 'Ow.', 3);
    }
    const o = this.landed;
    const br = 0.012 * Math.sin(this.downT * 5);
    const down = V(0, -1, 0);
    if (this.stage === 1) {
      // On his hands and knees, head hanging
      const hips = V(o.x, 0.46, o.z).addScaledVector(f, -0.12);
      const body = f.clone().addScaledVector(UP, 0.2 + br).normalize();
      const on = (k: number): THREE.Vector3 => hips.clone().addScaledVector(f, 0.55 + 0.03 * k).addScaledVector(r, 0.2 * k).setY(0.035);
      this.a.act(
        acting({ hips, facing: f, pelvis: body, torso: body, head: f.clone().addScaledVector(UP, -0.35).normalize(), face: f.clone().multiplyScalar(0.5).addScaledVector(UP, -1).normalize(), kneel: 0 }, [0, 0], () => ({
          L: grip('L', on(-1), down, f.clone().addScaledVector(r, -0.2), r.clone().multiplyScalar(-1).addScaledVector(f, -0.6), 0.05),
          R: grip('R', on(1), down, f.clone().addScaledVector(r, 0.25), r.clone().addScaledVector(f, -0.6), 0.05)
        })),
        dt
      );
    } else {
      // Sat back on his heels, one hand on the back of his head, where he landed on it
      const hips = V(o.x, 0.385, o.z).addScaledVector(f, -0.14);
      const rub = Math.sin(this.downT * 6) * 0.018 * (Math.sin(this.downT * 0.9) > -0.2 ? 1 : 0);
      const torso = f.clone().multiplyScalar(0.14 + br).addScaledVector(UP, 1).normalize();
      const headAt = hips.clone().addScaledVector(torso, 0.66);
      const face = near ? eye.clone().sub(headAt).normalize() : f.clone().addScaledVector(UP, -0.4).normalize();
      if (face.dot(f) < 0.55) face.addScaledVector(f, 1).normalize();
      const act = acting({ hips, facing: f, torso, head: torso.clone().addScaledVector(f, 0.12).normalize(), face, kneel: 0 }, [0, 0], (J) => {
          const q = (x: number, y: number, z: number): THREE.Vector3 => V(x, y, z).applyQuaternion(J.headQ);
          const back = q(0.24, 0.02 + rub * 6, 0.97).normalize();
          return {
            R: grip('R', J.head.clone().add(q(0, 0.12, -0.005)).addScaledVector(back, 0.13), back.clone().negate(), q(-0.9, 0.4, 0.2), r.clone().addScaledVector(UP, 0.2).addScaledVector(f, 0.15), 0.3),
            L: onThigh('L', J.hip(-1), f)
          };
        });
      act.way = { R: f.clone().multiplyScalar(0.3).addScaledVector(r, 0.05) };
      this.a.act(act, dt);
    }
    e.setMood(this.stage === 2 ? 0.25 : 0.35, this.stage === 2 ? 0.75 : 0.35, 0, 0.8);
  }

  private grilleOff(m: Mouth): void {
    const { b, o } = this.loose[0];
    o.parent!.updateWorldMatrix(true, true);
    o.getWorldPosition(b.p);
    o.getWorldQuaternion(b.q);
    this.h.halls.live.attach(o);
    this.bits.let(b, m.dir.clone().multiplyScalar(3.4).add(V(-0.5, 1.2, 0.5)), V(1.5, 2.5, 6.5));
    this.phone.o.visible = true;
    this.phone.b.p.copy(m.at).addScaledVector(m.dir, 0.1);
    this.bits.let(this.phone.b, m.dir.clone().multiplyScalar(2.6).add(V(0, 0.6, -0.45)), V(3, 7, -5));
  }

  private panelsOff(m: Mouth): void {
    this.loose.slice(1, 3).forEach(({ b, o }, i) => {
      o.parent!.updateWorldMatrix(true, true);
      o.getWorldPosition(b.p);
      o.getWorldQuaternion(b.q);
      this.h.halls.live.attach(o);
      this.bits.let(b, V(-0.8 - i * 0.5, 1.4 + i * 0.5, i ? -1.5 : 1.5), V(i ? -5 : 5, 1.5, 3));
      this.h.particles.sparks(m.at, V(-0.4, 0.8, i ? -1 : 1), 6, 0);
    });
  }
}

// --------------------------------------------------------------- the machine

const EAST = -0.12;
/** How high his hips are, sat on the floor. */
const SEAT = 0.13;
/** The end of his kick: how far into its round it comes. */
const HIT = 1.0;
const ROUND = 1.6;

/**
 * He's put his money in. He's asked it nicely. Now he's kicking it, and it's
 * still plugged in to something.
 */
export class SodaMan {
  readonly a: BodyActor;
  private stage: 'kick' | 'live' | 'fly' | 'wall' | 'slide' | 'sit' = 'kick';
  private t = 0;
  private round = 0.2;
  private n = 0;
  private asked = false;
  private seen = -1;
  private spark = 0;
  private smoke = 0;
  private flick = 0;
  private readonly stand: THREE.Vector3;
  private readonly seat: THREE.Vector3;
  private readonly cup = new THREE.Group();
  private readonly his: Tumbler;
  /** 0 not yet; 1 reaching; 2 has it; 3 opening; 4 drinking and not. */
  private can = 0;
  private canT = 0;
  private readonly legs: Post[];
  private readonly feet: Post = { x: 0, z: 0, r: 0.2, top: 0.4, vx: 0, vz: 0 };
  private readonly was = V(0, 0, 0);

  constructor(private h: LifeHost, private m: SodaMachine, person: (at: THREE.Vector3, yaw: number, seed: number) => Enemy) {
    const at = PLAN.soda;
    this.stand = V(at.x + 0.02, 0, at.z + SODA_FRONT + 0.72);
    this.seat = V(EAST - 0.19, 0, 2.95);
    this.a = new BodyActor(person(this.stand.clone(), 0, 66));
    this.a.e.setConcerned();
    this.his = m.pick;
    const can = drinkCan('frenzy');
    can.position.y = -0.061;
    this.cup.add(can);
    this.cup.visible = false;
    h.halls.live.add(this.cup);
    // What a can can run up against: the walls, the bottles, and him, once he's sat there
    const T = m.tumble;
    T.boxes.push(
      new THREE.Box3(V(-4.2, 0, -2), V(-3.88, 3, 13)), new THREE.Box3(V(EAST, 0, 1.58), V(0.4, 3, 13)), new THREE.Box3(V(-4.2, 0, -2), V(18, 3, -1.58)),
      new THREE.Box3(V(EAST, 0, 1.58), V(18, 3, 2)), new THREE.Box3(V(-3.88, 0, -0.35), V(-3.2, 1.5, 0.75))
    );
    T.posts.push(this.feet);
    this.legs = [0.3, 0.62, 0.92].map((d) => ({ x: this.seat.x - d, z: this.seat.z + 0.02, r: d < 0.4 ? 0.2 : 0.13, top: 0.35, vx: 0, vz: 0 }));
    T.onKnock = (b, v) => {
      if (v > 1.1) h.audio.canClatter(b.p.distanceTo(this.was) + 2);
    };
  }

  /** Somebody's come round the corner: he's at it again as they look, and the one after that's the one. */
  ask(z: number): void {
    if (this.seen < 0) {
      this.seen = this.n;
      if (this.round > HIT - 0.35) this.round = 0.5;
    }
    // (it wants to have gone, and him with it, while there's still some corridor between them)
    this.asked ||= z - Math.max(0, -this.feet.vz) * 1.7 < 4.2 || this.n > this.seen;
  }
  get on(): boolean {
    return this.stage !== 'kick';
  }

  update(dt: number, at: THREE.Vector3, eye: THREE.Vector3, shown: (e: Enemy) => boolean): void {
    this.t += dt;
    const F = this.feet;
    const mv = dt > 0 ? 1 / dt : 0;
    F.vx = clamp((at.x - this.was.x) * mv, -6, 6);
    F.vz = clamp((at.z - this.was.z) * mv, -6, 6);
    this.was.copy(at);
    F.x = at.x;
    F.z = at.z;
    this.power(dt);
    this.m.update(dt);
    const e = this.a.e;
    if (!e.alive) {
      e.update(dt);
      // Whatever he had, he's dropped it
      if (this.can >= 2) {
        this.can = -1;
        this.cup.visible = false;
        this.m.held.delete(this.his);
        this.his.p.copy(this.cup.position);
        this.his.q.copy(this.cup.quaternion);
        this.m.tumble.let(this.his, V(-0.4, 0.5, 0), V(3, 0, 5));
        this.m.redraw();
      }
      this.his.to = null;
      // (it still goes, without him)
      if (this.stage === 'live') this.bang(eye);
      return;
    }
    const see = shown(e);
    if (this.stage === 'kick') this.kick(dt, eye, see);
    else if (this.stage === 'live') this.shock(dt, eye);
    else if (this.stage === 'fly') this.fly(dt, eye);
    else this.after(dt, eye, see);
  }

  /** What the lights in it are doing. */
  private power(dt: number): void {
    const m = this.m;
    this.flick = Math.max(0, this.flick - dt);
    if (this.stage === 'kick') m.power = 1 - 0.06 * Math.max(0, jit(this.t, 1)) - (this.flick > 0 ? 0.6 * Math.abs(jit(this.t, 3)) : 0);
    else if (this.stage === 'live') m.power = 1.5 + 1.1 * jit(this.t, 5);
    else {
      // Never the same again
      const w = Math.sin(this.t * 0.9) + Math.sin(this.t * 2.3 + 1);
      m.power = this.t < 0.7 && this.stage !== 'sit' ? 0.3 + 0.9 * Math.abs(jit(this.t, 2)) : 0.62 + (w > 1.2 ? 0.35 * jit(this.t, 1) : 0) + 0.14;
    }
    m.light.color.setHex(this.stage === 'live' ? 0xa8d4ff : 0xffd8cc);
  }

  private f(yaw: number): THREE.Vector3 {
    return V(-Math.sin(yaw), 0, -Math.cos(yaw));
  }

  private kick(dt: number, eye: THREE.Vector3, see: boolean): void {
    const was = this.round;
    const d = Math.hypot(this.stand.x - eye.x, this.stand.z - eye.z);
    this.round += dt * (this.asked ? 1.5 : 1);
    if (this.asked && was < 0.35) this.round = Math.max(this.round, 0.35);
    if (was < HIT && this.round >= HIT) {
      this.n++;
      this.m.kick(1);
      this.flick = 0.35;
      if (d < 15 && see) this.h.audio.bodyThud(d + 2);
      if (this.asked) {
        // That's done it
        this.stage = 'live';
        this.t = 0;
        this.a.e.setScared();
        this.h.audio.electricCrackle(d * 0.6);
      }
    }
    if (this.round > ROUND) this.round -= ROUND;
    if (!see) return;
    this.pose(this.round, dt, 0);
  }

  /** Stood at it, `u` into a kick (at HIT, his foot's on it); `live`: and can't let go. */
  private pose(u: number, dt: number, live: number): void {
    const S = this.stand;
    const T = this.t;
    const wind = smooth((u - 0.45) / 0.4) * (1 - smooth((u - 0.86) / 0.13));
    const out = smooth((u - 0.86) / 0.14) * (1 - smooth((u - HIT - 0.12) / 0.32));
    const breath = 0.012 * Math.sin(T * 6);
    const j = (k: number): number => live * 0.045 * jit(T, k);
    const front = PLAN.soda.z + SODA_FRONT;
    const foot = V(S.x + 0.14, ANKLE, S.z + 0.1);
    foot.lerp(V(S.x + 0.15, 0.42, S.z + 0.46), wind);
    foot.lerp(V(S.x + 0.12, 0.62, front + 0.115), out);
    const lean = -0.1 - 0.12 * wind + 0.42 * out + 0.12 * live;
    const f = this.f(0);
    const hips = V(S.x - 0.04 * out + j(1), 0.92 - 0.05 * wind - 0.03 * out + j(2) * 0.3, S.z + 0.04 * wind - 0.1 * out);
    const torso = V(-0.05 * out + j(3), 1, lean + breath).normalize();
    const chest = hips.clone().addScaledVector(torso, 0.44);
    const arm = (s: number, k: number): THREE.Vector3 => {
      const rest = V(chest.x + s * 0.3, chest.y - 0.3 + breath, chest.z - 0.28);
      const flung = V(chest.x + s * 0.5, chest.y + 0.05, chest.z + 0.12 * s);
      const stiff = V(chest.x + s * 0.54 + j(k), chest.y + 0.12 + j(k + 1), chest.z - 0.02 + j(k + 2));
      return rest.lerp(flung, Math.max(wind * 0.7, out)).lerp(stiff, live);
    };
    this.a.e.root.position.set(hips.x, 0, hips.z);
    this.a.set(
      working({
        hips, facing: f, pelvis: V(0, 1, lean * 0.6).normalize(), torso, head: V(j(5) * 2, 1, lean * 0.3 + live * 0.5 + j(6) * 2).normalize(),
        face: V(0, -0.22, -1).lerp(V(0, 0.75, -0.7), live).normalize(),
        handL: arm(-1, 7), handR: arm(1, 10), footL: V(S.x - 0.13, ANKLE, S.z + 0.08), footR: foot, elbow: 0.7, own: true
      }),
      dt,
      0,
      [1, 1 - Math.max(wind, out)]
    );
    if (!live) this.a.e.setMood(out > 0.3 || wind > 0.3 ? 0.55 : 0.18, 0.85, 0, 1);
  }

  /** Eight hundred volts of it, or whatever's in there. */
  private shock(dt: number, eye: THREE.Vector3): void {
    this.spark -= dt;
    const front = PLAN.soda.z + SODA_FRONT;
    if (this.spark <= 0) {
      this.spark = 0.09;
      const p = Math.random() < 0.5 ? V(this.stand.x + 0.12, 0.62, front + 0.05) : V(PLAN.soda.x + (Math.random() - 0.2) * 0.8, 0.6 + Math.random() * 1.2, front + 0.06);
      this.h.particles.electricSparks(p, 6);
      this.h.audio.electricCrackle(eye.distanceTo(p) * 0.7);
    }
    this.pose(HIT + 0.06, dt, smooth(this.t / 0.14));
    this.a.e.setMood(1, 1.6, 0, 0);
    if (this.t > 0.8) this.bang(eye);
  }

  private bang(eye: THREE.Vector3): void {
    this.stage = 'fly';
    this.a.ease(0.08);
    this.t = 0;
    const front = PLAN.soda.z + SODA_FRONT;
    const p = V(PLAN.soda.x, 1.1, front + 0.1);
    const d = eye.distanceTo(p);
    this.m.burst();
    this.h.particles.electricSparks(p, 26);
    this.h.particles.sparks(p, V(0.2, 0.5, 1), 26, 0);
    for (let i = 0; i < 3; i++) this.h.particles.glassShards(V(p.x + (i - 1) * 0.25, 0.8 + i * 0.35, front + 0.05), V(0.1 * (i - 1), 0.15, 1), 0);
    for (let i = 0; i < 3; i++) this.h.particles.vapour(V(p.x, 1.5, front), V(0, 0.6, 1), 0.8, 0.4, 0.35, 1.4, 0.6, 0);
    this.h.audio.glassShatter(d);
    this.h.shake(0.35);
    // One of them's his, though he doesn't know it yet
    this.his.to = V(this.seat.x - 0.34, 0, this.seat.z - 0.46);
  }

  private readonly FLY = 0.52;
  private fly(dt: number, eye: THREE.Vector3): void {
    const u = clamp(this.t / this.FLY);
    const S = this.stand;
    const to = V(EAST - 0.2, 1.02, this.seat.z);
    const hips = V(lerp(S.x, to.x, u), lerp(0.87, to.y, u) + 1.55 * u * (1 - u), lerp(S.z, to.z, u));
    // Backwards, folded in half, everything he's got trailing after him; and round to land flat on it
    const yaw = lerp(0.35, Math.PI / 2, smooth(u * 1.05));
    const f = this.f(yaw);
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const flat = smooth((u - 0.72) / 0.28);
    const wave = Math.sin(this.t * 34) * 0.08;
    const at = (a: number, y: number, s: number): THREE.Vector3 => hips.clone().addScaledVector(f, a).addScaledVector(UP, y).addScaledVector(r, s);
    this.a.e.root.position.copy(hips).setY(0);
    this.a.set(
      working({
        hips, facing: f,
        pelvis: f.clone().multiplyScalar(lerp(-0.35, 0, flat)).addScaledVector(UP, 1).normalize(),
        torso: f.clone().multiplyScalar(lerp(0.75, -0.05, flat)).addScaledVector(UP, 1).normalize(),
        head: f.clone().multiplyScalar(lerp(0.9, -0.2, flat)).addScaledVector(UP, 1).normalize(), face: f.clone().addScaledVector(UP, 0.15).normalize(),
        handL: at(lerp(0.78, 0.06, flat), lerp(0.5, 0.75, flat) + wave, lerp(-0.22, -0.72, flat)), handR: at(lerp(0.72, 0.06, flat), lerp(0.34, 0.6, flat) - wave, lerp(0.26, 0.74, flat)),
        footL: at(lerp(0.74, 0.12, flat), lerp(-0.16, -0.8, flat) - wave, -0.16), footR: at(lerp(0.66, 0.2, flat), lerp(-0.32, -0.74, flat) + wave, 0.2), elbow: 0.6, own: true
      }),
      dt
    );
    if (u < 1) return;
    this.stage = 'wall';
    this.t = 0;
    const p = V(EAST - 0.05, 1.3, this.seat.z);
    const d = eye.distanceTo(p);
    this.h.audio.bodyThud(Math.max(1, d - 2));
    this.h.shake(0.45);
    this.h.particles.concreteChips(p, V(-1, 0, 0), 0xb8b4a6);
    for (let i = 0; i < 5; i++) this.h.particles.dustPuff(V(EAST - 0.12, 0.5 + i * 0.35, p.z + (Math.random() - 0.5) * 0.9), V(-1, 0, (Math.random() - 0.5) * 2), 0.5, 0);
    for (let i = 0; i < 3; i++) this.h.particles.dustPuff(V(-0.8 - i * 0.7, CEIL - 0.05, p.z + (Math.random() - 0.5) * 1.6), V(0, -1, 0), 0.5, 0);
    this.a.e.setMood(0.9, 0.1, 0, 0.2);
  }

  /** On the wall; down it; and sat at the bottom, with everything he ever wanted rolling about round his feet. */
  private after(dt: number, eye: THREE.Vector3, see: boolean): void {
    const e = this.a.e;
    const S = this.seat;
    const f = this.f(Math.PI / 2);
    const r = V(0, 0, -1);
    this.smoke -= dt;
    if (this.stage === 'wall' || this.stage === 'slide') {
      const down = this.stage === 'slide' ? clamp((this.t * this.t) / 0.42) : 0;
      const hips = V(lerp(EAST - 0.16, S.x, down), lerp(1.02, SEAT, down), S.z);
      const at = (a: number, y: number, s: number): THREE.Vector3 => V(hips.x, 0, hips.z).addScaledVector(f, a).addScaledVector(r, s).setY(y);
      e.root.position.copy(hips).setY(0);
      this.a.set(
        working({
          hips, facing: f, pelvis: f.clone().multiplyScalar(-0.12 * down).addScaledVector(UP, 1).normalize(), torso: f.clone().multiplyScalar(0.05 * down).addScaledVector(UP, 1).normalize(),
          head: f.clone().multiplyScalar(lerp(-0.2, 0.75, down)).addScaledVector(UP, 1).addScaledVector(r, 0.25 * down).normalize(),
          handL: at(lerp(0.05, 0.28, down), lerp(1.75, 0.12, smooth(down)), lerp(-0.7, -0.44, down)), handR: at(lerp(0.05, 0.3, down), lerp(1.6, 0.1, smooth(down)), lerp(0.72, 0.42, down)),
          footL: at(lerp(0.12, 0.48, down), lerp(0.24, ANKLE, down), lerp(-0.16, -0.2, down)), footR: at(lerp(0.2, 0.74, down), lerp(0.3, 0.078, down), lerp(0.2, 0.14, down)),
          kneeL: f.clone().addScaledVector(UP, 0.8 * down).addScaledVector(r, -0.3 * down), knee: f.clone().addScaledVector(UP, 0.8 * down), elbow: 0.8, own: true
        }),
        dt,
        0,
        [down, 0]
      );
      if (this.stage === 'wall' && this.t > 0.13) {
        this.stage = 'slide';
        this.t = 0;
      } else if (this.stage === 'slide' && down >= 1) {
        this.stage = 'sit';
        this.t = 0;
        this.a.ease(0.3);
        this.h.audio.bodyThud(eye.distanceTo(S) + 6);
        this.m.tumble.posts.push(...this.legs);
        for (let i = 0; i < 2; i++) this.h.particles.dustPuff(V(S.x - 0.3, 0.05, S.z), V(-1, 0, i ? 1 : -1), 0.35, 0);
      }
      return;
    }
    const t = this.t;
    // Still warm
    if (this.smoke <= 0 && t < 7 && see) {
      this.smoke = 0.16 + t * 0.05;
      this.h.particles.vapour(V(S.x - 0.06, 0.98, S.z + (Math.random() - 0.5) * 0.12), UP, 0.22, 0.5, 0.22, 0.35, 0.35);
    }
    if (!see) {
      if (this.can >= 2) this.cup.visible = false;
      return;
    }
    this.canT += dt;
    const next = (n: number): void => {
      this.can = n;
      this.canT = 0;
    };
    const lying = this.his;
    if (this.can === 0 && t > 1.5 && !lying.off && !lying.to) next(1);
    // (it never got here: there's plenty more)
    if (this.can === 0 && t > 5.5) {
      lying.to = null;
      lying.off = false;
      lying.p.set(S.x - 0.34, 0.033, S.z - 0.46);
      lying.q.setFromAxisAngle(X, Math.PI / 2);
      lying.v.set(0, 0, 0);
      lying.w.set(0, 0, 0);
      this.m.redraw();
      next(1);
    }
    if (this.can === 1 && this.canT > 0.62) {
      next(2);
      lying.off = true;
      this.m.held.add(lying);
      this.m.redraw();
      this.cup.visible = true;
    }
    if (this.can === 2 && this.canT > 1.25) {
      next(3);
      const d = eye.distanceTo(S);
      if (d < 7) this.h.audio.canCrack();
      this.h.particles.squirt(this.cup.position.clone().addScaledVector(UP, 0.07), V(-0.3, 1, -0.1), 9, 1.3, 0, 0x8a4a2c);
    }
    if (this.can === 3 && this.canT > 0.7) {
      next(4);
    }
    // ---- Where that has him
    const wake = smooth((t - 0.9) / 0.7);
    const reach = this.can === 1 ? smooth(this.canT / 0.6) : this.can === 2 ? 1 - smooth(this.canT / 0.45) : 0;
    const up = this.can === 2 ? smooth((this.canT - 0.1) / 0.5) : this.can >= 3 ? 1 : 0;
    const pull = this.can === 2 ? smooth((this.canT - 0.65) / 0.3) : this.can === 3 ? 1 - smooth((this.canT - 0.2) / 0.4) : 0;
    // A long one to start with; after that a sip, now and then
    const c = this.canT;
    const sip = (a: number, b: number): number => smooth((c - a) / 0.45) * (1 - smooth((c - b) / 0.5));
    const cyc = (c - 5.4) % 6.5;
    const drink = this.can === 4 ? (c < 5.4 ? sip(0.1, 2.9) : smooth((cyc - 2.6) / 0.45) * (1 - smooth((cyc - 4.2) / 0.5))) : 0;
    if (this.can === 4 && c > 3.4 && !this.said) {
      this.said = true;
      this.h.say('STAFF', 'Oh, that is good. Worth it. Completely worth it.', 3.4);
    }
    const br = 0.012 * Math.sin(this.a.e.root.position.x + t * (wake < 1 ? 5 : 2.4));
    const twitch = t < 3.2 && Math.sin(t * 7.3) > 0.93 ? jit(t, 4) * 0.05 : 0;
    const hips = V(S.x, SEAT, S.z);
    const torso = f.clone().multiplyScalar(lerp(0.16, 0.0, wake) + br + 0.12 * reach).addScaledVector(UP, 1).addScaledVector(r, 0.42 * reach + twitch).normalize();
    const chest = hips.clone().addScaledVector(UP, 0.14).addScaledVector(torso, 0.17);
    const loll = 1 - wake;
    const head = torso.clone().addScaledVector(f, 0.75 * loll - 0.32 * drink + 0.18 * pull).addScaledVector(r, 0.3 * loll).normalize();
    const headAt = chest.clone().addScaledVector(torso, 0.2).addScaledVector(head, 0.115);
    // What he's looking at: the floor; the can; the can; you
    const look = f.clone().addScaledVector(UP, -0.9 * loll - 0.15);
    if (this.can <= 1 && wake > 0.5) look.copy(lying.p).sub(headAt).normalize().addScaledVector(f, 0.25);
    else if (this.can === 2 || this.can === 3) look.copy(this.cup.position).sub(headAt).normalize().addScaledVector(f, 0.3);
    else if (this.can === 4) {
      look.copy(f).addScaledVector(UP, 0.45 * drink);
      if (drink < 0.2 && eye.distanceTo(S) < 7) look.copy(eye).sub(headAt).normalize();
      if (look.dot(f) < 0.2) look.addScaledVector(f, 0.7);
    }
    e.root.position.copy(hips).setY(0);
    const foot = (a: number, y: number, s: number): THREE.Vector3 => V(hips.x, y, hips.z).addScaledVector(f, a).addScaledVector(r, s);
    // His can: off the floor, up in front of him to be opened; then stood on his leg, or at his mouth
    const lap = foot(0.33, 0.45, 0.05);
    const rest = foot(0.33, 0.345, 0.13);
    const down = V(0, -1, 0);
    const held = this.can === 4 ? smooth(c / 0.6) : 0;
    this.a.act(
      acting(
        {
          hips, facing: f, pelvis: f.clone().multiplyScalar(-0.12).addScaledVector(UP, 1).normalize(), torso, head, face: look.normalize(),
          footL: foot(0.47, ANKLE + 0.006, -0.2), footR: foot(0.74, 0.094, 0.14 + twitch * 0.5), kneeL: UP.clone().addScaledVector(r, -0.35), knee: UP
        },
        [1, 0],
        (J) => {
          const mouth = J.head.clone().add(V(0, 0.035, -0.122).applyQuaternion(J.headQ));
          // (its top at his lips, and tipped up past them)
          const tip = V(0, 0.06, 1).applyQuaternion(J.headQ).normalize();
          const axis = UP.clone().lerp(tip, drink).normalize();
          const cup = V(lying.p.x, 0.045, lying.p.z).lerp(lap.lerp(rest, held).lerp(mouth.addScaledVector(axis, -0.062), drink), up);
          this.cup.position.copy(cup);
          this.cup.quaternion.copy(this.can >= 2 ? lying.q : this.cup.quaternion).slerp(new THREE.Quaternion().setFromUnitVectors(UP, axis), this.can >= 3 ? 1 : up);
          const at = foot(0.3, 0.035, 0.42).lerp(V(lying.p.x, 0.05, lying.p.z), reach).lerp(cup, up);
          const palm = down.clone().lerp(r.clone().multiplyScalar(-0.85).addScaledVector(f, -0.45 * (1 - held)), up);
          const thumbUp = f.clone().addScaledVector(r, -0.35 * (1 - held));
          const fingers = f.clone().addScaledVector(r, 0.5).lerp(thumbUp.lerp(UP.clone().addScaledVector(f, 0.35), drink), up);
          const R = grip('R', at, palm, fingers, r.clone().addScaledVector(UP, -0.45).addScaledVector(f, -0.25 + 0.55 * drink), Math.max(0.1, 0.45 * reach, 0.72 * up));
          // (round it, not across it)
          if (up > 0) R.thumb = R.thumb.lerp(axis, up).normalize();
          return {
            R,
            L: grip('L', foot(0.26, 0.035, -0.43).lerp(cup.clone().addScaledVector(axis, 0.095), pull), down, f.clone().addScaledVector(r, -0.3).lerp(r.clone().addScaledVector(f, 0.35), pull), r.clone().multiplyScalar(-1).addScaledVector(UP, -0.35), 0.1 + 0.6 * pull)
          };
        }
      ),
      dt
    );
    if (this.can === 4) e.setMood(drink > 0.4 ? 0.1 : 0.12, drink > 0.4 ? 0.15 : 0.9, drink > 0.4 ? 0.2 : 0.9, 0);
    else e.setMood(0.3 * (1 - up), lerp(0.1, 0.9, wake), 0.5 * up, 0.4 * (1 - up));
    if (this.can >= 2) this.cup.visible = true;
  }
  private said = false;
}
