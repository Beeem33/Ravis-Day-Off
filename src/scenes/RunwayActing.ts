import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';

/**
 * What the crew do with themselves out on the tarmac (Level 11): nobody
 * stands to attention. Each has his own ways of standing about — arms folded,
 * a hand on his hip, thumbs in his belt, rubbing his neck — and goes from one
 * to the next in his own time, weight from foot to foot; whoever's talking
 * talks with his hands, what they do following how far the line has got; the
 * rest look at him, nod, and look over their shoulders.
 *
 * Everything's a target the hands are sprung toward, so nothing ever jumps:
 * whatever's asked for, whenever, the arm swings over to it and settles.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** One hand, in the body's frame (his right +X, forward −Z): where it is, how it's turned, how shut it is. */
interface Hand {
  at: THREE.Vector3;
  palm: THREE.Vector3;
  thumb: THREE.Vector3;
  curl: number;
  /** Which way the elbow goes (x outward), if not wherever it hangs. */
  elbow?: THREE.Vector3;
}
interface Stand {
  r: Hand;
  l: Hand;
  twist?: number;
  lean?: number;
  shift?: THREE.Vector3;
}

const hand = (at: [number, number, number], palm: [number, number, number], thumb: [number, number, number], curl: number): Hand => ({
  at: V(...at),
  palm: V(...palm).normalize(),
  thumb: V(...thumb).normalize(),
  curl
});
/** The same hand, on the other side. */
const other = (h: Hand): Hand => ({ at: V(-h.at.x, h.at.y, h.at.z), palm: V(-h.palm.x, h.palm.y, h.palm.z), thumb: V(-h.thumb.x, h.thumb.y, h.thumb.z), curl: h.curl, elbow: h.elbow });

const HANG = hand([0.235, 0.86, -0.05], [-1, 0, 0.2], [-0.1, -0.2, -1], 0.4);
const HIP: Hand = { ...hand([0.19, 1.05, -0.06], [-0.8, -0.35, 0.3], [0, 0.1, 1], 0.45), elbow: V(1, 0, 0.35).normalize() };
const BELT = hand([0.14, 0.99, -0.17], [-0.3, -0.2, 1], [-0.7, 0.7, 0], 0.75);
const NECK = hand([0.07, 1.57, 0.09], [-0.2, 0, -1], [0, -1, -0.2], 0.55);
const OPEN = hand([0.3, 1.13, -0.34], [-0.25, 0.95, -0.1], [0.8, 0.2, -0.5], 0.16);

export type Way = 'hang' | 'hip' | 'hips' | 'fold' | 'belt' | 'clasp' | 'chin' | 'neck';
const WAYS: Record<Way, () => Stand> = {
  hang: () => ({ r: HANG, l: other(HANG) }),
  hip: () => ({ r: HIP, l: other(HANG), twist: 0.06 }),
  hips: () => ({ r: HIP, l: other(HIP) }),
  // One forearm over the other, each hand tucked to the other arm
  fold: () => ({ r: hand([-0.17, 1.22, -0.19], [0.2, 0, 1], [0.15, 1, 0.1], 0.5), l: hand([0.16, 1.17, -0.16], [-0.2, 0, 1], [-0.15, 1, 0.1], 0.6), lean: 0.03 }),
  belt: () => ({ r: BELT, l: other(BELT), lean: 0.02 }),
  clasp: () => ({ r: hand([0.03, 0.9, -0.23], [-0.4, 0, 1], [-0.8, -0.5, 0], 0.6), l: hand([-0.025, 0.87, -0.26], [0.4, 0, 1], [0.8, -0.5, 0], 0.6) }),
  chin: () => ({ r: hand([0.03, 1.46, -0.2], [-0.3, 0.1, 1], [-0.5, 0.85, 0], 0.85), l: hand([0.13, 1.14, -0.21], [0, 0.4, 1], [0, 1, -0.2], 0.5), lean: -0.03 }),
  neck: () => ({ r: NECK, l: other(HANG), lean: 0.02 })
};

/** What's being said just now. */
export interface Talk {
  /** Which line ('talk1:0', …), or null for nobody talking. */
  key: string | null;
  progress: number;
  typing: boolean;
  /** Since the line began, and since it was all out (0 till then). */
  t: number;
  done: number;
  /** Whose mouth it's coming from. */
  from: THREE.Vector3 | null;
}

const ease = (a: number, b: number, x: number): number => THREE.MathUtils.smoothstep(x, a, b);

