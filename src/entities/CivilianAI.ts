import * as THREE from 'three';
import type { Enemy } from './Enemy';
import type { AudioManager } from '../core/AudioManager';
import type { Collider, Waypoint } from '../environment/OfficeLevelBuilder';
import { EventBus, Events } from '../core/EventBus';
import { NavGrid } from './NavGrid';
import { handPhone } from '../scenes/StaffPoses';
import { PoseBlend, type HeldPose } from './PoseBlend';

const RUN = 4.5;
const DUCK_RUN = 3.5;
const CALM_SPEED = 1.45;
const RADIUS = 0.32;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const smooth = (x: number): number => {
  const u = THREE.MathUtils.clamp(x, 0, 1);
  return u * u * (3 - 2 * u);
};

/** Palms to whoever's in front of him, thumbs in. */
const STOP = { palmR: V(0, 0, -1), thumbR: V(-1, 0, 0), palmL: V(0, 0, -1), thumbL: V(1, 0, 0) };

/**
 * Somewhere on a floor there's something to do: get down out of sight
 * (`cover`: under a desk, in the corner of a booth), hammer on a locked door
 * (`door`), slide down a wall afterwards (`wall`), stop on the way past
 * (`desk`). `yaw` is the way they face once they're there.
 */
export interface StaffSpot {
  pos: THREE.Vector3;
  yaw: number;
  kind: 'cover' | 'door' | 'wall' | 'desk';
  /** Who's got it. */
  by?: CivilianAI | null;
}

/** What the staff know about the floor they're on. Handed to every one of them. */
export interface StaffWorld {
  spots: StaffSpot[];
  /** Whoever's shooting, alive. */
  threats: () => Enemy[];
  /** Everyone on the staff, the dead ones too. */
  staff: () => Enemy[];
  /** Ravi's eyes, and the way he's looking. */
  ravi: () => { eye: THREE.Vector3; yaw: number };
  audio: AudioManager;
  say?: (who: string, text: string, seconds?: number) => void;
  /** Seconds before anybody may shout something at him again. Shared, so they don't all go at once. */
  hush: { t: number };
}

type Style = 'hands' | 'ears' | 'duck' | 'lookback' | 'sprint' | 'flail';
export type StaffAct =
  | 'run' | 'cower' | 'freeze' | 'plead' | 'help' | 'door' | 'point' | 'stumble' // while it's going on
  | 'stroll' | 'breath' | 'sit' | 'mourn' | 'console' | 'thanks' | 'stare' | 'watch' | 'chat' | 'read' | 'hark'; // and when it isn't

const SHOUTS_BEHIND = ['BEHIND YOU!', 'Ravi! Behind you!', 'Turn around! TURN AROUND!'];
const SHOUTS_OVER = ['Over there! He is over there!', 'That way! One of them!', 'There! THERE!', 'He went that way, Ravi!'];
const THANKS = ['Thank you. Thank you, Ravi.', 'I am taking the rest of the day off.', 'The service door. Go!', 'I will cover your shift, bhai.', 'My mother said do not take this job.'];

/**
 * CivilianAI — the call-centre staff caught in the raid. No weapons and no
 * interest in fighting, but each of them does something about it: gets down
 * behind a desk and stays there, looking up when it goes quiet; freezes at a
 * shot and then bolts; trips over his own feet; backs away from an agent
 * with his hands out and goes down on his knees; hammers on a locked door;
 * tries to shake a colleague who isn't getting up; whispers down a phone;
 * and if it's Ravi who turns up, points him at the nearest of them.
 *
 * When it's over they come down off it, each in their own way: hands on
 * knees, sat against a wall with his head in his hands, stood over a body, a
 * hand on somebody's shoulder, a word to Ravi.
 *
 * Without a StaffWorld they just run the waypoints with their hands up.
 */
export class CivilianAI {
  state: 'panic' | 'calm' = 'panic';
  act: StaffAct = 'run';
  private mood: 'calm' | 'concerned' = 'calm';
  private blend: PoseBlend;
  private t: number;
  private actT = 0;
  private actLen = 0;
  private variant = 0;
  private side = 1;
  /** What to do on getting where they're going. */
  private then: { act: StaffAct; yaw?: number; at?: THREE.Vector3; who?: Enemy; len: number } | null = null;
  private spot: StaffSpot | null = null;
  private who: Enemy | null = null;
  private at = new THREE.Vector3();
  private style: Style = 'hands';
  private path: THREE.Vector3[] = [];
  private stuckTimer = 0;
  private lastPos = new THREE.Vector3();
  private slideV = new THREE.Vector3();
  /** The last shot near them, and how long since. */
  private shotAt = new THREE.Vector3();
  private sinceShot = 99;
  private sense = Math.random() * 0.3;
  private threat: Enemy | null = null;
  private threatD = 99;
  private peek = 0;
  private peekWant = 0;
  private nextPeek = 2;
  private beat = 0;
  private shouted = 0;
  private prop: THREE.Object3D | null = null;
  private unsub: () => void;
  private readonly bounds = new THREE.Box3();

  constructor(
    private civ: Enemy,
    waypoints: Waypoint[],
    private colliders: Collider[],
    bus: EventBus,
    private world: StaffWorld | null = null,
    /** What they do first, rather than whatever comes to them. */
    first?: StaffAct
  ) {
    this.waypoints = waypoints;
    for (const w of waypoints) this.bounds.expandByPoint(w.pos);
    this.bounds.expandByScalar(3.5);
    this.blend = new PoseBlend(civ);
    this.t = Math.random() * 20;
    this.side = Math.random() < 0.5 ? 1 : -1;
    this.lastPos.copy(civ.position);
    civ.setScared();
    civ.naturalArms = true;
    if (first && world) this.begin(first);
    else this.bolt();
    this.unsub = bus.on<{ position: THREE.Vector3; radius: number; kind: string }>(Events.Sound, (s) => {
      if (this.state !== 'panic' || !this.civ.alive || s.kind !== 'gunshot') return;
      const d = this.civ.position.distanceTo(s.position);
      if (d < s.radius) this.heardShot(s.position, d);
    });
  }
  private waypoints: Waypoint[];

  dispose(): void {
    this.unsub();
    this.leave();
    this.drop();
    this.civ.setRun(false);
    this.civ.setHeadLook(null);
    this.civ.speaking = false;
    this.civ.walkDir = 0;
  }

