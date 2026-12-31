import * as THREE from 'three';
import type { GameContext } from '../main';
import { SlowMo } from '../core/SlowMo';
import type { Arsenal } from '../entities/Arsenal';
import type { Droplets } from '../entities/AlienCreatures';
import type { FPSPlayer } from '../entities/FPSPlayer';
import { REACH, Spaceman } from '../entities/Spaceman';
import { ToxicCart } from '../entities/ToxicCart';
import type { Passage } from '../environment/CavePassage';
import type { MuzzleFlashPool } from '../fx/MuzzleFlashPool';
import type { ParticleManager } from '../fx/ParticleManager';
import { DialogueBox } from '../ui/DialogueBox';

/**
 * CaveAmbush — how the cave ends. Through the last squeeze and somebody's
 * coming the other way: a suit like his, pushing a cart of whatever glows.
 * They want to know who he is; Calamity only sent the one. Then the gun's
 * out, the cart's shoved down the slope at him and they're running — and he's
 * got as long as that takes, slowed right down, to put a round in it. It takes
 * the roof with it, from behind him on: out, round the bend, ahead of it.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
const turn = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** How slow it all goes while the cart's coming. */
const CRAWL = 0.26;
/** How fast the roof comes down after him, m/s, and how long it holds first. */
const FALL_SPEED = 4.5;
const HOLDS = 1.15;
const FOV = 74;
/** How near he lets him get before he shouts, metres. */
const NEAR = 11.5;

export interface AmbushHost {
  ctx: GameContext;
  scene: THREE.Scene;
  player: FPSPlayer;
  arsenal: Arsenal;
  particles: ParticleManager;
  drops: Droplets;
  flash: MuzzleFlashPool;
  /** One light of the level's for the cart, and for what's left of it. */
  glow: THREE.PointLight;
  way: Passage;
  /** The roof over the last of it, in lumps, in the order they go. */
  rocks: THREE.InstancedMesh;
  falls: { from: THREE.Vector3; to: THREE.Vector3; q: THREE.Quaternion; s: number; i: number }[];
  /** The sample that's round the bend and out. */
  out: number;
  /** Is he free to be stopped (not hanging out of something's mouth)? */
  free: () => boolean;
  shake: (k: number) => void;
  hint: (text: string, sec: number) => void;
  objective: (text: string) => void;
  /** The talk's started (nothing else is to move), or it's done and he's got his hands back. */
  talking: (on: boolean) => void;
  leave: () => void;
}

type State = 'off' | 'walk' | 'talk' | 'coming' | 'bang' | 'run' | 'gone';

export class CaveAmbush {
  state: State = 'off';
  readonly cart = new ToxicCart();
  readonly man = new Spaceman();
  private t = 0;
  private real = 0;
  private readonly slow: SlowMo;
  private readonly box: DialogueBox;
  /** Where along the passage they are, in samples; the cart's own once it's let go of. */
  private at: number;
  private cartAt = 0;
  private cartSide = 0;
  private cartV = 0;
  /** How far it had to come when it was let go of: the further, the harder it's shoved (it's as long coming either way). */
  private gap = 15;
  /** He's been shot at before he'd seen anybody. */
  private heard = false;
  private manYaw = 0;
  private readonly stand: number;
  private readonly spot: number;
  private fired = 0;
  /** How far along the roof's down to (samples); what of it's on its way, and since when. */
  private front = 0;
  private next = 0;
  /** ...and those shaken loose ahead of him before their turn. */
  private early = new Set<number>();
  private loose = 0;
  private falling: { f: AmbushHost['falls'][number]; k: number; t: number }[] = [];
  private rumble: { set(k: number): void; stop(): void } | null = null;
  private manFall: { from: THREE.Vector3; to: THREE.Vector3; t: number } | null = null;
  private grit = 0;

  constructor(private readonly h: AmbushHost) {
    const near = (z: number): number => h.way.samples.reduce((b, s, i) => (Math.abs(s.p.z - z) < Math.abs(h.way.samples[b].p.z - z) ? i : b), 0);
    this.at = near(-188);
    this.stand = near(-180);
    this.spot = near(-162);
    this.slow = new SlowMo(h.ctx.engine);
    this.box = new DialogueBox(h.ctx.uiRoot, h.ctx.audio);
    h.scene.add(this.cart.group, this.man.group);
    this.place(0);
    this.cart.group.visible = this.man.group.visible = false;
  }

