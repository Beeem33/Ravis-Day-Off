import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import type { AlienBlaster } from '../entities/AlienBlaster';
import type { Droplets } from '../entities/AlienCreatures';
import type { Enemy } from '../entities/Enemy';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { brushes, dangle, HOLD_OUT, manRig, preyUnder, seatMan, SLAM_HURT, SLAM_KILL, ThrownMan, CHEST, type GrabContact, type GrabRig, type GrabWorld } from '../entities/GrabRig';
import type { GrabTongue } from '../entities/GrabTongue';
import type { ParticleManager } from '../fx/ParticleManager';

/**
 * The grabber on his left arm, used on men: Levels 17 and 18 and the testing
 * range all play it through here.
 *
 * The tongue goes out along his aim (and after whoever that was meant for);
 * if it takes a man, he has him on the end of it while he holds the button,
 * swung about with his look. Into a wall hard, and he bursts against it; into
 * his mates, and they go flying; let go, and he's thrown the way the swing
 * was taking him. A throw or a soft knock he lives through, and gets up from.
 */

/** As far as the tongue goes. */
const REACH = 26;

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

export interface ManGrabHost {
  player: FPSPlayer;
  audio: AudioManager;
  arm: AlienBlaster;
  tongue: GrabTongue;
  drops: Droplets;
  particles: ParticleManager;
  shootables(): THREE.Object3D[];
  /** Everybody it could take, or a man on it could be swung into (the dead, and anybody the level says no to, left out). */
  people(): Enemy[];
  /** The first wall, floor or fitting along a line: not people, nor anything that breaks and lets him by. */
  wallAlong(from: THREE.Vector3, d: THREE.Vector3, len: number): THREE.Intersection | null;
  boxes(): readonly { box: THREE.Box3; disabled?: boolean }[];
  /** The tongue on its way out has met this: true if it goes on through. */
  through?(hit: THREE.Intersection, dir: THREE.Vector3): boolean;
  /** Taken hold of: whatever he was at is over. */
  taken(e: Enemy, far: number): void;
  /** Let go of, alive. */
  thrown?(e: Enemy): void;
  /** Hurt by a wall, but not killed. */
  hurt(e: Enemy): void;
  kill(e: Enemy, at: THREE.Vector3, dir: THREE.Vector3, impulse: number): void;
  /** Blood on a wall where he hit it. */
  splat(at: THREE.Vector3, n: THREE.Vector3, d: THREE.Vector3, big: boolean, obj?: THREE.Object3D): void;
  spatter(at: THREE.Vector3, d: THREE.Vector3, big: boolean): void;
  shake(k: number): void;
  /** His own body's turn, if the level isn't already giving it one. */
  anim?(e: Enemy, dt: number): void;
  /** Come down from a throw: true if that's the end of him. */
  landed?(e: Enemy, at: THREE.Vector3, fell: number, speed: number): boolean;
  /** On his feet again after it. */
  up(e: Enemy): void;
  /** Thrown somewhere there's no coming back from: true, and he's dealt with. */
  lost?(e: Enemy, at: THREE.Vector3): boolean;
  /** Where the floor under him's gone to, if it moves. */
  ride?(at: THREE.Vector3, floor: number): number | null;
}

export class ManGrabber {
  held: Enemy | null = null;
  private rig: GrabRig = manRig();
  private flying: ThrownMan[] = [];
  private world: GrabWorld;
  private prey: Enemy | null = null;
  private wasDown = false;
  private t = 0;
  private slamAt = -9;
  private whooshAt = -9;
  private ray = new THREE.Raycaster();
  private eye = V();
  private look = V();
  private a = V();
  private carry = V();
  private barrel = V();

  constructor(private h: ManGrabHost) {
    this.world = {
      ray: (from, d, len) => {
        const w = h.wallAlong(from, d, len);
        if (!w) return null;
        const n = (w.face?.normal ?? V(0, 1, 0)).clone().transformDirection(w.object.matrixWorld);
        if (n.dot(d) > 0) n.negate();
        return { point: w.point, normal: n, object: w.object };
      },
      boxes: () => h.boxes()
    };
    h.tongue.barrel = this.barrel;
  }

