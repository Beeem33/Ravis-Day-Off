import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import { AlienBlaster } from '../entities/AlienBlaster';
import { GlowShots, KIND_GLOW, Droplets } from '../entities/AlienCreatures';
import { GrabTongue } from '../entities/GrabTongue';
import type { Enemy } from '../entities/Enemy';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { puddleMaterial } from '../fx/AcidPuddle';
import { BloodDecalSystem } from '../fx/BloodDecalSystem';
import type { ParticleManager } from '../fx/ParticleManager';
import { AlienReticle } from '../ui/AlienReticle';

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** As in Level 17: how far out the grabber holds a man, his chest height, his radius against walls, and how hard a slam hurts / kills. */
const HOLD_OUT = 3.4;
const CHEST = 1.15;
const HELD_R = 0.42;
const SLAM_HURT = 4.5;
const SLAM_KILL = 14;
const ACID = KIND_GLOW.acid;
const ACID_GREEN = new THREE.Color(0x8cff2a);
const ACID_GLOW = new THREE.Color(0x2f8a08);

/** What the blaster needs from the range. */
export interface BlasterHost {
  scene: THREE.Scene;
  player: FPSPlayer;
  audio: AudioManager;
  particles: ParticleManager;
  decals: BloodDecalSystem;
  uiRoot: HTMLElement;
  shootables(): THREE.Object3D[];
  /** The dummies standing (and those down). */
  dummies(): Enemy[];
  kill(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, impulse: number, opts?: { wound?: boolean }): void;
  spatter(point: THREE.Vector3, dir: THREE.Vector3, big: boolean): void;
  surfaceBelow(from: THREE.Vector3, range: number): { point: THREE.Vector3; normal: THREE.Vector3; object: THREE.Object3D } | null;
  hitMarker(): void;
  shake(k: number): void;
  flash(at: THREE.Vector3, intensity: number): void;
}

interface Puddle {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  at: THREE.Vector3;
  r: number;
  life: number;
  max: number;
}

interface Flyer {
  e: Enemy;
  phase: 'fly' | 'down' | 'up';
  t: number;
  at: THREE.Vector3;
  v: THREE.Vector3;
  tilt: number;
  spin: number;
  floor: number;
  yaw: number;
}

/**
 * The alien arms from the cave, for the testing range (slot 6): the acid
 * arm on the right mouse button spits globs that melt whoever they hit and
 * leave a pool that melts whoever stands in it; the grabber on the left
 * shoots its tongue out, takes a man and swings him about — slam him into a
 * wall hard to finish him, or let go to throw him. Ported from Level 17,
 * where the same two arms are his.
 */
export class RangeBlaster {
  readonly acidArm: AlienBlaster;
  readonly grabArm: AlienBlaster;
  private shots: GlowShots;
  private tongue: GrabTongue;
  private drops: Droplets;
  private goo: BloodDecalSystem;
  private puddles: Puddle[] = [];
  private melting = new Map<Enemy, number>();
  private greening: { root: THREE.Object3D[]; t: number; mats: { m: THREE.MeshStandardMaterial; c0: THREE.Color; e0: THREE.Color }[] | null }[] = [];
  private flyers: Flyer[] = [];
  private holding: Enemy | null = null;
  private holdVel = V();
  private holdPrev = V();
  private slamAt = -9;
  private lmbWas = false;
  private acidHeat = 0;
  private acidSpent = 0;
  private acidIdle = 0;
  private hissT = 0;
  private t = 0;
  private ret: AlienReticle | null = null;
  private retT = 0;
  private retTarget = false;
  private ray = new THREE.Raycaster();

  constructor(private h: BlasterHost) {
    const cam = h.player.camera;
    this.acidArm = new AlienBlaster(cam, 'r', 'acid');
    this.grabArm = new AlienBlaster(cam, 'l', 'grabber');
    this.shots = new GlowShots(KIND_GLOW.acid, 0.09, 11, 0.3, 30);
    h.scene.add(this.shots.group);
    this.tongue = new GrabTongue(h.scene);
    this.drops = new Droplets(500);
    h.scene.add(this.drops.points);
    this.goo = new BloodDecalSystem(h.scene, { lit: true, max: 120, alien: true });
    for (let i = 0; i < 10; i++) {
      const mat = puddleMaterial(Math.random() * 40);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 3;
      h.scene.add(mesh);
      this.puddles.push({ mesh, mat, at: V(), r: 1, life: 0, max: 1 });
    }
  }