  /** What a shot at it can find, once there's something to hit. */
  get targets(): THREE.Object3D[] {
    return this.state === 'coming' || this.state === 'walk' ? [this.cart.hit, this.man.hit] : [];
  }

  // ------------------------------------------------------------ where they are

  /** A point on the floor `i` samples along and `side` metres to its right. */
  private on(i: number, side = 0, out = new THREE.Vector3()): THREE.Vector3 {
    const S = this.h.way.samples;
    const a = Math.max(0, Math.min(S.length - 1.001, i));
    const k = Math.floor(a);
    out.lerpVectors(S[k].p, S[k + 1].p, a - k);
    const t = S[k].t;
    out.x -= t.z * side;
    out.z += t.x * side;
    return out.setY(this.h.way.floor(out.x, out.z));
  }
  /** Back the way Ravi's coming from, at sample i: a yaw for something that faces +Z. */
  private toward(i: number): number {
    const t = this.h.way.samples[Math.max(0, Math.min(this.h.way.samples.length - 1, Math.round(i)))].t;
    return Math.atan2(-t.x, -t.z);
  }
  private seatCart(i: number, side: number, yaw: number): void {
    const g = this.cart.group;
    this.on(i, side, g.position);
    const f = this.h.way.floor(g.position.x + Math.sin(yaw) * 0.5, g.position.z + Math.cos(yaw) * 0.5);
    const b = this.h.way.floor(g.position.x - Math.sin(yaw) * 0.5, g.position.z - Math.cos(yaw) * 0.5);
    g.rotation.set(Math.atan2(b - f, 1), yaw, 0, 'YXZ');
    g.position.y = (f + b) / 2;
  }
  /** Him behind it, both hands on it. */
  private place(d: number): void {
    const m = this.man;
    m.step += d;
    this.on(this.at, 0, m.group.position);
    this.manYaw = this.toward(this.at);
    m.group.rotation.y = this.manYaw;
    this.cartAt = this.at - REACH * 2;
    this.cartSide = 0;
    this.seatCart(this.cartAt, 0, this.toward(this.cartAt));
    this.cart.roll(d);
    m.pose();
  }

  // ------------------------------------------------------------ frame

  update(dt: number): void {
    const { h } = this;
    const p = h.player;
    this.t += dt;
    if (this.state === 'gone') return;
    if (this.state === 'off') {
      if (p.position.z > -150) return;
      this.state = 'walk';
      this.cart.group.visible = this.man.group.visible = true;
    }
    this.real = this.slow.update(dt);
    this.cart.update(dt, this.state === 'coming' ? 1.5 : 1);
    this.box.update(dt);
    this.light(dt);
    if (!p.alive) {
      this.slow.target = 1;
      this.box.close();
    }
    if (this.state === 'walk') this.walk(dt);
    else if (this.state === 'talk') this.talk(dt);
    else if (this.state === 'coming') this.coming(dt);
    if (this.state === 'bang' || this.state === 'run') this.cave(dt);
    if (this.state !== 'walk' && this.state !== 'talk') this.flee(dt);
  }

  private light(dt: number): void {
    const L = this.h.glow;
    if (this.state === 'bang' || this.state === 'run') {
      // The flash of it gone, and what's left burning
      L.color.lerp(FIRE, Math.min(1, dt * 5));
      const want = 9 + Math.sin(this.t * 17) * 1.6 + Math.sin(this.t * 29) * 1.2;
      L.intensity += (want - L.intensity) * Math.min(1, dt * 6);
      return;
    }
    L.color.copy(GREEN);
    L.position.copy(this.cart.group.position).add(V(0, 1.45, 0));
    const near = smooth((-this.h.player.position.z - 146) / 14);
    L.intensity = near * (this.state === 'coming' ? 26 : 15) * (0.9 + 0.1 * Math.sin(this.t * 9));
  }