  /**
   * The floor is clear: stop panicking.
   *
   * `mood` picks what they settle into: 'calm' for somewhere nothing has
   * happened yet, 'concerned' for somewhere it has.
   */
  calmDown(mood: 'calm' | 'concerned' = 'calm'): void {
    if (this.state === 'calm') return;
    this.state = 'calm';
    this.mood = mood;
    this.civ.setHandsUp(false);
    this.civ.setCoveringEars(false);
    this.civ.setRun(false);
    this.drop();
    if (mood === 'concerned') this.civ.setConcerned();
    this.leave();
    if (!this.world || mood === 'calm') this.wander();
    else this.settle(true);
  }

  // ------------------------------------------------------------- deciding

  private get grid(): NavGrid {
    return NavGrid.of(this.colliders, this.bounds, RADIUS + 0.02);
  }

  /** Off to somewhere, to do `then` when they get there. False if there's no way. */
  private go(to: THREE.Vector3, then: CivilianAI['then']): boolean {
    const p = this.grid.path(this.civ.position, to);
    if (!p) return false;
    this.path = p;
    this.then = then;
    this.act = this.state === 'panic' ? 'run' : 'stroll';
    this.actT = 0;
    this.actLen = 14;
    this.stuckTimer = 0;
    this.up();
    return true;
  }

  /** Off their knees, and whatever the last thing was let go of. */
  private up(): void {
    this.civ.setKneeling(false);
    this.civ.setSlumped(false);
    this.civ.setHeadLook(null);
    this.civ.speaking = false;
    this.civ.walkDir = 0;
    this.who = null;
    this.drop();
  }

  private leave(): void {
    if (this.spot?.by === this) this.spot.by = null;
    this.spot = null;
  }

  private restyle(): void {
    const was = this.style;
    // (never the same way of running twice together)
    do this.style = pick(['hands', 'ears', 'duck', 'duck', 'lookback', 'sprint', 'flail'] as const);
    while (this.style === was);
    this.civ.setHandsUp(this.style === 'hands');
    this.civ.setCoveringEars(this.style === 'ears');
    this.civ.setRun(this.style !== 'duck');
    this.civ.setScared();
  }

  /** Run for it: to somewhere to hide if there is one, else to wherever's furthest from the noise. */
  private bolt(from?: THREE.Vector3): void {
    this.leave();
    this.restyle();
    if (this.world) {
      const s = this.hide(from);
      if (s && this.go(s.pos, { act: 'cower', yaw: s.yaw, len: 9 + Math.random() * 12 })) {
        this.spot = s;
        s.by = this;
        return;
      }
    }
    let to = pick(this.waypoints).pos;
    if (from) {
      let bestD = -1;
      for (let i = 0; i < 6; i++) {
        const c = pick(this.waypoints).pos;
        const d = c.distanceToSquared(from);
        if (d > bestD) {
          bestD = d;
          to = c;
        }
      }
    }
    if (!this.go(to, null)) {
      this.path = [];
      this.then = null;
      this.act = 'run';
      this.actT = 0;
      this.actLen = 0.5;
    }
  }

  /** The best free place to get down: near him, a good way off the trouble. */
  private hide(from?: THREE.Vector3): StaffSpot | null {
    let best: StaffSpot | null = null;
    let bestK = -Infinity;
    const here = this.civ.position;
    const bad = from ?? this.threat?.position ?? null;
    for (const s of this.world!.spots) {
      if (s.kind !== 'cover' || (s.by && s.by !== this)) continue;
      const d = here.distanceTo(s.pos);
      if (d < 0.6) continue;
      let k = -d * 0.55 + Math.random() * 4;
      if (bad) k += Math.min(9, bad.distanceTo(s.pos)) * 0.9;
      if (k > bestK) {
        bestK = k;
        best = s;
      }
    }
    return best;
  }

  /** What next, with it all still going on. */
  private next(): void {
    const w = this.world;
    this.civ.setScared();
    if (!w) return this.bolt();
    const roll = Math.random();
    // Somebody down that nobody's with
    if (roll < 0.28) {
      const b = this.body(11);
      if (b && this.goTo(b, 'help', 7 + Math.random() * 4)) return;
    }
    if (roll < 0.46) {
      const d = this.freeSpot('door', 16);
      if (d && this.go(d.pos, { act: 'door', yaw: d.yaw, len: 5 + Math.random() * 4 })) {
        this.leave();
        this.spot = d;
        d.by = this;
        this.restyle();
        return;
      }
    }
    this.bolt(this.threat?.position);
  }

  private freeSpot(kind: StaffSpot['kind'], within: number): StaffSpot | null {
    const c = this.world!.spots.filter((s) => s.kind === kind && !s.by && s.pos.distanceTo(this.civ.position) < within);
    return c.length ? pick(c) : null;
  }

  /** A dead colleague within reach, with nobody seeing to him. */
  private body(within: number): Enemy | null {
    let best: Enemy | null = null;
    let bestD = within;
    for (const e of this.world!.staff()) {
      if (e.alive || !e.settled || CivilianAI.tended.has(e)) continue;
      const d = e.corpseBase().distanceTo(this.civ.position);
      if (d < bestD) {
        bestD = d;
        best = e;
      }
    }
    return best;
  }
  private static tended = new WeakSet<Enemy>();

  /** Over to a body or a colleague, to stop an arm's length off. */
  private goTo(e: Enemy, act: StaffAct, len: number, off = 0.62): boolean {
    const c = e.alive ? e.position.clone() : e.corpseBase();
    c.y = this.civ.position.y;
    const d = this.civ.position.clone().sub(c).setY(0);
    if (d.lengthSq() < 0.01) d.set(1, 0, 0);
    d.normalize().multiplyScalar(off);
    if (!this.go(c.clone().add(d), { act, at: c, who: e, len })) return false;
    this.leave();
    if (this.state === 'panic') this.restyle();
    if (!e.alive) CivilianAI.tended.add(e);
    return true;
  }