export class CrewActor {
  /** Where everything is, and how fast it's going. */
  private readonly r = { ...HANG, at: HANG.at.clone(), palm: HANG.palm.clone(), thumb: HANG.thumb.clone(), v: V(0, 0, 0) };
  private readonly l = { ...other(HANG), v: V(0, 0, 0) };
  private twist = 0;
  private lean = 0;
  private readonly shift = V(0, 0, 0);
  private t: number;
  private way: Way;
  private next: number;
  private k = 0;
  private readonly look = V(0, 0, 0);
  private looking = false;
  private glanceT = 0;
  private glanceAt: THREE.Vector3 | null = null;
  /** Something to do right now, over everything (Sanjay with the badge). */
  force: Stand | null = null;
  /** Let go: the hands back down by his sides, ready to walk. */
  released = false;

  constructor(readonly e: Enemy, private readonly i: number, private readonly ways: Way[]) {
    this.t = i * 3.7;
    this.way = ways[0];
    this.next = 3.4 + i * 0.9;
    e.naturalArms = true;
  }

  /** He's just come to a stop: his arms are where the walk left them. */
  arrive(): void {
    Object.assign(this.r, { at: HANG.at.clone(), palm: HANG.palm.clone(), thumb: HANG.thumb.clone(), curl: HANG.curl });
    Object.assign(this.l, other(HANG));
    this.r.v.set(0, 0, 0);
    this.l.v.set(0, 0, 0);
    this.twist = this.lean = 0;
    this.shift.set(0, 0, 0);
    this.k = 0;
  }

  /** Look over at something for a moment. */
  glance(at: THREE.Vector3, sec: number): void {
    this.glanceAt = at.clone();
    this.glanceT = sec;
  }

  /** `ravi`: his eyes. `van`: the van's door. */
  update(dt: number, talk: Talk, ravi: THREE.Vector3, van: THREE.Vector3): void {
    this.t += dt;
    this.k += dt;
    const t = this.t;
    if (t > this.next && !this.released) {
      this.way = this.ways[(this.ways.indexOf(this.way) + 1) % this.ways.length];
      this.next = t + 5 + ((this.i * 2.37 + t * 0.61) % 4.5);
    }
    const mine = talk.from !== null && talk.from === this.mouth;
    let s: Stand = this.released ? WAYS.hang() : WAYS[this.way]();
    if (!this.released) s = (mine ? this.say(talk) : this.hear(talk)) ?? s;
    if (this.force) s = this.force;

    // Weight from one foot to the other, and breath
    const over = Math.sin(t * 0.52 + this.i * 1.9);
    const still = this.released ? 0 : 1;
    const breath = 0.006 * Math.sin(t * 1.8 + this.i);
    const sx = 0.03 * over * still + (s.shift?.x ?? 0);
    const sy = -0.007 * Math.abs(over) * still + (s.shift?.y ?? 0);
    const sz = s.shift?.z ?? 0;
    const slow = 1 - Math.exp(-dt * 4.5);
    this.shift.x += (sx - this.shift.x) * slow;
    this.shift.y += (sy - this.shift.y) * slow;
    this.shift.z += (sz - this.shift.z) * slow;
    this.twist += ((s.twist ?? 0) + 0.05 * Math.sin(t * 0.7 + this.i) * still - this.twist) * slow;
    this.lean += ((s.lean ?? 0) - this.lean) * slow;
    this.toward(this.r, s.r, dt, breath);
    this.toward(this.l, s.l, dt, breath);
    this.e.pose = {
      handR: this.r.at,
      handL: this.l.at,
      palmR: this.r.palm,
      thumbR: this.r.thumb,
      palmL: this.l.palm,
      thumbL: this.l.thumb,
      curlR: this.r.curl,
      curlL: this.l.curl,
      ...(s.r.elbow ? { elbowR: s.r.elbow } : {}),
      ...(s.l.elbow ? { elbowL: s.l.elbow } : {}),
      twist: this.twist,
      lean: this.lean + breath * 1.5,
      shift: this.shift
    };
    this.eyes(dt, talk, mine, ravi, van);
  }

  /** Where he talks from: the scene passes the same vector as `Talk.from` when it's him. */
  readonly mouth = V(0, 0, 0);

