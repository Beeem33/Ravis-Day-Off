import * as THREE from 'three';
import type { GameContext } from '../main';
import { Events } from '../core/EventBus';
import { AIR } from '../environment/AlienAir';
import { GripFlesh } from '../environment/GripFlesh';
import { SinkholeBuilder, type SinkExtras } from '../environment/SinkholeBuilder';
import type { Level16Data } from '../environment/Level16Builder';
import { DAIS, DENS, GATE, LEDGES, REF, SUN, TOP, angleOf, floorY, holeAt, moonAt, onSurface, polar, sinkCeiling, sinkConfine, sinkGround, sinkNormal, smooth, upTunnel, SEALED, WAY_IN, wallFace } from '../environment/SinkholeWorld';
import { Hound } from '../entities/AlienCreatures';
import { Crawler } from '../entities/Crawler';
import { Drifter, Flock } from '../entities/Drifter';
import { GrabTongue } from '../entities/GrabTongue';
import { Gulper } from '../entities/Gulper';
import { Gush, Guts } from '../entities/Guts';
import { AnkleCoil, Latcher } from '../entities/Latcher';
import { RaviVisual, type RaviRig } from '../entities/RaviVisual';
import { dressSuitLegs } from '../entities/SuitDress';
import { ACID_G, Level16Scene, type Hit, type World16 } from './Level16Scene';

/**
 * SinkholeScene — Level 16, part 3: out of the cave and there's a hole in the
 * planet, and he's at the bottom of it.
 *
 * The pressure gun won't get him up it. Knots of raw flesh grow on horns of
 * rock out over the drop: the grabber's tongue takes hold of those, and hauls
 * him (hold; SPACE to leap off). One's sealed in resin; one opens and shuts;
 * one only opens in the light, and there isn't any till he lets it in.
 *
 *  The floor    two gulpers, maws, the first grip
 *  Ledge 1      hounds out of the den in it
 *  Ledge 2      a gulper and two hounds at each other: it eats one, and brings it up again
 *  Ledge 3      behind the falls: what's in the hole there has him by the ankle; what's over it lands on his face
 *  Ledge 4      out over the drop by two grips, one after the other; everything that roosts in there comes out past him
 *  Ledge 5      shoot down the mat of roots, let the moon in
 *  Ledge 6      crawlers at a gulper; then across the hole under the belly of the drifter
 *  Ledge 7      the last of them, two grips, and out over the rim
 *  The surface  a trail of lamps across it to a shed; its doors open and its ring's up by the time he's there
 */

type Level = Level16Data & SinkExtras;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const ease = (x: number): number => smooth(0, 1, x);
/** The ledges by number (0 the floor), how high each is. */
const HIGH = [0, 17, 35, 37.3, 57, 79, 90, 94, TOP];
/** How far from a grip he hangs, and how fast it hauls him there. */
const HANG = 2.3;
const REEL = 14.5;
const GRAV = 10.5;
const HOUND_BLOOD = 0x9ad02a;
const RED = 0x8a0a14;
const WHITE = new THREE.Color(1, 1, 1);
/** F presses: to cut through what's got his ankle; to be done with the thing on his face. */
const CUTS = 9;
const STABS = 12;

const LIE: World16 = {
  groundY: sinkGround,
  inLake: () => false,
  inCave: () => false,
  outside: () => -1,
  solid: () => false,
  confine: sinkConfine,
  normal: sinkNormal,
  floorY
};

interface Hang {
  f: GripFlesh;
  /** How much of the tongue's out. */
  len: number;
  t: number;
  v: THREE.Vector3;
  was: THREE.Vector3;
  pivot: THREE.Vector3;
  stuck: number;
  /** He clicked and didn't hold: it holds on by itself. */
  tap: boolean;
  /** The button, last frame. */
  down: boolean;
}

/** Two kinds of thing at each other, until one of them's finished or he's noticed. */
interface Brawl {
  kind: 'eats' | 'eaten';
  g: Gulper;
  a: Hound;
  b: Hound;
  home: THREE.Vector3;
  ledge: number;
  /** Not started till he's there to see it (−1). */
  t: number;
  seen: number;
  step: number;
  chews: number;
  /** What A and B are doing: from, to, and how far through. */
  aFrom: THREE.Vector3;
  bFrom: THREE.Vector3;
  over: boolean;
}

export class SinkholeScene extends Level16Scene {
  private get L(): Level {
    return this.level as Level;
  }
  private grips: GripFlesh[] = [];
  private gripHits = new Map<THREE.Object3D, GripFlesh>();
  private chase: GripFlesh | null = null;
  private aimed: GripFlesh | null = null;
  private hang: Hang | null = null;
  /** Since he was last on the end of the tongue. */
  private loosed = 99;
  /** The one he's just let go of: out of the tongue's way for a moment, so it takes the next and not the same again (unless he's clicked again since: then he means it). */
  private left: { f: GripFlesh; ball: THREE.Object3D | null; again: boolean } | null = null;

  private stock = { hound: [] as Hound[], crawler: [] as Crawler[], gulper: [] as Gulper[] };
  private brawls: Brawl[] = [];
  private bursting: { h: Gulper; t: number }[] = [];
  private guts!: Guts;
  private heartOut: { m: THREE.Mesh; t: number } | null = null;

  private drifter!: Drifter;
  private ride!: GripFlesh;
  private flocks: Flock[] = [];
  private wind: { set(k: number): void; setRush(k: number): void; stop(): void } | null = null;

  private knots: { mesh: THREE.Mesh; at: THREE.Vector3; hp: number }[] = [];
  private matFall = -1;
  private moonIn = 0;

  private done = new Set<string>();
  private falling = 0;
  private ledge = 0;

  constructor(ctx: GameContext, from = 0) {
    super(ctx, from, 3);
    this.reach = 36;
    this.armsOnTheRun = true;
  }

  // ============================================================ setting it up

  protected lie(): World16 {
    return LIE;
  }
  protected makeLevel(): Level16Data {
    return new SinkholeBuilder().build();
  }
  protected clearOfRock(p: THREE.Vector3): boolean {
    REF.y = p.y;
    const r = Math.hypot(p.x, p.z);
    return r < wallFace(angleOf(p.x, p.z), p.y).r - 0.4 && p.y > sinkGround(p.x, p.z) - 0.05;
  }

  enter(): void {
    super.enter();
    const p = this.player;
    p.noLift = 1.2;
    p.ground = (x, z) => {
      REF.y = p.position.y;
      return sinkGround(x, z);
    };
    p.ceiling = (x, z) => {
      REF.y = p.position.y;
      return sinkCeiling(x, z);
    };
    this.wind = this.ctx.audio.windLoop(0.5);
  }

  private settling: { stop(): void } | null = null;

  exit(): void {
    this.settling?.stop();
    this.wind?.stop();
    this.wind = null;
    this.home.hum?.stop();
    this.home.hum = null;
    super.exit();
  }

  protected checkpointPose(c: number): { pos: THREE.Vector3; yaw: number } {
    const at = (deg: number, r: number, k: number, look: THREE.Vector3): { pos: THREE.Vector3; yaw: number } => {
      const p = polar(deg, r, HIGH[k]);
      REF.y = HIGH[k] + 0.5;
      p.y = sinkGround(p.x, p.z);
      return { pos: p, yaw: Math.atan2(-(look.x - p.x), -(look.z - p.z)) };
    };
    switch (c) {
      case 1:
        return at(14, 24.6, 1, polar(344, 19.2));
      case 2:
        return at(344, 23.6, 2, polar(318, 25));
      case 3:
        return at(259, 25.4, 3, polar(234, 17.6));
      case 4:
        return at(190, 25, 4, polar(209, 19.8));
      case 5:
        return at(217, 25, 5, polar(196, 18));
      case 6:
        return at(177.5, 26, 6, polar(160, 22));
      case 7:
        return at(53, 25.4, 7, polar(20, 23));
      case 8:
        return at(10.5, 37.5, 8, V(56, 0, 9.6));
      default:
        return this.level.start;
    }
  }

  protected setupWorld(): void {
    const L = this.L;
    const S = this.scene;
    this.introDone = true;
    S.remove(this.boss.group);
    this.boss.alive = false;
    this.boss.deadT = 99;
    this.harvested = true;
    this.giveArms();
    this.packs = [];
    Object.assign(this.particles.dustTint, { r: 0.2, g: 0.21, b: 0.3 });

    // ---- The moon, in over the open side of it. (The rock and the plants have it laid on them already: this is for
    // him, and what moves, and only as much of it as gets to where he is)
    this.moon.color.set(0xbcd8ff);
    this.moon.intensity = 0;
    this.moon.position.copy(SUN).multiplyScalar(150);
    this.hemi.color.set(0x7e86c4);
    this.hemi.groundColor.set(0x3a3048);
    this.hemi.intensity = 0.7;
    // What there is of the rest of it where he is
    this.fill = new THREE.DirectionalLight(0xffffff, 0);
    S.add(this.fill, this.fill.target);
    this.portalLight.intensity = 0;
    this.portalLight.position.set(0, -500, 0);

    // ---- What the tongue can take hold of
    const ball = new THREE.SphereGeometry(0.85, 12, 8);
    const none = new THREE.MeshBasicMaterial({ visible: false });
    for (const g of L.grips) {
      const f = new GripFlesh(g.kind, g.at, g.n);
      S.add(f.group);
      this.grips.push(f);
      const h = new THREE.Mesh(ball, none);
      h.position.copy(f.at);
      S.add(h);
      h.updateMatrixWorld(true);
      L.shootables.push(h);
      this.gripHits.set(h, f);
    }
    // Round the shaft from the sixth ledge, through the moon, to the seventh
    this.drifter = new Drifter([
      [160, 13.6, 55.0], [195, 12.6, 55.8], [235, 12.4, 57.0], [275, 12.8, 57.4], [320, 13.2, 56.6], [0, 13.6, 56.0], [32, 13.8, 55.6], [75, 12.2, 56.2], [118, 12.4, 55.6]
    ].map(([a, r, y]) => polar(a, r, y + 44)));
    S.add(this.drifter.group);
    this.ride = new GripFlesh('plain', V(0, 0, 0), V(0, -1, 0));
    this.ride.group.position.copy(Drifter.BELLY);
    this.drifter.group.add(this.ride.group);
    this.grips.push(this.ride);
    this.flocks = [new Flock(40, V(4, 50, -6), 13, 0x2a7cff), new Flock(26, V(-3, 86, 4), 11, 0x8a4aff), new Flock(22, V(20, 128, -20), 26, 0x4a6cff)];
    // (at home till he comes up over their doorstep)
    this.roost = new Flock(54, V(0, -200, 0), 1.6, 0x1ec8d8);
    S.add(this.roost.mesh);
    for (const f of this.flocks) S.add(f.mesh);

    // ---- What lives in it, made now and kept out of sight
    const park = <T extends Hound>(h: T): T => {
      h.group.position.set(0, -200, 0);
      h.group.visible = false;
      S.add(h.group);
      return h;
    };
    for (let i = 0; i < 7; i++) this.stock.hound.push(park(new Hound()));
    for (let i = 0; i < 6; i++) this.stock.crawler.push(park(new Crawler()));
    // (big ones, and one gone off colour, wherever they're wanted: made to size)
    for (const [s, t] of [[1.55, 0xc8b46a], [1.1, 0x7fd8a0], [1.2, 0xb488d8], [1.45, 0x7fd8a0], [1.15, 0x86c8e0], [0.95, 0x7fd8a0]] as const) this.stock.gulper.push(park(new Gulper(s, t)));
    this.guts = new Guts(4);
    this.guts.onLand = (at) => {
      this.ctx.audio.gooSplat(at.distanceTo(this.player.position));
      this.groundSplat(at.clone().setY(at.y + 0.2), 0.7 + Math.random() * 0.5, 'pool');
    };
    S.add(this.guts.group);
    this.buildAnkle();
    this.buildLatch();
    this.knots = L.mat.knots.slice();
    for (const k of this.knots) if (!L.shootables.includes(k.mesh)) L.shootables.push(k.mesh);

    // ---- What's already behind him
    const cp = this.checkpoint;
    if (cp >= 1) this.done.add('floor');
    if (cp >= 2) {
      this.grip('crust').sealed = false;
      this.done.add('dogs');
    }
    if (cp >= 3) for (const k of ['brawl1', 'hole', 'latch']) this.done.add(k);
    if (cp >= 5) this.done.add('roost');
    if (cp >= 6) this.letMoonIn(true);
    if (cp >= 7) this.done.add('brawl2');
    this.ledge = cp;
    this.populate();
    this.fadeEl.style.transition = 'none';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    this.later(0.15, () => {
      this.fadeEl.style.transition = 'opacity 1.8s';
      this.fadeEl.style.opacity = '0';
    });
    // Just out from under it: the last of the roof still settling behind him, the dust of it hanging
    if (cp === 0) {
      const at = WAY_IN.samples[SEALED + 1].p;
      const rumble = this.ctx.audio.rumbleLoop();
      for (let i = 0; i < 14; i++)
        this.later(0.05 + i * 0.2, () => {
          rumble.set(0.7 * (1 - i / 13));
          this.shake = Math.max(this.shake, 0.4 * (1 - i / 10));
          this.particles.dustPuff(V(at.x + Math.random() - 0.5, 0.8 + Math.random() * 1.6, at.z + Math.random() - 0.5), WAY_IN.samples[SEALED].t, 1.3 - i * 0.05, 0);
        });
      this.later(3.4, () => {
        rumble.stop();
        this.settling = null;
      });
      this.settling = rumble;
    }
    // (nothing on the screen tells him what to do down here: not a word of it)
    this.hud.setPrompt = () => undefined;
    this.ctx.uiRoot.querySelector('.hud-bottom')?.remove();
  }