  /** What next, now it's over. */
  private settle(first = false): void {
    const w = this.world!;
    this.leave();
    this.civ.setConcerned();
    const roll = Math.random();
    if (first && roll < 0.45) return this.begin(pick(['breath', 'breath', 'stare'] as const));
    const b = roll < 0.4 ? this.body(18) : null;
    if (b && this.goTo(b, 'mourn', 9 + Math.random() * 7, 0.8)) return;
    if (roll < 0.62) {
      const s = this.freeSpot('wall', 20);
      if (s && this.go(s.pos, { act: 'sit', yaw: s.yaw, len: 14 + Math.random() * 12 })) {
        this.spot = s;
        s.by = this;
        return;
      }
    }
    if (roll < 0.84) {
      const mates = w.staff().filter((e) => e.alive && e !== this.civ && e.position.distanceTo(this.civ.position) < 14);
      if (mates.length && this.goTo(pick(mates), 'console', 5 + Math.random() * 4, 0.72)) return;
    }
    this.wander();
  }

  private wander(): void {
    if (!this.world || this.mood === 'concerned') {
      if (!this.go(pick(this.waypoints).pos, this.world ? { act: pick(['stare', 'breath', 'watch'] as const), len: 4 + Math.random() * 4 } : null)) this.begin('stare');
      return;
    }
    // An ordinary shift: over to somebody's desk for a word, or off down the floor reading something
    const s = Math.random() < 0.62 ? this.freeSpot('desk', 30) : null;
    if (s && this.go(s.pos, { act: 'chat', yaw: s.yaw, len: 6 + Math.random() * 5 })) {
      this.leave();
      this.spot = s;
      s.by = this;
      return;
    }
    if (!this.go(pick(this.waypoints).pos, { act: pick(['read', 'watch'] as const), len: 3.5 + Math.random() * 3 })) this.begin('watch');
  }

  /** Start something where they stand. */
  begin(act: StaffAct, len = 0): void {
    this.act = act;
    this.actT = 0;
    this.path = [];
    this.then = null;
    this.beat = 0;
    this.variant = Math.floor(Math.random() * 4);
    this.peek = this.peekWant = 0;
    this.nextPeek = 1.5 + Math.random() * 2.5;
    const civ = this.civ;
    civ.setWalk(0);
    civ.setRun(false);
    civ.setHandsUp(false);
    civ.setCoveringEars(false);
    const LEN: Partial<Record<StaffAct, number>> = { cower: 12, freeze: 1.1, plead: 7, help: 8, door: 7, point: 3.2, stumble: 1.55, breath: 6, sit: 18, mourn: 11, console: 6, thanks: 3, stare: 6, watch: 3, chat: 7, read: 5 };
    this.actLen = len || (LEN[act] ?? 5) * (0.85 + Math.random() * 0.3);
    if (act === 'cower' && this.variant === 2) this.phone();
    if (act === 'watch' && this.mood === 'concerned') this.phone();
    if (act === 'sit') civ.setSlumped(true);
    if (act === 'sit' || act === 'mourn') civ.setShaken();
    if (act === 'thanks') civ.setConcerned();
  }

  /** A phone out of a pocket. Kept once made: it's only hidden when it's put away. */
  private phone(): void {
    if (!this.prop) {
      const g = handPhone();
      this.prop = g;
      this.civ.holdProp(g, 0.02, 'L');
    }
    this.prop.visible = true;
  }

  private drop(): void {
    if (this.prop) this.prop.visible = false;
  }

  /** A shot, `d` off. */
  private heardShot(at: THREE.Vector3, d: number): void {
    this.shotAt.copy(at);
    this.sinceShot = 0;
    if (!this.world) return this.bolt(at);
    this.peekWant = 0;
    if (this.act === 'stumble' || this.act === 'freeze') return;
    // Already down: down further. On their feet: some stop dead, some trip, the rest go faster
    if (this.act === 'cower' || this.act === 'plead') return;
    const roll = Math.random();
    if (this.act === 'run' && this.path.length) {
      if (d < 12 && roll < 0.16) this.trip();
      else if (roll < 0.4) this.bolt(at);
      return;
    }
    if (d < 13 && roll < 0.45) this.begin('freeze');
    else this.bolt(at);
  }

  private trip(): void {
    if (this.civ.rooted) return;
    this.slideV.set(-Math.sin(this.civ.yaw), 0, -Math.cos(this.civ.yaw)).multiplyScalar(RUN * 0.8);
    this.begin('stumble');
    if (this.world) this.world.audio.bodyThud(this.civ.position.distanceTo(this.world.ravi().eye) + 3);
  }

  /** Who's about: a few times a second. */
  private look(): void {
    const w = this.world!;
    this.threat = null;
    this.threatD = 99;
    for (const e of w.threats()) {
      const d = e.position.distanceTo(this.civ.position);
      if (d < this.threatD) {
        this.threatD = d;
        this.threat = e;
      }
    }
    const th = this.threat;
    if (th && this.threatD < 4.2 && this.act !== 'plead' && this.act !== 'stumble' && this.shouted <= 0 && this.civ.position.y - th.position.y < 1) {
      // One of them right on top of him
      const toward = this.civ.position.clone().sub(th.position).setY(0).normalize();
      if (toward.dot(th.forwardDir()) > 0.3 && this.grid.clear(this.civ.position, th.position)) {
        this.shouted = 9;
        this.leave();
        if (Math.random() < 0.6) {
          this.up();
          this.begin('plead');
        } else this.bolt(th.position);
        return;
      }
    }
    // Ravi, and there's one he ought to know about
    if (th && w.say && w.hush.t <= 0 && this.threatD > 5 && (this.act === 'run' || this.act === 'cower')) {
      const { eye, yaw } = w.ravi();
      const d = Math.hypot(eye.x - this.civ.position.x, eye.z - this.civ.position.z);
      const e = this.civ.eyePosition();
      if (d < 7.5 && d > 1.2 && Math.abs(eye.y - e.y) < 1.4) {
        // Only if Ravi can see who's telling him
        const fx = -Math.sin(yaw);
        const fz = -Math.cos(yaw);
        const front = ((this.civ.position.x - eye.x) * fx + (this.civ.position.z - eye.z) * fz) / d;
        if (front > 0.55 && this.grid.clear(this.civ.position, eye)) {
          const back = (th.position.x - eye.x) * fx + (th.position.z - eye.z) * fz < 0;
          w.hush.t = 11;
          this.leave();
          this.up();
          this.who = th;
          this.begin('point');
          this.who = th;
          this.civ.speaking = true;
          w.say(this.civ.name === 'DEV' ? 'DEV' : 'STAFF', pick(back ? SHOUTS_BEHIND : SHOUTS_OVER), 2.6);
          w.audio.enemyShout(d + 4);
        }
      }
    }
  }

