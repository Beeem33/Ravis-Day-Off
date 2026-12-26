import * as THREE from 'three';
import type * as CANNON from 'cannon-es';
import type { Enemy } from '../entities/Enemy';

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** Where he was hit, as far as what he does about it goes. */
type Kind = 'chest' | 'gut' | 'back' | 'throat' | 'arm' | 'leg';

/**
 * One stretch of his stagger: a heavy lurch of quick big steps, a shuffle of
 * small ones, a stumble (pitching forward, legs racing to catch him), a reel
 * (knocked back off balance: quick steps backwards, still facing the gun,
 * thrown back from the hips, a free arm flung out), or a moment near enough
 * stood still, swaying.
 */
type Leg = 'lurch' | 'shuffle' | 'stumble' | 'reel' | 'sway';
interface Stretch {
  kind: Leg;
  /** Seconds into the stagger it ends. */
  until: number;
  length: number;
  /** Which way his steps take him (world, flat: back from the round, or off to one side of its line), and how big. */
  heading: THREE.Vector3;
  stride: number;
  /** Which way he's facing meanwhile (world, flat): near enough the way he was, wandering off it. */
  face: THREE.Vector3;
}

interface Dying {
  e: Enemy;
  kind: Kind;
  /** The hitbox the round went into, and the wound on it in its own frame: the hands follow it wherever it goes. */
  box: THREE.Object3D;
  local: THREE.Vector3;
  /** Out of the body at the wound, in the hitbox's frame. */
  out: THREE.Vector3;
  /** Which side of him it's on: +1 his right. */
  side: 1 | -1;
  /** The hand on it (+1 right, −1 left); both, for the chest, gut and throat. */
  hand: 1 | -1;
  both: boolean;
  t: number;
  /** Seconds of each part: knocked back, staggering, legs going. */
  hitT: number;
  staggerT: number;
  buckleT: number;
  /** The shove the round gave him (world, m/s), dying away. */
  push: THREE.Vector3;
  /** Which way he was facing when it hit him (world, flat). */
  face0: THREE.Vector3;
  /** Which way he's going (world, flat), eased round to each stretch's. */
  travel: THREE.Vector3;
  /** Each his own: the rhythm of his sway. */
  seed: number;
  /** Where his hands were last frame (body frame), eased to the wound rather than snapped. */
  reach: number;
  /** How his legs go: down onto his knees first, or straight over. */
  knees: boolean;
  /** His stagger, stretch by stretch, every one of them his own. */
  legs: Stretch[];
  /** The stride he's taking now, eased towards the stretch's. */
  w: number;
  /** A level's: he's dead to it already (Enemy.staggering), and this puts him on the floor. */
  deferred: boolean;
  /** When he next looks ahead for a wall, and the floor he last found under him. */
  nextLook: number;
  floorY: number;
  /** When he next makes a sound (seconds into his dying). */
  nextVoice: number;
}

/**
 * A leg shot off him (Prototype V2, slow deaths on): down on his face, and
 * dragging himself a little way on his arms before he goes still.
 */
interface Crawler {
  e: Enemy;
  t: number;
  /** His yaw as it hit him, and how far round it throws him as he goes down. */
  yaw0: number;
  spin: number;
  /** Seconds: falling, lying there, crawling, giving up. */
  fallT: number;
  lieT: number;
  crawlT: number;
  endT: number;
  /** One stroke of both arms, fresh; it slows as he tires. */
  stroke: number;
  /** How far through the strokes he is (whole strokes and the part of one). */
  phase: number;
  nextVoice: number;
  /** Where he last left blood on the floor. */
  bledAt: THREE.Vector3;
  seed: number;
  /** The floor he's on. */
  y0: number;
  /** A level's (see Dying.deferred). */
  deferred: boolean;
  /** When he next feels ahead of him for a wall; and whether he's come up against one. */
  nextLook: number;
  stuck: boolean;
}

/**
 * Two in five, as it's played: dealt from a shuffled five, two of them yes —
 * not a coin that can come up the same way eight times running.
 */
export class Deck {
  private cards: boolean[] = [];
  next(): boolean {
    if (!this.cards.length) {
      this.cards = [true, true, false, false, false];
      for (let i = this.cards.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
      }
    }
    return this.cards.pop()!;
  }
}

/** What the range has over a level: its hall's walls, and what else might have hold of a dummy. */
export interface DeathsHall {
  halfW?: number;
  back?: number;
  front?: number;
  owned?: (e: Enemy) => boolean;
}

/** How far one pull of an arm drags him (m). */
const PULL = 0.34;
/** Lying on his front, how high his root (his feet's end of him) sits: his body's depth. */
const PRONE_Y = 0.13;

/** The walk's ground speed at a stride of w (Enemy's walk cycle: 0.82 m legs, 0.55·w rad swing, 7.5·(0.5+w) rad/s). */
const groundSpeed = (w: number): number => 2 * 0.82 * Math.sin(0.55 * w) * ((7.5 * (0.5 + w)) / Math.PI);