  /** Coming along with it, till he sees there's somebody there. */
  private walk(dt: number): void {
    const { h } = this;
    const p = h.player;
    const go = this.at > this.stand;
    const m = this.man;
    m.speed += ((go ? 1.05 : 0) - m.speed) * Math.min(1, dt * 5);
    const d = m.speed * dt;
    this.at -= d * 2;
    this.place(d);
    const me = h.way.nearest(p.position.x, p.position.z).i;
    if ((this.heard || (me >= this.spot && this.at - me < NEAR * 2)) && p.grounded && h.free()) this.begin();
  }

  /** Somebody there: everything stops. */
  private begin(): void {
    if (this.state !== 'walk') return;
    const { h } = this;
    this.state = 'talk';
    this.t = 0;
    h.talking(true);
    const a = h.arsenal;
    // A gun in his hands for this, and something in it
    a.knifeWanted = false;
    if (a.active === 'quad' || a.active === 'shotgun') a.wanted = 'rifle';
    a.refill();
    this.box.play(
      [
        { speaker: 'ASTRONAUT', text: 'Hey! Stop right there! Identify yourself!', pitch: 0.82 },
        { speaker: 'RAVI', text: 'Ravi. Dial Central.', pitch: 1 },
        { speaker: 'ASTRONAUT', text: 'Calamity only sent one man down here to collect the explosive matter.', pitch: 0.82 },
        { speaker: 'ASTRONAUT', text: 'And that\'s me.', pitch: 0.74 }
      ],
      () => {
        this.fired = 1e-4;
      },
      0.75
    );
  }

  private talk(dt: number): void {
    const { h } = this;
    const m = this.man;
    const p = h.player;
    const e = (v: number, to: number, r: number): number => v + (to - v) * Math.min(1, dt * r);
    // ---- Him: stopped, a hand up; it comes down; the gun comes out on what he says last
    m.speed = e(m.speed, 0, 8);
    this.at -= m.speed * dt * 2;
    const line = this.box.line;
    m.halt = e(m.halt, (line === 0 || line === 1) && this.t > 0.25 ? 1 : 0, 7);
    m.push = e(m.push, line === 0 || line === 1 ? 0.55 : m.draw > 0 ? 0 : 1, 5);
    if (line === 3 || this.fired > 0) m.draw = Math.min(1, m.draw + dt * 1.9);
    m.kick = e(m.kick, 0, 9);
    this.place(m.speed * dt);
    // ---- Ravi: looking at him, and in on him a bit
    const cam = p.camera;
    const at = m.group.position.clone().add(V(0, 1.35, 0));
    const eye = p.position.clone().add(V(0, 1.63, 0));
    const yaw = Math.atan2(-(at.x - eye.x), -(at.z - eye.z));
    const pitch = Math.atan2(at.y - eye.y, Math.hypot(at.x - eye.x, at.z - eye.z)) - 0.02;
    const k = Math.min(1, dt * 5.5);
    p.yaw += turn(p.yaw, yaw) * k;
    p.pitch += (pitch - p.pitch) * k;
    cam.position.lerp(eye, Math.min(1, dt * 10));
    cam.quaternion.setFromEuler(new THREE.Euler(p.pitch + Math.sin(this.t * 1.3) * 0.002, p.yaw + Math.sin(this.t * 0.9) * 0.003, 0, 'YXZ'));
    const shoved = this.fired > 0.72;
    const fov = shoved ? FOV : FOV - 46 * smooth(this.t / 1.1);
    cam.fov = e(cam.fov, fov, shoved ? 9 : 7);
    cam.updateProjectionMatrix();
    if (!this.fired) return;
    // ---- One past his ear, then his weight behind the cart, and away it goes
    const was = this.fired;
    this.fired += dt;
    const past = (s: number): boolean => was < s && this.fired >= s;
    if (past(0.3)) this.shootAt(0.34);
    if (past(0.52)) this.shootAt(-0.42);
    if (this.fired > 0.66) m.shove = Math.min(1, (this.fired - 0.66) / 0.62);
    if (this.fired > 0.66) m.push = e(m.push, 1, 16);
    if (past(0.93)) {
      this.state = 'coming';
      this.t = 0;
      this.gap = Math.max(8, (this.cartAt - h.way.nearest(p.position.x, p.position.z).i) / 2);
      this.cartV = this.gap * 0.3;
      cam.fov = FOV;
      cam.updateProjectionMatrix();
      h.ctx.audio.timeSlow();
      h.talking(false);
      p.stunned = true;
      this.slow.target = CRAWL;
      this.slow.rate = 9;
      h.objective('');
      h.hint('SHOOT THE CART!', 9);
    }
  }