  // --------------------------------------------------------------- update

  update(dt: number): void {
    const civ = this.civ;
    if (!civ.alive) return;
    this.t += dt;
    this.actT += dt;
    this.sinceShot += dt;
    this.shouted -= dt;
    if (this.world && this.state === 'panic' && (this.sense -= dt) <= 0) {
      this.sense = 0.25 + Math.random() * 0.1;
      this.look();
    }
    let want: HeldPose | null = null;
    let rate = 8;
    if (this.act === 'run' || this.act === 'stroll') {
      this.travel(dt);
      want = this.act === 'run' ? this.running() : this.strolling();
    } else {
      civ.setWalk(0);
      const p = this.doing(dt);
      want = p.pose;
      rate = p.rate ?? 7;
      if (this.actT > this.actLen) this.over();
    }
    civ.pose = this.blend.step(dt, want, rate);
    // Shot while they're down, they go over from there
    civ.ragdollFromPose = civ.ragdollKeepBends = civ.rooted || (civ.pose?.crouch ?? 0) > 0.25;
  }

  /** Done with that. */
  private over(): void {
    const was = this.act;
    this.up();
    if (this.state === 'panic') {
      if (was === 'cower' && this.threatD < 9 && Math.random() < 0.45) {
        // Not yet
        const s = this.spot;
        this.begin('cower');
        this.spot = s;
        return;
      }
      if (was === 'stumble' || was === 'freeze' || was === 'point' || was === 'plead') this.bolt(this.sinceShot < 4 ? this.shotAt : this.threat?.position);
      else this.next();
      return;
    }
    if (this.mood === 'calm') this.wander();
    else this.settle();
  }