/**
 * The slow deaths, in every level and the range (Y there): a round that kills him doesn't drop him
 * where he stands. He's knocked back a step by it, his hands go to where
 * it went in (both on a hole in his chest, gut or throat, the other hand
 * gripping a shot arm, a hand on a shot leg, one reaching round for a hole
 * in his back) and he staggers off hunched over it, a few drunken steps,
 * till his knees give and he goes down — the ragdoll taking over from the
 * pose he's in. A head shot is still the end of him there and then; and
 * another round, or anything heavier, finishes him wherever he is.
 */
export class RangeDeaths {
  private dying = new Map<Enemy, Dying>();
  private crawling = new Map<Enemy, Crawler>();
  private static _w = new THREE.Vector3();
  private static _a = new THREE.Vector3();
  private static _b = new THREE.Vector3();
  private static _c = new THREE.Vector3();
  private static _q = new THREE.Quaternion();
  private static _e = new THREE.Euler();

  constructor(
    private readonly o: {
      world: CANNON.World;
      /** The hall's floor, x ±halfW and z from back to front: he stays in it (the range). */
      halfW?: number;
      back?: number;
      front?: number;
      /** He staggers about like a drunk — weaving, falling one way and catching himself, head lolling. */
      drunk?: boolean;
      /** Shot in an arm or a leg, he's a good while longer dying than from a hole in his middle. */
      limbsLinger?: boolean;
      /** A level's walls instead: is there something in the way from a to b (or no floor at b)? */
      blocked?: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
      /** And for a man flat on his face: is there room to lie, or to drag himself on, from a to b? */
      blockedLow?: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
      /** The floor under his feet there (null: none). */
      floor?: (p: THREE.Vector3) => number | null;
      /** Something else has hold of him (the alien arms): he's theirs, not ours. */
      owned: (e: Enemy) => boolean;
      /** He's down: the ragdoll from here. */
      fall: (e: Enemy, at: THREE.Vector3, dir: THREE.Vector3, part: string, impulse: number) => void;
      /** A sound out of him: a groan or a scream, 0..1 how much of one (how far off he is, the scene's to say). */
      voice: (e: Enemy, kind: 'groan' | 'scream', k: number) => void;
      /** Blood off him onto the floor, there. */
      bleed: (at: THREE.Vector3) => void;
      /** The wound he's clutching (on box, at local, out of him there: its frame), and the hands on it, by bone: it bleeds. */
      wounded: (e: Enemy, kind: string, box: THREE.Object3D, local: THREE.Vector3, out: THREE.Vector3, hands: string[]) => void;
    }
  ) {}

  /** All of them. */
  get men(): Enemy[] {
    return [...this.dying.keys(), ...this.crawling.keys()];
  }

  has(e: Enemy): boolean {
    return this.dying.has(e) || this.crawling.has(e);
  }

  /**
   * Done with him: the next thing to kill him drops him as anything would
   * (a crawler left lying as he is, for his ragdoll to start from).
   */
  forget(e: Enemy): void {
    if (this.crawling.delete(e)) {
      e.pose = null;
      return;
    }
    if (!this.dying.delete(e)) return;
    e.pose = null;
    e.setWalk(0);
    e.walkDir = 0;
    e.setKneeling(false);
  }

  reset(): void {
    for (const e of [...this.dying.keys(), ...this.crawling.keys()]) this.forget(e);
  }

  /** Stood back up out of a crawl, for whatever has hold of him now. */
  private unprone(c: Crawler): void {
    const { root } = c.e;
    root.rotation.x = 0;
    root.rotation.order = 'XYZ';
    root.position.y = c.y0;
  }

  /**
   * Which way he'd lie if he went down on his face now: head away from the
   * gun, or as near it as there's floor for. Null if he's nowhere to lie.
   */
  crawlWay(e: Enemy, dir: THREE.Vector3): number | null {
    const flat = V(dir.x, 0, dir.z);
    if (flat.lengthSq() < 1e-6) flat.set(Math.sin(e.yaw), 0, Math.cos(e.yaw));
    const want = Math.atan2(-flat.x, -flat.z) + (Math.random() - 0.5) * 0.7;
    if (!this.o.blockedLow) return want;
    const s = Math.random() < 0.5 ? 1 : -1;
    for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
      const yaw = want + off * s;
      if (!this.o.blockedLow(e.position, V(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(2.3).add(e.position))) return yaw;
    }
    return null;
  }

  /**
   * A leg's just been shot off him: he twists and goes down on his face,
   * lies there a moment, then drags himself off on his arms, away from
   * whoever did it, a metre or two, slower each pull, till he gives up.
   * (The leg itself is the gore's: call after it's off.)
   */
  crawl(e: Enemy, way: number, deferred = false): boolean {
    if (this.has(e) || !e.breathing) return false;
    // Face down, head that way (crawlWay): round to it as he falls, by the short way
    const flat = V(-Math.sin(way), 0, -Math.cos(way));
    let spin = way - e.yaw;
    spin = Math.atan2(Math.sin(spin), Math.cos(spin));
    const c: Crawler = {
      e,
      t: 0,
      yaw0: e.yaw,
      spin,
      fallT: 0.62,
      lieT: 0.45 + 0.5 * Math.random(),
      crawlT: 2 + 1.6 * Math.random(),
      endT: 0.9,
      stroke: 1.5 + 0.4 * Math.random(),
      phase: 0,
      nextVoice: 0.7,
      bledAt: e.position.clone(),
      seed: Math.random() * 100,
      y0: e.position.y,
      deferred,
      nextLook: 0,
      stuck: false
    };
    this.crawling.set(e, c);
    e.setAiming(false);
    e.setWalk(0);
    e.walkDir = 0;
    e.dropGun(this.o.world, flat.clone().multiplyScalar(0.5));
    e.root.rotation.order = 'YXZ';
    e.flinch(1);
    e.setAgony(1);
    this.o.voice(e, 'scream', 1);
    return true;
  }