  /** He's not much of a shot: it cracks off the rock by Ravi's head. */
  private shootAt(off: number): void {
    const { h } = this;
    const m = this.man;
    m.kick = 1;
    const from = m.muzzle();
    const eye = h.player.camera.position;
    const r = V(1, 0, 0).applyQuaternion(h.player.camera.quaternion);
    const past = eye.clone().addScaledVector(r, off).add(V(0, 0.1, 0));
    const dir = past.sub(from).normalize();
    h.flash.flash(from, 14);
    h.particles.muzzleFlash(from, dir);
    h.particles.tracer(from, eye.clone().addScaledVector(r, off * 1.6).addScaledVector(dir, 2), 0xffe0b0);
    h.ctx.audio.npcPistol(from.distanceTo(eye) * 0.5);
    h.particles.concreteChips(eye.clone().addScaledVector(r, Math.sign(off) * 1.1).addScaledVector(dir, -0.9), r.multiplyScalar(-Math.sign(off)), 0x6a6878);
    h.shake(0.35);
  }

  // ------------------------------------------------------------ the cart

  private coming(dt: number): void {
    const { h } = this;
    const p = h.player;
    const pp = p.position;
    if (!p.alive) return;
    // (rooted: there's no getting out of the way of it in here)
    p.stunned = true;
    this.cartV += this.gap * 0.2 * dt;
    const d = this.cartV * dt;
    const { s, i } = h.way.nearest(pp.x, pp.z);
    this.cartAt -= d * 2;
    const side = -(pp.x - s.p.x) * s.t.z + (pp.z - s.p.z) * s.t.x;
    const left = Math.max(0.5, (this.cartAt - i) / 2);
    this.cartSide += (side - this.cartSide) * Math.min(1, (d / left) * 1.4);
    const bump = Math.sin(this.cartAt * 1.7) * 0.05 + Math.sin(this.cartAt * 4.3) * 0.025;
    this.seatCart(this.cartAt, this.cartSide, this.toward(this.cartAt) + bump * 1.6);
    const g = this.cart.group;
    g.rotation.z = bump * 0.8;
    g.position.y += Math.abs(bump) * 0.35;
    this.cart.roll(d);
    if (Math.random() < dt * 70) h.drops.burst(g.position.clone().add(V((Math.random() - 0.5) * 0.7, 0.9, 0)), V(0, 0.4, 0), 1, 1.4, 0xa8ff3a);
    const gap = Math.hypot(g.position.x - pp.x, g.position.z - pp.z);
    if (gap < 1.75) {
      this.blow(true);
      p.stunned = false;
      p.kill('THE EXPLOSIVE MATTER', g.position.clone());
    }
  }

  /** One of Ravi's has found something of theirs. True if it's dealt with. */
  shot(obj: THREE.Object3D | undefined, at: THREE.Vector3, dir: THREE.Vector3): boolean {
    if (!obj || (!obj.userData.cart && !obj.userData.spaceman)) return false;
    // (one down there before they've met: that's him seen. From right back up the cave it's only a noise)
    if (this.state === 'walk') {
      if (at.distanceTo(this.h.player.position) < 18) this.heard = true;
      return true;
    }
    if (this.state !== 'coming') return false;
    if (obj.userData.cart) {
      this.blow(false);
      return true;
    }
    if (obj.userData.spaceman) {
      this.h.drops.burst(at, dir.clone().negate(), 10, 2, 0x7a0a0a);
      if (!this.manFall) {
        this.h.ctx.audio.enemyGrunt('oof');
        this.fell(1.2);
      }
      return true;
    }
    return false;
  }

  /** Him, off his feet and `far` metres on down the passage. */
  private fell(far: number): void {
    const at = this.at + far * 2;
    this.manFall = { from: this.man.group.position.clone(), to: this.on(at, 0.5), t: 0 };
    this.at = at;
    this.man.hit.position.y = -50;
    // (still facing Ravi: over backwards)
    this.man.back = Math.cos(turn(this.manYaw, this.toward(this.at))) > 0;
  }