  /** Being held, thrown, or melting: the range leaves him to us (no turning to face Ravi). */
  owns(e: Enemy): boolean {
    return e === this.holding || this.melting.has(e) || this.flyers.some((f) => f.e === e);
  }

  /** Something's got hold of him: whatever the arms were doing to him stops. */
  release(e: Enemy): void {
    if (this.holding === e) {
      this.holding = null;
      this.tongue.state = 'back';
    }
    this.melting.delete(e);
    this.flyers = this.flyers.filter((f) => f.e !== e);
  }

  /** The range cleared: everything let go of, the pools dried. */
  reset(): void {
    this.holding = null;
    this.tongue.state = 'idle';
    this.tongue.len = 0;
    this.melting.clear();
    this.flyers = [];
    this.greening = [];
    for (const p of this.puddles) {
      p.life = 0;
      p.mesh.visible = false;
    }
  }

  /**
   * One frame. `out`: how far the arms are up (the side slot's stow, 1 put
   * away); `canFire`: they're up and he's free to use them. LMB the grabber,
   * RMB the acid.
   */
  update(dt: number, out: number, canFire: boolean, lmb: boolean, rmb: boolean): void {
    this.t += dt;
    this.acidArm.stow = out;
    this.grabArm.stow = out;
    this.updateAcid(dt, canFire && rmb);
    this.updateGrab(dt, canFire && lmb);
    this.updateFlyers(dt);
    this.updateMelting(dt);
    this.goo.update(dt);
    this.updateReticle(dt, out < 0.5 && this.h.player.alive);
  }

  dispose(): void {
    this.ret?.dispose();
    this.ret = null;
  }

  // ------------------------------------------------------------- the acid

  private updateAcid(dt: number, fire: boolean): void {
    const p = this.h.player;
    this.acidIdle += dt;
    if (this.acidSpent > 0) {
      this.acidSpent -= dt;
      this.acidHeat = Math.max(0, this.acidHeat - dt * 0.4);
      if (this.acidArm.stow < 0.5 && Math.random() < dt * 12) this.h.particles.smokeColumn(this.acidArm.muzzleWorld(), 0.12, 1);
      if (this.acidSpent <= 0) this.acidHeat = 0.35;
    } else if (this.acidIdle > 0.5) this.acidHeat = Math.max(0, this.acidHeat - dt * 0.3);
    if (fire && this.acidSpent <= 0 && this.acidArm.fire(0.42)) {
      this.acidIdle = 0;
      this.acidHeat += 0.17;
      if (this.acidHeat >= 1) {
        this.acidHeat = 1;
        this.acidSpent = 2.5;
        this.h.audio.fireCrackle(0);
      }
      const from = this.acidArm.muzzleWorld();
      const v = p.camera.getWorldDirection(V()).multiplyScalar(25).add(V(0, 2.2, 0)).add(p.velocity.clone().multiplyScalar(0.5));
      this.shots.fire(from, v, 'player', 1.5);
      this.h.audio.gooShot();
      this.h.flash(from, 4);
      this.h.shake(0.1);
    }
    this.acidArm.update(dt, p);
    const seg = V();
    this.shots.update(dt, this.t, (_s, a, b) => {
      seg.subVectors(b, a);
      const len = seg.length();
      if (len < 1e-5) return false;
      seg.divideScalar(len);
      this.ray.set(a, seg);
      this.ray.far = len;
      const hit = this.ray.intersectObjects(this.h.shootables(), false)[0];
      if (!hit) return b.y < -0.5;
      this.acidHit(hit, seg);
      return true;
    });
    this.drops.update(dt, () => 0.02);
  }