  private travel(dt: number): void {
    const civ = this.civ;
    // Not till they're properly up off the floor
    if (civ.rooted) {
      civ.setWalk(0);
      return;
    }
    const panic = this.state === 'panic';
    const target = this.path[0];
    if (!target || this.actT > this.actLen) {
      const then = target ? null : this.then;
      if (then) {
        const s = this.spot;
        this.up();
        this.begin(then.act, then.len);
        this.spot = s;
        this.who = then.who ?? null;
        if (then.at) this.at.copy(then.at);
        else if (then.yaw !== undefined) this.at.copy(civ.position).add(V(-Math.sin(then.yaw), 0, -Math.cos(then.yaw)));
      } else if (panic) this.next();
      else this.over();
      return;
    }
    const to = target.clone().sub(civ.position).setY(0);
    const dist = to.length();
    if (dist < (this.path.length > 1 ? 0.35 : 0.14)) {
      this.path.shift();
      return;
    }
    to.divideScalar(dist);
    if (dist > 0.5 || this.path.length > 1) this.goRound(to);
    const speed = panic ? (this.style === 'duck' ? DUCK_RUN : RUN) : CALM_SPEED;
    civ.faceToward(civ.position.clone().addScaledVector(to, 2), dt, panic ? 9 : 4.5);
    // Rounding a corner they lose a bit of it
    const ahead = -Math.sin(civ.yaw) * to.x - Math.cos(civ.yaw) * to.z;
    const v = speed * (0.45 + 0.55 * Math.max(0, ahead));
    civ.setWalk(panic ? (this.style === 'duck' ? 0.85 : 1) : 0.45);
    const step = Math.min(v * dt, dist);
    this.slide(to.x * step, to.z * step);
    // Wedged against something: somewhere else, then
    if (civ.position.distanceToSquared(this.lastPos) < (step * 0.25) ** 2) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.6) {
        this.stuckTimer = 0;
        if (panic) this.bolt();
        else this.wander();
      }
    } else this.stuckTimer = 0;
    this.lastPos.copy(civ.position);
  }

  // ----------------------------------------------------------- the poses

  private running(): HeldPose | null {
    const t = this.t;
    const j = Math.sin(t * 11);
    switch (this.style) {
      case 'duck':
        // Bent double, one arm over his head and the other out feeling along
        return this.side > 0
          ? { lean: -0.62, shift: V(0, -0.11, -0.24), handR: V(0.03, 1.52 + 0.01 * j, -0.27), elbowR: V(1, 0.3, -0.7), handL: V(-0.28, 0.95 + 0.05 * j, -0.5), curl: 0.35, head: new THREE.Euler(-0.18, 0.15 * Math.sin(t * 2.1), 0) }
          : { lean: -0.62, shift: V(0, -0.11, -0.24), handL: V(-0.03, 1.52 + 0.01 * j, -0.27), elbowL: V(1, 0.3, -0.7), handR: V(0.28, 0.95 - 0.05 * j, -0.5), curl: 0.35, head: new THREE.Euler(-0.18, 0.15 * Math.sin(t * 2.1), 0) };
      case 'lookback': {
        // Over his shoulder every other stride or so
        const k = smooth((Math.sin(t * 1.9) + 0.25) * 2.2);
        return { twist: 0.42 * k * this.side, head: new THREE.Euler(0.04, 0.95 * k * this.side, 0) };
      }
      case 'flail':
        return {
          handR: V(0.42, 1.5 + 0.2 * Math.sin(t * 13), -0.22 + 0.15 * Math.cos(t * 13)),
          handL: V(-0.42, 1.5 + 0.2 * Math.sin(t * 13 + 2.4), -0.22 + 0.15 * Math.cos(t * 13 + 2.4)),
          curl: 0.08,
          head: new THREE.Euler(0.12, 0.2 * Math.sin(t * 6), 0)
        };
      default:
        return null; // hands up, ears covered or flat out: the animation has it
    }
  }

  private strolling(): HeldPose | null {
    const t = this.t;
    if (this.mood === 'calm') return { head: new THREE.Euler(0, 0.35 * Math.sin(t * 0.55) * Math.max(0, Math.sin(t * 0.21)), 0) };
    // Afterwards: arms wrapped round himself, or a hand to the back of his neck, looking at the floor
    return this.side > 0
      ? { handR: V(-0.15, 1.19, -0.15), handL: V(0.15, 1.14, -0.16), curl: 0.6, shift: V(0, -0.02, -0.03), head: new THREE.Euler(-0.28 + 0.05 * Math.sin(t), 0.2 * Math.sin(t * 0.5), 0) }
      : { handR: V(0.05, 1.55, 0.07), elbowR: V(1, 0.4, -0.3), curl: 0.6, head: new THREE.Euler(-0.3, 0.25 * Math.sin(t * 0.6), 0) };
  }

  private doing(dt: number): { pose: HeldPose | null; rate?: number } {
    const civ = this.civ;
    const t = this.t;
    const u = this.actT;
    const shake = 0.007 * Math.sin(t * 27) + 0.005 * Math.sin(t * 37);
    const ravi = this.world?.ravi().eye ?? this.shotAt;
    switch (this.act) {
      case 'cower': {
        civ.faceToward(this.at, dt, 6);
        // Up for a look when it's been quiet a while; straight back down if it isn't
        const duck = this.sinceShot < 0.7;
        if (duck) this.peekWant = 0;
        else if ((this.nextPeek -= dt) <= 0) {
          this.peekWant = this.peekWant ? 0 : 1;
          this.nextPeek = this.peekWant ? 0.9 + Math.random() * 1.3 : 2.2 + Math.random() * 3.6;
        }
        this.peek += (this.peekWant - this.peek) * Math.min(1, dt * (this.peekWant ? 3.4 : 12));
        const k = this.peek;
        if (k > 0.4) civ.setHeadLook(this.threat ? this.threat.eyePosition() : ravi);
        else civ.setHeadLook(null);
        const rock = 0.018 * Math.sin(t * 2.4);
        if (this.variant === 2 && !duck) {
          // On the phone, a hand round it so it doesn't carry
          civ.speaking = Math.sin(t * 1.1) > -0.35;
          if (civ.speaking && (this.beat -= dt) <= 0) {
            this.beat = 2 + Math.random() * 2.4;
            const d = civ.position.distanceTo(ravi);
            if (d < 7) this.world!.audio.murmur(d + 9, this.side > 0);
          }
          return {
            rate: 6,
            pose: {
              crouch: 0.94 - 0.4 * k,
              lean: -0.36,
              shift: V(0, -0.06, -0.1),
              handL: V(-0.12, 1.2 + 0.17 * k, -0.17),
              palmL: V(1, 0, 0.2).normalize(),
              thumbL: V(0, 1, 0.8).normalize(),
              handR: V(0.03, 1.1 + 0.17 * k + shake, -0.35),
              palmR: V(-0.3, 0, 1).normalize(),
              thumbR: V(0, 1, 0),
              curl: 0.5,
              ...(k < 0.4 ? { head: new THREE.Euler(-0.2, 0.3 * Math.sin(t * 0.9), 0.1) } : {})
            }
          };
        }
        if (this.variant === 1) {
          // Knees hugged, rocking
          return {
            rate: duck ? 16 : 6,
            pose: {
              crouch: 1 - 0.45 * k,
              lean: -0.55 + rock * 2 + 0.3 * k,
              shift: V(0, -0.1 + 0.08 * k, -0.16 + rock * 1.4),
              handR: V(-0.13, 0.66 + 0.25 * k, -0.43 + rock),
              handL: V(0.13, 0.62 + 0.25 * k, -0.45 + rock),
              curl: 0.7,
              ...(k < 0.4 ? { head: new THREE.Euler(-0.62 + (duck ? -0.15 : 0), 0, 0.04 * Math.sin(t * 1.3)) } : {})
            }
          };
        }
        // Both arms over his head
        return {
          rate: duck ? 18 : 7,
          pose: {
            crouch: (duck ? 1 : 0.93) - 0.45 * k,
            lean: -0.5 + 0.35 * k - (duck ? 0.12 : 0),
            shift: V(0, -0.08 + 0.07 * k - (duck ? 0.05 : 0), -0.15 + 0.1 * k),
            handR: V(0.08 + 0.12 * k, 1.27 - 0.2 * k + shake, -0.16 - 0.16 * k),
            handL: V(-0.08 - 0.12 * k, 1.27 - 0.2 * k - shake, -0.16 - 0.16 * k),
            elbow: V(1, 0.1 - 0.9 * k, -0.8 + 0.4 * k),
            curl: 0.45,
            ...(k < 0.4 ? { head: new THREE.Euler(-0.5, 0, 0) } : {})
          }
        };
      }

      case 'freeze':
        // Stopped dead: shoulders up round his ears, hands half way to them, eyes on where it came from
        civ.setHeadLook(this.shotAt.clone().setY(civ.position.y + 1.5));
        return { rate: 20, pose: { crouch: 0.16, shift: V(0, 0.015, 0.03), lean: 0.06, handR: V(0.21, 1.33 + shake, -0.23), handL: V(-0.21, 1.31 - shake, -0.22), ...STOP, curl: 0.25, stance: 0.4 } };

      case 'plead': {
        const th = this.threat;
        if (th) {
          civ.faceToward(th.position, dt, 6);
          civ.setHeadLook(th.eyePosition());
        }
        // Backing off with his hands out...
        if (u < 1.5) {
          civ.walkDir = Math.PI;
          civ.setWalk(0.45 * (1 - smooth((u - 1.1) / 0.4)));
          const b = V(Math.sin(civ.yaw), 0, Math.cos(civ.yaw)).multiplyScalar(1.2 * dt * (1 - smooth((u - 1.1) / 0.4)));
          this.slide(b.x, b.z);
          return { rate: 11, pose: { handR: V(0.2, 1.3 + shake, -0.43), handL: V(-0.2, 1.27 - shake, -0.41), ...STOP, curl: 0.08, shift: V(0, 0, 0.05) } };
        }
        // ...and down on his knees, hands together
        civ.walkDir = 0;
        civ.setKneeling(true);
        civ.speaking = true;
        const beg = 0.035 * Math.sin(t * 9);
        const up = Math.sin(t * 0.9) > 0.35;
        return {
          rate: 6,
          pose: up
            ? { handR: V(0.21, 1.12 + shake, -0.38), handL: V(-0.21, 1.1 - shake, -0.38), ...STOP, curl: 0.1, lean: -0.1 }
            : { handR: V(0.018, 0.98 + beg, -0.32), handL: V(-0.018, 0.98 + beg, -0.32), palmR: V(-1, 0, 0), thumbR: V(0, 0.4, 1).normalize(), palmL: V(1, 0, 0), thumbL: V(0, 0.4, 1).normalize(), curl: 0.18, lean: -0.22, shift: V(0, -0.02, -0.06) }
        };
      }

      case 'stumble': {
        // His feet go: pitched forward on to hands and knees, along the floor a bit, and up again
        const slip = Math.max(0, 1 - u / 0.55);
        this.slide(this.slideV.x * slip * dt, this.slideV.z * slip * dt);
        civ.setKneeling(u > 0.1 && u < 1.0);
        civ.setHeadLook(null);
        if (u < 0.2) return { rate: 16, pose: { lean: -0.5, shift: V(0, -0.08, -0.2), handR: V(0.3, 1.1, -0.56), handL: V(-0.3, 1.2, -0.52), curl: 0.05, head: new THREE.Euler(0.3, 0, 0) } };
        if (u < 1.0) {
          const push = smooth((u - 0.7) / 0.3);
          return {
            rate: 18,
            pose: {
              lean: -1.15 + 0.5 * push,
              shift: V(0, -0.3 + 0.18 * push, -0.42 + 0.14 * push),
              handR: V(0.2, 0.08, -0.62),
              handL: V(-0.2, 0.08, -0.56),
              palmR: V(0, -1, 0),
              thumbR: V(-1, 0, 0),
              palmL: V(0, -1, 0),
              thumbL: V(1, 0, 0),
              curl: 0.08,
              head: new THREE.Euler(0.45, 0.3 * Math.sin(t * 5), 0)
            }
          };
        }
        return { rate: 9, pose: { lean: -0.4, shift: V(0, -0.06, -0.16), handR: V(0.28, 0.9, -0.3), handL: V(-0.28, 0.9, -0.3), curl: 0.3 } };
      }

      case 'help': {
        civ.faceToward(this.at, dt, 6);
        civ.setKneeling(true);
        const cyc = u % 4.6;
        const breath = 0.02 * Math.sin(t * 3.4);
        if (cyc < 2.5) {
          // Both hands on him, shaking him: come on, get up
          const push = Math.sin(t * 9.5);
          civ.speaking = true;
          civ.setHeadLook(this.at);
          return { rate: 9, pose: { lean: -0.75 - 0.05 * push, shift: V(0, -0.14 - 0.01 * push, -0.28 - 0.02 * push), handR: V(0.13, 0.3 + 0.02 * push, -0.6 - 0.03 * push), handL: V(-0.13, 0.31 + 0.02 * push, -0.56 - 0.03 * push), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.3 } };
        }
        civ.speaking = false;
        if (cyc < 3.6) {
          // Up, looking round for anybody
          civ.setHeadLook(this.threat ? this.threat.eyePosition() : ravi);
          return { rate: 7, pose: { lean: -0.25, shift: V(0, -0.04, -0.08), handR: V(0.12, 0.34, -0.5), handL: V(-0.24, 1.0 + breath, -0.34), curl: 0.2 } };
        }
        // Both hands to his own head
        civ.setHeadLook(null);
        return { rate: 6, pose: { lean: -0.2, shift: V(0, -0.04, -0.05), handR: V(0.11, 1.3 + breath, -0.07), handL: V(-0.11, 1.3 + breath, -0.07), elbow: V(1, 0.2, -0.4), curl: 0.5, head: new THREE.Euler(-0.35, 0, 0) } };
      }

      case 'door': {
        civ.faceToward(this.at, dt, 7);
        const cyc = u % 3.4;
        const d = civ.position.distanceTo(ravi);
        if (cyc < 1.5) {
          // Both fists on it
          const a = Math.max(0, Math.sin(t * 14));
          const b = Math.max(0, Math.sin(t * 14 + Math.PI));
          if ((this.beat -= dt) <= 0) {
            this.beat = 0.225;
            if (d < 14) this.world!.audio.knock(0, 0.7 * Math.max(0.08, 1 - d / 14));
          }
          return { rate: 24, pose: { handR: V(0.15, 1.46, -0.36 - 0.13 * a), handL: V(-0.15, 1.4, -0.36 - 0.13 * b), palmR: V(0, 0, -1), thumbR: V(-1, 0.2, 0).normalize(), palmL: V(0, 0, -1), thumbL: V(1, 0.2, 0).normalize(), curl: 1, lean: -0.14, shift: V(0, 0, -0.06), head: new THREE.Euler(0.05, 0, 0) } };
        }
        if (cyc < 2.5) {
          // The handle, shoulder to it
          const j = Math.sin(t * 21);
          return { rate: 13, pose: { handR: V(0.2, 1.02 + 0.03 * j, -0.42), handL: V(-0.14, 1.36, -0.42), palmL: V(0, 0, -1), thumbL: V(1, 0, 0), curl: 0.7, lean: -0.24, twist: 0.35, shift: V(0.03, -0.02, -0.12 - 0.02 * Math.abs(j)), head: new THREE.Euler(-0.3, -0.2, 0) } };
        }
        // And behind him
        return { rate: 10, pose: { handR: V(0.2, 1.05, -0.4), handL: V(-0.18, 1.3, -0.36), curl: 0.5, twist: 0.55 * this.side, head: new THREE.Euler(0, 1.15 * this.side, 0) } };
      }

      case 'point': {
        civ.speaking = u < 2;
        civ.setHeadLook(ravi);
        const th = this.who;
        if (!th) return { pose: null };
        // Half turned to Ravi, the arm out at whoever it is, and jabbing at it
        const toRavi = ravi.clone().sub(civ.position).setY(0).normalize();
        const toHim = th.position.clone().sub(civ.position).setY(0).normalize();
        civ.faceToward(toHim.multiplyScalar(1.6).add(toRavi).add(civ.position), dt, 9);
        const rel = th.position.clone().sub(civ.position);
        const c = Math.cos(civ.yaw);
        const s = Math.sin(civ.yaw);
        const lx = rel.x * c - rel.z * s;
        const lz = rel.x * s + rel.z * c;
        const l = Math.hypot(lx, lz) || 1;
        const jab = 0.5 + 0.08 * Math.max(0, Math.sin(t * 10));
        const right = lx >= 0;
        const hand = V((right ? 0.2 : -0.2) + (lx / l) * jab, 1.42, (lz / l) * jab);
        const down = V(right ? -0.16 : 0.16, 1.12, -0.26);
        return { rate: 12, pose: { ...(right ? { handR: hand, handL: down } : { handL: hand, handR: down }), curl: 0.3, crouch: 0.14, lean: -0.12, shift: V(0, 0, -0.04) } };
      }

      // ---- afterwards
      case 'breath': {
        // Hands on his knees, getting it back
        const b = Math.sin(t * 3.3);
        const up = smooth((u - this.actLen + 1) / 0.8);
        civ.setHeadLook(null);
        return { rate: 4.5, pose: { crouch: 0.3 * (1 - up), lean: (-0.78 + 0.05 * b) * (1 - up) - 0.05, shift: V(0, (-0.17 + 0.014 * b) * (1 - up), -0.31 * (1 - up)), handR: V(0.16, 0.52 + 0.4 * up, -0.23), handL: V(-0.16, 0.52 + 0.4 * up, -0.23), palmR: V(0, -0.9, 0.4).normalize(), thumbR: V(-1, 0, 0), palmL: V(0, -0.9, 0.4).normalize(), thumbL: V(1, 0, 0), curl: 0.4, head: new THREE.Euler(-0.3 + 0.08 * b, 0.1 * Math.sin(t * 0.7), 0) } };
      }

      case 'sit': {
        // Down the wall, his head in his hands; up now and then to look at nothing
        civ.faceToward(this.at, dt, 6);
        const b = 0.008 * Math.sin(t * 2);
        const lift = smooth((Math.sin(t * 0.5 + this.variant) - 0.1) * 3);
        const near = ravi.distanceTo(civ.position) < 4.5 && lift > 0.6;
        civ.setHeadLook(near ? ravi : null);
        if (u < 0.7) return { pose: null };
        return { rate: 4, pose: { handR: V(0.07 + 0.09 * lift, 0.98 - 0.42 * lift + b, -0.19 - 0.12 * lift), handL: V(-0.07 - 0.09 * lift, 0.98 - 0.42 * lift + b, -0.19 - 0.12 * lift), curl: 0.4, ...(near ? {} : { head: new THREE.Euler(-0.5 + 0.45 * lift, 0.25 * lift * Math.sin(t * 0.4), 0) }) } };
      }

      case 'mourn': {
        civ.faceToward(this.at, dt, 4);
        civ.setHeadLook(this.at);
        const b = 0.01 * Math.sin(t * 1.7);
        if (u < 2.6) return { rate: 4, pose: { handR: V(0.03, 1.49 + b, -0.15), palmR: V(-0.3, 0, 1).normalize(), thumbR: V(0, 1, 0), handL: V(-0.08, 1.12, -0.16), curl: 0.2 } };
        // Down beside him, a hand on his shoulder
        civ.setKneeling(u < this.actLen - 0.8);
        return { rate: 4, pose: { lean: -0.5, shift: V(0, -0.09, -0.2), handR: V(0.1, 0.36 + b, -0.6), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), handL: V(-0.05, 0.92, -0.3), palmL: V(0, 0, 1), thumbL: V(0, 1, 0), curl: 0.25 } };
      }

      case 'console': {
        const m = this.who;
        if (!m || !m.alive || m.position.distanceTo(civ.position) > 1.5) {
          this.actT = this.actLen + 1; // (gone off: leave him be)
          return { pose: null };
        }
        // A hand on his shoulder, wherever that is
        const h = m.headWorld();
        civ.faceToward(h, dt, 5);
        civ.setHeadLook(h);
        civ.speaking = Math.sin(t * 1.3) > 0;
        const low = THREE.MathUtils.clamp((1.35 - (h.y - civ.position.y)) / 0.6, 0, 1);
        const pat = 0.02 * Math.max(0, Math.sin(t * 5));
        const reach = Math.min(0.56, m.position.distanceTo(civ.position) - 0.1);
        return { rate: 5, pose: { crouch: 0.75 * low, lean: -0.12 - 0.2 * low, shift: V(0, -0.02 - 0.04 * low, -0.05 - 0.08 * low), handR: V(0.16, h.y - civ.position.y - 0.17 + pat, -reach), palmR: V(0, -1, 0), thumbR: V(-1, 0, 0), handL: V(-0.18, 1.02 - 0.35 * low, -0.2), curl: 0.3 } };
      }

      case 'thanks': {
        civ.faceToward(ravi, dt, 5);
        civ.setHeadLook(ravi);
        civ.speaking = u < 1.8;
        const nod = 0.02 * Math.sin(Math.min(u, 1.6) * 8);
        return this.variant % 2
          ? { rate: 6, pose: { handR: V(0.02, 1.22, -0.17), palmR: V(-0.2, 0, 1).normalize(), thumbR: V(-0.4, 1, 0).normalize(), curl: 0.1, shift: V(0, nod, -0.03), lean: -0.12 } }
          : { rate: 7, pose: { handR: V(0.024, 1.24, -0.27 - nod), handL: V(-0.024, 1.24, -0.27 - nod), palmR: V(-1, 0, 0), thumbR: V(0, 0.4, 1).normalize(), palmL: V(1, 0, 0), thumbL: V(0, 0.4, 1).normalize(), curl: 0.02, lean: -0.16, shift: V(0, -0.02 + nod, -0.05) } };
      }

      case 'stare': {
        civ.faceToward(ravi, dt, 2);
        civ.setHeadLook(ravi);
        const b = 0.01 * Math.sin(t * 1.6);
        switch (this.variant) {
          case 0:
            return { rate: 4, pose: { handR: V(0.03, 1.49 + b, -0.15), palmR: V(-0.3, 0, 1).normalize(), thumbR: V(0, 1, 0), curl: 0.2, handL: V(-0.08, 1.12, -0.16) } };
          case 1:
            return { rate: 4, pose: { handR: V(0.1, 1.72 + b, -0.02), handL: V(-0.1, 1.72 + b, -0.02), elbow: V(1, 0.4, 0.2), curl: 0.5 } };
          case 2:
            return { rate: 4, pose: { handR: V(-0.14, 1.18 + b, -0.12), handL: V(0.14, 1.15 + b, -0.13), curl: 0.8, shift: V(0, -0.02, -0.02) } };
          default:
            return { rate: 4, pose: { handR: V(0.04, 1.58, 0.06), elbowR: V(1, 0.5, -0.2), curl: 0.6, handL: V(-0.2, 0.92, -0.06) } };
        }
      }

      // ---- an ordinary shift
      case 'watch': {
        const b = 0.006 * Math.sin(t * 2);
        // The phone (afterwards), or the time off his wrist
        if (this.mood === 'concerned') return { rate: 5, pose: { handL: V(-0.05, 1.18 + b, -0.31), palmL: V(0.1, 0.35, 0.93).normalize(), thumbL: V(0, 0.93, -0.35).normalize(), handR: V(0.09, 1.14 + 0.01 * Math.max(0, Math.sin(t * 8)), -0.29), curl: 0.5, shift: V(0, -0.01, -0.02), head: new THREE.Euler(-0.42, 0, 0) } };
        const k = smooth(u / 0.4) * (1 - smooth((u - this.actLen + 0.6) / 0.5));
        return { rate: 7, pose: { handL: V(0.02 - 0.2 * (1 - k), 1.17, -0.29), palmL: V(0, -0.8, 0.6).normalize(), thumbL: V(1, 0, 0), curl: 0.5, head: new THREE.Euler(-0.4 * k, 0.12 * k, 0) } };
      }

      case 'read': {
        // The file up in front of him, running a finger down it
        const line = (t * 0.7) % 1;
        return { rate: 6, pose: { handR: V(0.13, 1.1, -0.27), palmR: V(-0.9, 0.35, 0.2).normalize(), thumbR: V(0, 0.4, 0.9).normalize(), handL: V(-0.05, 1.2 - 0.12 * line, -0.33), curl: 0.45, shift: V(0, -0.01, -0.02), head: new THREE.Euler(-0.42, 0.06 * Math.sin(t * 0.9), 0) } };
      }

      case 'chat': {
        // At somebody's desk, leant in a bit, saying it with his free hand; then a laugh
        civ.faceToward(this.at, dt, 5);
        const talk = Math.sin(t * 0.8 + this.variant);
        civ.speaking = talk > -0.2;
        const g = civ.speaking ? 1 : 0.2;
        const laugh = talk < -0.75 ? Math.abs(Math.sin(t * 9)) * 0.02 : 0;
        return { rate: 5, pose: { handL: V(-0.24 - 0.05 * g * Math.sin(t * 2.3), 1.08 + 0.08 * g * Math.sin(t * 3.1), -0.3), palmL: V(0.3, 0.9, 0).normalize(), thumbL: V(-0.4, 0, -0.9).normalize(), curl: 0.2, lean: -0.1, shift: V(0, laugh, -0.04), head: new THREE.Euler(-0.14 + laugh * 6, 0.1 * Math.sin(t * 1.1), 0.05) } };
      }

      case 'hark':
        civ.setHeadLook(this.at);
        if (u > 0.5) civ.faceToward(this.at, dt, 1.6);
        return { rate: 5, pose: { shift: V(0, 0.01, 0.02), handL: V(-0.2, 1.02, -0.16), curl: 0.4 } };

      default:
        return { pose: null };
    }
  }

  /** A noise outside, before any of it: stops where he is and looks round at it. */
  hark(at: THREE.Vector3): void {
    if (this.state !== 'calm' || !this.world) return;
    this.leave();
    this.up();
    this.begin('hark', 30);
    this.at.copy(at);
  }

  /** Ravi's come up to one of them, afterwards: a word. */
  greet(): boolean {
    if (this.state !== 'calm' || this.mood !== 'concerned' || !this.world || this.act === 'sit' || this.act === 'mourn' || this.act === 'thanks' || this.shouted > 0) return false;
    const d = this.world.ravi().eye.clone().sub(this.civ.position).setY(0).length();
    if (d > 2.6 || this.world.hush.t > 0) return false;
    this.shouted = 30;
    this.world.hush.t = 8;
    this.leave();
    this.up();
    this.begin('thanks');
    this.world.say?.(this.civ.name === 'DEV' ? 'DEV' : 'STAFF', pick(THANKS), 2.8);
    return true;
  }

  /** Axis-separated move so they scrape along walls instead of stopping dead. */
  /** Somebody in the way: a step to one side of them, not through them. */
  private goRound(to: THREE.Vector3): void {
    const w = this.world;
    if (!w) return;
    const p = this.civ.position;
    let push = 0;
    const see = (x: number, y: number, z: number): void => {
      const dx = x - p.x;
      const dz = z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.7 || d < 1e-3 || Math.abs(y - p.y) > 1) return;
      const ahead = dx * to.x + dz * to.z;
      if (ahead < 0.05) return;
      const off = dx * -to.z + dz * to.x; // (+ to his right)
      if (Math.abs(off) > 0.75) return;
      push += (off >= -0.06 ? -1 : 1) * (1 - d / 1.7) * (1 - Math.abs(off) / 0.95);
    };
    for (const e of w.staff()) if (e !== this.civ && e.alive && e !== this.then?.who) see(e.position.x, e.position.y, e.position.z);
    for (const e of w.threats()) see(e.position.x, e.position.y, e.position.z);
    const r = w.ravi().eye;
    see(r.x, p.y, r.z);
    if (!push) return;
    push = THREE.MathUtils.clamp(push * 1.9, -1.3, 1.3);
    const x = to.x + -to.z * push;
    const z = to.z + to.x * push;
    const l = Math.hypot(x, z) || 1;
    to.set(x / l, 0, z / l);
  }

  private slide(dx: number, dz: number): void {
    const p = this.civ.position;
    const free = (x: number, z: number): boolean => {
      const box = CivilianAI.box;
      box.min.set(x - RADIUS, p.y + 0.1, z - RADIUS);
      box.max.set(x + RADIUS, p.y + 1.6, z + RADIUS);
      for (const c of this.colliders) {
        if (c.disabled) continue;
        if (box.intersectsBox(c.box)) return false;
      }
      return true;
    };
    // (already inside something, from a pose or a shove: let him out of it)
    const stuck = !free(p.x, p.z);
    if (stuck || free(p.x + dx, p.z)) p.x += dx;
    if (stuck || free(p.x, p.z + dz)) p.z += dz;
    this.civ.root.position.copy(p);
  }
  private static box = new THREE.Box3();
}