  /** A hand on its spring: over to where it's wanted, slightly past, and settled. */
  private toward(h: Hand & { v: THREE.Vector3 }, to: Hand, dt: number, breath: number): void {
    const W = 8.5;
    const n = Math.max(1, Math.ceil(dt / 0.012));
    const d = dt / n;
    for (let i = 0; i < n; i++) {
      h.v.x += ((to.at.x - h.at.x) * W * W - h.v.x * 2 * 0.86 * W) * d;
      h.v.y += ((to.at.y + breath - h.at.y) * W * W - h.v.y * 2 * 0.86 * W) * d;
      h.v.z += ((to.at.z - h.at.z) * W * W - h.v.z * 2 * 0.86 * W) * d;
      h.at.addScaledVector(h.v, d);
    }
    // (going up from his side to his chest the hand passes in front of him, not through him)
    if (h.at.z > -0.17 && Math.abs(h.at.x) < 0.17 && h.at.y > 0.8 && h.at.y < 1.38) h.at.z = -0.17;
    const k = 1 - Math.exp(-dt * 9);
    for (const [a, b] of [[h.palm, to.palm], [h.thumb, to.thumb]] as const) {
      if (a.dot(b) < -0.9) a.add(V(0.25, 0.2, -0.15));
      a.lerp(b, k).normalize();
    }
    h.curl += (to.curl - h.curl) * k;
  }

  // ---------------------------------------------------------------- talking

  /** His own line: what his hands say along with it. */
  private say(talk: Talk): Stand | null {
    const p = talk.progress;
    // A beat on the stressed words while it's coming out
    const beat = talk.typing ? 0.03 * Math.sin(talk.t * 6.4) * Math.max(0.2, Math.sin(talk.t * 1.9)) : 0;
    this.e.fingerOut('R', null);
    // Said: the hands come down again
    if (talk.done > 1.1) return WAYS[this.way]();
    const hang = other(HANG);
    const open = (y = 0): Hand => ({ ...OPEN, at: OPEN.at.clone().add(V(0, y + beat, 0)) });
    const point = (x: number, y: number, z: number, palm: [number, number, number] = [-1, 0, 0]): Hand => {
      this.e.fingerOut('R', 'Index');
      return hand([x, y + beat * 0.6, z], palm, [0, 1, 0], 0.85);
    };
    switch (talk.key) {
      case 'talk1:0':
        // "So glad to see you again": both arms out to him; the traffic: one hand, turned over
        if (p < 0.62) return { r: hand([0.42, 1.2 + beat, -0.36], [-0.5, 0.6, -0.4], [0.5, 0.8, 0], 0.12), l: hand([-0.42, 1.2 + beat, -0.36], [0.5, 0.6, -0.4], [-0.5, 0.8, 0], 0.12), shift: V(0, 0, -0.03), lean: 0.03 };
        return { r: open(), l: hang, twist: -0.1 };
      case 'talk1:1':
        // A thumb back at the men on the ground, then down to his pocket for it
        if (p < 0.6) return { r: hand([0.34, 1.26 + beat, -0.12], [-0.6, 0, 0.8], [0.7, 0.3, 0.6], 0.85), l: hang, twist: -0.12 };
        return { r: hand([0.18, 0.93, -0.12], [-1, 0, 0], [0, 0.2, -1], 0.7), l: hang, lean: -0.03 };
      case 'talk2:0':
        // Off that way, One Kestrel Heights
        if (p < 0.4) return { r: point(0.4, 1.36, -0.42, [-0.9, -0.3, 0]), l: other(HIP), twist: -0.16 };
        return { r: hand([0.16, 1.13 + beat, -0.4], [-0.4, -0.85, 0], [-0.4, 0.3, -0.9], 0.3), l: other(HIP) };
      case 'talk2:1':
        // "Paying the boss": thumb over fingers; "to empty the call center": swept away; "he will be there": down onto his palm
        if (p < 0.24) return { r: hand([0.2, 1.24, -0.38], [-0.3, 0.9, -0.2], [0.1, 0.5, -0.8], 0.55 + 0.35 * Math.sin(talk.t * 13)), l: hang };
        if (p < 0.5) {
          const k = ease(0.26, 0.42, p);
          return { r: hand([0.02 + 0.4 * k, 1.16, -0.4], [0.2, -0.9, -0.3], [-0.9, 0, -0.3], 0.15), l: hang, twist: 0.1 - 0.24 * k };
        }
        return { r: hand([-0.01, 1.14 + 0.07 * Math.max(0, Math.sin(talk.t * 5)), -0.36], [-0.9, -0.3, 0], [0, 1, -0.2], 0.3), l: hand([-0.05, 1.06, -0.34], [0, 1, 0], [-0.9, 0, -0.4], 0.12) };
      case 'talk2:2':
        // Dev. "They will keep coming": the hand going round; "for you": at him; "for us": his own chest; "for all of us": all round
        if (p < 0.56) return { r: hand([0.22 + 0.06 * Math.cos(talk.t * 4.4), 1.16 + 0.05 * Math.sin(talk.t * 4.4), -0.36], [-0.6, 0.75, 0], [0.35, 0.5, -0.8], 0.3), l: other(HIP), lean: -0.05 };
        if (p < 0.7) return { r: point(0.16, 1.22, -0.48), l: other(HIP), lean: -0.06 };
        if (p < 0.82) return { r: hand([0.02, 1.24, -0.19], [-0.1, 0, 1], [-0.2, 1, 0], 0.15), l: other(HIP) };
        return { r: open(0.05), l: other(open(0.05)), lean: 0.03 };
      case 'talk2:4':
        // A thumb back over his shoulder at the van and all that's in it
        return { r: hand([0.33, 1.35 + beat, -0.05], [-0.5, 0, 0.85], [0.45, 0.35, 0.8], 0.85), l: other(HANG), twist: -0.24 };
      default:
        return null;
    }
  }