  private populate(): void {
    if (!this.done.has('floor')) {
      this.put('gulper', 206, 13.5, 0.5, 5);
      this.put('gulper', 322, 15, 0.5, 1);
    }
    if (!this.done.has('brawl1')) this.stageBrawl('eats', 2, 322, 25.2, 0, 'hound');
    if (!this.done.has('brawl2')) this.stageBrawl('eaten', 6, 160, 25.4, 2, 'crawler');
    if (this.checkpoint < 5) this.put('gulper', 168, 27, HIGH[4], 4);
    if (this.checkpoint < 8) {
      this.put('gulper', 15.5, 27, HIGH[7], 3);
      // (put back here, he's stood where one of them would have been)
      this.put('hound', this.checkpoint === 7 ? 9 : 46, 28.6, HIGH[7]);
      this.put('hound', 23, 28.4, HIGH[7]);
    }
  }

  private grip(kind: GripFlesh['kind']): GripFlesh {
    return this.grips.find((f) => f.kind === kind)!;
  }

  /** One of the stock out at (deg, r) on the ledge about `y` high. */
  private put(kind: 'hound' | 'crawler' | 'gulper', deg: number, r: number, y: number, which = -1): Hound {
    const s = this.stock[kind] as Hound[];
    const h = which >= 0 ? s[which] : (s.pop() ?? (kind === 'crawler' ? new Crawler() : new Hound()));
    const at = polar(deg, r, y);
    REF.y = y + 0.8;
    at.y = sinkGround(at.x, at.z);
    h.group.position.copy(at);
    h.group.visible = true;
    h.yaw = Math.atan2(-at.x, -at.z);
    h.group.rotation.y = h.yaw;
    h.state = 'lurk';
    h.stateT = 0;
    if (h instanceof Crawler) h.mode = 'floor';
    this.scene.add(h.group);
    this.hounds.push(h);
    this.houndHits.push(...h.hitboxes);
    return h;
  }

  /** One of the crawlers, let go of the rock overhead. */
  private dropIn(deg: number, r: number, ledge: number): void {
    const h = this.put('crawler', deg, r, HIGH[ledge]) as Crawler;
    h.group.position.y += 9;
    h.mode = 'drop';
    h.modeT = 0;
    h.vy = -2;
    h.roll = Math.PI;
  }

  protected warmExtras(): THREE.Object3D[] {
    return [];
  }

  // ============================================================ where he is

  /** The ledge he's on (0 the floor, 8 the surface). */
  private ledgeOf(p: THREE.Vector3): number {
    const a = angleOf(p.x, p.z);
    if (p.y > TOP - 2.5) return 8;
    for (const [k, l] of [[1, 0], [2, 1], [2, 2], [3, 3], [4, 4], [5, 5], [6, 6], [7, 7]]) {
      const L = LEDGES[l];
      if (Math.abs(p.y - L.y) < 2.2 && a > L.a0 - 2 && a < L.a1 + 2 && Math.hypot(p.x, p.z) > L.r - 4) return k;
    }
    return 0;
  }

  protected updateCheckpoints(): void {
    const p = this.player;
    if (!p.alive || this.phase !== 'play' || this.busyWith) return;
    const pp = p.position;
    if (p.grounded) this.ledge = this.ledgeOf(pp);
    const l = this.ledge;
    if (p.grounded && l > this.checkpoint && (l < 8 || Math.hypot(pp.x, pp.z) > 30.5)) {
      // (the third's only counted once he's through what's on it)
      if (l !== 3 || this.done.has('latch')) {
        this.checkpoint = l;
      }
    }
    // Off the ledges: from the first it's only a walk back; higher, he's put back where he was
    if (this.falling > 0) return;
    const floor = HIGH[this.checkpoint];
    if (this.checkpoint >= 2 && !this.hang && pp.y < floor - 8) this.fallBack();
  }

  private fallBack(): void {
    const p = this.player;
    this.falling = 1.1;
    this.fadeEl.style.transition = 'opacity 0.3s';
    this.fadeEl.style.background = '#000';
    this.fadeEl.style.opacity = '1';
    this.ctx.audio.kickWhoosh();
    this.later(0.42, () => {
      if (!p.alive) return;
      const s = this.checkpointPose(this.checkpoint);
      p.position.copy(s.pos).add(V(0, 0.05, 0));
      p.yaw = s.yaw;
      p.pitch = 0;
      p.velocity.set(0, 0, 0);
      p.boost.set(0, 0, 0);
      this.ctx.audio.bodyThud(0);
      this.shake = 0.8;
      if (p.health > 1) p.hit('THE DROP');
      this.fadeEl.style.transition = 'opacity 0.6s';
      this.fadeEl.style.opacity = '0';
    });
  }

  /** No hints, and no orders: he finds his own way out. */
  protected hint(): void {}
  protected setObjective(): void {}

  /** With something on him, whatever he hits hits it. */
  update(dt: number, time: number): void {
    const held = this.seizedBy || this.hole?.stage === 'drag' || this.latch?.stage === 'stab';
    if (held && this.ctx.input.anyPress()) this.ctx.input.press('KeyF');
    super.update(dt, time);
  }

  // ============================================================ the grips

  protected gripAimed(o: THREE.Vector3, dir: THREE.Vector3, clear: number): THREE.Vector3 | null {
    this.aimed = null;
    if (this.busyWith) return null;
    let score = 1;
    const v = new THREE.Vector3();
    for (const f of this.grips) {
      if (this.hang?.f === f || (this.left?.f === f && !this.left.again)) continue;
      v.subVectors(f.at, o);
      const along = v.dot(dir);
      if (along < 1.5 || along > this.reachOf(f, o)) continue;
      const off = v.addScaledVector(dir, -along).length() / (1.0 + along * 0.035);
      if (off >= score) continue;
      const to = f.at.clone().sub(o);
      const far = to.length();
      if (this.rockBetween(o, to.divideScalar(far), far - 1.3)) continue;
      score = off;
      this.aimed = f;
    }
    // (a creature nearer than it, and nearer the crosshair: that's what he's after)
    if (this.aimed) {
      const h = this.houndUnderAim(o, dir, clear);
      if (h) {
        const to = this.midOf(h, v).sub(o);
        const d = to.length();
        if (d < this.aimed.at.distanceTo(o) && to.angleTo(dir) < this.aimed.at.clone().sub(o).angleTo(dir) + 0.02) this.aimed = null;
      }
    }
    return this.aimed ? this.aimed.at.clone() : null;
  }

  /** Rock in the way: the walls, the ledges, the mat. Not the ribs he's looking out between, or a root: the tongue finds its way round those. */
  private rockBetween(o: THREE.Vector3, dir: THREE.Vector3, far: number): boolean {
    const solid = this.level.shootables.filter((m) => !this.gripHits.has(m) && !/^(bones|roots|drips|horn)/.test(m.name));
    this.raycaster.set(o, dir);
    this.raycaster.far = far;
    return this.raycaster.intersectObjects(solid, false).length > 0;
  }

  /** How far off he can take hold of it: the first of them, up from the floor, from anywhere down there he can see it. */
  private reachOf(f: GripFlesh, from: THREE.Vector3): number {
    return f === this.grips[0] && from.y < f.at.y ? 64 : this.reach;
  }

  protected gripTaken(a: THREE.Vector3): boolean {
    const T = this.tongue;
    if (a.distanceToSquared(T.from) < 1e-4) this.chase = this.aimed;
    const f = this.chase;
    if (!f) return false;
    const { input } = this.ctx;
    if (!this.player.alive || this.busyWith) {
      this.chase = null;
      T.state = 'back';
      return true;
    }
    // Straight at it from the mouth of the arm, every frame, wherever he and it have got to since: it can't miss.
    // (Steered by where its tip was, it swung wide of it when he moved, and the wilder the more frames there were.)
    const to = f.at.clone().sub(T.from);
    const d = to.length();
    T.dir.copy(to.divideScalar(Math.max(d, 1e-3)));
    if (T.len < d - 0.35) {
      T.tip.copy(T.from).addScaledVector(T.dir, T.len);
      return true;
    }
    T.len = d;
    this.chase = null;
    if (!f.ready) {
      // Shut: it slides off
      T.state = 'back';
      T.tip.copy(f.at);
      this.ctx.audio.squelchPop();
      this.drops.burst(f.at, V(0, -1, 0), 8, 1.6, f.sealed ? 0xd08a20 : 0x8a2a4a);
      return true;
    }
    T.state = 'hold';
    T.tip.copy(f.at);
    f.taken = true;
    const p = this.player;
    const from = this.chest();
    this.hang = { f, len: from.distanceTo(f.at), t: 0, v: V(p.velocity.x + p.boost.x, p.velocity.y, p.velocity.z + p.boost.z), was: p.position.clone(), pivot: f.at.clone(), stuck: 0, tap: !input.mouseHeld, down: true };
    this.ctx.audio.houndBite(2);
    this.ctx.audio.squelchPop();
    this.shake = Math.max(this.shake, 0.35);
    this.drops.burst(f.at, V(0, -1, 0), 14, 2.4, 0xc04a6a);
    return true;
  }

  private chest(): THREE.Vector3 {
    return this.player.position.clone().add(V(0, 1.35, 0));
  }

  private letGo(leap: boolean): void {
    const H = this.hang;
    if (!H) return;
    const p = this.player;
    this.hang = null;
    H.f.taken = false;
    this.comeBack();
    let ball: THREE.Object3D | null = null;
    for (const [o, f] of this.gripHits) if (f === H.f) ball = o;
    if (ball) {
      ball.position.y = -500;
      ball.updateMatrixWorld(true);
    }
    this.left = { f: H.f, ball, again: false };
    this.drifter.load = 0;
    if (this.tongue.state === 'hold') this.tongue.state = 'back';
    p.stunned = false;
    p.gravity = GRAV;
    const v = H.v;
    if (leap) {
      const d = p.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
      // (some of the swing with him, if it's going his way)
      const along = THREE.MathUtils.clamp(v.x * d.x + v.z * d.z, 0, 4);
      v.set(d.x * (7.8 + along * 0.5), 6.0, d.z * (7.8 + along * 0.5));
      this.ctx.audio.kickWhoosh();
      this.ctx.audio.effortGrunt(0.7);
    }
    p.velocity.set(0, Math.min(v.y, 7), 0);
    p.boost.set(v.x, 0, v.z);
  }

  private comeBack(): void {
    const l = this.left;
    if (!l) return;
    this.left = null;
    if (!l.ball) return;
    l.ball.position.copy(l.f.at);
    l.ball.updateMatrixWorld(true);
  }