  private crawlStep(c: Crawler, dt: number): void {
    const e = c.e;
    c.t += dt;
    const t = c.t;
    const sm = THREE.MathUtils.smoothstep;
    const { fallT, lieT, crawlT, endT } = c;
    const fall = Math.min(1, t / fallT);
    const lie = THREE.MathUtils.clamp((t - fallT) / lieT, 0, 1);
    const crawlOn = THREE.MathUtils.clamp((t - fallT - lieT) / crawlT, 0, 1);
    const end = THREE.MathUtils.clamp((t - fallT - lieT - crawlT) / endT, 0, 1);

    // ---- Down: pitched onto his face from the feet up, the way he's thrown round with it (gravity's ease: slow, then all at once)
    const drop = fall * fall;
    e.yaw = c.yaw0 + c.spin * sm(fall, 0, 0.8);
    e.root.rotation.y = e.yaw;
    e.root.rotation.x = -Math.PI / 2 * drop + (fall >= 1 ? 0.04 * Math.exp(-(t - fallT) * 9) * Math.sin((t - fallT) * 30) : 0);
    const pos = e.position;
    pos.y = c.y0 + PRONE_Y * drop;

    // ---- His arms: out to catch himself; then, lying there, under him; then pulling
    const pose: NonNullable<Enemy['pose']> = { curl: 0.55, elbow: V(0.8, 0, 0.6) };
    const palm = V(0, 0, -1);
    const thumb = V(0, 1, 0);
    let speed = 0;
    // (the body frame: his feet at 0, his head up +y — along the floor now — the floor at z −0.13 under his front)
    const handAt = (s: number): THREE.Vector3 => {
      if (fall < 1) return V(0.3 * s, 1.35 + 0.25 * fall, -0.45 + 0.3 * fall);
      if (lie < 1 || crawlOn <= 0) {
        // Writhing where he landed, the hands scrabbling
        return V(0.32 * s, 1.6 + 0.08 * Math.sin(t * 5 + s + c.seed), -0.1 + 0.04 * Math.abs(Math.sin(t * 4 + s)));
      }
      // One arm reaching while the other pulls: reach (up off the floor and on ahead), then planted and dragged back under him
      const p = (((c.phase + (s > 0 ? 0 : 0.5)) % 1) + 1) % 1;
      const giveUp = sm(end, 0, 1);
      if (p < 0.5) {
        const k = p / 0.5;
        const y = 1.85 - PULL + PULL * sm(k, 0, 1);
        return V((0.28 + 0.05 * Math.sin(k * Math.PI)) * s, THREE.MathUtils.lerp(y, 1.75, giveUp), -0.1 + 0.13 * Math.sin(k * Math.PI) * (1 - giveUp));
      }
      const k = (p - 0.5) / 0.5;
      return V(0.3 * s, THREE.MathUtils.lerp(1.85 - PULL * k, 1.75, giveUp), -0.11);
    };
    if (crawlOn > 0 && end < 1) {
      // Slower each stroke, and to nothing as he gives up
      const tired = 1 + 0.7 * crawlOn;
      const stroke = c.stroke * tired;
      const go = 1 - sm(end, 0, 0.5);
      c.phase += (dt / stroke) * go;
      // A pull's drag along the floor: one hand always on it, its pull carrying him on as far as it comes back
      speed = ((PULL * 2) / stroke) * go;
      // (up against something: he gets no further, and it's soon over)
      if (t >= c.nextLook) {
        c.nextLook = t + 0.25;
        const from = RangeDeaths._a.set(pos.x, c.y0, pos.z);
        const ahead = RangeDeaths._b.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw)).multiplyScalar(2.15).add(from);
        if (!c.stuck && this.o.blockedLow?.(from, ahead)) {
          c.stuck = true;
          c.crawlT = Math.min(c.crawlT, t - fallT - lieT + 0.7);
        }
        const y = this.o.floor?.(from) ?? null;
        if (y !== null && Math.abs(y - c.y0) < 0.2) c.y0 = y;
      }
      if (c.stuck) speed = 0;
    }
    for (const s of [1, -1] as const) {
      const h = handAt(s);
      if (s > 0) {
        pose.handR = h;
        pose.palmR = palm;
        pose.thumbR = thumb;
      } else {
        pose.handL = h;
        pose.palmL = palm;
        pose.thumbL = thumb;
      }
    }
    // The heave of each pull through his shoulders, his chest up off the floor, his head up to see where he's going
    const heave = Math.sin(c.phase * Math.PI * 2);
    const up = fall < 1 ? 0 : (1 - sm(end, 0, 1)) * Math.min(1, lie * 2);
    pose.twist = 0.14 * heave * up;
    pose.lean = 0.16 * up + 0.04 * Math.abs(heave) * up;
    pose.head = new THREE.Euler(0.7 * up - 0.15 * sm(end, 0.3, 1), 0.12 * Math.sin(t * 0.9 + c.seed) * up, 0.1 * heave * up);
    e.pose = pose;
    e.setAgony(0.7 + 0.3 * Math.abs(heave) * (1 - end));

    // ---- On along the floor, his head first, kept off the walls
    if (speed > 0) {
      const fwd = RangeDeaths._w.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
      pos.addScaledVector(fwd, speed * dt);
      const { halfW, back, front } = this.o;
      if (halfW !== undefined && back !== undefined && front !== undefined) {
        pos.x = THREE.MathUtils.clamp(pos.x, -halfW + 0.6, halfW - 0.6);
        pos.z = THREE.MathUtils.clamp(pos.z, back + 2.2, front - 2.2);
      }
      // A smear of him left behind as he goes
      if (pos.distanceTo(c.bledAt) > 0.28) {
        c.bledAt.copy(pos);
        this.o.bleed(e.root.localToWorld(V(0, 0.95, 0)));
      }
    }

    // ---- Sounds: screaming as he hits the floor, then sobbing groans and the odd scream as he pulls, fading
    if (t >= c.nextVoice && end < 0.6) {
      const weak = 1 - 0.5 * crawlOn;
      this.o.voice(e, Math.random() < 0.38 ? 'scream' : 'groan', (0.6 + 0.4 * Math.random()) * weak);
      c.nextVoice = t + 0.75 + 0.8 * Math.random();
    }

    // ---- Still
    if (end >= 1) {
      this.crawling.delete(e);
      e.ragdollFromPose = true;
      e.ragdollKeepBends = true;
      this.o.voice(e, 'groan', 0.4);
      const at0 = e.root.localToWorld(V(0, 1.2, 0));
      this.o.fall(e, at0, V(0, -1, 0), 'torso', 0.05);
      e.pose = null;
      this.unprone(c);
    }
  }

  /** A killing round: begins his dying if it's the kind he can walk a little way with. False if it should drop him now. */
  start(e: Enemy, point: THREE.Vector3, dir: THREE.Vector3, part: string, deferred = false): boolean {
    if (this.dying.has(e) || part === 'head') return false;
    const box = this.boxAt(e, point, part);
    if (!box) return false;
    e.root.updateMatrixWorld(true);
    const body = e.root.worldToLocal(point.clone());
    // Out of him at the wound: back along the round (an entry hole faces whoever made it)
    box.updateWorldMatrix(true, false);
    const local = box.worldToLocal(point.clone());
    const out = box.worldToLocal(point.clone().sub(dir)).sub(local).normalize();

    const side: 1 | -1 = body.x >= 0 ? 1 : -1;
    // In his front or his back: which way the skin faces there (his front is −z)
    const outBody = RangeDeaths._w.copy(out).transformDirection(box.matrixWorld);
    const facing = RangeDeaths._a.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    const front = outBody.dot(facing) > -0.15;
    let kind: Kind;
    if (part === 'arm') kind = 'arm';
    else if (part === 'leg') kind = 'leg';
    else if (body.y > 1.42) kind = 'throat';
    else if (!front) kind = 'back';
    else kind = body.y < 1.12 ? 'gut' : 'chest';

    const flat = V(dir.x, 0, dir.z);
    if (flat.lengthSq() < 1e-6) flat.copy(facing).negate();
    flat.normalize();
    // How long he has: any time from under three seconds to six (two to four on a shot leg), his legs going at the end of it
    const knees = Math.random() < 0.6;
    const buckleT = knees ? 0.95 + 0.3 * Math.random() : 0.4;
    const total =
      this.o.limbsLinger && kind === 'arm'
        ? 7.5 + 3 * Math.random()
        : this.o.limbsLinger && kind === 'leg'
          ? 6.5 + 3 * Math.random()
          : kind === 'leg'
            ? 2.2 + 1.8 * Math.random()
            : 2.8 + 3.2 * Math.random();
    const d: Dying = {
      e,
      kind,
      box,
      local,
      out,
      side,
      hand: kind === 'arm' ? (-side as 1 | -1) : side,
      both: kind === 'chest' || kind === 'gut' || kind === 'throat',
      t: 0,
      hitT: 0.34,
      staggerT: Math.max(0.5, total - 0.34 - buckleT),
      buckleT,
      push: flat.clone().multiplyScalar(kind === 'leg' ? 0.9 : 1.6),
      face0: facing.clone(),
      travel: flat.clone(),
      seed: Math.random() * 100,
      reach: 0,
      knees,
      legs: [],
      w: 0,
      deferred,
      nextLook: 0,
      floorY: e.position.y,
      nextVoice: 0.6 + 0.6 * Math.random()
    };
    d.legs = this.plan(d, flat);
    // Reeling back from it straight off: the round's shove behind it
    if (d.legs[0]?.kind === 'reel') d.push.multiplyScalar(1.5);
    this.dying.set(e, d);
    e.setAiming(false);
    e.dropGun(this.o.world, flat.clone().multiplyScalar(0.5));
    e.woundAlive(point, dir);
    const hands = d.both ? ['Hand_R', 'Hand_L'] : [d.hand > 0 ? 'Hand_R' : 'Hand_L'];
    this.o.wounded(e, kind, box, local, out, hands);
    e.flinch(1);
    e.setAgony(1);
    // The round: a scream more often than not
    this.o.voice(e, Math.random() < 0.65 ? 'scream' : 'groan', 1);
    return true;
  }

  /**
   * His stagger laid out: stretch after stretch till his legs go, each a
   * different kind, length, line and stride. The steps take him back from
   * the round or off to one side of its line (back first, as often as not:
   * it's knocked him that way), while he stays turned near enough the
   * way he was — shot from in front, he backs off and side-steps, still
   * facing his killer. A shot leg can't stumble: he hobbles, shuffles and
   * sways on it.
   */
  private plan(d: Dying, flat: THREE.Vector3): Stretch[] {
    const out: Stretch[] = [];
    const up = V(0, 1, 0);
    let sideWas = Math.random() < 0.5 ? -1 : 1;
    let at = 0;
    let last: Leg | null = null;
    const lame = d.kind === 'leg';
    while (at < d.staggerT - 0.25) {
      const pick = Math.random();
      let kind: Leg;
      if (lame) kind = pick < 0.4 ? 'lurch' : pick < 0.8 ? 'shuffle' : 'sway';
      else if (!out.length) kind = pick < 0.4 ? 'reel' : pick < 0.75 ? 'lurch' : 'stumble';
      else kind = pick < 0.3 ? 'lurch' : pick < 0.58 ? 'stumble' : pick < 0.74 ? 'reel' : pick < 0.92 ? 'shuffle' : 'sway';
      if (kind === last && kind !== 'lurch') kind = 'lurch';
      if (lame && kind === last) kind = kind === 'shuffle' ? 'lurch' : 'shuffle';
      last = kind;
      const length = Math.min(
        d.staggerT - at,
        kind === 'lurch'
          ? 0.5 + 0.6 * Math.random()
          : kind === 'stumble' || kind === 'reel'
            ? 0.55 + 0.3 * Math.random()
            : kind === 'shuffle'
              ? 0.45 + 0.45 * Math.random()
              : 0.35 + 0.3 * Math.random()
      );
      if (kind === 'reel') {
        // Straight back off the round's line, facing the way he was: backwards, not turned away
        const heading = flat.clone().applyAxisAngle(up, (Math.random() - 0.5) * 0.6);
        at += length;
        out.push({ kind, until: at, length, heading, stride: 0.85 + 0.15 * Math.random(), face: d.face0.clone().applyAxisAngle(up, (Math.random() - 0.5) * 0.5) });
        continue;
      }
      // Back, or off to a side (the other side more often than the same one again)
      const back = Math.random() < (out.length ? 0.35 : 0.55);
      let turn: number;
      if (back) turn = (Math.random() - 0.5) * 1.0;
      else {
        sideWas = Math.random() < 0.7 ? -sideWas : sideWas;
        turn = sideWas * (1.2 + 0.6 * Math.random());
      }
      const heading = flat.clone().applyAxisAngle(up, turn);
      const face = d.face0.clone().applyAxisAngle(up, (Math.random() - 0.5) * 1.7);
      const stride =
        kind === 'lurch'
          ? (lame ? 0.48 : 0.65) + 0.25 * Math.random()
          : kind === 'stumble'
            ? 0.82 + 0.18 * Math.random()
            : kind === 'shuffle'
              ? (lame ? 0.34 : 0.36) + 0.12 * Math.random()
              : 0.06;
      at += length;
      out.push({ kind, until: at, length, heading, stride: stride * (back ? 0.85 : 1), face });
    }
    return out;
  }

  /** The hitbox of that part nearest the point, as the round found it. */
  private boxAt(e: Enemy, point: THREE.Vector3, part: string): THREE.Object3D | null {
    let best: THREE.Object3D | null = null;
    let bestD = Infinity;
    for (const m of e.parts as THREE.Mesh[]) {
      if (m.userData.part !== part || !m.geometry) continue;
      m.updateWorldMatrix(true, false);
      const g = m.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      const p = RangeDeaths._w.copy(point);
      m.worldToLocal(p);
      g.boundingBox!.clampPoint(p, p);
      m.localToWorld(p);
      const dd = p.distanceToSquared(point);
      if (dd < bestD) {
        bestD = dd;
        best = m;
      }
    }
    return best;
  }

  update(dt: number): void {
    for (const c of [...this.crawling.values()]) {
      if (c.deferred && (!c.e.staggering || !c.e.root.parent)) {
        this.crawling.delete(c.e);
        if (c.e.staggering) c.e.abandonStagger();
        continue;
      }
      if ((!c.deferred && !c.e.alive) || this.o.owned(c.e)) {
        this.forget(c.e);
        this.unprone(c);
        continue;
      }
      this.crawlStep(c, dt);
    }
    for (const d of [...this.dying.values()]) {
      const e = d.e;
      // (a level's: dead already as far as it knows, and on his feet till he drops; taken away meanwhile, he's gone)
      if (d.deferred && (!e.staggering || !e.root.parent)) {
        this.dying.delete(e);
        if (e.staggering) e.abandonStagger();
        continue;
      }
      if ((!d.deferred && !e.alive) || this.o.owned(e)) {
        this.forget(e);
        continue;
      }
      d.t += dt;
      this.step(d, dt);
    }
  }

  private step(d: Dying, dt: number): void {
    const e = d.e;
    const { hitT, staggerT, buckleT } = d;
    const t = d.t;
    const sm = THREE.MathUtils.smoothstep;
    // 0..1 through each part
    const hit = Math.min(1, t / hitT);
    const stag = THREE.MathUtils.clamp((t - hitT) / staggerT, 0, 1);
    const buck = THREE.MathUtils.clamp((t - hitT - staggerT) / buckleT, 0, 1);
    const wob = Math.sin(t * 2.3 + d.seed) * 0.6 + Math.sin(t * 3.7 + d.seed * 1.7) * 0.4;
    // Drunk: a slow weave across his line, and which way he's falling off it (catching himself, and over the other way)
    const drunk = this.o.drunk ? 1 - sm(buck, 0, 0.6) : 0;
    const weave = drunk * (Math.sin(t * 1.3 + d.seed) * 0.75 + Math.sin(t * 0.55 + d.seed * 2.3) * 0.25);
    const tip = drunk * Math.cos(t * 1.3 + d.seed);

    // ---- Where he goes: shoved back by the round, then lurching off, then nowhere
    const pos = e.position;
    d.push.multiplyScalar(Math.exp(-dt * 7));
    pos.addScaledVector(d.push, dt);
    pos.y += (d.floorY - pos.y) * Math.min(1, dt * 10);
    // The stretch of his stagger he's in, and how far through it
    const st = t - hitT;
    const leg = d.legs.find((l) => st < l.until) ?? d.legs[d.legs.length - 1];
    const through = leg ? THREE.MathUtils.clamp(1 - (leg.until - st) / leg.length, 0, 1) : 0;
    // A stumble: pitched forward and down mid-way, his legs racing to get back under him
    const dip = leg && (leg.kind === 'stumble' || leg.kind === 'reel') && st > 0 && buck === 0 ? Math.sin(through * Math.PI) : 0;
    // Reeling back: how far over backwards he is (up to it fast, slowly back under himself). Knocked
    // straight into it, it starts with the round, not after the jolt
    const firstReel = leg === d.legs[0] && leg?.kind === 'reel';
    const rt = firstReel ? THREE.MathUtils.clamp(t / (hitT + leg.length), 0, 1) : through;
    const reel = leg?.kind === 'reel' && buck === 0 ? Math.sin(Math.min(1, rt * 2.4) * Math.PI * 0.5) * (1 - sm(rt, 0.6, 1)) : 0;
    let want = 0;
    if ((t > hitT * 0.7 || (firstReel && t > 0.06)) && buck < 1 && leg) {
      // Uneven even within a stretch: a heavy step, then less of one
      // (drunk: in bursts — a run of quick steps, then hardly any)
      const uneven = drunk > 0 ? 0.55 + 0.45 * Math.sin(t * 3.1 + d.seed) * Math.sin(t * 1.7 + d.seed * 0.7) + 0.2 : 0.75 + 0.25 * Math.sin(t * 4.3 + d.seed);
      want = leg.stride * uneven * (1 - 0.3 * stag) * (1 - sm(buck, 0, 0.6)) * (leg.kind === 'stumble' || leg.kind === 'reel' ? 0.7 + 0.6 * dip : 1);
      // His steps round onto the stretch's line (quick into a lurch or a stumble), swaying off it;
      // turned off a wall rather than walking into it
      const head = RangeDeaths._b.copy(leg.heading).applyAxisAngle(RangeDeaths._a.set(0, 1, 0), 0.45 * wob + 0.95 * weave);
      const { halfW, back, front, blocked } = this.o;
      if (halfW !== undefined && back !== undefined && front !== undefined) {
        const W = halfW - 1.6;
        if ((pos.x > W && head.x > 0) || (pos.x < -W && head.x < 0)) head.x = -head.x;
        if ((pos.z > front - 1.6 && head.z > 0) || (pos.z < back + 1.6 && head.z < 0)) head.z = -head.z;
      }
      // (a level's walls, a desk, the edge of a drop: looked for a metre ahead, and turned from)
      if (blocked && d.t >= d.nextLook) {
        d.nextLook = d.t + 0.2;
        const y = this.o.floor?.(pos) ?? null;
        if (y !== null && Math.abs(y - d.floorY) < 0.4) d.floorY = y;
        if (blocked(pos, RangeDeaths._c.copy(pos).addScaledVector(head, 0.9))) {
          leg.heading.negate();
          head.negate();
          d.travel.negate();
          d.push.set(0, 0, 0);
        }
      }
      const rate = leg.kind === 'lurch' || leg.kind === 'stumble' || leg.kind === 'reel' ? 4 : 2.2;
      d.travel.lerp(head, Math.min(1, dt * rate)).setY(0).normalize();
      // And him turning, slowly, towards the way the stretch has him facing, weaving as he goes
      const look = RangeDeaths._w.copy(leg.face).applyAxisAngle(RangeDeaths._a.set(0, 1, 0), 0.4 * wob + 0.6 * weave).add(pos);
      e.faceToward(look, dt, leg.kind === 'reel' ? 4 : 2);
    }
    d.w += (want - d.w) * Math.min(1, dt * 5);
    const w = d.w;
    e.setWalk(w);
    // Which way that is, to him (his frame: + to his right, π straight back)
    const lx = d.travel.x * Math.cos(e.yaw) - d.travel.z * Math.sin(e.yaw);
    const lz = d.travel.x * Math.sin(e.yaw) + d.travel.z * Math.cos(e.yaw);
    e.walkDir = Math.atan2(lx, -lz);
    // The ground the stride covers (strideBlend eases after setWalk; this follows it closely enough): a
    // little less going sideways, where the steps are shorter
    const fwd = RangeDeaths._w.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
    pos.addScaledVector(d.travel, groundSpeed(w) * (0.75 + 0.25 * Math.abs(Math.cos(e.walkDir))) * dt);
    if (this.o.halfW !== undefined && this.o.back !== undefined && this.o.front !== undefined) {
      pos.x = THREE.MathUtils.clamp(pos.x, -this.o.halfW + 0.6, this.o.halfW - 0.6);
      pos.z = THREE.MathUtils.clamp(pos.z, this.o.back + 0.6, this.o.front - 0.6);
    }

    // ---- His body: jolted back by it, then hunched over the hole, then folding
    // (worked out as how far forward he's bent; the rig's lean is the other way round)
    const jolt = Math.sin(Math.min(1, t / 0.22) * Math.PI) * (1 - hit * 0.5);
    let lean: number;
    switch (d.kind) {
      case 'gut':
        lean = 0.95;
        break;
      case 'chest':
        lean = 0.8;
        break;
      case 'back':
        lean = -0.2; // arched away from it
        break;
      case 'throat':
        lean = 0.5;
        break;
      case 'leg':
        lean = 0.78;
        break;
      default:
        lean = 0.6;
    }
    lean = lean * sm(t, 0.08, hitT + 0.3) - (d.kind === 'back' ? -0.25 : 0.32) * jolt + 0.05 * wob * stag;
    lean += sm(buck, 0, 1) * (d.kind === 'back' ? 0.55 : 0.2) + (d.knees ? 0.15 * sm(buck, 0.5, 1) : 0);
    // Pitching forward in a stumble; rocking on his heels as he sways
    lean += 0.38 * dip * Math.cos(e.walkDir) + (leg?.kind === 'sway' && buck === 0 ? 0.1 * Math.sin(t * 2.6 + d.seed) : 0);
    // Thrown back from the hips as he reels, his feet scrambling to get back under him: whatever
    // hunch he had goes, and over backwards he goes
    lean = THREE.MathUtils.lerp(lean, -0.7, reel);
    // The legs going: onto his knees (the kneel, and a moment there, swaying), or just giving a little as he goes over
    if (d.knees && buck > 0) e.setKneeling(true);
    const crouch = d.knees && buck > 0 ? 0 : Math.max(d.kind === 'leg' ? 0.2 * sm(t, 0.05, 0.3) * (1 - sm(stag, 0, 0.15)) : 0, 0.22 * sm(buck, 0, 1));
    const stance = 0.55 * (1 - sm(t, hitT * 0.6, hitT * 1.1));
    // The hurt side turned away with it
    const twist = -d.side * (0.32 * jolt + 0.12) + 0.06 * wob + 0.14 * tip;

    // ---- His hands: on it, and the other one out for balance or over the first
    d.reach = Math.min(1, d.reach + dt / 0.22);
    const k = sm(d.reach, 0, 1);
    e.root.updateMatrixWorld(true);
    d.box.updateWorldMatrix(true, false);
    const at = (off: number, lift = 0, across = 0): THREE.Vector3 => {
      const p = RangeDeaths._w.copy(d.local).addScaledVector(d.out, off);
      d.box.localToWorld(p);
      const b = e.root.worldToLocal(p);
      b.y += lift;
      b.x += across;
      return b.clone();
    };
    const outBody = (): THREE.Vector3 => {
      const n = RangeDeaths._b.copy(d.out).transformDirection(d.box.matrixWorld);
      // world → body frame (the root is turned about y only)
      return n.applyQuaternion(RangeDeaths._q.copy(e.root.quaternion).invert()).normalize().clone();
    };
    const n = outBody();
    const palm = n.clone().negate();
    const thumb = V(0, 1, 0).addScaledVector(palm, -palm.y).normalize();
    // Shoulders rounded down over it, the head with them (none of that for a hole in his back: he arches)
    const hunch = d.kind === 'back' ? 0 : Math.max(0, lean) * k * (1 - 0.7 * reel);
    const shift = V(0.045 * tip, -0.09 * hunch - 0.06 * dip, -0.13 * hunch - 0.06 * dip * Math.cos(e.walkDir));
    const pose: NonNullable<Enemy['pose']> = { lean: -lean, crouch, stance, twist, shift, curl: 0.45 };
    // Where a hand hangs at rest, for easing from
    const rest = (s: number): THREE.Vector3 => V(0.3 * s, 0.82, -0.05);
    const placeHand = (s: number, target: THREE.Vector3): void => {
      const h = rest(s).lerp(target, k);
      if (s > 0) {
        pose.handR = h;
        pose.palmR = palm;
        pose.thumbR = thumb;
      } else {
        pose.handL = h;
        pose.palmL = palm;
        pose.thumbL = thumb;
      }
    };
    const flail = (s: number): void => {
      // A little out from his side for his balance, swinging with the stagger; letting go as his legs do
      const go = sm(buck, 0, 1);
      // (reeling, flung right out and forward, grabbing at the air)
      const out = (0.32 + 0.16 * wob * (0.4 + stag)) * (1 - 0.6 * go) + 0.75 * reel + 0.35 * Math.max(0, tip * s);
      const q = RangeDeaths._q.setFromEuler(RangeDeaths._e.set(0.12 + 0.14 * Math.sin(t * 3.1 + d.seed) + 0.2 * go - 0.7 * reel, 0, out * s));
      if (s > 0) {
        pose.armR = q.clone();
        pose.foreR = 0.35 + 0.15 * wob;
      } else {
        pose.armL = q.clone();
        pose.foreL = 0.35 + 0.15 * wob;
      }
    };
    switch (d.kind) {
      case 'chest':
      case 'gut':
      case 'throat': {
        // One hand flat on it, the other over the first, pressing — that one let go and flung out
        // for his balance as he reels back
        placeHand(d.hand, at(0.05));
        const s2 = -d.hand;
        const press = at(0.085, d.kind === 'throat' ? -0.03 : 0.045, -d.hand * 0.07);
        const flung = V(0.62 * s2, 1.32 + 0.06 * Math.sin(t * 9 + d.seed), -0.22);
        placeHand(s2, press.lerp(flung, sm(reel, 0, 0.6)));
        break;
      }
      case 'back': {
        // Round behind him for it; it isn't easy to reach
        placeHand(d.hand, at(0.06));
        pose.elbow = V(0.9, -0.3, 0.6);
        flail(-d.hand);
        break;
      }
      case 'arm': {
        // The shot arm hangs; the other hand grips it where it went in
        placeHand(d.hand, at(0.04));
        const s = -d.hand;
        // (dead weight: straight down, swinging with his steps)
        const q = RangeDeaths._q.setFromEuler(RangeDeaths._e.set(0.04 + 0.14 * Math.sin(t * 4.3 + d.seed), 0, 0.09 * s));
        if (s > 0) {
          pose.armR = q.clone();
          pose.foreR = 0.12;
        } else {
          pose.armL = q.clone();
          pose.foreL = 0.12;
        }
        break;
      }
      case 'leg': {
        placeHand(d.hand, at(0.05));
        flail(-d.hand);
        break;
      }
    }
    // Head down at it (back on a throat or back wound), rolling as he goes (the rig's +x is the chin up)
    const nod = d.kind === 'throat' ? -0.15 : d.kind === 'back' ? -0.3 : 0.4;
    // (reeling, it's thrown back: the chin up and over)
    // (drunk, it lolls: rolling about on his neck, dropping and coming back up)
    pose.head = new THREE.Euler(
      -(nod * k * (1 - reel) + 0.15 * sm(buck, 0, 1)) + 0.35 * reel + 0.14 * drunk * Math.sin(t * 1.1 + d.seed * 0.3),
      0.1 * wob,
      0.12 * wob * stag + drunk * (0.24 * Math.sin(t * 1.7 + d.seed) - 0.12 * tip)
    );
    e.pose = pose;
    e.setAgony(0.75 + 0.25 * Math.abs(Math.sin(t * 1.7 + d.seed)));

    // ---- Sounds: groaning as he goes, screaming as he stumbles, weaker as he goes on; a last groan going down
    if (t >= d.nextVoice && buck < 0.5) {
      const scream = dip > 0.3 || reel > 0.3 ? Math.random() < 0.6 : Math.random() < 0.3;
      this.o.voice(e, scream ? 'scream' : 'groan', (0.55 + 0.45 * Math.random()) * (1 - 0.4 * stag));
      d.nextVoice = t + (scream ? 0.6 : 0.85) + 0.8 * Math.random();
    }

    // ---- Down
    if (buck >= 1) {
      this.dying.delete(e);
      e.ragdollFromPose = true;
      e.ragdollKeepBends = true;
      // Over forward and to the hurt side, gently: there's no round in it now
      const dir = fwd.clone().multiplyScalar(0.7);
      dir.addScaledVector(V(Math.cos(e.yaw), 0, -Math.sin(e.yaw)), 0.4 * d.side).setY(-0.3).normalize();
      const at0 = e.root.localToWorld(V(0, 1.15, -0.1));
      this.o.voice(e, 'groan', 0.5);
      this.o.fall(e, at0, dir, d.kind === 'leg' ? 'leg' : 'torso', d.knees ? 0.3 : 0.55);
      e.pose = null;
      e.walkDir = 0;
      e.setKneeling(false);
    }
  }
}