  private blow(onHim: boolean): void {
    const { h } = this;
    const p = h.player;
    const au = h.ctx.audio;
    const g = this.cart.group;
    const at = g.position.clone().add(V(0, 0.7, 0));
    const d = at.distanceTo(p.camera.position);
    const back = p.position.clone().sub(g.position).setY(0).normalize();
    this.state = 'bang';
    this.t = 0;
    this.cart.blow();
    this.cart.hit.position.y = -50;
    g.rotation.z = 0;
    h.hint('', 0);
    // ---- It goes: green in the heart of it, and the green of it thrown over everything
    const floor = g.position.y;
    const roof = h.way.arch(g.position.x, g.position.z);
    h.particles.blast(at, back.clone().multiplyScalar(-0.35).add(V(0, 0.25, 0)), 3.6, floor, roof, true);
    h.drops.burst(at, V(0, 0.5, 0), 130, 8.5, 0xa8ff3a);
    h.glow.color.setHex(0xd2ff8a);
    h.glow.position.copy(at).add(V(0, 0.9, 0));
    h.glow.intensity = 150;
    au.explosion(d * 0.6);
    h.shake(1.7);
    if (!this.manFall) this.fell(Math.max(2.5, 6.5 - this.man.group.position.distanceTo(at) * 0.35));
    if (onHim) {
      this.slow.target = 1;
      this.slow.rate = 14;
      return;
    }
    // Held in it a moment, and then it's all at once
    this.slow.target = 0.16;
    this.slow.rate = 30;
    p.boost.copy(back).multiplyScalar(d < 6 ? 5 : 2.5);
    this.front = this.h.way.nearest(p.position.x, p.position.z).i - 15;
    // (nothing to come down that's already behind where it starts)
    this.next = 0;
    while (this.next < h.falls.length && h.falls[this.next].i < this.front - 4) this.next++;
  }

  // ------------------------------------------------------------ the roof

  private static readonly m = new THREE.Matrix4();
  private static readonly q = new THREE.Quaternion();
  private static readonly v = new THREE.Vector3();
  private static readonly sc = new THREE.Vector3();
  private static readonly ax = new THREE.Vector3();