  /** On the end of it, or thrown off it and not yet up again. */
  owns(e: Enemy): boolean {
    return e === this.held || this.flying.some((f) => f.e === e);
  }

  /** In the air (nothing on the floor can get at him). */
  aloft(e: Enemy): boolean {
    return e === this.held || this.flying.some((f) => f.e === e && f.phase === 'fly');
  }

  /** Something else has him now: whatever this was doing with him stops. */
  release(e: Enemy): void {
    if (this.held === e) {
      this.held = null;
      this.h.tongue.state = 'back';
      this.slack();
    }
    this.flying = this.flying.filter((f) => f.e !== e);
  }

  reset(): void {
    this.held = null;
    this.flying = [];
    this.prey = null;
    this.h.tongue.state = 'idle';
    this.h.tongue.len = 0;
    this.slack();
  }

  /** Who the tongue would go for from here, if anybody. */
  aimedAt(): Enemy | null {
    const cam = this.h.player.camera;
    cam.getWorldPosition(this.eye);
    cam.getWorldDirection(this.look);
    this.ray.set(this.eye, this.look);
    this.ray.far = REACH;
    const hit = this.ray.intersectObjects(this.h.shootables(), false)[0];
    const people = this.h.people();
    const e = hit?.object.userData.enemy as Enemy | undefined;
    if (e && people.includes(e)) return e;
    const near = preyUnder(this.eye, this.look, hit ? Math.min(REACH, hit.distance + 1.2) : REACH, people);
    if (!near) return null;
    // (in plain sight, or not at all)
    const c = V(near.position.x, near.position.y + 1.1, near.position.z).sub(this.eye);
    const far = c.length();
    return this.h.wallAlong(this.eye, c.divideScalar(far), far - 0.3) ? null : near;
  }

  /** One frame. `down`: the trigger's held and he's free to use it. */
  update(dt: number, down: boolean): void {
    this.t += dt;
    const { player: p, tongue: T, arm, audio } = this.h;
    const cam = p.camera;
    if (down && !this.wasDown && T.state === 'idle' && arm.stow < 0.1) {
      this.prey = this.aimedAt();
      const at = V();
      if (this.prey) at.copy(this.prey.position).y += 1.1;
      else {
        this.ray.set(this.eye, this.look);
        this.ray.far = REACH;
        const hit = this.ray.intersectObjects(this.h.shootables(), false)[0];
        if (hit) at.copy(hit.point);
        else at.copy(this.eye).addScaledVector(this.look, REACH);
      }
      arm.muzzleWorld(T.from);
      T.shoot(at);
      arm.recoil = 1;
      audio.kickWhoosh();
      audio.squelchPop();
    }
    this.wasDown = down;
    if (T.state === 'out') this.reach(dt, down);
    if (T.state === 'hold' && this.held) this.swing(dt, down);
    if (T.state !== 'hold' && this.held) this.drop();
    // The arm last, once it's known what's pulling on it; then the tongue, from where its mouth has got to
    arm.aim = T.state === 'hold' || T.state === 'out' ? T.tip : null;
    if (T.state !== 'hold') {
      arm.tremor = 0;
      arm.drag = T.state === 'out' ? 0.5 : 0;
    }
    arm.update(dt, p);
    cam.updateMatrixWorld(true);
    arm.muzzleWorld(T.from);
    arm.barrelWorld(this.barrel);
    T.update(dt);
  }

