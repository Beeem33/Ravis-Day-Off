import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import type { Enemy } from '../entities/Enemy';
import type { FPSPlayer } from '../entities/FPSPlayer';
import type { AudioManager } from '../core/AudioManager';
import type { ParticleManager } from '../fx/ParticleManager';
import type { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import type { Debris } from '../fx/Debris';
import type { launcherModel } from '../entities/LauncherViewmodel';
import { LabKit } from '../environment/LabKit';
import { ceilingBay, ceilingLight, lump } from '../environment/LabProps';
import { ROOM, STAND, type Level14Data } from '../environment/Level14Builder';
import { clamp01, smooth, track } from './cutscene';

/**
 * LabRocket — the last of the scientists, his rocket launcher, and what the
 * rocket brings down on him. A cutscene, cut like one:
 *
 *   whip     Ravi's eyes: the door behind him goes in, and round to it
 *   shoulder low in front of the man: through the door, the tube heaved up on
 *            to his shoulder, feet planted, his eye down to the sight
 *   fire     from beside him: the shot, the blast out of the back of the tube,
 *            the whole of him rocked by it
 *   dive     Ravi's eyes: down and out of its way, and it goes over him
 *   wall     off the floor: it takes the far wall out
 *   dust     his face: pleased with himself, till grit starts coming down on
 *            his glasses, and he looks up
 *   above    what he sees: the ceiling cracked round and hanging by one side
 *   crush    from the floor: arms up, and it comes down on him
 *   up       Ravi's eyes: up on his feet
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Where the man with the launcher ends up stood: a stride into the room, under a bay of ceiling. */
export const GUNNER_AT = V(-4, 0, ROOM.z0 + 1.45);
/** Where his dive takes Ravi: off the rocket's line, away from the crate. */
export const LAB_DIVE = V(-2.0, 0, -1.25);

/** The bay as it lies on him, once it's down. */
const LAIN = { y: 0.42, rot: new THREE.Euler(0.13, 0.22, -0.16) };

/** What comes down on the man with the launcher. */
function fallenBay(): THREE.Group {
  const k = new LabKit();
  ceilingBay(k, 2.6, 2.2);
  return k.build();
}

/** The hole it leaves in the ceiling: dark, ragged round the edge, a snapped duct and wires hanging out of it. Its face at y = 0. */
function ceilingHole(): THREE.Group {
  const k = new LabKit();
  const w = 2.5;
  const d = 2.1;
  k.box('matte', 0x040505, w, 0.012, d, 0, 0, 0, 0, 0, 0, 0);
  let s = 5;
  const r = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (const [L, along] of [[w, true], [d, false]] as const)
    for (const e of [-1, 1])
      for (let u = -L / 2; u < L / 2; ) {
        const n = 0.12 + r() * 0.22;
        const deep = 0.12 + r() * 0.2;
        const at = e * ((along ? d : w) / 2 - deep / 2 + 0.06);
        k.box('matte', [0x6c716c, 0x5b605c, 0x787a72][Math.floor(r() * 3)], along ? n : deep, 0.06 + r() * 0.07, along ? deep : n, along ? u + n / 2 : at, -0.02, along ? at : u + n / 2, (r() - 0.5) * 0.4, (r() - 0.5) * 0.3, (r() - 0.5) * 0.4, 0.012);
        u += n;
      }
  // A length of duct torn off short, a sprinkler pipe bent down out of it, wires
  k.box('satin', 0x8d969b, 0.42, 0.3, 0.5, -0.5, -0.1, 0.3, 0.5, 0.2, 0.1, 0.01);
  k.hose('metal', 0x7c1d17, [[1.0, 0, -0.5], [0.7, -0.05, -0.45], [0.45, -0.3, -0.4], [0.4, -0.62, -0.38]], 0.022, 14, 7);
  for (let i = 0; i < 7; i++) {
    const x = (r() - 0.5) * 1.8;
    const z = (r() - 0.5) * 1.5;
    const l = 0.35 + r() * 0.9;
    k.hose('matte', [0x15171a, 0x7d2418, 0x1d3a66, 0x15171a][i % 4], [[x, 0, z], [x + 0.06, -l * 0.4, z + 0.04], [x - 0.05 + r() * 0.1, -l * 0.8, z], [x + (r() - 0.5) * 0.3, -l, z + (r() - 0.5) * 0.3]], 0.008, 12, 5);
  }
  return k.build();
}

/** The fitting that was in the bay, left swinging by its flex. */
function hangingFitting(): THREE.Group {
  const k = new LabKit();
  k.hose('matte', 0x15171a, [[0, 0, 0], [0.01, -0.35, 0.01], [-0.01, -0.7, 0], [0, -1.05, 0]], 0.009, 10, 5);
  k.in(0, -1.4, 0, 0, 0, 1.1, () => ceilingLight(k, 'half'));
  return k.build();
}

export interface LabRocketHooks {
  scene: THREE.Scene;
  player: FPSPlayer;
  level: Level14Data;
  audio: AudioManager;
  particles: ParticleManager;
  flash: MuzzleFlashPool;
  bits: Debris;
  world: CANNON.World;
  man: Enemy;
  launcher: ReturnType<typeof launcherModel>;
  /** The rocket's own mesh, flying along −Z. */
  rocket: () => THREE.Group;
  /** The far wall goes. */
  blowWall(): void;
  chunk(at: THREE.Vector3, size: number): void;
  shake(k: number): void;
  slow(k: number): void;
}

type Shot = { eye: THREE.Vector3; look: THREE.Vector3; fov: number; roll?: number };

/** When each thing happens, in the scene's own (slowed) seconds. */
const T = {
  kick: 0.6,
  shoulder: 1.15,
  aim: 2.05,
  fire: 2.75,
  side: 2.5,
  dive: 2.93,
  /** (the wall goes when the rocket gets to it, and everything after is counted from there) */
  wall: 1.0,
  dust: 1.0,
  above: 2.75,
  crush: 3.35,
  up: 5.15,
  end: 5.8
};
const ROCKET_SPEED = 16;

export class LabRocket {
  private t = 0;
  private was = 0;
  /** Seconds since the wall went, or −1. */
  private b = -1;
  private bWas = -1;
  private rocket: THREE.Group | null = null;
  private from = V(0, 0, 0);
  private vel = V(0, 0, 0);
  private bay: THREE.Group | null = null;
  private bayV = 0;
  private landed = -1;
  private hole: THREE.Group;
  private fitting: THREE.Group;
  private lamps: { l: THREE.PointLight; p: THREE.Vector3; c: THREE.Color; i: number; d: number; k: number }[] = [];
  /** What the camera's doing instead of being Ravi's eyes. */
  shot: Shot | null = null;
  /** His dive: how far over to the side he is, how far down, rolled by how much. */
  dive = 0;
  drop = 0;
  roll = 0;
  /** Where Ravi's looking, and how fast he's getting round to it. */
  readonly look = V(0, 1.5, 4);
  rate = 4;
  private fwd = V(0, 0, 1);
  private right = V(1, 0, 0);
  private crushed = false;

  constructor(private h: LabRocketHooks) {
    const at = V(GUNNER_AT.x, ROOM.h, GUNNER_AT.z + 0.05);
    this.hole = ceilingHole();
    this.hole.position.copy(at).y -= 0.006;
    this.hole.visible = false;
    this.fitting = hangingFitting();
    this.fitting.position.copy(at).add(V(0.75, 0, -0.35));
    this.fitting.visible = false;
    h.scene.add(this.hole, this.fitting);
    // Built with the level, put away till it's wanted: nothing to make on the night
    this.bay = fallenBay();
    this.bay.position.copy(at).y += 0.1;
    this.bay.visible = false;
    h.scene.add(this.bay);
    this.fwd.copy(STAND).sub(GUNNER_AT).setY(0).normalize();
    this.right.set(-this.fwd.z, 0, this.fwd.x);
  }

  /** As it's all left, for coming in at the run. */
  aftermath(): void {
    this.hole.visible = this.fitting.visible = true;
    const b = this.bay!;
    b.visible = true;
    b.position.set(GUNNER_AT.x, LAIN.y, GUNNER_AT.z + 0.05);
    b.rotation.copy(LAIN.rot);
    this.landed = 9;
    this.crushed = true;
  }

  private passed(at: number): boolean {
    return this.was < at && this.t >= at;
  }

  private passedB(at: number): boolean {
    return this.b >= 0 && this.bWas < at && this.b >= at;
  }

  // ------------------------------------------------------------ the lights

  /**
   * The hallway's lamps, which nobody can see from here: a warm key off to one
   * side of whoever the camera's on, a cold one behind him. Given back before
   * the wall opens on the hallway, and at the end.
   */
  private light(at: THREE.Vector3, from: THREE.Vector3, key: number, rim: number, side = 1): void {
    if (!this.lamps.length) {
      for (const l of this.h.level.lights.hall.slice(0, 2)) this.lamps.push({ l, p: l.position.clone(), c: l.color.clone(), i: l.intensity, d: l.distance, k: l.decay });
    }
    if (this.lamps.length < 2) return;
    const d = at.clone().sub(from).setY(0).normalize();
    const s = V(-d.z, 0, d.x).multiplyScalar(side);
    const [a, b] = this.lamps;
    a.l.color.set(0xffdcb8);
    a.l.position.copy(at).addScaledVector(d, -1.5).addScaledVector(s, 1.3).add(V(0, 0.7, 0));
    a.l.intensity = key;
    b.l.color.set(0x9fd0ff);
    b.l.position.copy(at).addScaledVector(d, 1.1).addScaledVector(s, -0.9).add(V(0, 0.75, 0));
    b.l.intensity = rim;
    for (const o of this.lamps) {
      o.l.distance = 7;
      o.l.decay = 1.5;
    }
  }

  private lightsBack(): void {
    for (const o of this.lamps) {
      o.l.position.copy(o.p);
      o.l.color.copy(o.c);
      o.l.intensity = o.i;
      o.l.distance = o.d;
      o.l.decay = o.k;
    }
    this.lamps.length = 0;
  }

  // ------------------------------------------------------------ the man

  private body(w: THREE.Vector3): THREE.Vector3 {
    return this.h.man.root.worldToLocal(w.clone());
  }

  /** The tube on him (his own frame): carried low, up on the shoulder, kicked back by the shot, let down off it after. Then his hands go where its grips are. */
  private hold(up: number, kick: number, down: number, dt: number): void {
    const { man: e, launcher: lm } = this.h;
    const g = lm.group;
    e.root.updateMatrixWorld(true);
    const sh = e.shoulderR(V(0, 0, 0));
    const low = V(sh.x - 0.06, sh.y - 0.42, sh.z - 0.16);
    const on = V(sh.x - 0.02, sh.y + 0.115, sh.z - 0.02);
    const p = low.clone().lerp(on, up);
    // (up in an arc, out in front of him, not straight through his chest)
    p.z -= 0.16 * Math.sin(Math.PI * up);
    p.y += 0.05 * Math.sin(Math.PI * up);
    // Onto the line to Ravi's head
    const aimed = new THREE.Quaternion().setFromUnitVectors(V(0, 0, -1), this.body(V(STAND.x, 1.55, STAND.z)).sub(on).normalize());
    const carried = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.55, 0.75, 0.1));
    const q = carried.clone().slerp(aimed, up);
    const lowered = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.5, 0.3, 0.12));
    p.lerp(V(sh.x - 0.03, sh.y - 0.3, sh.z - 0.2), down);
    q.slerp(lowered, down);
    p.z += 0.15 * kick;
    p.y += 0.03 * kick;
    q.multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), 0.24 * kick));
    g.position.copy(p);
    g.quaternion.copy(q);
    g.updateMatrixWorld(true);
    void dt;
    const at = (o: THREE.Object3D, back: THREE.Vector3): THREE.Vector3 => this.body(o.getWorldPosition(V(0, 0, 0))).add(back);
    const ahead = V(0, 0, -1).applyQuaternion(q);
    const top = V(0, 1, 0).applyQuaternion(q);
    const out = V(1, 0, 0).applyQuaternion(q);
    // The lean: into it as he sights, thrown back by it, slack after
    const brace = up * (1 - down);
    e.pose = {
      handR: at(lm.grips.r, ahead.clone().multiplyScalar(-0.05).addScaledVector(out, 0.03)),
      palmR: out.clone().negate(),
      thumbR: ahead.clone().addScaledVector(top, 0.6),
      handL: at(lm.grips.l, ahead.clone().multiplyScalar(-0.05).addScaledVector(out, -0.03)),
      palmL: out.clone(),
      thumbL: ahead.clone().addScaledVector(top, 0.6),
      elbowR: V(0.7, -0.6, 0.35),
      elbowL: V(0.25, -1, -0.1),
      curl: 1.3,
      lean: -0.13 * brace + 0.3 * kick - 0.02,
      twist: -0.16 * brace - 0.12 * kick,
      stance: 0.75 * brace + 0.3 * down,
      crouch: 0.22 * brace + 0.1 * kick,
      // Cheek down against the tube
      head: new THREE.Euler(-0.06 * brace + 0.16 * kick, -0.05 * brace, -0.2 * brace)
    };
  }

  // ------------------------------------------------------------ the picture

  update(dt: number): boolean {
    const { h } = this;
    this.was = this.t;
    this.t += dt;
    if (this.b >= 0) {
      this.bWas = this.b;
      this.b += dt;
    }
    const t = this.t;
    if (t < T.kick) return false;
    if (this.passed(T.kick)) this.kickIn();
    h.level.rocketDoor.leaf.rotation.y = 1.95 * smooth((t - T.kick) / 0.12) - 0.12 * Math.exp(-(t - T.kick) * 5) * Math.sin((t - T.kick) * 22);
    if (this.b < 0) this.before(t, dt);
    else this.after(this.b, dt);
    this.fall(dt);
    if (this.fitting.visible) {
      const s = Math.max(0, this.b - T.crush);
      this.fitting.rotation.set(0.5 * Math.exp(-s * 0.35) * Math.sin(s * 3.1), 0.4 * Math.sin(s * 0.8), 0.32 * Math.exp(-s * 0.35) * Math.sin(s * 2.7 + 1));
    }
    if (this.b >= T.end) {
      this.lightsBack();
      return true;
    }
    return false;
  }

  private kickIn(): void {
    const { h } = this;
    const e = h.man;
    h.audio.doorBreach();
    h.audio.kickImpact();
    h.shake(0.6);
    h.level.rocketDoor.collider.disabled = true;
    e.root.visible = true;
    e.position.set(GUNNER_AT.x, 0, ROOM.z0 - 0.35);
    e.setFurious();
    e.yaw = Math.atan2(-this.fwd.x, -this.fwd.z);
    e.root.rotation.y = e.yaw;
    h.particles.dust(V(GUNNER_AT.x, 0.4, ROOM.z0 + 0.3), 1.1, 0.7);
  }

  /** Up to the wall going. */
  private before(t: number, dt: number): void {
    const { h } = this;
    const e = h.man;
    // In through it: two strides, then planted
    const walk = clamp01((t - T.kick - 0.12) / 0.95);
    e.position.lerpVectors(V(GUNNER_AT.x, 0, ROOM.z0 - 0.35), GUNNER_AT, walk * (2 - walk));
    e.setWalk(walk < 1 ? 0.75 * (1 - walk * 0.6) : 0);
    const up = track([[T.shoulder + 0.1, 0], [T.aim - 0.12, 1.05], [T.aim, 0.98], [T.aim + 0.1, 1]], t);
    const since = t - T.fire;
    const kick = since < 0 ? 0 : (1 - Math.exp(-since * 60)) * Math.exp(-since * 4.2);
    this.hold(up, kick, 0, dt);
    const head = e.headWorld(V(0, 0, 0));

    // ---- Where the camera is
    if (t < T.shoulder) {
      // Ravi: round to the noise
      this.shot = null;
      this.look.copy(head).y -= 0.1;
      this.rate = t < T.kick + 0.15 ? 2 : 10;
    } else if (t < T.side) {
      const k = (t - T.shoulder) / (T.side - T.shoulder);
      // (in close on the mouth of the tube as it comes round to point down the lens)
      const eye = GUNNER_AT.clone().addScaledVector(this.fwd, 2.7 - 0.6 * k).addScaledVector(this.right, -0.55 + 0.4 * k).setY(0.95 + 0.3 * k);
      this.shot = { eye, look: GUNNER_AT.clone().addScaledVector(this.fwd, 0.1).addScaledVector(this.right, 0.08).setY(1.3 + 0.1 * k), fov: 44 - 6 * k, roll: 0.04 };
      this.light(head, eye, 4.2, 7, -1);
    } else if (t < T.dive) {
      const k = (t - T.side) / (T.dive - T.side);
      const eye = GUNNER_AT.clone().addScaledVector(this.fwd, 1.15).addScaledVector(this.right, 2.35).setY(1.42);
      this.shot = { eye, look: GUNNER_AT.clone().addScaledVector(this.fwd, 0.22).setY(1.42), fov: 47 - 2 * k, roll: -0.03 };
      this.light(head, eye, 4.5, 6, 1);
    } else {
      this.shot = null;
      this.lightsBack();
    }

    // ---- The shot
    if (this.passed(T.aim)) h.audio.launcherReload();
    if (this.passed(T.fire)) this.fire();
    // Slowed as it leaves, and while it's on its way over him
    h.slow(t > T.fire - 0.02 && t < T.dive + 0.42 ? 0.36 : 1);
    if (this.rocket) {
      const pos = this.from.clone().addScaledVector(this.vel, since);
      this.rocket.position.copy(pos);
      const dir = this.vel.clone().normalize();
      this.rocket.quaternion.setFromUnitVectors(V(0, 0, -1), dir).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), since * 14));
      h.particles.rocketTrail(pos, dir.clone().negate(), 0.5);
      if (t >= T.dive) this.look.lerp(pos, 0.03);
      if (pos.z >= ROOM.z1 - 0.3) {
        this.rocket.removeFromParent();
        this.rocket = null;
        h.slow(1);
        h.blowWall();
        this.b = 0;
        this.bWas = -1;
      }
    }
    this.diving(t);
  }

  private fire(): void {
    const { h } = this;
    const lm = h.launcher;
    const mouth = lm.muzzle.getWorldPosition(V(0, 0, 0));
    this.from.copy(mouth);
    // On the line through where Ravi's head is, to the wall behind him
    this.vel.copy(V(STAND.x, 1.55, STAND.z)).sub(mouth).normalize().multiplyScalar(ROCKET_SPEED);
    this.rocket = h.rocket();
    h.scene.add(this.rocket);
    lm.warhead.visible = false;
    h.audio.rocketLaunch(5);
    h.shake(1.1);
    const dir = this.vel.clone().normalize();
    h.flash.flash(mouth.clone().addScaledVector(dir, 0.3), 14);
    for (let i = 0; i < 4; i++) h.particles.muzzleFlash(mouth, dir);
    // Out of the back of the tube as much as the front: a tongue of fire and a wall of smoke through the doorway behind him
    const back = lm.group.localToWorld(V(0, 0, 0.5));
    const rear = dir.clone().negate();
    for (let i = 0; i < 5; i++) h.particles.fireRoll(back.clone().addScaledVector(rear, i * 0.16), rear, 0.55);
    for (let i = 0; i < 14; i++) h.particles.vapour(back.clone().addScaledVector(rear, Math.random() * 0.4), rear.clone().add(V((Math.random() - 0.5) * 0.7, (Math.random() - 0.4) * 0.5, (Math.random() - 0.5) * 0.7)).normalize(), 0.7 + Math.random() * 0.6, 0.72, 0.5, 6, 0.5, 0);
    for (let i = 0; i < 6; i++) h.particles.vapour(mouth, dir.clone().add(V((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.8)).normalize(), 0.5, 0.8, 0.42, 3, 0.4, 0);
    h.particles.sparks(back, rear, 26, 0);
    h.particles.dust(V(GUNNER_AT.x, 0.1, GUNNER_AT.z), 1.3, 0.9);
  }

  /** Away to his left, down on the floor, rolled over. */
  private diving(t: number): void {
    const k = t - T.dive - 0.02;
    if (k < 0) return;
    this.dive = smooth(k / 0.32);
    this.drop = smooth(k / 0.38);
    this.roll = 0.55 * Math.sin(Math.PI * clamp01(k / 0.75));
    if (k > 0.3 && this.was - T.dive - 0.02 <= 0.3) {
      this.h.audio.bodyThud(1);
      this.h.shake(0.4);
    }
  }

  /** From the wall going on. */
  private after(b: number, dt: number): void {
    const { h } = this;
    const e = h.man;
    this.dive = 1;
    this.drop = 1;
    this.roll = 0;
    const plug = h.level.plug.at;
    if (b < T.dust) {
      // Off the floor beside him: the wall coming in
      const eye = V(LAB_DIVE.x + 0.7 - 0.25 * b, 0.42 + 0.05 * b, LAB_DIVE.z + 0.2);
      this.shot = { eye, look: plug.clone().add(V(-0.9, 0.1, 0)), fov: 58, roll: 0.07 };
      if (e.alive) this.hold(1, Math.exp(-(b + 0.6) * 4), smooth((b - 0.3) / 0.5), dt);
      return;
    }
    if (b < T.above) {
      this.gloat(b - T.dust, dt);
      return;
    }
    if (b < T.crush) {
      // What he sees
      if (this.passedB(T.above)) this.crackRound();
      const k = (b - T.above) / (T.crush - T.above);
      const eye = GUNNER_AT.clone().addScaledVector(this.fwd, 0.35).setY(1.55 - 0.25 * k);
      this.shot = { eye, look: V(GUNNER_AT.x + 0.05, ROOM.h, GUNNER_AT.z + 0.02), fov: 68 + 6 * k, roll: 0.22 - 0.3 * k };
      this.light(V(GUNNER_AT.x, ROOM.h - 1.4, GUNNER_AT.z), eye.clone().add(V(0.4, 0, 0.6)), 5, 3);
      if (e.alive) this.cringe(clamp01(k * 1.5), dt);
      return;
    }
    if (b < T.up) {
      const s = b - T.crush;
      // Low, off to one side and in front of him, backing off as the dust comes
      const eye = GUNNER_AT.clone().addScaledVector(this.fwd, 2.95 + 0.5 * smooth(s / 1.6)).addScaledVector(this.right, 0.95).setY(0.4 + 0.12 * smooth(s / 1.6));
      this.shot = { eye, look: GUNNER_AT.clone().setY(track([[0, 1.45], [0.16, 1.4], [0.42, 0.75], [1.5, 0.62]], s)), fov: 50, roll: -0.045 };
      this.light(GUNNER_AT.clone().setY(1.2), eye, 5.5, 7, -1);
      h.slow(s < 0.34 ? 0.5 : 1);
      if (e.alive) this.cringe(1, dt);
      return;
    }
    // Back in Ravi's head, and up
    h.slow(1);
    this.shot = null;
    this.lightsBack();
    this.look.copy(GUNNER_AT).y = 0.7;
    this.rate = 12;
    this.drop = 1 - smooth((b - T.up) / (T.end - T.up));
    void dt;
  }

  /** His face: the tube smoking and coming down off his shoulder, a grin; then the grit, and up go his eyes. */
  private gloat(s: number, dt: number): void {
    const { h } = this;
    const e = h.man;
    if (!e.alive) return;
    this.hold(1, 0, 1, dt);
    const upLook = smooth((s - 0.95) / 0.35);
    const flinch = Math.max(0, Math.exp(-Math.max(0, s - 0.62) * 7) * (s > 0.62 ? 1 : 0));
    const laugh = s < 0.7 ? 0.02 * Math.sin(s * 26) * smooth(s / 0.2) : 0;
    const p = e.pose!;
    p.head = new THREE.Euler(0.1 + laugh - 0.28 * flinch + 0.62 * upLook, 0.12 * Math.sin(s * 2) * (1 - upLook), 0.08 * flinch);
    p.lean = 0.04 + laugh * 0.8 - 0.1 * flinch + 0.08 * upLook;
    p.twist = 0;
    if (s < 0.62) e.setMood(0.22 + 0.2 * Math.abs(Math.sin(s * 13)), 0.85, 1, 0);
    else if (s < 1.2) e.setMood(0.05, 1.05, 0, 0.3);
    const head = e.headWorld(V(0, 0, 0));
    const eye = GUNNER_AT.clone().addScaledVector(this.fwd, 1.5 - 0.12 * s).addScaledVector(this.right, -0.42).setY(1.52 - 0.1 * upLook);
    this.shot = { eye, look: head.clone().add(V(0, -0.1 + 0.05 * upLook, 0)), fov: 36, roll: 0.02 };
    this.light(head, eye, 3.6, 6, -1);
    const over = (r: number): THREE.Vector3 => head.clone().add(V((Math.random() - 0.5) * r, 0.75, (Math.random() - 0.5) * r));
    // A trickle of it, then a lump off his shoulder, then more and more
    if (s > 0.45 && Math.random() < dt * (18 + 40 * smooth((s - 0.6) / 0.8))) h.particles.concreteChips(over(0.5), V(0, -1, 0));
    if (this.passedB(T.dust + 0.45)) h.particles.dust(head.clone().add(V(0, 0.9, 0)), 0.35, 0.5);
    if (this.passedB(T.dust + 0.6)) {
      const m = lump(0.09);
      m.position.copy(head).addScaledVector(this.right, 0.2).add(V(0, 0.6, 0));
      h.scene.add(m);
      h.bits.add({ obj: m, vel: V(0.2, -2.5, 0.2), spin: V(6, 3, 5), size: 0.09, dull: true });
      h.audio.stomp(4);
      h.shake(0.25);
    }
    if (this.passedB(T.dust + 1.0)) {
      h.audio.wallCollapse();
      h.shake(0.7);
      for (let i = 0; i < 5; i++) h.chunk(V(GUNNER_AT.x + (Math.random() - 0.5) * 2, ROOM.h - 0.2, GUNNER_AT.z + (Math.random() - 0.5) * 1.4), 0.06 + Math.random() * 0.1);
    }
    if (s > 1.2) e.setScared();
  }

  /** The tube let go of and both arms over his head, going down under them. */
  private cringe(k: number, dt: number): void {
    const e = this.h.man;
    const lm = this.h.launcher;
    if (lm.group.parent === e.root) {
      // Out of his hands
      const p = lm.group.getWorldPosition(V(0, 0, 0));
      const q = lm.group.getWorldQuaternion(new THREE.Quaternion());
      this.h.scene.add(lm.group);
      lm.group.position.copy(p);
      lm.group.quaternion.copy(q);
      this.h.bits.add({ obj: lm.group, vel: this.fwd.clone().multiplyScalar(0.7).addScaledVector(this.right, 0.5).setY(-0.4), spin: V(1.4, 2.2, 1.8), size: 0.12, keep: true, onLand: () => this.h.audio.stomp(5) });
    }
    // The bay coming down on his hands: they give, and he folds under it
    const under = this.bay && this.bayV > 0 ? clamp01((2.15 - (this.bay.position.y - 0.12)) / 0.85) : 0;
    const w = Math.sin(this.b * 33) * 0.012;
    e.setWalk(0);
    e.setMood(0.8, 1.45, 0, 0.4);
    e.pose = {
      handR: V(0.17 + w, 2.02 - 0.75 * under, -0.16),
      handL: V(-0.17 + w, 2.0 - 0.72 * under, -0.13),
      palmR: V(0, 1, -0.2),
      thumbR: V(-1, 0, 0),
      palmL: V(0, 1, -0.2),
      thumbL: V(1, 0, 0),
      elbow: V(1, -0.2, -0.3),
      curl: 0.15,
      crouch: 0.25 * k + 0.75 * under,
      lean: 0.05 * k - 0.55 * under,
      stance: 0.4 * k,
      head: new THREE.Euler(0.5 * k - 0.9 * under, 0.1, 0.12 * k)
    };
    void dt;
  }

  /** All round the bay at once: grit and dust out of the crack, sparks off the fitting; and it drops a hand's width on one side. */
  private crackRound(): void {
    const { h } = this;
    this.hole.visible = true;
    this.bay!.visible = true;
    const y = ROOM.h - 0.08;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const p = V(GUNNER_AT.x + Math.max(-1, Math.min(1, Math.cos(a) * 1.4)) * 1.28, y, GUNNER_AT.z + Math.max(-1, Math.min(1, Math.sin(a) * 1.4)) * 1.08);
      h.particles.concreteChips(p, V(0, -1, 0));
      if (i % 2 === 0) h.particles.dustPuff(p, V(0, -1, 0), 0.5, 0);
    }
    h.particles.electricSparks(V(GUNNER_AT.x + 0.3, y, GUNNER_AT.z - 0.4), 26);
    h.audio.electricCrackle(4);
    h.audio.wallCollapse();
    h.shake(0.8);
  }

  /** The bay: hanging by one side, then not. */
  private fall(dt: number): void {
    const { h } = this;
    const b = this.bay!;
    if (this.crushed && this.landed >= 0) {
      this.landed += dt;
      // Settling on what's under it
      const s = Math.exp(-this.landed * 7) * Math.sin(this.landed * 30);
      if (this.landed < 1.2) b.rotation.set(LAIN.rot.x + 0.03 * s, LAIN.rot.y, LAIN.rot.z - 0.04 * s);
      return;
    }
    if (this.b < T.above) return;
    const sag = clamp01((this.b - T.above) / 0.28);
    const go = this.b - (T.above + 0.4);
    if (go < 0) {
      b.rotation.set(0.02 * sag, 0, -0.17 * sag * sag);
      b.position.y = ROOM.h + 0.1 - 0.2 * sag * sag;
      return;
    }
    if (this.passedB(T.above + 0.4)) h.audio.wallCollapse();
    // Cut away from it at the camera, and picked up again on its way past his hands
    if (this.passedB(T.crush)) {
      b.position.y = 3.05;
      this.bayV = 4.6;
      this.fitting.visible = true;
    }
    this.bayV = Math.min(9.5, this.bayV + 15 * dt);
    b.position.y -= this.bayV * dt;
    const k = clamp01(1 - (b.position.y - LAIN.y) / (ROOM.h - LAIN.y));
    b.rotation.set(LAIN.rot.x * k, LAIN.rot.y * k, -0.17 * (1 - k) + LAIN.rot.z * k);
    if (h.man.alive && b.position.y < 1.32) this.flatten();
    if (!h.man.alive) h.man.pressUnder(b.position.y - 0.2, this.bayV);
    if (b.position.y <= LAIN.y) {
      b.position.y = LAIN.y;
      b.rotation.copy(LAIN.rot);
      this.crushed = true;
      this.landed = 0;
      // (flat, and his arms still out in front of him past the edge of it)
      h.man.layUnder(GUNNER_AT.clone().addScaledVector(this.fwd, 0.42).setY(0.13), this.fwd);
      this.land();
    }
  }

  private flatten(): void {
    const { h } = this;
    const e = h.man;
    e.ragdollFromPose = e.ragdollKeepBends = true;
    e.pose = null;
    e.speaking = false;
    e.die(e.headWorld(V(0, 0, 0)), V(this.fwd.x * 0.35, -1, this.fwd.z * 0.35).normalize(), h.world, 'head', 1.6, { wound: false });
    h.audio.fleshHit();
    h.particles.bloodSpray(GUNNER_AT.clone().setY(1.0), this.fwd.clone().setY(0.3).normalize(), true, 0);
  }

  private land(): void {
    const { h } = this;
    const at = GUNNER_AT.clone();
    h.shake(1.7);
    h.audio.stomp(2);
    h.audio.wallCollapse();
    // Out from under it all round, low, along the floor; and up off it
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const d = V(Math.cos(a), 0.12 + Math.random() * 0.2, Math.sin(a));
      h.particles.dustPuff(at.clone().addScaledVector(d, 1.1).setY(0.14), d, 0.5 + Math.random() * 0.35, 0);
    }
    h.particles.electricSparks(V(at.x + 0.75, ROOM.h - 1.3, at.z - 0.35), 30);
    // Broken up off its edges, thrown out across the floor
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 0.06 + Math.random() * 0.17;
      const m = lump(s);
      m.position.copy(at).add(V(Math.cos(a) * 1.2, 0.4 + Math.random() * 0.4, Math.sin(a) * 1.0));
      h.scene.add(m);
      h.bits.add({ obj: m, vel: V(Math.cos(a) * (1.5 + Math.random() * 3.5), 1.2 + Math.random() * 2.6, Math.sin(a) * (1.5 + Math.random() * 3.5)), spin: V(Math.random() * 9, Math.random() * 9, Math.random() * 9), size: s, dull: true });
    }
    // And what was up there with it, coming down after
    for (let i = 0; i < 9; i++) h.chunk(V(at.x + (Math.random() - 0.5) * 2.2, ROOM.h - 0.3 - Math.random(), at.z + (Math.random() - 0.5) * 1.8), 0.07 + Math.random() * 0.14);
  }

  /** The camera, put where this shot has it (after the player's had his turn at it). */
  aim(cam: THREE.PerspectiveCamera): void {
    const s = this.shot;
    const fov = s ? s.fov : 74;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    if (!s) {
      if (this.dive > 0) {
        cam.position.addScaledVector(LAB_DIVE.clone().sub(STAND), this.dive);
        cam.position.y -= 1.15 * this.drop;
        cam.rotateZ(this.roll);
      }
      return;
    }
    cam.position.copy(s.eye);
    cam.lookAt(s.look);
    if (s.roll) cam.rotateZ(s.roll);
  }
}