  /** On the end of it: hauled in, then hanging, swinging. */
  protected beforeMove(dt: number): void {
    const p = this.player;
    REF.y = p.position.y;
    if (this.busyWith) {
      this.handsFull = 1;
      p.stunned = true;
    }
    const H = this.hang;
    const { input } = this.ctx;
    this.loosed += dt;
    if (this.left && !input.mouseHeld) this.left.again = true;
    if (this.left && (this.loosed > 0.9 || p.grounded)) this.comeBack();
    if (!H) {
      // Off one and holding on for the next: it goes for whatever he's looking at as soon as it can
      if (this.loosed < 2.6 && !p.grounded && input.mouseHeld && this.tongue.state === 'idle' && this.gripAimed(p.camera.position, p.camera.getWorldDirection(new THREE.Vector3()), this.reach + 4)) this.lmbWas = false;
      return;
    }
    this.loosed = 0;
    // (clicked, not held: it keeps its hold till he leaps, or clicks on another of them)
    const on = H.tap && input.mouseHeld && !H.down && !!this.gripAimed(p.camera.position, p.camera.getWorldDirection(new THREE.Vector3()), this.reach + 4);
    H.down = input.mouseHeld;
    if (!p.alive || this.tongue.state !== 'hold' || (!input.mouseHeld && !H.tap) || on || this.phase !== 'play') {
      this.letGo(false);
      return;
    }
    if (H.t > 0.25 && input.wasPressed('Space')) {
      this.letGo(true);
      return;
    }
    H.t += dt;
    p.stunned = true;
    p.gravity = 0;
    // What he actually did last frame, rock and all
    const pos = p.position;
    const real = pos.clone().sub(H.was).divideScalar(Math.max(dt, 1e-3));
    if (H.t > dt * 1.5 && real.lengthSq() < 900) H.v.copy(real);
    H.was.copy(pos);
    const v = H.v;
    const pv = H.f.at.clone().sub(H.pivot).divideScalar(Math.max(dt, 1e-3));
    if (pv.lengthSq() > 200) pv.set(0, 0, 0);
    H.pivot.copy(H.f.at);
    v.y -= GRAV * dt;
    // His weight thrown about
    const fw = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);
    const st = (input.isDown('KeyD') ? 1 : 0) - (input.isDown('KeyA') ? 1 : 0);
    const f = p.forwardDir();
    const push = H.len < HANG + 1 ? 6.5 : 3;
    v.x += (f.x * fw - f.z * st) * push * dt;
    v.z += (f.z * fw + f.x * st) * push * dt;
    const rel = v.clone().sub(pv).multiplyScalar(Math.exp(-dt * 0.5));
    v.copy(rel).add(pv);
    // The tongue: shorter all the time till he's up to it, and never longer
    const r = H.f.at.clone().sub(this.chest());
    const d = r.length();
    r.divideScalar(Math.max(d, 1e-3));
    H.len = Math.max(HANG, Math.min(H.len, d + 0.4) - REEL * ease(H.t / 0.35) * dt);
    if (d > H.len) {
      const want = Math.min(16, (d - H.len) / Math.max(dt, 1 / 120)) + pv.dot(r);
      const vr = v.dot(r);
      if (vr < want) v.addScaledVector(r, want - vr);
    }
    // Never up level with it: his head's kept out of the rock it grows on
    v.y = Math.min(v.y, Math.max(pv.y, 0) + (H.f.at.y - 2.5 - pos.y) * 10);
    // Up against the rock on the way: he fends himself off it
    if (d > HANG + 1.5 && H.t > 0.4 && real.lengthSq() < 9) {
      H.stuck += dt;
      const inward = V(-pos.x, 0, -pos.z).normalize();
      v.addScaledVector(inward, 3 + H.stuck * 10);
      v.y += 2;
    } else H.stuck = 0;
    p.velocity.set(0, v.y, 0);
    p.boost.set(v.x, 0, v.z);
    this.drifter.load = H.f === this.ride ? 1 : 0;
  }

  // ============================================================ hits

  private reuse: { hit: Hit | null } | null = null;
  protected trace(o: THREE.Vector3, dir: THREE.Vector3, far: number, creatures: boolean): Hit | null {
    if (this.reuse) {
      const h = this.reuse.hit;
      this.reuse = null;
      return h;
    }
    return super.trace(o, dir, far, creatures);
  }

  protected castBullet(o: THREE.Vector3, dir: THREE.Vector3, shooter: Parameters<Level16Scene['trace']>[3] extends boolean ? null : never): THREE.Vector3 {
    const h = this.trace(o, dir, 120, true);
    if (h?.obj) {
      const k = this.knots.find((n) => n.mesh === h.obj);
      if (k) {
        this.hurtKnot(k, h.point, dir);
        return h.point;
      }
      const f = this.gripHits.get(h.obj);
      if (f) {
        this.drops.burst(h.point, dir.clone().negate(), 8, 2.2, f.sealed ? 0xd08a20 : 0xc04a6a);
        return h.point;
      }
    }
    this.reuse = { hit: h };
    return super.castBullet(o, dir, shooter);
  }

  /** Looking right at a knot, or at flesh under resin: thrown so it gets there, however far up it is. */
  protected lobAt(from: THREE.Vector3, v: THREE.Vector3): void {
    const cam = this.player.camera;
    const eye = cam.position;
    const d = cam.getWorldDirection(new THREE.Vector3());
    let best = 0.9975;
    let at: THREE.Vector3 | null = null;
    for (const q of [...this.knots.map((k) => k.at), ...this.grips.filter((f) => f.sealed).map((f) => f.at)]) {
      const c = q.clone().sub(eye).normalize().dot(d);
      if (c > best) {
        best = c;
        at = q;
      }
    }
    if (!at) return;
    const to = at.clone().sub(from);
    const T = to.length() / 27;
    v.copy(to).divideScalar(T);
    v.y += 0.5 * ACID_G * T;
  }

  protected acidHit(s: Parameters<Level16Scene['acidHit']>[0], h: Hit, dir: THREE.Vector3): void {
    for (const f of this.grips)
      if (f.sealed && f.at.distanceTo(h.point) < 2.6 && f.burn()) {
        this.ctx.audio.fireCrackle(f.at.distanceTo(this.player.position) * 0.4);
        this.particles.smokeColumn(f.at.clone(), 0.9, 6);
      }
    for (const k of this.knots.slice()) if (k.at.distanceTo(h.point) < 1.3) this.hurtKnot(k, h.point, dir, 3);
    const obj = h.obj;
    if (obj && this.gripHits.has(obj)) {
      this.drops.burst(h.point, h.normal, 14, 2.6, 0x9aff3a);
      this.ctx.audio.gooSplat(h.point.distanceTo(this.player.position));
      return;
    }
    super.acidHit(s, h, dir);
  }

  // ============================================================ the light

  private hurtKnot(k: SinkholeScene['knots'][number], at: THREE.Vector3, dir: THREE.Vector3, n = 1): void {
    if (this.matFall >= 0) return;
    k.hp -= n;
    this.drops.burst(at, dir.clone().negate(), 16, 3, 0xffa040);
    this.ctx.bus.emit(Events.HitMarker, { lethal: k.hp <= 0 });
    this.ctx.audio.fleshHit();
    if (k.hp > 0) {
      k.mesh.scale.setScalar(0.75 + 0.08 * k.hp);
      return;
    }
    this.drops.burst(k.at, V(0, -1, 0), 40, 4, 0xffa040);
    this.ctx.audio.squelchPop();
    k.mesh.visible = false;
    this.knots.splice(this.knots.indexOf(k), 1);
    const i = this.L.shootables.indexOf(k.mesh);
    if (i >= 0) this.L.shootables.splice(i, 1);
    // It sags on what's left
    const g = this.L.mat.group;
    g.position.y -= 0.12;
    g.rotation.x += 0.05 * (this.knots.length - 1);
    this.particles.dust(k.at.clone(), 1.4, 1);
    g.updateMatrixWorld(true);
    for (const n of this.knots) n.mesh.getWorldPosition(n.at);
    if (!this.knots.length) this.letMoonIn(false);
  }

  private letMoonIn(already: boolean): void {
    this.matFall = already ? 99 : 0;
    for (const k of this.knots) k.mesh.visible = false;
    this.knots = [];
    const shy = this.grip('shy');
    if (already) {
      this.L.mat.group.visible = false;
      this.moonIn = 1;
      shy.lit = true;
      shy.open = 1;
      return;
    }
    this.ctx.audio.wallCollapse();
    this.shake = Math.max(this.shake, 0.7);
    for (let i = 0; i < 4; i++) this.particles.dust(this.L.mat.group.position.clone().add(V((Math.random() - 0.5) * 3, -0.5, (Math.random() - 0.5) * 3)), 2, 2);
    this.later(1.5, () => {
      shy.lit = true;
      this.ctx.audio.revealSting();
    });
    // Everything that likes the dark comes to see
    // (down off the rock over the far end of the ledge)
    this.later(3.0, () => this.ctx.audio.crawlerChitter(8));
    this.later(3.6, () => this.dropIn(240, 25.5, 5));
    this.later(4.3, () => this.dropIn(234, 26.5, 5));
    this.later(7.5, () => this.checkpoint === 5 && this.dropIn(238, 26, 5));
  }

  private updateMat(dt: number): void {
    this.knots.forEach((k, i) => {
      const beat = 0.5 + 0.5 * Math.sin(this.t * 2.6 + i * 1.9);
      (k.mesh.material as THREE.MeshPhysicalMaterial).emissiveIntensity = 1.1 + 1.5 * beat;
      const halo = k.mesh.children[0] as THREE.Sprite;
      (halo.material as THREE.SpriteMaterial).opacity = 0.3 + 0.4 * beat;
    });
    if (this.matFall < 0 || this.matFall > 20) {
      this.moonIn += ((this.matFall > 20 ? 1 : 0) - this.moonIn) * Math.min(1, dt * 2);
      return;
    }
    const g = this.L.mat.group;
    this.matFall += dt;
    const t = this.matFall;
    g.position.y -= Math.min(26, t * 11) * dt;
    g.rotation.x += dt * 0.7;
    g.rotation.z -= dt * 0.45;
    if (Math.random() < dt * 20) this.particles.dust(g.position.clone(), 1.2, 1);
    this.moonIn = ease((t - 0.25) / 1.8);
    if (g.position.y < 1.2) {
      this.matFall = 99;
      g.visible = false;
      this.particles.dust(g.position.clone().setY(1), 5, 6);
      this.ctx.audio.towerCollapse(60);
    }
  }

  // ============================================================ what's down here with him

  protected overEdge(x: number, z: number, g: THREE.Vector3): boolean {
    REF.y = g.y + 0.3;
    return sinkGround(x, z) < g.y - 1.6;
  }
  protected roofOver(x: number, z: number, floor: number): number {
    return Math.min(floor + 9, sinkCeiling(x, z));
  }
  protected groundSplat(at: THREE.Vector3, size: number, kind: 'blood' | 'pool', stretch?: THREE.Vector3): void {
    REF.y = at.y + 0.2;
    super.groundSplat(at, size, kind, stretch);
    REF.y = this.player.position.y;
  }

  protected updateHounds(dt: number): void {
    super.updateHounds(dt);
    REF.y = this.player.position.y;
  }

  protected ownBusiness(h: Hound, dt: number): boolean {
    const g = h.group.position;
    REF.y = g.y + 0.3;
    if (this.brawls.some((b) => !b.over && (b.g === h || b.a === h || b.b === h))) return true;
    if (h instanceof Gulper) {
      this.updateGulper(h, dt);
      return true;
    }
    if (this.flung.has(h) || (h instanceof Crawler && h.mode === 'drop')) return false;
    // On another level of it altogether, or he's his hands full: it waits
    const dy = Math.abs(this.player.position.y - g.y);
    if (dy > 6 || this.busyWith || this.t < 2.6 || (h.state === 'lurk' && Math.hypot(this.player.position.x - g.x, this.player.position.z - g.z) > 21)) {
      h.speed *= Math.exp(-dt * 5);
      h.stateT = 0;
      g.y = sinkGround(g.x, g.z);
      if (h instanceof Crawler) h.armTarget = 0;
      h.animate(dt, this.t);
      return true;
    }
    return false;
  }

  private turn(h: Hound, want: number, rate: number, dt: number): number {
    const d = Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw));
    h.yaw += THREE.MathUtils.clamp(d, -rate * dt, rate * dt);
    h.group.rotation.set(0, h.yaw, 0);
    return Math.abs(d);
  }

  private hopTo(h: Gulper, far: number): boolean {
    const g = h.group.position;
    const vy = 4.4;
    const T = (2 * vy) / 14;
    const f = V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
    for (const k of [1, 0.55, 0.25]) {
      const d = Math.min(far, 3.4) * k;
      if (this.overEdge(g.x + f.x * (d + 0.7 * h.size), g.z + f.z * (d + 0.7 * h.size), g)) continue;
      h.vel.copy(f).multiplyScalar(d / T);
      h.vy = vy;
      this.mode(h, 'hop');
      h.squashTo = -0.55;
      return true;
    }
    return false;
  }
  private mode(h: Gulper, m: Gulper['mode']): void {
    h.mode = m;
    h.modeT = 0;
  }

  private updateGulper(h: Gulper, dt: number): void {
    const p = this.player;
    const pp = p.position;
    const g = h.group.position;
    const S = h.size;
    REF.y = g.y + 0.3;
    const dx = pp.x - g.x;
    const dz = pp.z - g.z;
    const dist = Math.hypot(dx, dz);
    const want = Math.atan2(dx, dz);
    const live = p.alive && this.phase === 'play' && !this.busyWith && this.t > 2.6 && Math.abs(pp.y - g.y) < 4.5;
    if (live && dist < 12) h.roused = true;
    const on = live && h.roused && dist < 30;
    const bite = 1.05 * S + 1.15;
    switch (h.mode) {
      case 'idle':
        h.squashTo = 0.1 * Math.sin(this.t * 1.3 + S * 9);
        h.gapeTo = 0;
        if (on) {
          this.turn(h, want, 2.4, dt);
          if (h.modeT > 0.4) this.mode(h, dist < bite + 0.7 ? 'gape' : 'crouch');
        }
        break;
      case 'crouch':
        h.squashTo = 0.95;
        this.turn(h, want, 4, dt);
        if (h.modeT > 0.34 && !this.hopTo(h, Math.max(0.6, dist - 1.5 * S))) {
          // The edge: it stays there, and shows him its teeth
          this.mode(h, 'gape');
        }
        break;
      case 'hop': {
        h.vy -= 14 * dt;
        g.x += h.vel.x * dt;
        g.z += h.vel.z * dt;
        g.y += h.vy * dt;
        sinkConfine(g, 0.85 * S);
        h.squashTo = h.vy > 0 ? -0.5 : -0.15;
        const gy = sinkGround(g.x, g.z);
        if (g.y <= gy && h.vy < 0) {
          g.y = gy;
          this.mode(h, 'land');
          h.squashTo = 1.05;
          h.wobble = 1;
          this.ctx.audio.gooSplat(dist * 0.8);
          this.drops.burst(g.clone().add(V(0, 0.15, 0)), V(0, 0.7, 0), 16, 3 * S, h.tint.getHex());
          if (dist < 6) this.shake = Math.max(this.shake, 0.22 * S);
        }
        break;
      }
      case 'land':
        if (h.modeT > 0.14) h.squashTo = 0;
        this.turn(h, want, 2.5, dt);
        if (h.modeT > 0.42) this.mode(h, !on ? 'idle' : dist < bite + 0.9 ? 'gape' : 'crouch');
        break;
      case 'gape':
        // Its whole front open: a breath to get out from in front of it, or to put something in there
        h.gapeTo = 1;
        h.squashTo = -0.25;
        h.lean.z += (0.18 - h.lean.z) * Math.min(1, dt * 5);
        this.turn(h, want, 1.7, dt);
        if (h.modeT > 0.95) {
          this.mode(h, 'snap');
          const f = V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
          h.vel.copy(f).multiplyScalar(this.overEdge(g.x + f.x * 1.9, g.z + f.z * 1.9, g) ? 0 : 7.2);
          h.bit = false;
        }
        break;
      case 'snap':
        if (h.modeT < 0.24) {
          g.x += h.vel.x * dt;
          g.z += h.vel.z * dt;
          sinkConfine(g, 0.85 * S);
          g.y = sinkGround(g.x, g.z);
        }
        if (h.modeT > 0.1) h.gapeTo = 0;
        if (!h.bit && h.modeT > 0.1 && h.modeT < 0.34 && live && dist < bite && Math.abs(Math.atan2(Math.sin(want - h.yaw), Math.cos(want - h.yaw))) < 0.85) {
          h.bit = true;
          this.ctx.audio.houndBite(0);
          this.ctx.audio.gooSplat(0);
          this.visor.splash();
          this.drops.burst(p.camera.position.clone().addScaledVector(p.forwardDir(), 0.5), V(0, 0.3, 0), 14, 2.5, 0xa01010);
          this.shake = Math.max(this.shake, 0.7);
          p.hit('A GULPER', g.clone());
          p.launch(V(dx, 0, dz).normalize().setY(0.35).normalize(), 6);
        }
        if (h.modeT > 0.12 && h.modeT - dt <= 0.12) {
          this.ctx.audio.houndBite(dist);
          h.wobble = 1;
          h.squashTo = 0.4;
        }
        if (h.modeT > 0.85) this.mode(h, 'idle');
        break;
      default:
        break;
    }
    if (h.mode !== 'gape') h.lean.multiplyScalar(Math.exp(-dt * 6));
    if (h.mode === 'idle' || h.mode === 'crouch' || h.mode === 'land' || h.mode === 'gape') {
      // Not stood in him
      if (dist < 0.95 * S + 0.35 && dist > 1e-3) {
        const k = 0.95 * S + 0.35 - dist;
        g.x -= (dx / dist) * k * Math.min(1, dt * 8);
        g.z -= (dz / dist) * k * Math.min(1, dt * 8);
      }
      REF.y = g.y + 0.3;
      g.y = sinkGround(g.x, g.z);
    }
    h.animate(dt, this.t);
  }

  protected hurtHound(h: Hound, dmg: number, point: THREE.Vector3, dir: THREE.Vector3, acid = false, o: { knock?: number; mercy?: boolean } = {}): void {
    for (const b of this.brawls) if (!b.over && b.t >= 0 && (b.g === h || b.a === h || b.b === h)) this.endBrawl(b);
    REF.y = h.group.position.y + 0.4;
    if (h instanceof Gulper) this.hurtGulper(h, dmg, point, dir, acid);
    else super.hurtHound(h, dmg, point, dir, acid, o);
    REF.y = this.player.position.y;
  }

  /** Most of a shot's lost in it. In line with the heart, it isn't. */
  private hurtGulper(h: Gulper, dmg: number, point: THREE.Vector3, dir: THREE.Vector3, acid: boolean): void {
    if (!h.alive) return;
    const c = h.heart.getWorldPosition(new THREE.Vector3());
    const v = c.clone().sub(point);
    const along = v.dot(dir);
    const heart = !acid && along > -0.3 && v.addScaledVector(dir, -along).length() < 0.27 * h.size;
    const k = acid ? Math.min(dmg, 6) * 1.1 : heart ? dmg * 1.7 : dmg * 0.34;
    h.hp -= k;
    h.roused = true;
    h.wobble = Math.min(1, h.wobble + 0.35);
    this.drops.burst(point, dir.clone().negate().setY(0.3), heart ? 18 : 9, 3, heart ? 0xff6a30 : h.tint.getHex());
    this.ctx.bus.emit(Events.HitMarker, { lethal: h.hp <= 0 });
    if (acid) this.acidFuse.delete(h);
    if (h.hp <= 0) this.burstGulper(h, dir);
  }

  private burstGulper(h: Gulper, dir: THREE.Vector3): void {
    if (!h.alive) return;
    h.alive = false;
    h.state = 'dead';
    h.deadT = 0;
    // (nothing of the base's to do with its body: it goes to bits here)
    h.ragdoll = true;
    this.bursting.push({ h, t: 0 });
    for (const m of h.hitboxes) {
      const i = this.houndHits.indexOf(m);
      if (i >= 0) this.houndHits.splice(i, 1);
    }
    const g = h.group.position;
    const at = g.clone().add(V(0, 0.6 * h.size, 0));
    const d = g.distanceTo(this.player.position);
    this.drops.burst(at, V(0, 0.8, 0), 90, 6 * h.size, h.tint.getHex());
    this.drops.burst(at, dir.clone().setY(0.5), 30, 4, 0xa03a4a);
    this.guts.spill(at, V(dir.x * 1.5, 3, dir.z * 1.5), 5, 3.4, h.size * 0.9);
    this.ctx.audio.squelchPop();
    this.ctx.audio.gooSplat(d * 0.5);
    this.shake = Math.max(this.shake, 0.5 * Math.max(0, 1 - d / 14));
    if (d < 3.5) this.visor.splash();
    REF.y = g.y + 0.4;
    this.bloodPool(g.x, g.z, 1.7 * h.size, h.tint.clone().multiplyScalar(0.5).getHex());
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * 6.28;
      this.groundSplat(at.clone().add(V(Math.cos(a) * (1 + Math.random() * 2), 0, Math.sin(a) * (1 + Math.random() * 2))), 0.7 + Math.random() * 0.8, 'pool');
    }
  }

  /** The tongue on one: it slides off it, unless it's gone in at the mouth — then it comes back with the heart. */
  protected takeHold(h: Hound): void {
    for (const b of this.brawls) if (!b.over && b.t >= 0 && (b.g === h || b.a === h || b.b === h)) this.endBrawl(b);
    if (!(h instanceof Gulper)) {
      super.takeHold(h);
      return;
    }
    const T = this.tongue;
    const f = V(Math.sin(h.yaw), 0, Math.cos(h.yaw));
    T.state = 'back';
    if (h.gape > 0.5 && f.dot(T.dir) < -0.35) {
      const m = h.heart.clone();
      h.heart.visible = false;
      h.heart.getWorldPosition(m.position);
      m.scale.multiplyScalar(h.size);
      this.scene.add(m);
      this.heartOut = { m, t: 0 };
      this.ctx.audio.houndBite(1);
      this.ctx.bus.emit(Events.HitMarker, { lethal: true });
      this.burstGulper(h, T.dir.clone().negate());
      return;
    }
    this.ctx.audio.gooSplat(T.len);
    h.wobble = 1;
    h.roused = true;
    this.drops.burst(T.tip, T.dir.clone().negate(), 14, 2, h.tint.getHex());
  }

  private updateBursts(dt: number): void {
    for (let i = this.bursting.length - 1; i >= 0; i--) {
      const b = this.bursting[i];
      b.t += dt;
      const h = b.h;
      h.burst = ease(b.t / 0.5);
      h.squashTo = 1.2;
      h.gapeTo = 0.6;
      h.group.scale.set(h.size * (1 + b.t * 0.9), h.size * Math.max(0.12, 1 - b.t * 1.4), h.size * (1 + b.t * 0.9));
      h.animate(dt, this.t);
      if (b.t > 0.62) {
        h.group.visible = false;
        this.bursting.splice(i, 1);
      }
    }
    const H = this.heartOut;
    if (H) {
      // Back along the tongue in its teeth; crushed in his fist
      H.t += dt;
      if (this.tongue.state === 'back' && this.tongue.len > 0.6) H.m.position.copy(this.tongue.tip);
      else {
        this.drops.burst(H.m.position, V(0, 0.6, 0), 30, 2.6, 0xff6a30);
        this.ctx.audio.squelchPop();
        this.scene.remove(H.m);
        this.heartOut = null;
        const p = this.player;
        p.health = Math.min(p.maxHealth, p.health + 2);
      }
    }
  }

  // ============================================================ one lot at another

  private stageBrawl(kind: Brawl['kind'], ledge: number, deg: number, r: number, which: number, who: 'hound' | 'crawler'): void {
    const y = HIGH[ledge];
    const g = this.put('gulper', deg, r, y, which) as Gulper;
    g.scripted = true;
    const a = this.put(who, deg - 7, r - 0.4, y);
    const b = this.put(who, deg + 7.5, r + 0.2, y);
    for (const h of [a, b]) h.yaw = Math.atan2(g.group.position.x - h.group.position.x, g.group.position.z - h.group.position.z);
    this.brawls.push({ kind, g, a, b, home: g.group.position.clone(), ledge, t: -1, seen: 0, step: 0, chews: 0, aFrom: a.group.position.clone(), bFrom: b.group.position.clone(), over: false });
  }

  private endBrawl(b: Brawl): void {
    if (b.over) return;
    b.over = true;
    this.done.add(b.kind === 'eats' ? 'brawl1' : 'brawl2');
    // (caught halfway down: down it goes)
    if (b.kind === 'eats' && b.step >= 3 && b.step < 5) this.gulpDown(b);
    b.g.scripted = false;
    b.g.roused = true;
    if (b.g.alive) this.mode(b.g, 'idle');
    b.g.gapeTo = 0;
    for (const h of [b.a, b.b]) {
      if (!h.alive || !this.hounds.includes(h)) continue;
      h.group.rotation.set(0, h.yaw, 0);
      REF.y = h.group.position.y + 1;
      h.group.position.y = sinkGround(h.group.position.x, h.group.position.z);
      h.state = 'run';
      h.stateT = 0;
      if (h instanceof Crawler) h.mode = 'floor';
    }
  }

  /** B: out of the fight, and into the other one. */
  private gulpDown(b: Brawl): void {
    const h = b.b;
    const i = this.hounds.indexOf(h);
    if (i < 0) return;
    this.hounds.splice(i, 1);
    for (const m of h.hitboxes) {
      const k = this.houndHits.indexOf(m);
      if (k >= 0) this.houndHits.splice(k, 1);
    }
    h.alive = false;
    b.g.swallow(h.group);
    b.g.gapeTo = 0;
    this.ctx.audio.gulp(0);
  }

  /** A leap from one place to another, `k` through it. */
  private leap(h: Hound, from: THREE.Vector3, to: THREE.Vector3, k: number, up: number): void {
    const g = h.group.position;
    g.lerpVectors(from, to, k);
    g.y += Math.sin(Math.PI * Math.min(1, k)) * up;
  }

  private updateBrawl(b: Brawl, dt: number): void {
    const p = this.player;
    const audio = this.ctx.audio;
    const G = b.g;
    const gp = G.group.position;
    const dist = gp.distanceTo(p.position);
    if (Math.abs(p.position.y - gp.y) > 30) return;
    REF.y = b.home.y + 0.5;
    const face = (h: Hound, at: THREE.Vector3, rate = 5): void => void this.turn(h, Math.atan2(at.x - h.group.position.x, at.z - h.group.position.z), rate, dt);
    const ground = (h: Hound): void => void (h.group.position.y = sinkGround(h.group.position.x, h.group.position.z));
    const past = (t: number): boolean => b.t >= t && b.t - dt < t;
    const crawl = b.a instanceof Crawler;
    const cry = (h: Hound, k: 'bark' | 'snarl' | 'growl'): void => (crawl ? audio.crawlerChitter(h.group.position.distanceTo(p.position)) : audio.houndScreech(h.group.position.distanceTo(p.position), k));

    if (b.t < 0) {
      // Round each other, snapping, for as long as nobody's watching
      const w = this.t * 0.55;
      [b.a, b.b].forEach((h, i) => {
        const a = w + i * Math.PI + 0.35 * Math.sin(this.t * 1.7 + i * 2);
        const r = 2.9 + 0.5 * Math.sin(this.t * 2.3 + i * 1.9);
        const to = b.home.clone().add(V(Math.cos(a) * r, 0, Math.sin(a) * r));
        // (kept on the ledge: along it more than across)
        const out = V(b.home.x, 0, b.home.z).normalize();
        const o = to.clone().sub(b.home);
        const across = o.dot(out);
        to.addScaledVector(out, -across * 0.45);
        const g = h.group.position;
        const was = g.clone();
        g.x += (to.x - g.x) * Math.min(1, dt * 3);
        g.z += (to.z - g.z) * Math.min(1, dt * 3);
        ground(h);
        h.speed = Math.min(3, was.distanceTo(g) / Math.max(dt, 1e-3));
        face(h, gp);
        h.animate(dt, this.t);
      });
      face(G, (Math.sin(this.t * 0.7) > 0 ? b.a : b.b).group.position, 1.6);
      G.gapeTo = Math.sin(this.t * 1.9) > 0.45 ? 0.6 : 0;
      G.squashTo = 0.3 * Math.sin(this.t * 2.6);
      G.animate(dt, this.t);
      const near = this.ledge === b.ledge && dist < 17 && p.alive;
      if (near) b.seen += dt;
      if (b.seen > 0.5) {
        b.t = 0;
        b.aFrom.copy(b.a.group.position);
        b.bFrom.copy(b.b.group.position);
        cry(b.a, 'snarl');
      }
      return;
    }

    b.t += dt;
    const t = b.t;
    const A = b.a;
    const B = b.b;
    const top = (h: Hound, k: number): THREE.Vector3 => {
      // On its flank, up near the top
      const d = V(h.group.position.x - gp.x, 0, h.group.position.z - gp.z).normalize();
      return gp.clone().addScaledVector(d, 0.85 * G.size).setY(gp.y + k * G.size);
    };
    if (b.kind === 'eats') {
      // ---- A at its side: a mouthful out of it, and thrown off
      if (t < 1.5) {
        if (t < 0.4) {
          face(A, gp);
          this.leap(A, b.aFrom, top(A, 0.45), ease(t / 0.4), 0.8);
          A.state = 'lunge';
        } else {
          A.state = 'recover';
          A.group.position.copy(top(A, 0.42)).add(V(Math.sin(t * 40) * 0.04, 0, 0));
          if (Math.random() < dt * 16) this.drops.burst(A.mouthWorld(), V(0, 0.6, 0), 5, 2.4, G.tint.getHex());
        }
        if (past(0.42) || past(0.8) || past(1.15)) {
          audio.houndBite(dist);
          G.wobble = 1;
        }
        G.squashTo = 0.4 * Math.sin(t * 14);
        if (past(1.45)) {
          b.aFrom.copy(A.group.position);
          cry(A, 'bark');
          audio.gooSplat(dist);
          G.wobble = 1;
        }
      } else if (t < 2.1) {
        const d = V(b.aFrom.x - gp.x, 0, b.aFrom.z - gp.z).normalize();
        const to = gp.clone().addScaledVector(d, 4.2);
        sinkConfine(to, 0.6);
        to.y = sinkGround(to.x, to.z);
        if (to.y < b.home.y - 2) to.copy(b.aFrom).setY(b.home.y);
        this.leap(A, b.aFrom, to, ease((t - 1.5) / 0.55), 0.9);
        A.group.rotation.x = -(t - 1.5) * 5 * (1 - ease((t - 1.9) / 0.2));
        if (past(2.05)) {
          audio.bodyThud(dist);
          A.group.rotation.x = 0;
        }
      } else {
        // Out of it: up on its feet, backing, barking at the thing
        A.state = 'recover';
        const q = A.group.position;
        const w0 = Math.atan2(b.aFrom.z - gp.z, b.aFrom.x - gp.x);
        const w = w0 + 0.42 * Math.sin((t - 2.1) * 1.5);
        const go = V(gp.x + Math.cos(w) * 4.3 - q.x, 0, gp.z + Math.sin(w) * 4.3 - q.z);
        const far = Math.min(go.length(), 2.6 * dt);
        go.normalize();
        if (far > 1e-4 && !this.overEdge(q.x + go.x * 0.9, q.z + go.z * 0.9, q)) {
          q.addScaledVector(go, far);
          sinkConfine(q, 0.6);
        }
        REF.y = b.home.y + 0.5;
        ground(A);
        A.speed = far / Math.max(dt, 1e-3);
        face(A, A.speed > 0.9 ? q.clone().add(go).lerp(gp, 0.12) : gp, 6);
        if (past(3.6) || past(5.6)) cry(A, 'growl');
      }
      // ---- B, straight at its face
      const mouthAt = G.mouthWorld();
      if (t < 2.3) {
        // Round to its side — across from him, so he sees all of it
        const to = V(p.position.x - gp.x, 0, p.position.z - gp.z).normalize();
        const side = V(-to.z, 0, to.x);
        if (side.dot(V(b.bFrom.x - gp.x, 0, b.bFrom.z - gp.z)) < 0) side.negate();
        const spot = gp.clone().addScaledVector(side, 3.3).addScaledVector(to, 0.7);
        const bp = B.group.position;
        const go = V(spot.x - bp.x, 0, spot.z - bp.z);
        const left = go.length();
        const v = Math.min(left / Math.max(dt, 1e-3), 4.6);
        if (left > 0.05) bp.addScaledVector(go.divideScalar(left), v * dt);
        sinkConfine(bp, 0.5);
        ground(B);
        B.speed = left > 0.3 ? v : 0;
        if (left > 0.6) face(B, spot, 9);
        else face(B, gp, 9);
        if (t > 1.4) {
          face(G, B.group.position, 5);
          G.gapeTo = 0.2;
        }
        b.bFrom.copy(B.group.position);
      } else if (t < 2.95) {
        if (past(2.35)) cry(B, 'snarl');
        b.step = Math.max(b.step, 1);
        face(G, b.bFrom, 6);
        G.gapeTo = 1;
        G.squashTo = -0.4;
        const k = ease((t - 2.4) / 0.5);
        B.state = 'lunge';
        B.speed = 8;
        const inn = mouthAt.clone().sub(V(0, 0.6, 0));
        this.leap(B, b.bFrom, inn, k, 0.55);
        if (t > 2.4) face(B, gp, 12);
      } else if (t < 5.1) {
        // Shut on it. Chewing: its hind legs out of the front of it, kicking, and then not
        if (past(2.95)) {
          b.step = 3;
          audio.houndBite(dist);
          cry(B, 'snarl');
        }
        const C = 0.52;
        const c = ((t - 2.95) % C) / C;
        G.gapeTo = c < 0.5 ? 0.62 : 0.12;
        G.squashTo = c < 0.5 ? -0.2 : 0.55;
        const n = Math.floor((t - 2.95) / C);
        if (c > 0.6 && n >= b.chews) {
          b.chews = n + 1;
          audio.houndBite(dist);
          audio.squelchPop();
          this.drops.burst(mouthAt, V(Math.sin(G.yaw), 0.5, Math.cos(G.yaw)), 26, 3.4, HOUND_BLOOD);
          this.drops.burst(mouthAt, V(Math.sin(G.yaw), 0.2, Math.cos(G.yaw)), 12, 2.4, 0xa02030);
          this.groundSplat(mouthAt.clone().add(V(Math.sin(G.yaw), 0, Math.cos(G.yaw)).multiplyScalar(0.8 + Math.random())), 0.9 + Math.random() * 0.6, 'blood');
        }
        const inn = 0.35 + b.chews * 0.28;
        const f = V(Math.sin(G.yaw), 0, Math.cos(G.yaw));
        B.group.position.copy(mouthAt).addScaledVector(f, 0.75 - inn).add(V(Math.sin(t * 31) * 0.05 * (1 - b.chews * 0.2), -0.66 + 0.05 * c, 0));
        B.yaw = G.yaw + Math.PI;
        B.group.rotation.set(0.35 * Math.sin(t * 19) * (1 - b.chews * 0.2), B.yaw, 0);
        B.speed = b.chews < 3 ? 9 : 0;
      } else if (b.step === 3) {
        b.step = 5;
        this.gulpDown(b);
      } else if (t < 6.9) {
        // It's not agreeing with it
        G.gapeTo = 0;
        const s = t - 5.1;
        G.squashTo = 0.25 * Math.sin(s * 9) * (0.4 + s * 0.6);
        G.wobble = Math.max(G.wobble, 0.35 + s * 0.3);
        face(G, p.position, 1.4);
        if (past(6.0) || past(6.5)) audio.slowRoar(0.5, 0.35);
      } else if (t < 8.9) {
        // Up it comes
        const s = t - 6.9;
        G.gapeTo = 1;
        G.squashTo = s % 0.5 < 0.22 ? 0.9 : -0.3;
        face(G, p.position, 0.8);
        const f = V(Math.sin(G.yaw), 0, Math.cos(G.yaw));
        G.lean.lerp(V(0, 0, 0.3), Math.min(1, dt * 6));
        if (past(6.92)) {
          if (G.meal) G.meal.visible = false;
          G.meal = null;
          audio.squelchPop();
          audio.gooSplat(dist * 0.6);
          this.guts.spill(mouthAt, f.clone().multiplyScalar(3.6).add(V(0, 1.6, 0)), 10, 1.8, 1.15);
          this.shake = Math.max(this.shake, 0.2);
        }
        if (past(7.45) || past(7.9)) {
          this.guts.spill(mouthAt, f.clone().multiplyScalar(2.6).add(V(0, 1, 0)), 5, 1.4);
          audio.squelchPop();
        }
        if (s < 1.35) {
          const n = Math.round(dt * 320);
          this.drops.burst(mouthAt.clone().add(V(0, -0.15, 0)), f.clone().add(V(0, 0.15, 0)), n, 4.4, Math.random() < 0.6 ? 0x8a1420 : 0x9ab03a);
        }
        if (past(7.3) || past(8)) {
          const at = gp.clone().addScaledVector(f, 2.3);
          this.bloodPool(at.x, at.z, 1.5, 0x5a1016);
        }
      } else if (t > 9.3) this.endBrawl(b);
    } else {
      // ---- The other way about: two of them on it, and it doesn't live through it
      [A, B].forEach((h, i) => {
        const from = i ? b.bFrom : b.aFrom;
        const go = 0.1 + i * 0.7;
        if (h instanceof Crawler) h.armTarget = t > go ? 1 : 0;
        if (t < go) {
          ground(h);
          face(h, gp);
          from.copy(h.group.position);
        } else if (t < go + 0.45) {
          face(h, gp, 9);
          this.leap(h, from, top(h, 0.75), ease((t - go) / 0.45), 1);
          h.speed = 5;
        } else if (t < 4.1) {
          h.group.position.copy(top(h, 0.72)).add(V(Math.sin(t * 37 + i) * 0.05, Math.sin(t * 23) * 0.04, 0));
          h.group.rotation.x = 0.5;
          if (h instanceof Crawler) h.chewing = true;
          if (Math.random() < dt * 18) this.drops.burst(h.mouthWorld(), V(0, 0.8, 0), 7, 3, G.tint.getHex());
        }
      });
      if (past(0.6) || past(1.35) || past(2.1) || past(2.8) || past(3.4)) {
        audio.houndBite(dist);
        audio.squelchPop();
        G.wobble = 1;
      }
      G.gapeTo = Math.sin(t * 6) > 0 ? 1 : 0.2;
      G.squashTo = 0.6 * Math.sin(t * 11);
      G.yaw += dt * Math.sin(t * 2.4) * 2.4;
      G.group.rotation.y = G.yaw;
      if (t > 4.1 && G.alive) {
        b.aFrom.copy(A.group.position);
        b.bFrom.copy(B.group.position);
        this.burstGulper(G, V(0, 1, 0));
      }
      if (t > 4.1) {
        [A, B].forEach((h, i) => {
          const from = i ? b.bFrom : b.aFrom;
          const to = b.home.clone().add(V(from.x - b.home.x, 0, from.z - b.home.z).normalize().multiplyScalar(1.6));
          to.y = sinkGround(to.x, to.z);
          this.leap(h, from, to, ease((t - 4.1) / 0.35), 0.2);
          h.group.rotation.x = 0.5 * (1 - ease((t - 4.1) / 0.35));
          if (h instanceof Crawler) h.chewing = t < 5.2;
          face(h, t < 5.2 ? b.home : p.position, 4);
          h.speed = 0;
        });
        if (t > 5.9) {
          audio.crawlerChitter(dist);
          this.endBrawl(b);
          return;
        }
      }
    }
    if (this.hounds.includes(A)) A.animate(dt, this.t);
    if (this.hounds.includes(B)) B.animate(dt, this.t);
    if (G.alive && !b.over) G.animate(dt, this.t);
  }

  // ============================================================ by the ankle

  private legs!: RaviRig;
  private coil!: AnkleCoil;
  private holeTongue!: GrabTongue;
  private hole: {
    stage: 'strike' | 'drag' | 'free' | 'up';
    t: number;
    all: number;
    cuts: number;
    cutAt: number;
    /** Toward the hole, along the ground; where his hips are; how far there is to go, and gone. */
    dir: THREE.Vector3;
    hips: THREE.Vector3;
    far: number;
    gone: number;
    den: THREE.Vector3;
    from: { p: THREE.Vector3; q: THREE.Quaternion };
    ankle: THREE.Vector3;
  } | null = null;

  /** Neither his hands nor his eyes are his own just now. */
  private get busyWith(): boolean {
    return !!this.hole || !!this.latch;
  }
  protected get promptBusy(): boolean {
    return super.promptBusy || this.busyWith;
  }

  private buildAnkle(): void {
    this.legs = RaviVisual.rig('legs');
    dressSuitLegs(this.legs);
    this.legs.root.visible = false;
    this.coil = new AnkleCoil();
    this.coil.group.visible = false;
    this.holeTongue = new GrabTongue(this.scene, 0.055, 0.01);
    this.scene.add(this.legs.root, this.coil.group);
  }

  private startHole(): void {
    const p = this.player;
    this.done.add('hole');
    const d = DENS[1];
    const den = polar(d.a, wallFace(d.a, d.y).r + 1.6, d.y - 0.2);
    const dir = V(den.x - p.position.x, 0, den.z - p.position.z);
    const lip = polar(d.a, wallFace(d.a, d.y - 1).r, 0);
    const far = Math.max(1.6, Math.hypot(lip.x - p.position.x, lip.z - p.position.z) - 1.1);
    dir.normalize();
    this.hole = { stage: 'strike', t: 0, all: 0, cuts: 0, cutAt: -9, dir, hips: p.position.clone(), far, gone: 0, den, from: { p: p.camera.position.clone(), q: p.camera.quaternion.clone() }, ankle: p.position.clone().add(V(0, 0.12, 0)) };
    p.cinematic = true;
    this.holeTongue.from.copy(den);
    this.holeTongue.shoot(this.hole.ankle);
    this.ctx.audio.kickWhoosh();
    this.ctx.audio.crawlerChitter(3);
    this.letGo(false);
  }

  private updateHole(dt: number): void {
    const H = this.hole;
    if (!H) return;
    const p = this.player;
    const cam = p.camera;
    const audio = this.ctx.audio;
    const T = this.holeTongue;
    H.t += dt;
    H.all += dt;
    if (!p.alive) {
      this.clearHole();
      return;
    }
    p.cinematic = true;
    const next = (s: NonNullable<SinkholeScene['hole']>['stage']): void => {
      H.stage = s;
      H.t = 0;
    };
    const up = V(0, 1, 0);
    // ---- Down the hill of it
    let pull = 0;
    if (H.stage === 'drag') {
      // It heaves, and rests, and heaves
      const w = H.all * 4.4;
      pull = Math.pow(Math.max(0, Math.sin(w)), 1.5);
      H.gone += (H.far / 7.6) * 2.35 * pull * dt;
      if (Math.sin(w) > 0 && Math.sin(w - 4.4 * dt) <= 0) {
        audio.effortGrunt(0.5);
        audio.bodyThud(1.5);
        this.shake = Math.max(this.shake, 0.4);
        this.particles.dust(H.ankle.clone().addScaledVector(H.dir, -0.8), 0.5, 1);
      }
    }
    H.gone = Math.max(0, H.gone);
    const hips = H.hips.clone().addScaledVector(H.dir, H.gone);
    REF.y = H.hips.y + 0.6;
    hips.y = sinkGround(hips.x, hips.z);
    p.position.copy(hips);
    // How sat down he is
    const sat = H.stage === 'strike' ? ease((H.t - 0.12) / 0.42) : H.stage === 'up' ? 1 - ease(H.t / 0.85) : 1;
    H.ankle.copy(hips).addScaledVector(H.dir, 0.12 + 0.76 * sat).addScaledVector(up, 0.12 + 0.05 * pull);
    REF.y = H.hips.y + 0.6;
    H.ankle.y = Math.max(H.ankle.y, sinkGround(H.ankle.x, H.ankle.z) + 0.11);

    // ---- His legs, out in front of him
    const showLegs = sat > 0.25;
    this.legs.root.visible = showLegs;
    if (showLegs) {
      const R = this.legs;
      const u = H.dir.clone().negate();
      const x = new THREE.Vector3().crossVectors(u, up).normalize();
      const z = new THREE.Vector3().crossVectors(x, u);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, u, z));
      R.root.quaternion.copy(q);
      const k = Math.sin(H.all * 9);
      const kick = H.stage === 'free' ? 1 : H.stage === 'drag' ? 0.75 : 0.3;
      R.clear();
      // (the other one going at the thing with his heel)
      R.turn('thigh_l', [1, 0, 0], -22 - 13 * k * kick);
      R.turn('calf_l', [1, 0, 0], 46 + 30 * k * kick);
      R.turn('thigh_r', [1, 0, 0], H.stage === 'free' ? -30 * ease(H.t / 0.3) : -3);
      R.turn('calf_r', [1, 0, 0], H.stage === 'free' ? 52 * ease(H.t / 0.3) : 4);
      R.turn('foot_r', [1, 0, 0], 12 + 6 * Math.sin(H.all * 13));
      R.apply();
      const foot = RaviVisual.restBone('foot_r').modelP;
      R.root.position.copy(H.ankle).sub(foot.clone().applyQuaternion(q));
      this.coil.group.visible = H.stage === 'strike' ? H.t > 0.1 : H.stage === 'drag';
      this.coil.group.position.copy(H.ankle).addScaledVector(u, 0.05);
      this.coil.group.quaternion.copy(q);
      this.coil.squeeze(H.all);
    }

    // ---- His eyes: from where they were, to sat on the ground looking down his legs at it
    const eye = hips.clone().addScaledVector(H.dir, 0.24).addScaledVector(up, 0.72);
    const look = H.ankle.clone().lerp(H.den, 0.1 + 0.06 * Math.sin(H.all * 1.7)).add(V(0, 0.03, 0));
    const m = new THREE.Matrix4().lookAt(eye, look, up);
    const q1 = new THREE.Quaternion().setFromRotationMatrix(m).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), 0.07 * Math.sin(H.all * 3.1) * sat));
    const stand = hips.clone().add(V(0, 1.63, 0));
    const from = H.stage === 'up' ? stand : H.from.p;
    const fq = H.stage === 'up' ? new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(stand, H.den, up)) : H.from.q;
    cam.position.lerpVectors(from, eye, sat);
    if (H.stage === 'strike') cam.position.y -= Math.sin(Math.PI * sat) * 0.12;
    cam.quaternion.slerpQuaternions(fq, q1, sat);
    const e = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ');
    p.yaw = e.y;
    p.pitch = e.x;
    cam.updateMatrixWorld(true);

    // ---- The length of it back to the hole
    T.from.copy(H.den);
    if (H.stage === 'strike' || H.stage === 'drag') {
      T.state = 'hold';
      const root = this.coil.group.visible ? this.coil.group.localToWorld(V(0.17, 0.1, 0.1)) : H.ankle;
      T.tip.lerpVectors(H.den, root, H.stage === 'strike' ? ease(H.t / 0.12) : 1);
      T.len = T.tip.distanceTo(T.from);
      T.dir.subVectors(T.tip, T.from).normalize();
    }

    // ---- The knife
    const K = this.hands;
    const cutting = H.stage === 'drag';
    K.knifeRoot.visible = K.leftRoot.visible = cutting || (H.stage === 'free' && H.t < 0.5);
    if (K.knifeRoot.visible) {
      const wc = cam.worldToLocal(H.ankle.clone().addScaledVector(H.dir, 0.1).addScaledVector(up, 0.06));
      const s = this.t - H.cutAt;
      const down = s < 0.34 ? ease(s / 0.08) * (1 - ease((s - 0.2) / 0.14)) : 0;
      const across = s < 0.34 ? ease((s - 0.05) / 0.15) : 0;
      const come = ease(H.t / 0.35);
      const rest = V(0.36, -0.42, -0.3);
      const hover = wc.clone().multiplyScalar(0.72).add(V(0.13, 0.1, 0));
      const bite = wc.clone().multiplyScalar(0.86).add(V(0.07 - across * 0.12, 0.05 - across * 0.03, 0));
      K.knifeHand.position.lerpVectors(rest, hover, come).lerp(bite, down);
      K.knifeHand.rotation.set(-0.7 - down * 0.4, 0.35 + across * 0.3, 0.5 - across * 0.6);
      const lw = wc.clone().multiplyScalar(0.74).add(V(-0.17, 0.0, 0.02));
      K.leftHand.position.lerpVectors(V(-0.36, -0.42, -0.3), lw, come);
      K.leftHand.rotation.set(-0.5, -0.2, -0.3);
      K.update(0.75 + 0.2 * Math.sin(H.all * 8));
    }
    this.vignette.style.opacity = String(0.35 + 0.35 * (H.gone / H.far) + 0.15 * Math.sin(this.t * 9));
    this.lampSpill.intensity = 0.7;

    // ---- The story of it
    if (H.stage === 'strike') {
      if (H.t >= 0.12 && H.t - dt < 0.12) {
        audio.houndBite(0);
        audio.squelchPop();
        this.shake = 0.9;
      }
      if (H.t >= 0.45 && H.t - dt < 0.45) audio.bodyThud(0);
      if (H.t > 0.75) {
        next('drag');
      }
    } else if (H.stage === 'drag') {
      // (past the last of them it's only waiting on the blade: hammering on mustn't hold it there)
      if (H.cuts < CUTS && this.ctx.input.wasPressed('KeyF')) {
        H.cuts++;
        H.cutAt = this.t;
        this.later(0.08, () => {
          audio.knifeStab();
          audio.fleshHit();
          this.shake = Math.max(this.shake, 0.35);
          const w = H.ankle.clone().addScaledVector(H.dir, 0.1).add(V(0, 0.08, 0));
          this.drops.burst(w, V(0, 1, 0).addScaledVector(H.dir, -0.6), 46, 2.8, RED);
          const c = cam.worldToLocal(w.clone());
          this.gush.spurt(c, V(0, 0.9, 0.9), 60, 0.9, 1.7);
          this.visor.bleed(1 + (H.cuts % 2), 0.5, 0.75, 0.3);
          this.groundSplat(w.clone().add(V((Math.random() - 0.5) * 0.7, 0.2, (Math.random() - 0.5) * 0.7)), 0.5 + Math.random() * 0.4, 'blood');
        });
        this.coil.cut(H.cuts / CUTS);
        H.gone -= 0.06;
      }
      if (H.cuts >= CUTS && this.t - H.cutAt > 0.16) {
        next('free');
        audio.squelchPop();
        audio.slowRoar(0.8, 0.5);
        const w = H.ankle.clone().addScaledVector(H.dir, 0.15);
        this.drops.burst(w, H.dir.clone().setY(0.6), 70, 5, RED);
        this.visor.bleed(5, 0.5, 0.6, 0.4);
        T.state = 'back';
        this.shake = 0.8;
      } else if (H.gone >= H.far) {
        // In with it
        audio.houndBite(0);
        audio.enemyScream(1);
        this.visor.bleed(24, 0.5, 0.5, 0.6);
        this.clearHole();
        p.kill('WHAT LIVES BEHIND THE FALLS', H.den);
      }
    } else if (H.stage === 'free') {
      if (Math.random() < dt * 30 && T.state === 'back') this.drops.burst(T.tip, V(0, 0.4, 0), 4, 2, RED);
      if (H.t > 0.65) next('up');
    } else if (H.t > 0.9) {
      p.cinematic = false;
      this.clearHole();
      this.vignette.style.opacity = '0';
      this.later(1.5, () => {
        if (p.alive && !this.done.has('latch')) this.startLatch();
      });
    }
  }

  private clearHole(): void {
    this.hole = null;
    this.legs.root.visible = false;
    this.coil.group.visible = false;
    this.hands.knifeRoot.visible = this.hands.leftRoot.visible = false;
    if (this.holeTongue.state === 'hold') this.holeTongue.state = 'back';
    this.player.cinematic = false;
    this.lampSpill.intensity = 0;
  }

  // ============================================================ on his face

  private latcher!: Latcher;
  private latch: { stage: 'fall' | 'stab' | 'off'; t: number; all: number; n: number; stabAt: number; bite: number; yaw: number; pitch: number; from: THREE.Vector3; loose: THREE.Vector3 | null } | null = null;

  private gush!: Gush;
  private buildLatch(): void {
    this.gush = new Gush();
    this.player.camera.add(this.gush.mesh);
    this.latcher = new Latcher();
    this.latcher.group.visible = false;
    this.player.camera.add(this.latcher.group);
  }

  private startLatch(): void {
    const p = this.player;
    this.done.add('latch');
    this.letGo(false);
    this.latch = { stage: 'fall', t: 0, all: 0, n: 0, stabAt: -9, bite: 1.6, yaw: p.yaw, pitch: p.pitch, from: V(0, 0, 0), loose: null };
    p.cinematic = true;
    this.latcher.clutch = 0;
    this.latcher.life = 1;
    p.camera.add(this.latcher.group);
    this.latcher.group.visible = true;
    this.ctx.audio.crawlerChitter(1);
  }

  private updateLatch(dt: number): void {
    const S = this.latch;
    if (!S) return;
    const p = this.player;
    const cam = p.camera;
    const audio = this.ctx.audio;
    const A = this.latcher;
    const g = A.group;
    S.t += dt;
    S.all += dt;
    if (!p.alive) {
      this.clearLatch();
      return;
    }
    p.cinematic = true;
    const knock = Math.exp(-Math.max(0, this.t - S.stabAt) * 9);
    // ---- On his back under it
    const back = S.stage === 'fall' ? ease((S.t - 0.28) / 0.5) : S.stage === 'off' ? 1 - ease((S.t - 1.15) / 0.9) : 1;
    const eyeY = THREE.MathUtils.lerp(1.63, 0.46, back) - (S.stage === 'fall' ? Math.sin(Math.PI * back) * 0.06 : 0);
    const thrash = S.stage === 'stab' ? 1 : 0;
    cam.position.set(p.position.x, p.position.y + eyeY, p.position.z);
    cam.rotation.set(THREE.MathUtils.lerp(S.pitch * (1 - Math.min(1, S.all * 3)), 0.82, back) + thrash * 0.05 * Math.sin(S.all * 5.3) - knock * 0.03, S.yaw + thrash * 0.09 * Math.sin(S.all * 3.7), thrash * 0.12 * Math.sin(S.all * 2.9 + 1) + knock * 0.04, 'YXZ');
    p.yaw = S.yaw;
    p.pitch = 0;
    cam.updateMatrixWorld(true);
    // ---- It
    if (S.stage === 'fall') {
      const k = ease(S.t / 0.34);
      A.clutch = ease((S.t - 0.16) / 0.26);
      g.position.set(0.04 * (1 - k), 1.05 * (1 - k) - 0.01, -0.62 + 0.31 * k);
      g.rotation.set(0.9 * (1 - k), 0, 0.3 * (1 - k));
      if (S.t >= 0.3 && S.t - dt < 0.3) {
        audio.helmetKnock();
        audio.squelchPop();
        audio.houndBite(0);
        this.shake = 1;
        this.visor.bleed(1, 0.5, 0.4, 0.3);
      }
      if (S.t >= 0.74 && S.t - dt < 0.74) audio.bodyThud(0);
      if (S.t > 0.95) {
        S.stage = 'stab';
        S.t = 0;
      }
    } else if (S.stage === 'stab') {
      g.position.set(0.012 * Math.sin(S.all * 7.1), -0.01 + 0.012 * Math.sin(S.all * 5.7), -0.31 + 0.012 * Math.sin(S.all * 8.5) - knock * 0.035);
      g.rotation.set(0.05 * Math.sin(S.all * 4.1), 0.07 * Math.sin(S.all * 3.3) + knock * 0.12, 0.09 * Math.sin(S.all * 2.3));
      S.bite -= dt;
      if (S.bite <= 0) {
        S.bite = 1.7;
        audio.houndBite(0);
        audio.helmetKnock();
        this.shake = Math.max(this.shake, 0.6);
        if (p.health > 1) p.hit('THE THING ON YOUR FACE');
        else this.visor.splash();
      }
      if (S.n < STABS && this.ctx.input.wasPressed('KeyF') && this.t - S.stabAt > 0.07) {
        const k = S.n++;
        S.stabAt = this.t;
        this.later(0.07, () => {
          audio.knifeStab();
          audio.fleshHit();
          if (k % 3 === 0) audio.effortGrunt(0.9);
          A.stabbed(k);
          this.shake = Math.max(this.shake, 0.45);
          const w = A.spot(k).clone().applyQuaternion(g.quaternion).add(g.position);
          this.gush.spurt(w, V(-w.x * 1.2, 0.5 - w.y, 1.3), 46, 0.75);
          this.gush.spurt(w, V(w.x * 3, 0.7, 0.5), 26, 0.5, 1.5);
          this.later(0.11, () => this.gush.spurt(w, V(0.1, 0.1, 0.8), 26, 0.5));
          this.visor.bleed(2 + Math.floor(k * 0.7), 0.5 + (Math.random() - 0.5) * 0.3, 0.45 + (Math.random() - 0.5) * 0.3, 0.34);
        });
      }
      if (S.n >= STABS && this.t - S.stabAt > 0.24) {
        S.stage = 'off';
        S.t = 0;
        audio.crawlerChitter(0);
        this.gush.spurt(V(0, 0, -0.22), V(0, 0.5, 0.9), 120, 1.3, 1.4);
        this.visor.bleed(9, 0.5, 0.45, 0.45);
      } else if (S.t > 10) {
        audio.houndBite(0);
        this.visor.bleed(24, 0.5, 0.5, 0.6);
        this.clearLatch();
        p.kill('THE THING ON YOUR FACE');
        return;
      }
    } else {
      // Dead on him; pushed off; up
      A.life = 1 - ease(S.t / 0.5);
      A.clutch = 1 - 0.4 * ease(S.t / 0.7);
      if (!S.loose) {
        const k = ease((S.t - 0.55) / 0.42);
        g.position.lerpVectors(V(0, -0.03, -0.3), V(-0.52, -0.2, -0.36), k);
        g.rotation.set(0.12, 0.7 * k, 0.8 * k);
        if (S.t > 0.98) {
          this.scene.attach(g);
          S.loose = V(-Math.cos(S.yaw), 0.6, Math.sin(S.yaw)).multiplyScalar(1.8);
        }
      }
      if (S.t > 2.1) {
        p.cinematic = false;
        p.yaw = S.yaw;
        const l = S.loose;
        this.latch = null;
        this.hands.knifeRoot.visible = this.hands.leftRoot.visible = false;
        this.lampSpill.intensity = 0;
        void l;
        this.checkpoint = Math.max(this.checkpoint, 3);
        return;
      }
    }
    A.update(dt);
    // (his own lamp off the glass onto it, from between his eyes)
    this.lampSpill.position.set(-0.05, 0.1, 0.02);
    // ---- The knife, in and out of it; his other hand holding it off
    const K = this.hands;
    const on = S.stage === 'fall' ? ease((S.t - 0.5) / 0.35) : S.stage === 'off' ? 1 - ease((S.t - 0.95) / 0.35) : 1;
    K.knifeRoot.visible = K.leftRoot.visible = on > 0.01;
    if (on > 0.01) {
      const s = this.t - S.stabAt;
      const k = s < 0.3 ? ease(s / 0.07) * (1 - ease((s - 0.13) / 0.17)) : 0;
      const spot = A.spot(Math.max(0, S.n - 1)).clone().applyQuaternion(g.quaternion).add(g.position);
      if (S.loose || g.parent !== cam) spot.set(0, 0, -0.3);
      const wait = V(0.27 + 0.02 * Math.sin(S.all * 6), -0.2 + 0.02 * Math.sin(S.all * 7.7), -0.28);
      const inn = spot.clone().add(V(0.07, -0.02, 0.05));
      K.knifeHand.position.lerpVectors(V(0.42, -0.5, -0.24), wait, on).lerp(inn, k);
      K.knifeHand.rotation.set(-0.95 - k * 0.35, 0.75 + k * 0.25, 0.55 + k * 0.25);
      const hold = V(-0.21, -0.07, -0.25);
      if (S.stage === 'off' && !S.loose) hold.copy(g.position).add(V(0.02, -0.05, 0.1));
      K.leftHand.position.lerpVectors(V(-0.42, -0.5, -0.24), hold, on);
      K.leftHand.rotation.set(-0.15, -0.55, -0.35);
      K.update(0.8);
    }
    this.vignette.style.opacity = String(S.stage === 'off' ? 0 : 0.35 + 0.2 * Math.sin(this.t * 9));
    this.lampSpill.intensity = 1.1 * back;
  }

  /** It, once it's off him: down on the rock, on its back, its legs drawn in. */
  private latchV = V(0, 0, 0);
  private updateLoose(dt: number): void {
    this.gush.update(dt, V(0, -1, 0).applyQuaternion(this.player.camera.quaternion.clone().invert()));
    if (!this.latch && this.lampSpill.position.y < 0.2) this.lampSpill.position.set(0, 0.25, -0.15);
    const S = this.latch;
    const g = this.latcher.group;
    if (S?.loose && g.parent === this.scene) {
      this.latchV.copy(S.loose);
      S.loose.set(0, 0, 0);
      this.done.add('loose');
    }
    if (!this.done.has('loose') || g.parent !== this.scene) return;
    REF.y = g.position.y + 0.3;
    const y = sinkGround(g.position.x, g.position.z) + 0.1;
    if (g.position.y > y || this.latchV.y > 0) {
      this.latchV.y -= 11 * dt;
      g.position.addScaledVector(this.latchV, dt);
      g.rotation.x += dt * 5;
      if (g.position.y <= y) {
        g.position.y = y;
        g.rotation.set(Math.PI / 2, 0, g.rotation.z);
        this.latchV.set(0, 0, 0);
        this.ctx.audio.bodyThud(2);
        this.bloodPool(g.position.x, g.position.z, 0.9, 0x4a0408);
      }
    }
    if (!S) this.latcher.update(dt);
  }

  private clearLatch(): void {
    this.latch = null;
    this.latcher.group.visible = false;
    this.hands.knifeRoot.visible = this.hands.leftRoot.visible = false;
    this.player.cinematic = false;
    this.lampSpill.intensity = 0;
  }

  // ============================================================ every frame

  protected updatePacks(): void {
    const p = this.player;
    if (!this.playable || !p.grounded) return;
    const a = angleOf(p.position.x, p.position.z);
    if (this.ledge === 1 && !this.done.has('dogs')) {
      this.done.add('dogs');
      this.later(1.4, () => {
        for (const [d, r] of [[25, 29.4], [28.5, 29.2], [27, 30.2]]) this.put('hound', d, r, HIGH[1] + 0.8);
        this.ctx.audio.houndScreech(8, 'bark');
      });
    }
    // Up over the lip of the fourth, and what lives in the hole there goes out past him
    if (this.ledge === 4 && !this.done.has('roost')) {
      this.done.add('roost');
      this.roostT = -0.25;
    }
    // Past the hole behind the falls
    if (this.ledge === 3 && !this.done.has('hole') && a > 262 && a < 279 && !this.hounds.some((h) => h.alive && h.group.position.distanceTo(p.position) < 9)) this.startHole();
  }

  protected updatePortal(): void {}

  private roost!: Flock;
  private roostT = -99;
  /** Out of the hole in the back of the fourth ledge, round his head, and off out over the drop. */
  private updateRoost(dt: number): void {
    if (this.roostT < -1) return;
    const was = this.roostT;
    this.roostT += dt;
    const t = this.roostT;
    if (was < 0 && t >= 0) {
      for (let i = 0; i < 4; i++) this.later(i * 0.16, () => this.ctx.audio.crawlerChitter(5 + i * 2));
      this.ctx.audio.kickWhoosh();
      this.shake = Math.max(this.shake, 0.3);
    }
    // (close over his head and to either side of it; then off across the shaft, and up)
    const den = polar(DENS[3].a, 36.5, DENS[3].y - 0.3);
    const by = this.player.camera.position.clone().add(V(0, 0.9, 0));
    const b = ease((t - 2.0) / 4);
    this.roost.leave(den, t);
    this.roost.at.copy(by).lerp(V(0, 72, 0), b);
    this.roost.spread = 2.7 + 8 * b;
    this.roost.update(dt * (1 + 1.6 * (1 - b)));
  }

  protected updateWorld(dt: number): void {
    const p = this.player;
    if (this.falling > 0) this.falling -= dt;
    REF.y = p.position.y;
    for (const f of this.grips) {
      if (f.update(dt, this.t) && f.kind === 'crust') {
        this.ctx.audio.squelchPop();
      }
    }
    // It comes round quicker when he's waiting on it, and takes its time with him under it
    const D = this.drifter;
    const riding = this.hang?.f === this.ride;
    let rate = riding ? 1.35 : 0.8;
    if (!riding && this.ledge === 6) {
      const off = Math.hypot(D.group.position.x - p.position.x, D.group.position.z - p.position.z);
      rate = off > 17 ? 2.6 : 0.55;
    }
    D.update(dt * rate);
    D.belly(this.ride.at).add(V(0, -0.35, 0));
    for (const f of this.flocks) f.update(dt);
    this.updateRoost(dt);
    if (this.hang) {
      this.tongue.tip.copy(this.hang.f.at);
      this.tongue.len = this.tongue.tip.distanceTo(this.tongue.from);
      this.grabArm.drag = 1;
      this.grabArm.tremor = 0.5;
      this.grabArm.recoil = Math.max(this.grabArm.recoil, 0.2);
    }
    for (const b of this.brawls) if (!b.over) this.updateBrawl(b, dt);
    this.updateBursts(dt);
    this.guts.update(dt, (x, y, z) => {
      REF.y = y;
      return sinkGround(x, z);
    });
    this.updateMat(dt);
    this.updateHole(dt);
    this.updateLatch(dt);
    this.updateLoose(dt);
    this.holeTongue.update(dt);
    REF.y = p.position.y;
    this.updateHome(dt);
  }

  // ============================================================ the way home

  private home = { open: 0, power: 0, hum: null as { setDistance(m: number): void; stop(): void } | null };
  /** The shed at the end of the trail: its doors run back and its ring comes up while he's still well off; into it, and he's gone. */
  private updateHome(dt: number): void {
    const H = this.home;
    const p = this.player;
    const at = p.position;
    const up = at.y > TOP - 4;
    const d = Math.hypot(at.x - (GATE.x - GATE.hx), at.z - GATE.z);
    if (!H.hum && up && p.alive && this.phase === 'play' && d < 24) {
      H.hum = this.ctx.audio.portalHum();
      this.ctx.audio.elevatorDoors(2.4);
    }
    if (H.hum) {
      H.open = Math.min(1, H.open + dt / 2.4);
      if (H.open > 0.3) H.power = Math.min(1, H.power + dt / 3);
      H.hum.setDistance(at.distanceTo(Level16Scene.look.set(GATE.x + DAIS.x, at.y, GATE.z)) + 30 * (1 - H.power));
    }
    this.L.home.update(this.t, dt, ease(H.open), ease(H.power));
    if (this.phase === 'end') this.updateEnd();
    else if (p.alive && up && H.power > 0.9 && at.x > GATE.x + DAIS.x - 0.75 && at.x < GATE.x + DAIS.x + 0.6 && Math.abs(at.z - GATE.z) < 1.4) this.finish();
  }

  private local = { c: new THREE.Color(), d: new THREE.Vector3(), from: new THREE.Vector3(0, 1, 0) };
  protected updateAtmosphere(dt: number): void {
    const L = this.L;
    const p = this.player;
    const eye = p.camera.position;
    const fog = this.scene.fog as THREE.FogExp2;
    const up = smooth(TOP - 8, TOP + 2, eye.y);
    const high = smooth(20, TOP - 6, eye.y);
    // (in the last of the cave it's still the cave's air, and its dark, going over to the night at its mouth)
    const tun = smooth(1, 13, upTunnel(eye.x, eye.y, eye.z));
    const k = Math.min(1, dt * 3);
    // Night, and thicker the further down in it he is
    fog.color.lerp(this.dusk.set(0x131634).lerp(this.dusk2.set(0x1e1d42), high).lerp(this.dusk2.set(0x18223c), tun), k);
    fog.density += (THREE.MathUtils.lerp(0.0165, 0.0115, high) + tun * 0.0235 - up * 0.0045 - fog.density) * k;
    AIR.uAirT.value = this.t;
    AIR.uAirOn.value = 0;
    AIR.uCave.value = tun;
    AIR.uGlowK.value = 1.7;
    AIR.uBakeK.value = 1 + 0.06 * Math.sin(this.t * 0.7);
    AIR.uMistK.value = 0.55 * tun;
    AIR.uMistY.value = 0.2;
    this.lamp.getWorldPosition(AIR.uBeamDir.value);
    AIR.uBeamDir.value.subVectors(this.lamp.target.getWorldPosition(Level16Scene.look), AIR.uBeamDir.value).normalize();
    const bk = 0.2 * this.lampOn * tun;
    AIR.uBeamC.value.set(0.78 * bk, 0.9 * bk, bk);
    const c = fog.color.getRGB(this.dusk2, THREE.SRGBColorSpace);
    AIR.uHaze.value.set(c.r, c.g, c.b);
    this.hemi.intensity += (0.62 - tun * 0.3 + up * 0.7 - this.hemi.intensity) * k;
    // The moon on him, where it is; and whatever else there is where he's stood
    const on = Math.max(moonAt(eye), holeAt(eye) * this.moonIn);
    this.moon.intensity += (3.4 * on - this.moon.intensity) * k;
    const N = this.local;
    if (!(eye.y > TOP && L.home.lightAt(eye, N.c, N.d, this.home.power))) L.lightAt(eye, N.c, N.d);
    this.hemi.color.lerp(this.dusk2.set(0x7e86c4).lerp(this.dusk.setRGB(0.21 + N.c.r * 1.6, 0.24 + N.c.g * 1.6, 0.36 + N.c.b * 1.6), tun), k);
    this.hemi.groundColor.lerp(this.dusk2.set(0x3a3048).lerp(this.dusk.copy(this.hemi.color).multiplyScalar(0.6), tun), k);
    const m = Math.max(N.c.r, N.c.g, N.c.b, 1e-3);
    this.fill!.color.lerp(N.c.multiplyScalar(1 / m).lerp(WHITE, 0.3), k);
    this.fill!.intensity += (0.35 + 2.2 * Math.min(1.1, m) - this.fill!.intensity) * k;
    // (never from straight overhead: some of it from behind him, or he'd see nothing by it)
    N.from.lerp(N.d.normalize().add(p.camera.getWorldDirection(new THREE.Vector3()).multiplyScalar(-0.45)).normalize(), k);
    this.fill!.target.position.copy(eye);
    this.fill!.position.copy(eye).addScaledVector(N.from, 40);
    // The suit's lamp, where there's no moon to speak of
    const lampWant = p.alive ? Math.max(tun, 0.72 * (1 - on) * (1 - up), this.hole ? 0.35 : 0) : 0;
    this.lampOn += (lampWant - this.lampOn) * Math.min(1, dt * 3);
    this.lamp.distance = 40;
    this.lamp.angle = 0.8;
    this.lamp.penumbra = 1;
    this.lamp.decay = 0.9;
    this.lamp.intensity = (14 + 6 * tun) * this.lampOn;
    this.lampSpill.intensity = 1.4 * this.lampOn * tun;
    for (const m of L.clocks) {
      m.uniforms.uT.value = this.t;
      if (m.uniforms.uFog) {
        m.uniforms.uFog.value.set(c.r, c.g, c.b);
        m.uniforms.uDens.value = fog.density;
      }
    }
    for (const f of [...this.flocks, this.roost]) f.haze(c.r, c.g, c.b);
    L.beam2.uniforms.uK.value = this.moonIn * 0.42;
    L.rockU.uHoleK.value = this.moonIn;
    // ---- Nothing drawn that he couldn't make out
    L.eyes.forEach((e, i) => {
      const d = e.at.distanceTo(eye);
      e.obj.visible = d > 5 && d < 70 && !(Math.sin(this.t * 0.9 + i * 2) > 0.985 || Math.sin(this.t * 0.53 + i) > 0.992);
    });
    L.above.visible = eye.y > TOP - 16;
    // (the cave: its mouth from across the floor of it, the rest only from in it or right in front of it)
    const inIt = eye.y < 24 && eye.z > 12 && Math.abs(eye.x) < 26;
    for (const c of L.wayIn.chunks) c.mesh.visible = inIt || (c.z0! < 40 && eye.y < 40);
    if (this.matFall < 20) L.mat.group.visible = eye.y > 60;
    for (const s of L.small) s.o.visible = s.at.distanceToSquared(eye) < s.far * s.far;
    for (const f of this.grips) if (f !== this.ride) f.group.visible = f.at.distanceToSquared(eye) < 60 * 60;
    this.drifter.group.visible = eye.y > 58;
    this.roost.mesh.visible = this.roostT > -1;
    for (const m of this.traps) m.group.visible = m.group.position.distanceTo(eye) < 34;
    for (const h of this.hounds) {
      if (!h.alive) continue;
      const g = h.group.position;
      // (up on a ledge over his head: he can't see on to it)
      h.group.visible = g.distanceToSquared(eye) < 38 * 38 && !(g.y > eye.y + 3.2 && h.state === 'lurk');
    }
    this.wind?.set(0.1 + 0.16 * smooth(20, TOP, eye.y) + 0.1 * smooth(16, 5, eye.distanceTo(L.falls.top)));
    this.wind?.setRush(p.velocity.y < -6 ? smooth(6, 20, -p.velocity.y) : 0);
  }
  private dusk = new THREE.Color();
  private dusk2 = new THREE.Color();

  // ============================================================ out

  private endFrom = { p: V(0, 0, 0), q: new THREE.Quaternion() };
  protected finish(): void {
    if (this.phase === 'end') return;
    this.phase = 'end';
    this.phaseT = 0;
    const p = this.player;
    this.letGo(false);
    p.cinematic = true;
    this.cinema(true);
    this.endFrom.p.copy(p.camera.position);
    this.endFrom.q.copy(p.camera.quaternion);
    // Into the light, and that down to black
    this.fadeEl.style.transition = 'opacity 0.55s';
    this.fadeEl.style.background = '#e8fbff';
    this.fadeEl.style.opacity = '1';
    for (let i = 1; i <= 8; i++) {
      const k = 1 - i / 8;
      this.later(0.7 + i * 0.08, () => (this.fadeEl.style.background = `rgb(${Math.round(232 * k)},${Math.round(251 * k)},${Math.round(255 * k)})`));
    }
    this.later(1, () => {
      this.home.hum?.stop();
      this.home.hum = null;
    });
    this.later(1.7, () => this.ctx.bus.emit(Events.Level16Complete));
  }
  /** On through the ring. */
  private updateEnd(): void {
    const k = ease(this.phaseT / 0.9);
    const cam = this.player.camera;
    cam.position.lerpVectors(this.endFrom.p, Level16Scene.look.set(GATE.x + DAIS.x + 0.5, this.endFrom.p.y + 0.1, GATE.z), k);
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), -Math.PI / 2);
    cam.quaternion.slerpQuaternions(this.endFrom.q, q, ease(this.phaseT / 0.5));
  }
}