  /** A glob landing: whoever it hits melts; whatever it hits is splashed green; a pool where it comes down. */
  private acidHit(hit: THREE.Intersection, dir: THREE.Vector3): void {
    const o = hit.object;
    const at = hit.point.clone();
    const normal = (hit.face?.normal ?? V(0, 1, 0)).clone().transformDirection(o.matrixWorld);
    const e = o.userData.enemy as Enemy | undefined;
    this.drops.burst(at, normal, 16, 2.6, ACID);
    if (e) {
      if (e.alive) this.startMelt(e, 0.5);
      else {
        e.hitCorpse(at, dir);
        this.greenUp(e);
      }
    } else if (!o.userData.noDecal) {
      this.goo.place('blood', at, normal, 0.8 + Math.random() * 0.5, undefined, 1, o);
    }
    this.h.audio.gooSplat(at.distanceTo(this.h.player.position) * 0.5);
    const under = this.h.surfaceBelow(at.clone().add(V(0, 0.1, 0)), 3);
    if (under) this.spawnPuddle(V(at.x, under.point.y, at.z), 1.25, 4.5);
  }

  private spawnPuddle(at: THREE.Vector3, r: number, life: number): void {
    const pd = this.puddles.reduce((a, b) => (b.life < a.life ? b : a));
    pd.at.copy(at);
    pd.r = r;
    pd.life = pd.max = life;
    pd.mesh.position.set(at.x, at.y + 0.025, at.z);
    pd.mesh.scale.setScalar(r);
    pd.mesh.visible = true;
  }

  private startMelt(e: Enemy, head = 0): void {
    if (!e.alive || this.melting.has(e)) return;
    if (this.holding === e) this.dropHeld();
    this.flyers = this.flyers.filter((f) => f.e !== e);
    this.melting.set(e, this.t - head);
    e.setWalk(0);
    e.setRun(false);
    e.flinch(1);
    this.greenUp(e);
    this.h.audio.gooSplat(e.position.distanceTo(this.h.player.position));
    this.h.hitMarker();
  }

  /** Green creeping over him (his own copies of his materials, coloured a bit more each frame). */
  private greenUp(e: Enemy): void {
    const roots: THREE.Object3D[] = [e.root];
    const model = (e as unknown as { hitman?: { model: THREE.Object3D } }).hitman?.model;
    if (model && model.parent !== e.root) roots.push(model);
    if (this.greening.some((b) => b.root[0] === e.root)) return;
    this.greening.push({ root: roots, t: 0, mats: null });
  }