  /** On its way out: along its line, bending after whoever it was meant for; whoever it brushes, it has. */
  private reach(dt: number, down: boolean): void {
    const { tongue: T, arm, drops } = this.h;
    const people = this.h.people();
    arm.muzzleWorld(T.from);
    if (this.prey && people.includes(this.prey)) {
      const to = V(this.prey.position.x, this.prey.position.y + 1.1, this.prey.position.z).sub(T.from);
      if (to.length() > T.len) T.dir.lerp(to.normalize(), 1 - Math.exp(-dt * 30)).normalize();
    }
    const step = T.advance(dt, this.a);
    arm.recoil = Math.max(arm.recoil, 0.6);
    this.ray.set(this.a, T.dir);
    this.ray.far = step;
    let hit: THREE.Intersection | null = null;
    for (const h of this.ray.intersectObjects(this.h.shootables(), false)) {
      if (this.h.through?.(h, T.dir)) continue;
      hit = h;
      break;
    }
    const on = hit?.object.userData.enemy as Enemy | undefined;
    let got = on && people.includes(on) ? on : null;
    if (!got) {
      let at = hit ? hit.distance / Math.max(step, 1e-4) : 1.0001;
      for (const e of people) {
        const k = brushes(this.a, T.tip, e.position, 0.55);
        if (k !== null && k <= at) {
          at = k;
          got = e;
        }
      }
    }
    if (got) this.take(got);
    else if (hit) {
      if (on && !on.alive) on.hitCorpse(hit.point, T.dir.clone().negate());
      T.tip.copy(hit.point);
      T.len = T.tip.distanceTo(T.from);
      T.state = 'back';
      drops.burst(hit.point, T.dir.clone().negate(), 6, 1.5, 0xc04a8a);
      this.h.audio.squelchPop();
    } else if (T.len > REACH || !down) T.state = 'back';
    if (T.state !== 'out') this.prey = null;
  }

  private take(e: Enemy): void {
    const { tongue: T, audio } = this.h;
    this.flying = this.flying.filter((f) => f.e !== e);
    this.h.taken(e, T.len);
    this.held = e;
    T.state = 'hold';
    // (his gun on his back: he's hands for one thing now)
    e.slingWeapon(true);
    e.setWalk(0);
    e.setRun(false);
    e.flinch(1);
    const yaw = new THREE.Euler().setFromQuaternion(e.root.quaternion, 'YXZ').y;
    this.rig.begin(V(e.position.x, e.position.y + CHEST, e.position.z), yaw, V(0, 3.2, 0));
    this.h.drops.burst(T.tip, T.dir.clone().negate(), 8, 2, 0xc04a8a);
    audio.squelchPop();
    audio.enemyScream(T.len);
    this.h.shake(0.3);
  }

  private swing(dt: number, down: boolean): void {
    const { player: p, tongue: T, arm, audio } = this.h;
    const e = this.held!;
    const rig = this.rig;
    if (!e.alive || !down || rig.slipped) {
      this.drop();
      return;
    }
    p.camera.getWorldPosition(this.eye);
    p.camera.getWorldDirection(this.look);
    this.carry.set(p.velocity.x, 0, p.velocity.z);
    const there = rig.arrived;
    const hit = rig.hold(dt, this.eye, this.look, HOLD_OUT, this.carry, this.world);
    seatMan(e, rig);
    const sp = this.a.copy(rig.v).sub(this.carry).length();
    dangle(e, this.t, sp);
    if (hit && there) this.slam(e, hit);
    if (this.held !== e) return;
    // It has him by the front of the chest, not through the middle of him
    T.tip.copy(rig.at).addScaledVector(rig.facing(this.a), 0.17).addScaledVector(rig.up, 0.04);
    T.len = T.tip.distanceTo(T.from);
    arm.tremor = 0.35 + Math.min(0.6, sp * 0.03);
    arm.drag = 0.45 + Math.min(0.55, sp * 0.04);
    arm.recoil = Math.max(arm.recoil, 0.25);
    if (sp > 10.5 && this.t - this.whooshAt > 0.42) {
      this.whooshAt = this.t;
      audio.kickWhoosh();
    }
    // Swung into the others: they're knocked flat, dead
    if (sp > 4.5 && there)
      for (const o of this.h.people()) {
        if (o === e || this.owns(o)) continue;
        const oc = V(o.position.x, o.position.y + 1.1, o.position.z);
        if (oc.distanceTo(rig.at) > 1.15 && oc.setY(o.position.y + 0.8).distanceTo(rig.foot) > 0.85) continue;
        oc.y = o.position.y + 1.1;
        const d = rig.v.clone().setY(0.25).normalize();
        this.h.kill(o, oc, d, 1.6 + sp * 0.08);
        this.h.spatter(oc, d, true);
        audio.bodyThud(0);
        audio.punchImpact(true);
        e.flinch(1);
        this.h.shake(0.35);
        // (it takes something out of the swing)
        rig.v.multiplyScalar(0.82);
      }
    this.h.anim?.(e, dt);
  }