  /** Somebody else's: nothing much, except where there's something in it for him. */
  private hear(talk: Talk): Stand | null {
    if (talk.key === 'talk1:0' && this.i === 2 && talk.t < 1.8) {
      // One of them, pleased to see him: a hand up
      return { r: hand([0.32 + 0.05 * Math.sin(talk.t * 10), 1.5, -0.26], [-0.15, 0, -1], [-1, 0.25, 0], 0.08), l: other(HANG) };
    }
    if (talk.key === 'talk2:3' && this.i === 3 && talk.progress > 0.45) {
      // "We tear Calamity Company down": a fist into his palm
      const hit = Math.max(0, Math.cos((talk.t - 0.4) * 4.2)) ** 3;
      return { r: hand([0.07 + 0.13 * hit, 1.16, -0.3], [-1, 0, 0.1], [0, 1, 0], 1.6), l: hand([-0.05, 1.15, -0.31], [1, 0, 0.1], [0, 1, 0], 0.4), lean: -0.04 };
    }
    return null;
  }

  // ------------------------------------------------------------------- eyes

  private eyes(dt: number, talk: Talk, mine: boolean, ravi: THREE.Vector3, van: THREE.Vector3): void {
    const at = _at.copy(ravi);
    if (this.glanceT > 0 && this.glanceAt) {
      this.glanceT -= dt;
      at.copy(this.glanceAt);
    } else if (mine) {
      // At him, mostly; at what he's pointing at when he points at it
      if (talk.key === 'talk1:1' && talk.progress > 0.12 && talk.progress < 0.45) at.copy(van).add(V(0, -1.6, 0)).addScaledVector(_side.set(ravi.z - van.z, 0, van.x - ravi.x).normalize(), 4);
      else if (talk.key === 'talk2:4' && talk.done === 0 && talk.progress > 0.3) at.copy(van);
      else at.y += 0.05 * (talk.typing ? Math.sin(talk.t * 6.2) * Math.max(0, Math.sin(talk.t * 1.7)) : 0);
    } else {
      if (talk.from) at.copy(talk.from);
      // Now and then off somewhere else: each other, the gate, whoever might be coming
      const u = (this.t * 0.31 + this.i * 0.37) % 1.9;
      if (!talk.key && u > 1.5) at.copy(this.e.position).add(V(Math.sin(this.i * 2.4 + this.t * 0.1) * 9, 1.4, Math.cos(this.i * 2.4 + this.t * 0.1) * 9));
      // And they nod: at what Dev says, and one after another at what Ravi does
      const nods = talk.key === 'talk2:3' ? talk.progress > 0.5 + this.i * 0.06 && talk.done < 1.6 : talk.key === 'talk2:2' ? talk.progress > 0.6 && this.i % 2 === 1 : false;
      if (nods) at.y -= 0.32 * Math.max(0, Math.sin(this.t * 7.2));
      if (talk.key === 'talk2:4' && this.i % 2 === 1 && talk.t > 0.7 + this.i * 0.12) at.copy(van);
    }
    if (!this.looking) this.look.copy(at);
    this.looking = true;
    this.look.lerp(at, 1 - Math.exp(-dt * 7));
    this.e.setHeadLook(this.look);
  }
}
const _at = V(0, 0, 0);
const _side = V(0, 0, 0);