  private updateMelting(dt: number): void {
    const pp = this.h.player.position;
    this.hissT -= dt;
    for (const [e, t0] of this.melting) {
      if (!e.alive) {
        this.melting.delete(e);
        continue;
      }
      const k = (this.t - t0) / 1.6;
      const c = e.position.clone().add(V(0, 1.1, 0));
      e.pose = { crouch: Math.min(0.7, k * 0.8), lean: -Math.min(0.5, k * 0.5), handR: V(0.1, 1.25 - k * 0.3, -0.15), handL: V(-0.1, 1.2 - k * 0.3, -0.18), curl: 0.9 };
      if (Math.random() < dt * 7) this.h.particles.smokeColumn(e.position.clone().add(V(0, 0.6 + Math.random() * 0.8, 0)), 0.35, 1);
      if (Math.random() < dt * 6) this.drops.burst(c, V(0, 1, 0), 3, 1.2, ACID);
      if (this.hissT <= 0) {
        this.hissT = 0.45;
        this.h.audio.fireCrackle(c.distanceTo(pp));
      }
      if (k >= 1) {
        this.melting.delete(e);
        e.pose = null;
        this.h.kill(e, c, V(Math.random() - 0.5, -0.6, Math.random() - 0.5).normalize(), 0.25, { wound: false });
        this.goo.place('pool', V(e.position.x, 0.01, e.position.z), V(0, 1, 0), 1.1 + Math.random() * 0.4);
        this.h.audio.gooSplat(c.distanceTo(pp));
      }
    }
    for (let i = this.greening.length - 1; i >= 0; i--) {
      const b = this.greening[i];
      b.t += dt;
      if (!b.mats) {
        b.mats = [];
        const seen = new Map<THREE.Material, THREE.Material>();
        for (const r of b.root)
          r.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh || !m.visible) return;
            const src = m.material as THREE.MeshStandardMaterial;
            if (Array.isArray(src) || !src.isMeshStandardMaterial) return;
            let c = seen.get(src);
            if (!c) {
              c = src.clone();
              seen.set(src, c);
              const mm = c as THREE.MeshStandardMaterial;
              b.mats!.push({ m: mm, c0: mm.color.clone(), e0: mm.emissive.clone() });
            }
            m.material = c;
          });
      }
      const k = THREE.MathUtils.smoothstep(b.t, 0, 1.8);
      for (const m of b.mats) {
        m.m.color.copy(m.c0).lerp(ACID_GREEN, k * 0.85);
        m.m.emissive.copy(m.e0).lerp(ACID_GLOW, k * 0.55);
      }
      if (b.t > 2.2) this.greening.splice(i, 1);
    }
    // The pools: whoever's stood in one goes the same way; then they dry up
    for (const pd of this.puddles) {
      if (pd.life <= 0) continue;
      pd.life -= dt;
      const grow = Math.min(1, (pd.max - pd.life) / 0.25);
      pd.mat.uniforms.uFade.value = Math.min(1, pd.life / 0.9) * grow;
      pd.mat.uniforms.uT.value = this.t;
      if (pd.life <= 0) {
        pd.mesh.visible = false;
        continue;
      }
      if (Math.random() < dt * 3) this.drops.burst(pd.at.clone().add(V((Math.random() - 0.5) * pd.r, 0.1, (Math.random() - 0.5) * pd.r)), V(0, 1, 0), 2, 0.8, ACID);
      const r = pd.r * 0.85;
      for (const e of this.h.dummies()) {
        if (!e.alive || e.beingExecuted || this.melting.has(e) || this.holding === e || this.flyers.some((f) => f.e === e && f.phase === 'fly')) continue;
        const q = e.position;
        if (Math.hypot(q.x - pd.at.x, q.z - pd.at.z) < r + 0.25 && Math.abs(q.y - pd.at.y) < 0.6) this.startMelt(e);
      }
    }
  }

  // ------------------------------------------------------------- the grabber

  private updateGrab(dt: number, lmb: boolean): void {
    const T = this.tongue;
    const p = this.h.player;
    T.from.copy(this.grabArm.muzzleWorld());
    if (lmb && !this.lmbWas && T.state === 'idle' && this.grabArm.stow < 0.1) {
      const dir = p.camera.getWorldDirection(V());
      this.ray.set(p.camera.getWorldPosition(V()), dir);
      this.ray.far = 26;
      const aim = this.ray.intersectObjects(this.h.shootables(), false)[0];
      const at = aim ? aim.point : p.camera.getWorldPosition(V()).addScaledVector(dir, 26);
      T.dir.copy(at).sub(T.from).normalize();
      T.state = 'out';
      T.len = 0;
      this.grabArm.recoil = 1;
      this.h.audio.kickWhoosh();
      this.h.audio.squelchPop();
    }
    this.lmbWas = lmb;
    if (T.state === 'out') {
      const before = T.len;
      T.len += 46 * dt;
      T.tip.copy(T.from).addScaledVector(T.dir, T.len);
      this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.6);
      this.ray.set(T.from.clone().addScaledVector(T.dir, before), T.dir);
      this.ray.far = T.len - before;
      const hit = this.ray.intersectObjects(this.h.shootables(), false)[0];
      const e = hit?.object.userData.enemy as Enemy | undefined;
      if (hit && e && e.alive && !e.beingExecuted && !this.melting.has(e)) this.takeHold(e);
      else if (hit) {
        if (e && !e.alive) e.hitCorpse(hit.point, T.dir.clone().negate());
        T.tip.copy(hit.point);
        T.state = 'back';
        this.drops.burst(hit.point, T.dir.clone().negate(), 6, 1.5, 0xc04a8a);
      } else if (T.len > 26 || !lmb) T.state = 'back';
    }
    if (T.state === 'hold' && this.holding) {
      const e = this.holding;
      if (!e.alive || !lmb) this.dropHeld();
      else {
        // Out in front of him where he looks, swung round as he turns; never through a wall
        const cam = p.camera.getWorldPosition(V());
        const dir = p.camera.getWorldDirection(V());
        const want = cam.addScaledVector(dir, HOLD_OUT);
        want.y = THREE.MathUtils.clamp(want.y, 0.75, 1.95);
        const c = e.position.clone().add(V(0, CHEST, 0));
        this.holdPrev.copy(c);
        const vIn = this.holdVel.clone();
        const next = c.clone().lerp(want, Math.min(1, dt * 12));
        const mv = next.clone().sub(c);
        const L = mv.length();
        let hit: THREE.Intersection | null = null;
        if (L > 1e-4) {
          const d = mv.clone().divideScalar(L);
          hit = this.wallAlong(c, d, L + HELD_R);
          if (hit) {
            next.copy(hit.point).addScaledVector(d, -HELD_R);
            if (next.clone().sub(c).dot(d) < 0) next.copy(c);
          }
        }
        e.position.copy(next).y -= CHEST;
        this.holdVel.subVectors(next, this.holdPrev).divideScalar(Math.max(dt, 1e-4));
        e.root.rotation.set(Math.sin(this.t * 7) * 0.12 - THREE.MathUtils.clamp(this.holdVel.y * 0.03, -0.4, 0.4), p.yaw + Math.PI, Math.sin(this.t * 5.3) * 0.1, 'YXZ');
        if (hit) this.slamHeld(e, hit, vIn, mv.normalize());
        if (this.holding === e) {
          T.tip.copy(next);
          T.len = T.tip.distanceTo(T.from);
          this.grabArm.tremor = 0.6;
          this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.4);
          // Swung into the others: they're knocked flat, dead
          const sp = this.holdVel.length();
          if (sp > 3.5)
            for (const o of this.h.dummies()) {
              if (o === e || !o.alive || o.beingExecuted || this.melting.has(o)) continue;
              const oc = o.position.clone().add(V(0, 1.1, 0));
              if (oc.distanceTo(next) > 1.15) continue;
              const d = this.holdVel.clone().setY(0.25).normalize();
              this.h.kill(o, oc, d, 1.6 + sp * 0.08);
              this.h.spatter(oc, d, true);
              this.h.audio.bodyThud(0);
              this.h.audio.punchImpact(true);
              e.flinch(1);
              this.h.shake(0.35);
            }
        }
      }
    } else this.grabArm.tremor = 0;
    if (T.state !== 'hold' && this.holding) this.dropHeld();
    this.grabArm.update(dt, p);
    T.update(dt);
  }

  /** The first wall, floor or crate along a line (not people). */
  private wallAlong(from: THREE.Vector3, d: THREE.Vector3, len: number): THREE.Intersection | null {
    this.ray.set(from, d);
    this.ray.far = len;
    for (const hit of this.ray.intersectObjects(this.h.shootables(), false)) {
      if (hit.object.userData.enemy) continue;
      return hit;
    }
    return null;
  }

  private takeHold(e: Enemy): void {
    this.flyers = this.flyers.filter((f) => f.e !== e);
    this.holding = e;
    this.tongue.state = 'hold';
    e.setWalk(1);
    e.setRun(true);
    e.flinch(1);
    this.holdPrev.copy(e.position).y += CHEST;
    this.holdVel.set(0, 0, 0);
    this.h.audio.squelchPop();
    this.h.audio.enemyScream(this.tongue.len);
    this.h.shake(0.3);
  }

  /** Let go of the man on the end: thrown with the swing (or just dropped), alive. */
  private dropHeld(): void {
    const e = this.holding;
    this.holding = null;
    this.tongue.state = 'back';
    this.grabArm.tremor = 0;
    if (!e || !e.alive) return;
    const v = this.holdVel.clone().multiplyScalar(1.15).add(V(0, 2.5, 0));
    if (v.length() > 20) v.setLength(20);
    const at = e.position.clone().add(V(0, CHEST - 0.25, 0));
    this.flyers.push({ e, phase: 'fly', t: 0, at, v, tilt: e.root.rotation.x, spin: -2 - Math.random() * 3 - v.length() * 0.25, floor: 0, yaw: e.root.rotation.y });
    if (v.length() > 6) this.h.audio.kickWhoosh();
  }

  /** Swung into a wall: hard enough and he bursts against it, dead; less hard and he's hurt. */
  private slamHeld(e: Enemy, hit: THREE.Intersection, vIn: THREE.Vector3, d: THREE.Vector3): void {
    const n = (hit.face?.normal ?? V(0, 0, 1)).clone().transformDirection(hit.object.matrixWorld);
    if (n.dot(d) > 0) n.negate();
    const speed = Math.max(-vIn.dot(n), vIn.dot(d) * 0.8);
    if (speed < SLAM_HURT || this.t - this.slamAt < 0.3) return;
    this.slamAt = this.t;
    const kill = speed >= SLAM_KILL;
    const at = hit.point.clone();
    this.wallSplat(at, n, vIn.lengthSq() > 1e-4 ? vIn.clone().normalize() : d, kill, hit.object);
    this.h.audio.bodyThud(0);
    this.h.audio.punchImpact(kill);
    if (kill) {
      this.holding = null;
      this.tongue.state = 'back';
      this.holdVel.set(0, 0, 0);
      this.h.shake(0.6);
      this.h.audio.kickImpact();
      const away = n.clone().setY(Math.max(0.1, n.y)).normalize();
      this.h.kill(e, at.clone().addScaledVector(n, 0.3), away, 1.2 + speed * 0.06);
      this.h.particles.bloodSpray(at.clone().addScaledVector(n, 0.2), n, true, 0.02, 0.995);
    } else {
      this.h.shake(0.25);
      e.flinch(1);
      this.h.particles.bloodSpray(at.clone().addScaledVector(n, 0.2), n, false, 0.02, 0.995);
      if (Math.random() < 0.6) this.h.audio.enemyScream(0);
    }
  }

  private wallSplat(at: THREE.Vector3, n: THREE.Vector3, d: THREE.Vector3, big: boolean, obj?: THREE.Object3D): void {
    const tang = d.clone().addScaledVector(n, -d.dot(n));
    const decals = this.h.decals;
    if (!obj?.userData.noDecal) decals.place('blood', at, n, big ? 1.2 + Math.random() * 0.5 : 0.55 + Math.random() * 0.3, tang.lengthSq() > 0.01 ? tang : undefined, big ? 1.7 : 1.3, obj);
    if (big) {
      const under = this.h.surfaceBelow(at.clone().addScaledVector(n, 0.4), 3);
      if (under && !under.object.userData.noDecal) decals.place('pool', under.point, under.normal, 0.9 + Math.random() * 0.5);
    }
  }

  /** Men off the grabber: flying, flat on their backs a moment, then up again (they're dummies: they stand back where they land). */
  private updateFlyers(dt: number): void {
    const pp = this.h.player.position;
    for (let i = this.flyers.length - 1; i >= 0; i--) {
      const f = this.flyers[i];
      const e = f.e;
      if (!e.alive) {
        this.flyers.splice(i, 1);
        continue;
      }
      f.t += dt;
      if (f.phase === 'fly') {
        f.v.y -= 19 * dt;
        const step = f.v.clone().multiplyScalar(dt);
        const L = step.length();
        if (L > 1e-5) {
          const d = step.clone().divideScalar(L);
          const hit = this.wallAlong(f.at, d, L + 0.35);
          const n = hit ? (hit.face?.normal ?? V(0, 1, 0)).clone().transformDirection(hit.object.matrixWorld) : null;
          if (hit && n && Math.abs(n.y) < 0.6) {
            if (n.dot(d) > 0) n.negate();
            if (f.v.length() > 5) {
              this.wallSplat(hit.point, n, d, false, hit.object);
              this.h.audio.bodyThud(hit.point.distanceTo(pp));
              e.flinch(1);
            }
            f.at.copy(hit.point).addScaledVector(n, 0.36);
            const into = f.v.dot(n);
            f.v.addScaledVector(n, -into * 1.25).multiplyScalar(0.3);
            f.spin *= 0.5;
          } else if (hit && n) {
            if (n.dot(d) > 0) n.negate();
            f.at.copy(hit.point).addScaledVector(n, 0.32);
            if (n.y < 0) {
              f.v.y = -Math.abs(f.v.y) * 0.3;
              this.h.audio.bodyThud(hit.point.distanceTo(pp));
            } else f.v.y = Math.min(f.v.y, 0);
            f.v.x *= 0.6;
            f.v.z *= 0.6;
          } else f.at.add(step);
        }
        // Into the others on the way: they go down with him
        if (f.v.length() > 5)
          for (const o of this.h.dummies()) {
            if (o === e || !o.alive || o.beingExecuted || this.melting.has(o)) continue;
            const oc = o.position.clone().add(V(0, 1.0, 0));
            if (oc.distanceTo(f.at) > 1.0) continue;
            const d = f.v.clone().setY(0.2).normalize();
            this.h.kill(o, oc, d, 1.5);
            this.h.spatter(oc, d, false);
            this.h.audio.bodyThud(oc.distanceTo(pp));
            f.v.multiplyScalar(0.6);
          }
        f.tilt += f.spin * dt;
        const floor = this.h.surfaceBelow(f.at, 4);
        f.floor = floor ? Math.min(floor.point.y, f.at.y) : 0;
        if (f.v.y < 0 && f.at.y - f.floor < 0.3) {
          f.phase = 'down';
          f.t = 0;
          f.at.y = f.floor + 0.18;
          e.setWalk(0);
          e.setRun(false);
          this.h.audio.bodyThud(f.at.distanceTo(pp));
          this.h.particles.dust(f.at.clone(), 0.6, 0.6);
        }
        if (f.t > 4) f.phase = 'down';
      } else if (f.phase === 'down') {
        f.tilt += (-Math.PI / 2 - f.tilt) * Math.min(1, dt * 10);
        if (f.t > 1.5) {
          f.phase = 'up';
          f.t = 0;
        }
      } else {
        const k = Math.min(1, f.t / 0.7);
        f.tilt = (-Math.PI / 2) * (1 - k * k * (3 - 2 * k));
        if (k >= 1) {
          e.root.rotation.set(0, f.yaw, 0, 'XYZ');
          e.position.set(f.at.x, f.floor, f.at.z);
          e.pose = null;
          this.flyers.splice(i, 1);
          continue;
        }
      }
      // His middle at f.at, tipped back about his feet by f.tilt
      e.root.rotation.set(f.tilt, f.yaw, 0, 'YXZ');
      if (f.phase === 'fly') {
        const mid = V(0, 0.9, 0).applyEuler(e.root.rotation);
        e.position.copy(f.at).sub(mid);
      } else {
        const flat = V(0, 0.9, 0).applyEuler(e.root.rotation);
        e.position.set(f.at.x - flat.x, f.floor + Math.max(0, 0.12 * Math.sin(-f.tilt)), f.at.z - flat.z);
      }
    }
  }

  // ------------------------------------------------------------- the sight

  private updateReticle(dt: number, on: boolean): void {
    if (!this.ret) {
      if (!on) return;
      this.ret = new AlienReticle(this.h.uiRoot);
    }
    this.ret.visible = on;
    if (!on) return;
    this.retT -= dt;
    if (this.retT <= 0) {
      this.retT = 0.1;
      const cam = this.h.player.camera;
      this.ray.set(cam.getWorldPosition(V()), cam.getWorldDirection(V()));
      this.ray.far = 30;
      const hit = this.ray.intersectObjects(this.h.shootables(), false)[0];
      const e = hit?.object.userData.enemy as Enemy | undefined;
      this.retTarget = !!e && e.alive;
    }
    this.ret.update(dt, {
      acid: this.acidArm.recoil,
      heat: this.acidHeat,
      spent: this.acidSpent > 0,
      grab: this.holding ? 'hold' : this.tongue.state === 'out' ? 'out' : 'idle',
      target: this.retTarget
    });
  }
}