  private cave(dt: number): void {
    const { h } = this;
    const p = h.player;
    const au = h.ctx.audio;
    if (this.state === 'bang') {
      this.clock += this.real;
      if (this.clock > 0.42 && this.slow.target < 1) {
        this.slow.target = 1;
        this.slow.rate = 6;
        p.stunned = false;
      }
      if (this.t < 0.3 || !p.alive) return;
      this.state = 'run';
      this.t = 0;
      h.rocks.visible = true;
      au.wallCollapse();
      this.rumble = au.rumbleLoop();
      h.objective('THE ROOF\'S COMING DOWN — GET OUT');
      return;
    }
    const t = this.t;
    const S = h.way.samples;
    const me = h.way.nearest(p.position.x, p.position.z).i;
    this.rumble?.set(Math.min(1, 0.4 + t * 0.8));
    h.shake(t < HOLDS ? 0.5 : 0.3);
    if (t > HOLDS) this.front += FALL_SPEED * 2 * dt;
    // ---- Each piece let go as it gets to it, dust where it lands
    while (this.next < h.falls.length && h.falls[this.next].i < this.front) {
      if (!this.early.has(this.next)) this.falling.push({ f: h.falls[this.next], k: this.next, t: 0 });
      this.next++;
    }
    // ---- And here and there up ahead: off to one side of him, big enough to see coming
    this.loose -= dt;
    if (this.loose <= 0 && p.alive) {
      this.loose = 0.2 + Math.random() * 0.16;
      for (let n = 0; n < 24; n++) {
        const k = this.next + Math.floor(Math.random() * (h.falls.length - this.next));
        const f = h.falls[k];
        if (!f || this.early.has(k) || f.s < 0.45 || f.s > 1.2) continue;
        const { s, i } = h.way.nearest(f.to.x, f.to.z);
        const off = Math.hypot(f.to.x - s.p.x, f.to.z - s.p.z);
        if (i < me + 9 || i > me + 26 || off < 1.35) continue;
        this.early.add(k);
        // (nothing under it yet: right down to the floor)
        this.falling.push({ f: { ...f, to: f.to.clone().setY(h.way.floor(f.to.x, f.to.z) + f.s * 0.3) }, k, t: 0 });
        break;
      }
    }
    const { m, q, v, sc, ax } = CaveAmbush;
    for (let n = this.falling.length - 1; n >= 0; n--) {
      const e = this.falling[n];
      e.t += dt;
      const { f } = e;
      const H = f.from.y - f.to.y;
      const y = Math.max(f.to.y, f.from.y - 7 * e.t * e.t);
      q.setFromAxisAngle(ax.set(Math.sin(e.k), 0.3, Math.cos(e.k)).normalize(), ((y - f.to.y) / H) * 2.4).multiply(f.q);
      h.rocks.setMatrixAt(e.k, m.compose(v.set(f.to.x, y, f.to.z), q, sc.setScalar(f.s)));
      if (y > f.to.y) continue;
      this.falling.splice(n, 1);
      const near = Math.max(0, 1 - f.to.distanceTo(p.position) / 14);
      h.shake(0.2 + f.s * 0.35 * near);
      h.particles.dust(v.set(f.to.x, f.to.y + 0.2, f.to.z), 1.4 + f.s * 1.8, 1.5);
      if (e.k % 17 === 7) au.wallCollapse();
    }
    h.rocks.instanceMatrix.needsUpdate = true;
    // ---- Grit off the roof over him, and the dust of it rolling up behind
    this.grit -= dt;
    if (this.grit <= 0) {
      this.grit = 0.16;
      const a = Math.random() * 6.28;
      const x = p.position.x + Math.cos(a) * 1.5;
      const z = p.position.z + Math.sin(a) * 1.5;
      h.particles.dust(v.set(x, h.way.arch(x, z) - 0.4, z), 0.7, 1);
      const b = Math.max(0, Math.min(S.length - 1, Math.round(this.front - 1)));
      if (t > HOLDS) h.particles.dustPuff(v.copy(S[b].p).add(V(0, 1.2, 0)), S[b].t, 1.5, S[b].p.y);
    }
    if (!p.alive) return;
    if (t > HOLDS && this.front > me + 1) {
      p.kill('THE ROOF OF THE CAVE', S[Math.max(0, me - 4)].p.clone().add(V(0, 2.4, 0)));
      return;
    }
    if (me >= h.out) {
      this.state = 'gone';
      h.leave();
    }
  }
  private clock = 0;

  /** Him: about, and away up the passage; or on his face where it threw him. */
  private flee(dt: number): void {
    const m = this.man;
    if (this.manFall) {
      const F = this.manFall;
      F.t += dt;
      const T = 0.62;
      const k = Math.min(1, F.t / T);
      m.group.position.lerpVectors(F.from, F.to, 1 - (1 - k) * (1 - k));
      m.group.position.y += Math.sin(Math.PI * k) * 0.8;
      m.down = smooth(k * 1.25);
      m.speed = 0;
      if (F.t < T + 0.1) m.pose();
      return;
    }
    if (this.state !== 'coming') return;
    m.shove = Math.min(1, m.shove + dt / 0.62);
    if (m.shove > 0.7) {
      m.push = Math.max(0, m.push - dt * 7);
      m.run = Math.min(1, m.run + dt * 3);
      this.manYaw += turn(this.manYaw, this.toward(this.at) + Math.PI) * Math.min(1, dt * 7);
      m.speed += (5.4 - m.speed) * Math.min(1, dt * 2.6);
      const d = m.speed * Math.max(0, -Math.cos(turn(this.manYaw, this.toward(this.at)))) * dt;
      this.at += d * 2;
      m.step += d;
    }
    this.on(this.at, 0, m.group.position);
    m.group.rotation.y = this.manYaw;
    m.group.visible = this.at < this.h.way.samples.length - 6;
    m.pose();
  }

  dispose(): void {
    this.slow.reset();
    this.rumble?.stop();
    this.box.destroy();
    this.cart.dispose();
  }
  /** The noise of it, let go when he's well out. */
  hush(): void {
    this.rumble?.stop();
    this.rumble = null;
  }
}
const GREEN = new THREE.Color(0x9dff4a);
const FIRE = new THREE.Color(0xff9a3c);