  /** Swung into something: hard enough and he bursts against it, dead; less hard and he's hurt; gently, nothing. */
  private slam(e: Enemy, c: GrabContact): void {
    if (c.speed < SLAM_HURT || this.t - this.slamAt < 0.25) return;
    this.slamAt = this.t;
    const { audio, particles, tongue: T } = this.h;
    const kill = c.speed >= SLAM_KILL;
    // (a wall found by its box: the face of it he's really against)
    const real = c.object ? null : this.world.ray(c.point.clone().addScaledVector(c.normal, 0.45), c.normal.clone().negate(), 0.9);
    const at = real ? real.point : c.point;
    const n = real ? real.normal : c.normal;
    const obj = c.object ?? real?.object;
    if (obj) this.h.splat(at, n, c.dir, kill, obj);
    audio.bodyThud(0);
    audio.punchImpact(kill);
    const out = at.clone().addScaledVector(n, 0.2);
    particles.bloodSpray(out, n, kill, 0.02, 0.995);
    if (kill) {
      this.held = null;
      T.state = 'back';
      this.slack();
      this.h.shake(0.6);
      audio.kickImpact();
      e.pose = null;
      this.h.kill(e, out, n.clone().setY(Math.max(0.1, n.y)).normalize(), 1.2 + c.speed * 0.07);
    } else {
      this.h.shake(0.15 + c.speed * 0.015);
      e.flinch(1);
      this.h.hurt(e);
      if (Math.random() < 0.6) audio.enemyScream(0);
    }
  }

  private slack(): void {
    this.h.arm.tremor = 0;
    this.h.arm.drag = 0;
    this.h.arm.aim = null;
  }

  /** Let go of the man on the end: thrown with the swing (or tossed), alive. */
  drop(): void {
    const e = this.held;
    this.held = null;
    this.h.tongue.state = 'back';
    this.slack();
    if (!e || !e.alive) return;
    const p = this.h.player;
    p.camera.getWorldDirection(this.look);
    this.rig.launch(this.look, this.carry);
    this.flying.push(new ThrownMan(e, this.rig));
    if (this.rig.speed > 6) this.h.audio.kickWhoosh();
    this.rig = manRig();
    this.h.thrown?.(e);
  }

  /** The men off it: flying (whoever they fly into goes down with them), lying where they fell, getting up. */
  updateThrown(dt: number): void {
    const { audio, player } = this.h;
    const pp = player.position;
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      const e = f.e;
      if (!e.alive) {
        this.flying.splice(i, 1);
        continue;
      }
      const going = f.update(
        dt,
        this.world,
        {
          hit: (c) => {
            if (c.object) this.h.splat(c.point, c.normal, c.dir, false, c.object);
            audio.bodyThud(c.point.distanceTo(pp));
            e.flinch(1);
            this.h.hurt(e);
          },
          land: (speed, fell) => {
            audio.bodyThud(f.at.distanceTo(pp));
            this.h.particles.dust(V(f.at.x, f.floor + 0.1, f.at.z), 0.6, 0.6);
            return this.h.landed?.(e, V(f.at.x, f.floor, f.at.z), fell, speed) ?? false;
          },
          up: () => {
            e.slingWeapon(false);
            this.h.up(e);
          }
        },
        this.h.ride
      );
      if (going && f.phase === 'fly') {
        if (this.h.lost?.(e, f.at)) {
          this.flying.splice(i, 1);
          continue;
        }
        const sp = f.v.length();
        if (sp > 5)
          for (const o of this.h.people()) {
            if (o === e || this.owns(o)) continue;
            const oc = V(o.position.x, o.position.y + 1.0, o.position.z);
            if (oc.distanceTo(f.at) > 1.0) continue;
            const d = f.v.clone().setY(0.2).normalize();
            this.h.kill(o, oc, d, 1.5);
            this.h.spatter(oc, d, false);
            audio.bodyThud(oc.distanceTo(pp));
            f.v.multiplyScalar(0.6);
            f.rig.fv.multiplyScalar(0.8);
          }
      }
      this.h.anim?.(e, dt);
      if (!going) this.flying.splice(this.flying.indexOf(f), 1);
    }
  }
}
