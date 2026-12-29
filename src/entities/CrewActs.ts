import * as THREE from 'three';
import { working, type Work } from './BodyActor';
import type { LimbPose } from './PoseRagdoll';

/**
 * CrewActs — Ravi's coworkers with a floor of somebody else's tower to
 * themselves, and then with it coming down on them: sat about with their
 * rifles across their knees, at the window, cleaning a gun, telling each
 * other about it; and later down behind something, waving him through a
 * door, hit, dragging each other out of it, putting a rocket into a
 * helicopter.
 *
 * Each is a whole body worked out for a moment `t` of it (BodyActor.working,
 * the hands put exactly where they've hold of something), and where the
 * weapon is, whether that's in his hands or stood against a wall. Nothing in
 * here moves anybody along: the scene does that.
 *
 * In the body's own frame: x to his right, y up, f the way he's facing.
 */

type V3 = THREE.Vector3;
const V = (x = 0, y = 0, z = 0): V3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const sin = Math.sin;
const clamp = THREE.MathUtils.clamp;
const mix = THREE.MathUtils.lerp;
const ease = (x: number): number => {
  const k = clamp(x, 0, 1);
  return k * k * (3 - 2 * k);
};

export interface HandOn {
  at: V3;
  thumb: V3;
  palm: V3;
  pole: V3;
  curl: number;
}
export interface Placed {
  p: V3;
  q: THREE.Quaternion;
}
export interface Shot {
  pose: LimbPose;
  L: HandOn | null;
  R: HandOn | null;
  /** Where his weapon is (null: he hasn't got hold of it, and it isn't anywhere of his). */
  gun: Placed | null;
  /** His rifle, if it's the launcher he's got hold of. */
  back?: Placed;
  /** What else is in his hand: a mug, a card. */
  prop: Placed | null;
  /** Each foot flat on the floor (1), or as the leg has it. */
  flat: [number, number];
  speak: boolean;
}

export type ActName =
  | 'lounge' | 'tell' | 'listen' | 'floor' | 'doze' | 'wall' | 'rail' | 'point' | 'cards' | 'clean' | 'chat' | 'chatBack'
  | 'stride' | 'stand' | 'fire' | 'sprint' | 'flail' | 'wave' | 'duck' | 'flat' | 'reel' | 'clutch' | 'crawl' | 'patch' | 'haul' | 'rise' | 'shoulder' | 'cheer' | 'reload';

export interface ActOpts {
  /** What he's looking at (a point in the world), and how far his head's round to it. */
  look?: V3 | null;
  lookK?: number;
  /** How high what he's sat on is. */
  seat?: number;
  /** What a rocket's aimed at. */
  aim?: V3 | null;
  /** Something of his that's going on (0..1): a kick, how far up he's got. */
  k?: number;
}

/** The AK in its own space: barrel down −Z. */
export const AK = { grip: V(0, -0.048, 0.076), guard: V(0, -0.033, -0.242), butt: V(0, -0.045, 0.335), muzzle: V(0, 0.021, -0.551) };
/** The launcher in its own space. */
export const TUBE = { grip: V(0, -0.17, -0.2), fore: V(-0.02, -0.16, -0.32), back: V(0, 0, 0.47), mouth: V(0, 0, -0.5) };

export class Frame {
  readonly f: V3;
  readonly r: V3;
  constructor(readonly o: V3, yaw: number) {
    this.f = V(-sin(yaw), 0, -Math.cos(yaw));
    this.r = V(Math.cos(yaw), 0, -sin(yaw));
  }
  p(x: number, y: number, f: number): V3 {
    return this.o.clone().addScaledVector(this.r, x).addScaledVector(UP, y).addScaledVector(this.f, f);
  }
  d(x: number, y: number, f: number): V3 {
    return V().addScaledVector(this.r, x).addScaledVector(UP, y).addScaledVector(this.f, f).normalize();
  }
}

/** Something long held with `point` of it at `at`, its barrel along `dir`, its top toward `up`. */
export function held(at: V3, dir: V3, up: V3, point: V3): Placed {
  const Z = dir.clone().normalize().negate();
  const X = up.clone().cross(Z).normalize();
  const Y = Z.clone().cross(X);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
  return { p: at.clone().sub(point.clone().applyQuaternion(q)), q };
}
const on = (g: Placed, point: V3): V3 => point.clone().applyQuaternion(g.q).add(g.p);
const turned = (g: Placed, x: number, y: number, z: number): V3 => V(x, y, z).normalize().applyQuaternion(g.q);

/** His right hand round a grip, and his left under what's in front of it. */
const gripped = (g: Placed, at: V3, pole: V3): HandOn => ({ at: on(g, at), thumb: turned(g, 0, 1, -0.3), palm: turned(g, -1, 0, 0), pole, curl: 1 });
const under = (g: Placed, at: V3, pole: V3): HandOn => ({ at: on(g, at), thumb: turned(g, 0, 0, -1), palm: turned(g, 0, 1, 0), pole, curl: 0.85 });
/** Round the barrel of one stood upright. */
const round = (at: V3, thumb: V3, palm: V3, pole: V3, curl = 1): HandOn => ({ at, thumb, palm, pole, curl });

/** Whose turn it is to talk, of two of them: 0 or 1, and how far into it (each has his say for so long). */
export const turn = (t: number, len = 4.6): { who: number; u: number } => {
  const n = Math.floor(t / len);
  return { who: ((n * 7) % 5) % 2, u: t - n * len };
};

export function act(name: ActName, t: number, seed: number, at: V3, yaw: number, o: ActOpts = {}): Shot {
  const F = new Frame(at, yaw);
  const ph = seed * 2.399;
  const breath = sin(t * 1.5 + ph) * 0.012;
  const slow = sin(t * 0.43 + ph);
  const slower = sin(t * 0.21 + ph * 1.7);
  const seat = o.seat ?? 0.5;
  const s: Shot = { pose: null as unknown as LimbPose, L: null, R: null, gun: null, prop: null, flat: [1, 1], speak: false };
  /** Where he's looking: about him, or at whatever he's been given, as far as a neck goes. */
  const face = (x: number, y: number, f: number, most = 1.15): V3 => {
    const rest = F.d(x, y, f);
    if (!o.look || !(o.lookK ?? 1)) return rest;
    const to = o.look.clone().sub(F.p(0, seatEye, 0)).normalize();
    const a = Math.atan2(to.dot(F.r), to.dot(F.f));
    const lim = clamp(a, -most, most);
    const want = F.d(sin(lim), clamp(to.y, -0.5, 0.6), Math.cos(lim));
    return rest.lerp(want, ease(o.lookK ?? 1)).normalize();
  };
  let seatEye = 1.2;
  const w = { hips: F.p(0, 0.94, 0), facing: F.f } as Work;
  const out = F.d(0.7, -0.6, -0.35);
  const outL = F.d(-0.7, -0.6, -0.35);

  switch (name) {
    // ------------------------------------------------------------- nothing doing
    case 'lounge': {
      // Sat right back, an ankle on his knee, an arm along the back of it; the rifle across his lap
      w.hips = F.p(0, seat + 0.14, -0.02);
      w.pelvis = F.d(0, 1, -0.32);
      w.torso = F.d(-0.06 + slower * 0.03, 1, -0.4 + breath);
      w.head = F.d(-0.03, 1, 0.02 + slow * 0.05);
      w.footL = F.p(-0.16, 0.06, 0.62);
      w.kneeL = F.d(-0.12, 0.7, 0.9);
      w.footR = F.p(-0.02 + sin(t * 3.1 + ph) * 0.012, seat + 0.11 + sin(t * 3.1 + ph) * 0.018, 0.5);
      w.kneeR = F.d(1, 0.35, 0.35);
      w.face = face(0.15 * slow - 0.1, -0.05, 1);
      s.flat = [1, 0];
      s.gun = held(F.p(0.21, seat + 0.27, 0.2), F.d(-1, 0.1, 0.32), F.d(0.05, 1, 0.12), AK.grip);
      s.R = gripped(s.gun, AK.grip, F.d(0.9, -0.3, -0.6));
      s.L = round(F.p(-0.6, seat + 0.52, -0.2 + slower * 0.02), F.d(0.1, 0.2, 1), F.d(0.1, -1, 0), F.d(-0.4, -0.3, -1), 0.12);
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'tell':
    case 'listen': {
      // On the edge of it, elbows on his knees; and when it's him talking, all hands
      const me = name === 'tell';
      const k = me ? 1 : 0;
      const beat = t * 1.9 + ph;
      w.hips = F.p(0, seat + 0.14, 0.1);
      w.pelvis = F.d(0, 1, 0.18);
      w.torso = F.d(0.03 * slow, 1, mix(0.5, 0.3 + 0.07 * sin(beat * 0.7), k) + breath);
      w.footL = F.p(-0.21, 0.06, 0.5);
      w.footR = F.p(0.2, 0.06, 0.42);
      const nod = me ? 0.05 * sin(beat * 1.3) : Math.max(0, sin(t * 2.6 + ph)) * Math.max(0, sin(t * 0.6 + ph)) * 0.22;
      w.head = F.d(0, 1, 0.12 + nod);
      w.face = face(0.1 * slow, -0.12 - nod, 1);
      if (me) {
        const a = sin(beat);
        const b = sin(beat * 1.37 + 1);
        s.R = { at: F.p(0.27 + 0.07 * b, seat + 0.44 + 0.1 * a, 0.52 + 0.05 * b), thumb: F.d(-0.35, 0.85, 0.2 + 0.3 * b), palm: F.d(-0.8, 0.25 + 0.4 * a, -0.2), pole: out, curl: 0.18 + 0.15 * b };
        s.L = { at: F.p(-0.27 - 0.07 * sin(beat * 0.9 + 2), seat + 0.42 + 0.09 * sin(beat + 0.7), 0.5 + 0.05 * a), thumb: F.d(0.35, 0.85, 0.2), palm: F.d(0.8, 0.25 + 0.4 * a, -0.2), pole: outL, curl: 0.2 };
        s.speak = true;
      } else {
        // His hands together, between his knees
        s.R = { at: F.p(0.045, seat + 0.13, 0.62), thumb: F.d(-0.5, 0.8, 0.2), palm: F.d(-1, -0.1, -0.1), pole: out, curl: 0.55 };
        s.L = { at: F.p(-0.04, seat + 0.12, 0.6), thumb: F.d(0.5, 0.8, 0.2), palm: F.d(1, -0.1, -0.1), pole: outL, curl: 0.55 };
      }
      w.handL = s.L.at;
      w.handR = s.R.at;
      // (the rifle stood up against what he's sat on)
      s.gun = held(F.p(0.62, 0.012, 0.42), F.d(-0.12, 1, -0.24), F.d(0.6, 0.1, 1), AK.butt);
      break;
    }
    case 'floor':
    case 'doze': {
      // On the floor with his back to the wall, a knee up, the rifle stood between
      const z = name === 'doze';
      w.hips = F.p(0, 0.135, 0);
      w.pelvis = F.d(0, 1, -0.16);
      w.torso = F.d(z ? 0.05 : 0.02 * slow, 1, -0.2 + breath);
      const nod = z ? 0.42 + 0.1 * sin(t * 0.9 + ph) - 0.34 * Math.max(0, sin(t * 0.37 + ph)) ** 14 : 0;
      w.head = F.d(z ? 0.14 : 0.03 * slow, 1, -0.05 + nod);
      w.face = z ? F.d(0.12, -0.5 - nod * 0.4, 1) : face(0.3 * slow, 0.02, 1);
      w.footR = F.p(0.17, 0.06, 0.36);
      w.kneeR = F.d(0.18, 1, 0.5);
      w.footL = F.p(-0.2, 0.07, 0.8);
      w.kneeL = F.d(-0.25, 1, 0.3);
      s.flat = [0, 1];
      s.gun = held(F.p(-0.03, 0.012, 0.32), F.d(-0.04, 1, -0.3), F.d(0.25, 0.2, 1), AK.butt);
      s.L = round(on(s.gun, V(0, 0.0, -0.2)), turned(s.gun, 0, 0, -1), turned(s.gun, 1, 0.15, 0), outL);
      s.R = z
        ? { at: F.p(0.17, 0.47, 0.24), thumb: F.d(-0.8, 0.1, 0.5), palm: F.d(-0.1, -1, 0.1), pole: out, curl: 0.25 }
        : { at: F.p(0.2, 0.5 + 0.01 * slow, 0.27), thumb: F.d(-0.8, 0.2, 0.5), palm: F.d(-0.1, -1, 0.2), pole: out, curl: 0.3 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'wall': {
      // Stood with his back and one foot against it, a mug on the go
      const u = (t * 0.17 + seed * 0.31) % 1;
      const sip = ease((u - 0.5) / 0.09) * (1 - ease((u - 0.68) / 0.1));
      seatEye = 1.6;
      w.hips = F.p(0.01 * slow, 0.91, 0.03);
      w.pelvis = F.d(0, 1, -0.12);
      w.torso = F.d(0.02 * slow, 1, -0.16 + breath);
      w.head = F.d(0, 1, 0.04 - sip * 0.14);
      w.face = face(0.35 * slow, 0.02 + sip * 0.2, 1);
      w.footL = F.p(-0.12, 0.06, 0.3);
      w.kneeL = F.d(-0.1, 0.3, 1);
      w.footR = F.p(0.12, 0.4, -0.1);
      w.kneeR = F.d(0.25, 0.1, 1);
      s.flat = [1, 0];
      const m = F.p(mix(0.12, 0.05, sip), mix(1.1, 1.455, sip), mix(0.32, 0.215, sip));
      s.prop = { p: m, q: new THREE.Quaternion().setFromUnitVectors(UP, F.d(0, 1, -0.5 * sip)) };
      s.R = { at: m.clone().addScaledVector(F.r, 0.045), thumb: F.d(-0.2, 1, -0.4 * sip), palm: F.d(-1, 0, -0.15), pole: F.d(0.8, -0.8, -0.1), curl: 0.8 };
      // (the other thumb in the top of his vest)
      s.L = { at: F.p(-0.11, 1.2, 0.15), thumb: F.d(0.4, 0.9, 0.1), palm: F.d(0.25, 0, -1), pole: F.d(-0.9, -0.7, 0), curl: 0.6 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.gun = held(F.p(0.52, 0.012, 0.2), F.d(0.03, 1, -0.23), F.d(-0.5, 0.1, 1), AK.butt);
      break;
    }
    case 'rail':
    case 'point': {
      // At the glass, his arms on the rail, one boot over the other; the rifle down his back
      const p = name === 'point' ? ease((sin(t * 0.55 + ph) - 0.1) / 0.35) : 0;
      seatEye = 1.5;
      w.hips = F.p(0.02 * slow, 0.87, -0.32);
      w.pelvis = F.d(0, 1, 0.3);
      w.torso = F.d(0.02 * slow, 1, 0.5 - p * 0.14 + breath);
      w.head = F.d(0, 1, 0.12);
      w.face = face(0.4 * slow, 0.0, 1);
      w.footL = F.p(-0.1, 0.06, -0.4);
      w.footR = F.p(-0.04, 0.1, -0.62);
      w.kneeR = F.d(0.4, 0, 1);
      s.flat = [1, 0];
      s.L = { at: F.p(-0.09, 1.1, 0.12), thumb: F.d(0.9, 0.35, 0.1), palm: F.d(0.2, -1, 0), pole: F.d(-0.8, -0.8, 0.1), curl: 0.3 };
      const rest = F.p(0.1, 1.1, 0.13);
      const pt = F.p(0.34, 1.42 + 0.02 * sin(t * 3), 0.3);
      s.R = { at: rest.lerp(pt, p), thumb: F.d(mix(-0.9, -0.2, p), mix(0.35, 0.9, p), 0.1), palm: F.d(mix(-0.2, -0.9, p), mix(-1, -0.25, p), 0), pole: F.d(0.8, -0.8, 0.1), curl: mix(0.3, 0.7, p) };
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.gun = slung(F, w);
      s.speak = name === 'point' && sin(t * 0.55 + ph) > -0.2;
      break;
    }
    case 'cards': {
      // Sat on a crate, cards in one hand; every so often one goes down
      const u = (t * 0.24 + seed * 0.37) % 1;
      const go = ease(u / 0.09) * (1 - ease((u - 0.2) / 0.12));
      w.hips = F.p(0, seat + 0.14, 0);
      w.pelvis = F.d(0, 1, 0.1);
      w.torso = F.d(0.04 * slow, 1, 0.26 + go * 0.14 + breath);
      w.head = F.d(0, 1, 0.2 + go * 0.05);
      w.face = face(-0.12 + 0.25 * go, -0.42, 1, 0.8);
      w.footL = F.p(-0.27, 0.06, 0.34);
      w.footR = F.p(0.26, 0.06, 0.4);
      w.kneeL = F.d(-0.5, 0.3, 1);
      w.kneeR = F.d(0.5, 0.3, 1);
      const c = F.p(-0.1, seat + 0.42, 0.4);
      s.L = { at: c, thumb: F.d(0.3, 1, 0.1), palm: F.d(0.5, 0.15, -1), pole: outL, curl: 0.7 };
      s.R = { at: F.p(mix(0.06, 0.08, go), mix(seat + 0.43, seat + 0.2, go), mix(0.42, 0.68, go)), thumb: F.d(-0.8, 0.4, 0.3), palm: F.d(-0.2, -1, -0.1), pole: out, curl: 0.55 };
      s.prop = { p: c.clone().addScaledVector(F.f, 0.02).addScaledVector(UP, 0.07), q: new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, 0.25, 0))) };
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.gun = held(F.p(0.5, 0.012, 0.16), F.d(-0.24, 1, -0.05), F.d(0.3, 0.1, 1), AK.butt);
      break;
    }
    case 'clean': {
      // The rifle across his knees, a cloth along the barrel of it, back and to
      const u = sin(t * 3.3 + ph) * 0.5 + 0.5;
      w.hips = F.p(0, seat + 0.14, 0.04);
      w.pelvis = F.d(0, 1, 0.12);
      w.torso = F.d(0.03 + 0.03 * (u - 0.5), 1, 0.36 + breath);
      w.head = F.d(-0.04, 1, 0.24);
      w.face = face(-0.25, -0.6, 1, 0.7);
      w.footL = F.p(-0.2, 0.06, 0.42);
      w.footR = F.p(0.2, 0.06, 0.4);
      s.gun = held(F.p(0.17, seat + 0.24, 0.34), F.d(-1, 0.06, 0.14), F.d(0, 1, 0.25), AK.grip);
      s.R = gripped(s.gun, AK.grip, out);
      const b = on(s.gun, V(0, 0.025, mix(-0.26, -0.47, u)));
      s.L = { at: b, thumb: turned(s.gun, 0.1, 0.2, -1), palm: turned(s.gun, 0, -1, 0), pole: outL, curl: 0.75 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'chat':
    case 'chatBack': {
      // On his feet, his weight on one leg and then the other, the rifle hung low in his hands; one of them free when he's got something to say
      const me = name === 'chat';
      const b = t * 2.1 + ph;
      seatEye = 1.6;
      const lean = 0.05 * sin(t * 0.33 + ph);
      w.hips = F.p(lean, 0.925, 0);
      w.pelvis = F.d(-lean * 1.2, 1, -0.03);
      w.torso = F.d(lean * 0.5 + (me ? 0.03 * sin(b * 0.6) : 0), 1, (me ? 0.05 * sin(b * 0.45) : -0.03) + breath);
      const nod = me ? 0.04 * sin(b * 1.4) : Math.max(0, sin(t * 2.4 + ph)) * Math.max(0, sin(t * 0.7 + ph)) * 0.2;
      w.head = F.d(me ? 0.05 * sin(b * 0.5) : 0, 1, 0.05 + nod);
      w.face = face(0.12 * slow, -nod, 1);
      w.footL = F.p(-0.17, 0.06, 0.05);
      w.footR = F.p(0.19, 0.06, -0.05);
      const g = me ? ease((sin(t * 0.8 + ph) + 0.35) / 0.5) : 0;
      s.gun = held(F.p(0.15, 0.98 + breath, 0.2), F.d(-0.62, -0.74, 0.3), F.d(-0.4, 0.55, 0.6), AK.grip);
      s.R = gripped(s.gun, AK.grip, F.d(0.9, -0.5, -0.5));
      const low = under(s.gun, V(0, -0.033, -0.17), F.d(-0.9, -0.4, -0.3));
      const say: HandOn = { at: F.p(-0.3 - 0.08 * sin(b), 1.16 + 0.09 * sin(b * 1.3), 0.34 + 0.05 * sin(b * 0.8)), thumb: F.d(0.3, 0.9, 0.2), palm: F.d(0.7, 0.55, -0.2), pole: F.d(-0.8, -0.8, -0.1), curl: 0.15 };
      s.L = blendHand(low, say, g);
      s.speak = me;
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'stride': {
      // Going round: easy, the rifle low across him, having a look at everything. (`t`: how many paces, two feet to a pace.)
      const c = t * Math.PI * 2;
      seatEye = 1.6;
      const foot = (u0: number): [number, number] => {
        const u = ((u0 % 1) + 1) % 1;
        if (u < 0.6) return [mix(0.36, -0.36, u / 0.6), 0.06];
        const v = (u - 0.6) / 0.4;
        return [mix(-0.36, 0.36, ease(v)), 0.06 + 0.11 * sin(v * Math.PI)];
      };
      const [lf, ly] = foot(t);
      const [rf, ry] = foot(t + 0.5);
      const sway = sin(c) * 0.02;
      w.hips = F.p(sway, 0.905 + 0.018 * Math.cos(c * 2), 0);
      w.pelvis = F.d(-sway, 1, 0.02);
      w.torso = F.d(sway * 0.5, 1, 0.05);
      w.head = F.d(0, 1, 0.05);
      w.face = face(0.5 * slow, 0.02, 1);
      w.footL = F.p(-0.1, ly, lf);
      w.footR = F.p(0.1, ry, rf);
      s.flat = [lf > 0.3 || ly > 0.08 ? 0.4 : 1, rf > 0.3 || ry > 0.08 ? 0.4 : 1];
      s.gun = held(F.p(0.17 + sway, 0.99 + 0.012 * Math.cos(c * 2), 0.17), F.d(-0.72, -0.6, 0.34), F.d(-0.4, 0.55, 0.6), AK.grip);
      s.R = gripped(s.gun, AK.grip, F.d(0.9, -0.5, -0.5));
      s.L = under(s.gun, V(0, -0.033, -0.2), F.d(-0.9, -0.4, -0.3));
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    // ----------------------------------------------------------------- and then
    case 'stand': {
      // Up, the rifle in both hands and half way to his shoulder, not liking it
      const j = sin(t * 2.3 + ph);
      seatEye = 1.55;
      w.hips = F.p(0.02 * slow, 0.875, 0);
      w.pelvis = F.d(0, 1, 0.08);
      w.torso = F.d(0.03 * slow, 1, 0.16 + breath);
      w.head = F.d(0, 1, 0.02);
      w.face = face(0.1 * slow, 0.05, 1);
      w.footL = F.p(-0.18, 0.06, 0.22);
      w.footR = F.p(0.2, 0.06, -0.2);
      s.gun = held(F.p(0.16, 1.1 + 0.012 * j, 0.2), F.d(-0.42, 0.12, 1), F.d(-0.1, 1, 0), AK.grip);
      s.R = gripped(s.gun, AK.grip, F.d(0.8, -0.8, -0.2));
      s.L = under(s.gun, AK.guard, F.d(-0.7, -0.9, 0));
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'fire': {
      // At his shoulder, and going
      const kick = o.k ?? 0;
      const aim = (o.aim ?? F.p(0, 1.5, 10)).clone().sub(F.p(0.12, 1.42, 0.1)).normalize();
      seatEye = 1.5;
      w.hips = F.p(0, 0.86, -0.03 - 0.015 * kick);
      w.pelvis = F.d(0, 1, 0.1);
      w.torso = F.d(-0.04, 1, 0.24 - 0.05 * kick);
      w.head = F.d(0.18, 1, 0.24);
      w.face = V().add(aim);
      w.footL = F.p(-0.2, 0.06, 0.32);
      w.footR = F.p(0.22, 0.06, -0.3);
      s.gun = held(F.p(0.145, 1.385 + 0.01 * kick, 0.1 - 0.03 * kick), aim, UP, AK.butt);
      s.R = gripped(s.gun, AK.grip, F.d(0.9, -0.8, -0.1));
      s.L = under(s.gun, AK.guard, F.d(-0.5, -1, 0));
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'sprint': {
      // Flat out, each in his own way. (`t`: how many strides, two feet to a stride; `k`: how badly he's just lost his footing.)
      const c = t * Math.PI * 2;
      const way = Math.floor(seed * 3.3) % 4;
      const trip = o.k ?? 0;
      seatEye = 1.45;
      const foot = (u0: number): [number, number] => {
        const u = ((u0 % 1) + 1) % 1;
        if (u < 0.36) return [mix(0.36, -0.5, u / 0.36), 0.07];
        const v = (u - 0.36) / 0.64;
        // (the heel up behind him first, then the knee through)
        return [mix(-0.5, 0.36, ease(v)) + 0.1 * sin(v * Math.PI), 0.07 + 0.56 * sin(Math.pow(v, 0.72) * Math.PI)];
      };
      const [lf, ly] = foot(t);
      const [rf, ry] = foot(t + 0.5);
      const a = Math.cos(c);
      const back = way === 2 ? ease((sin(t * 0.9 + ph) - 0.55) / 0.2) : 0;
      const up = 0.87 + 0.035 * Math.cos(c * 2 - 0.7) - 0.16 * trip;
      w.hips = F.p(0.02 * a, up, 0);
      w.pelvis = F.d(0.05 * a, 1, 0.24 + 0.2 * trip);
      w.torso = F.d(-0.07 * a, 1, 0.36 + 0.5 * trip + 0.03 * sin(c * 2));
      w.head = F.d(0.03 * a, 1, -0.02 + 0.25 * trip);
      w.face = F.d(0.1 * sin(c) - 1.5 * back, -0.03 - 0.4 * trip, 1 - 1.25 * back);
      w.footL = F.p(-0.09, ly, lf);
      w.footR = F.p(0.09, ry, rf);
      w.kneeL = F.d(-0.12, 0.25, 1);
      w.kneeR = F.d(0.12, 0.25, 1);
      s.flat = [ly > 0.1 ? 0 : 0.7, ry > 0.1 ? 0 : 0.7];
      const top = up + 0.44;
      if (way === 3) {
        // Across his chest in both hands, thrown from side to side
        s.gun = held(F.p(0.17 + 0.07 * a, top - 0.2 + 0.03 * sin(c * 2), 0.32), F.d(-0.8, 0.52, 0.12), F.d(0.3, 0.6, 0.7), AK.grip);
        s.R = gripped(s.gun, AK.grip, F.d(0.9, -0.6, -0.3));
        s.L = under(s.gun, AK.guard, F.d(-0.9, -0.7, -0.2));
      } else {
        // By the balance of it in his right, going back and to; the other arm driving, or holding his helmet on
        const g = F.p(0.33 - 0.05 * a, top - 0.36 + 0.09 * Math.abs(a), 0.16 + 0.3 * a);
        s.gun = held(g, F.d(-0.12, 0.2 + 0.18 * a, 1), F.d(0.3, 1, 0), V(0, 0, -0.14));
        s.R = round(g, turned(s.gun, 0, 0, -1), turned(s.gun, -1, 0.1, 0), F.d(0.5, -0.5, -1), 1);
        const pump: HandOn = { at: F.p(-0.29 + 0.1 * Math.max(0, -a), top - 0.24 - 0.13 * a, 0.2 - 0.32 * a), thumb: F.d(0.15, 0.9, 0.5), palm: F.d(1, 0, 0), pole: F.d(-0.45, -0.4, -1), curl: 0.9 };
        const hat: HandOn = { at: F.p(-0.1, top + 0.35, 0.2), thumb: F.d(0.9, 0.2, 0.1), palm: F.d(0.25, -1, -0.1), pole: F.d(-1, 0.1, 0.3), curl: 0.3 };
        s.L = way === 1 ? hat : pump;
      }
      if (trip > 0.02) s.L = blendHand(s.L, { at: F.p(-0.55, top - 0.1 + 0.2 * a, 0.42), thumb: F.d(0.3, 0.9, 0.2), palm: F.d(0, -0.7, 0.8), pole: outL, curl: 0.1 }, ease(trip * 1.6));
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.speak = way === 1 || back > 0.3;
      break;
    }
    case 'flail': {
      // Nothing under him: his arms going round for something to get hold of, his legs still running
      const c = t * 13 + ph;
      w.hips = F.p(0, 0.92, 0);
      w.pelvis = F.d(0, 1, -0.1);
      w.torso = F.d(0.12 * sin(c * 0.5), 1, -0.22);
      w.head = F.d(0, 1, -0.15);
      w.face = F.d(0.2 * sin(c * 0.4), 0.55, 1);
      w.footL = F.p(-0.18, 0.24 + 0.16 * sin(c), 0.32 * Math.cos(c));
      w.footR = F.p(0.18, 0.24 - 0.16 * sin(c), -0.32 * Math.cos(c));
      w.handL = F.p(-0.42 - 0.1 * sin(c), 1.62 + 0.24 * sin(c), 0.12 + 0.3 * Math.cos(c));
      w.handR = F.p(0.42 + 0.1 * Math.cos(c), 1.62 - 0.24 * sin(c), 0.12 - 0.3 * Math.cos(c));
      s.flat = [0, 0];
      s.speak = true;
      break;
    }
    case 'wave': {
      // In the doorway, leant out of it: come on, come ON
      const b = t * 7.2 + ph;
      seatEye = 1.55;
      w.hips = F.p(-0.05, 0.86, 0.02);
      w.pelvis = F.d(-0.12, 1, 0.1);
      w.torso = F.d(-0.24 + 0.05 * sin(b), 1, 0.26 + 0.07 * sin(b));
      w.head = F.d(-0.08, 1, 0.1);
      w.face = face(0, 0.05, 1);
      w.footL = F.p(-0.3, 0.06, 0.16);
      w.footR = F.p(0.22, 0.06, -0.22);
      s.gun = held(F.p(0.26, 0.98, 0.1), F.d(0.25, 0.92, 0.35), F.d(0, 0.35, -1), AK.grip);
      s.R = gripped(s.gun, AK.grip, F.d(0.9, -0.6, -0.4));
      // Big, from out in front right back over his shoulder
      const a = 0.5 + 0.5 * sin(b);
      s.L = { at: F.p(mix(-0.5, -0.36, a), mix(1.3, 1.66, a), mix(0.62, 0.04, a)), thumb: F.d(0.6, 0.8, -0.1), palm: F.d(0.35, mix(0.8, 0.2, a), -1), pole: F.d(-1, -0.45, 0), curl: 0.2 };
      s.speak = true;
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'duck': {
      // Down on a knee as small as he goes, a hand on his helmet, flinching
      const j = sin(t * 21 + ph) * 0.012;
      const fl = Math.max(0, sin(t * 1.7 + ph)) ** 6;
      seatEye = 0.8;
      w.hips = F.p(0, 0.4 - fl * 0.04, -0.08);
      w.pelvis = F.d(0, 1, 0.25);
      w.torso = F.d(0.06 + j, 1, 0.72 + fl * 0.3);
      w.head = F.d(0.05, 1, 0.55 + fl * 0.35);
      w.face = face(-0.3 * slow, -0.25 - fl * 0.4, 1, 0.9);
      w.footL = F.p(-0.15, 0.06, 0.2);
      w.kneeL = F.d(-0.3, 1, 0.6);
      w.footR = F.p(0.17, 0.13, -0.5);
      w.kneeR = F.d(0.15, -1, 0.7);
      s.flat = [1, 0];
      s.gun = held(F.p(0.32, 0.012, 0.14), F.d(-0.12, 1, 0.06), F.d(-0.3, 0, 1), AK.butt);
      s.R = round(on(s.gun, V(0, 0, -0.18)), turned(s.gun, 0, 0, -1), turned(s.gun, -1, 0, 0), out);
      s.L = { at: F.p(-0.07 + j, 1.02 - fl * 0.14, 0.42 + fl * 0.1), thumb: F.d(0.9, 0.1, 0.2), palm: F.d(0.3, -0.7, -0.4), pole: F.d(-1, 0.2, 0.2), curl: 0.3 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'flat': {
      // On his face, both hands over his helmet
      const j = sin(t * 19 + ph) * 0.01;
      w.hips = F.p(0, 0.13, -0.3);
      w.pelvis = F.d(0, 0.02, 1);
      w.torso = F.d(0.05, 0.06, 1);
      w.head = F.d(0.1, 0.12, 1);
      w.face = F.d(0.75, -0.65, 0.2);
      w.footL = F.p(-0.28, 0.07, -1.06);
      w.footR = F.p(0.22, 0.07, -1.1);
      w.kneeL = F.d(-1, 0, 0.2);
      w.kneeR = F.d(1, 0, 0.2);
      s.flat = [0, 0];
      // (the rifle where it fell, beside him)
      s.gun = held(F.p(0.5, 0.045, 0.1), F.d(-0.2, 0, 1), F.d(1, 0.12, 0.2), AK.grip);
      s.L = { at: F.p(-0.07 + j, 0.3, 0.38), thumb: F.d(0.8, 0, -0.5), palm: F.d(0.2, -1, 0), pole: F.d(-1, 0, 0.3), curl: 0.3 };
      s.R = { at: F.p(0.12, 0.31 + j, 0.4), thumb: F.d(-0.8, 0, -0.5), palm: F.d(-0.2, -1, 0), pole: F.d(1, 0, 0.3), curl: 0.3 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'reel': {
      // Hit: off balance, everything going the way the round did
      const k = ease(t / 0.3);
      w.hips = F.p(0.05, mix(0.9, 0.72, k), -0.12 * k);
      w.pelvis = F.d(0.1 * k, 1, -0.25 * k);
      w.torso = F.d(0.3 * k, 1, -0.55 * k);
      w.head = F.d(0.2 * k, 1, -0.75 * k);
      w.face = F.d(0.3, 0.35, 1);
      w.footL = F.p(-0.2, 0.08 + 0.2 * k * (1 - k), 0.3);
      w.footR = F.p(0.24, 0.06, -0.38 * k);
      s.L = { at: F.p(-0.55, 1.2 + 0.25 * k, 0.24), thumb: F.d(0, 1, 0), palm: F.d(0.3, 0, 1), pole: outL, curl: 0.1 };
      s.R = { at: F.p(0.16, 1.04, 0.16), thumb: F.d(-0.7, 0.6, 0), palm: F.d(-0.2, 0, -1), pole: out, curl: 0.5 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.flat = [0, 1];
      break;
    }
    case 'clutch': {
      // Sat where he's gone down, a hand clamped to his side; the other out to whoever's going by
      const g = 0.5 + 0.5 * sin(t * 1.3 + ph);
      const j = sin(t * 17 + ph) * 0.008;
      const r = o.k ?? 0;
      seatEye = 0.75;
      w.hips = F.p(0, 0.135, 0);
      w.pelvis = F.d(0.08, 1, -0.2);
      w.torso = F.d(0.2 + 0.04 * g, 1, -0.16 + 0.12 * g + j);
      w.head = F.d(0.16 + 0.1 * slow, 1, -0.12 + 0.25 * g * (1 - r));
      w.face = face(0.15, 0.1 - 0.3 * g, 1, 1.0);
      w.footL = F.p(-0.16, 0.06, 0.5 + 0.06 * sin(t * 0.9));
      w.kneeL = F.d(-0.2, 1, 0.5);
      w.footR = F.p(0.3, 0.08, 0.78);
      w.kneeR = F.d(0.5, 1, 0.2);
      s.flat = [1, 0];
      s.R = { at: F.p(0.06, 0.44 + j, 0.15), thumb: F.d(-0.8, 0.5, 0.1), palm: F.d(-0.15, 0.1, -1), pole: out, curl: 0.45 };
      const down: HandOn = { at: F.p(-0.42, 0.05, 0.02), thumb: F.d(0.7, 0.2, 0.6), palm: F.d(0, -1, 0), pole: F.d(-0.6, 0.2, -0.8), curl: 0.15 };
      const reach: HandOn = { at: F.p(-0.28, 0.82 + j * 3, 0.5), thumb: F.d(0.3, 0.9, 0), palm: F.d(0.3, 0.3, 1), pole: outL, curl: 0.12 };
      s.L = blendHand(down, reach, ease(r));
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'crawl': {
      // On his elbows, one and then the other, a leg that isn't helping
      const u = t * 2.6 + ph;
      const a = sin(u);
      w.hips = F.p(0.03 * a, 0.15, -0.34);
      w.pelvis = F.d(0.08 * a, 0.08, 1);
      w.torso = F.d(-0.12 * a, 0.36, 1);
      w.head = F.d(0, 0.75, 1);
      w.face = F.d(0.15 * a, -0.05, 1);
      const L = Math.max(0, a);
      const R = Math.max(0, -a);
      s.L = { at: F.p(-0.2, 0.05 + 0.12 * Math.max(0, Math.cos(u)), mix(0.36, 0.72, L)), thumb: F.d(0.7, 0.2, 0.7), palm: F.d(0, -1, 0), pole: F.d(-1, 0.1, -0.2), curl: 0.35 };
      s.R = { at: F.p(0.22, 0.05 + 0.12 * Math.max(0, -Math.cos(u)), mix(0.36, 0.72, R)), thumb: F.d(-0.7, 0.2, 0.7), palm: F.d(0, -1, 0), pole: F.d(1, 0.1, -0.2), curl: 0.35 };
      w.footL = F.p(-0.3, 0.07, mix(-1.08, -0.78, R));
      w.kneeL = F.d(-1, 0, 0.6);
      w.footR = F.p(0.14, 0.07, -1.12);
      w.kneeR = F.d(1, 0, 0);
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.flat = [0, 0];
      break;
    }
    case 'patch': {
      // Knelt over somebody, both hands on it, leaning in; a look over his shoulder at what's coming
      const push = 0.5 + 0.5 * sin(t * 4.1 + ph);
      const over = ease((sin(t * 0.9 + ph) - 0.45) / 0.25);
      seatEye = 0.95;
      w.hips = F.p(0, 0.5, -0.12);
      w.pelvis = F.d(0, 1, 0.2);
      w.torso = F.d(0, 1, 0.62 + 0.08 * push);
      w.head = F.d(0.1 * over, 1, 0.35 - 0.3 * over);
      w.face = face(-0.9 * over, -0.6 + 0.6 * over, 1, 1.3);
      w.footL = F.p(-0.18, 0.13, -0.5);
      w.footR = F.p(0.18, 0.13, -0.5);
      w.kneeL = F.d(-0.15, -1, 0.7);
      w.kneeR = F.d(0.15, -1, 0.7);
      s.flat = [0, 0];
      const h = F.p(0, 0.5 - 0.03 * push, 0.5);
      s.R = { at: h.clone().addScaledVector(F.r, 0.03), thumb: F.d(-0.8, 0.1, 0.5), palm: F.d(0, -0.8, 0.6), pole: out, curl: 0.2 };
      s.L = { at: h.clone().addScaledVector(F.r, -0.02).addScaledVector(UP, 0.035), thumb: F.d(0.8, 0.1, 0.5), palm: F.d(0, -0.8, 0.6), pole: outL, curl: 0.2 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.gun = slung(F, w);
      break;
    }
    case 'haul': {
      // Going backwards, bent double, both fists in somebody's vest. (He faces what he's pulling.)
      const u = t * 5.4;
      const a = sin(u);
      seatEye = 1.2;
      w.hips = F.p(0.03 * a, 0.68 + 0.02 * Math.abs(a), -0.16);
      w.pelvis = F.d(0, 1, 0.25);
      w.torso = F.d(0.05 * a, 1, 0.55 - 0.12 * Math.abs(Math.cos(u)));
      w.head = F.d(0, 1, 0.15);
      w.face = face(0.2 * slow, 0.05, 1);
      w.footL = F.p(-0.16, 0.06 + 0.1 * Math.max(0, Math.cos(u)), -0.18 - 0.24 * a);
      w.footR = F.p(0.16, 0.06 + 0.1 * Math.max(0, -Math.cos(u)), -0.18 + 0.24 * a);
      s.R = { at: F.p(0.13, 0.52, 0.42), thumb: F.d(-0.9, 0.1, 0.2), palm: F.d(-0.1, 0.3, -1), pole: out, curl: 1 };
      s.L = { at: F.p(-0.13, 0.52, 0.42), thumb: F.d(0.9, 0.1, 0.2), palm: F.d(0.1, 0.3, -1), pole: outL, curl: 1 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      s.gun = slung(F, w);
      s.speak = true;
      break;
    }
    case 'reload': {
      // Crouched behind something, a fresh one in and the bolt back, over and over
      const u = (t * 0.55 + seed * 0.3) % 1;
      seatEye = 0.95;
      w.hips = F.p(0, 0.45, -0.06);
      w.pelvis = F.d(0, 1, 0.08);
      w.torso = F.d(0, 1, 0.2 + breath);
      w.head = F.d(0, 1, 0.25);
      w.face = face(-0.1, -0.5, 1, 0.8);
      w.footL = F.p(-0.16, 0.06, 0.24);
      w.kneeL = F.d(-0.3, 1, 0.6);
      w.footR = F.p(0.17, 0.13, -0.46);
      w.kneeR = F.d(0.2, -1, 0.7);
      s.flat = [1, 0];
      s.gun = held(F.p(0.12, 0.74, 0.24), F.d(-0.5, 0.42, 0.75), F.d(0.3, 1, -0.2), AK.grip);
      s.R = gripped(s.gun, AK.grip, out);
      const mag = on(s.gun, V(0, -0.15, -0.05));
      const vest = F.p(-0.1, 0.62, 0.14);
      const bolt = on(s.gun, V(0.03, 0.03, 0.0));
      const k = u < 0.4 ? ease(Math.abs(u - 0.2) / 0.16) : 1;
      const b = u > 0.62 && u < 0.9 ? Math.max(0, sin(((u - 0.62) / 0.28) * Math.PI)) : 0;
      const p = vest.lerp(mag, k).lerp(bolt.addScaledVector(turned(s.gun, 0, 0, 1), 0.07 * b), u > 0.55 ? ease((u - 0.55) / 0.08) * (1 - ease((u - 0.92) / 0.08)) : 0);
      s.L = { at: p, thumb: turned(s.gun, 0, 0.5, -1), palm: turned(s.gun, 1, 0.2, 0), pole: outL, curl: 0.8 };
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    // ------------------------------------------------------------ the launcher
    case 'rise':
    case 'shoulder': {
      // Up from behind whatever he was behind, the tube coming up on to his shoulder; and then nothing moves but where it's pointing
      const up = name === 'shoulder' ? 1 : ease(t / 0.55);
      const kick = o.k ?? 0;
      const aim = (o.aim ?? F.p(0, 1.6, 10)).clone().sub(F.p(0.2, 1.5, 0)).normalize();
      seatEye = 1.55;
      w.hips = F.p(-0.02, mix(0.46, 0.83, up), -0.04 - 0.1 * kick);
      w.pelvis = F.d(0, 1, mix(0.2, 0.05, up));
      w.torso = F.d(-0.05, 1, mix(0.45, 0.14, up) - 0.34 * kick + breath);
      w.head = F.d(0.14 * up, 1, 0.12 - 0.16 * kick);
      w.face = F.d(0, 0, 0).add(aim).normalize();
      w.footL = F.p(-0.22, 0.06, 0.34);
      w.footR = F.p(0.24, 0.06, -0.42);
      w.kneeL = F.d(-0.25, 0.1, 1);
      w.kneeR = F.d(0.45, 0.1, 1);
      s.flat = [1, 0.6];
      const y = mix(0.46, 0.83, up) + 0.62;
      const on1 = held(F.p(0.235, y - 0.05 * kick, 0.06 - 0.14 * kick), aim.clone().addScaledVector(UP, 0.2 * kick).normalize(), UP, V(0, -0.11, 0.06));
      const low = held(F.p(0.12, 0.72, 0.3), F.d(-0.7, 0.35, 0.6), UP, TUBE.grip);
      s.gun = { p: low.p.lerp(on1.p, up), q: low.q.slerp(on1.q, up) };
      s.R = gripped(s.gun, TUBE.grip, F.d(0.6, -1, -0.1));
      s.L = { at: on(s.gun, TUBE.fore), thumb: turned(s.gun, 0, 1, -0.2), palm: turned(s.gun, 1, 0, 0), pole: F.d(-0.5, -1, 0.1), curl: 1 };
      s.back = slung(F, w);
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
    case 'cheer': {
      // The tube down off his shoulder, the other fist up
      const b = sin(t * 9);
      const k = ease(t / 0.3);
      seatEye = 1.6;
      w.hips = F.p(0, 0.9 + 0.03 * Math.abs(b), 0);
      w.pelvis = F.d(0, 1, -0.04);
      w.torso = F.d(0.1, 1, -0.1 + 0.05 * b);
      w.head = F.d(0, 1, -0.02);
      w.face = face(0, 0.1, 1);
      w.footL = F.p(-0.22, 0.06, 0.1);
      w.footR = F.p(0.24, 0.06, -0.1);
      s.gun = held(F.p(0.36, mix(1.25, 0.86, k), 0.12), F.d(0.1, -0.3, 1), F.d(0.3, 1, 0), TUBE.grip);
      s.R = gripped(s.gun, TUBE.grip, out);
      s.L = { at: F.p(-0.34, 1.62 + 0.12 * b, 0.12), thumb: F.d(1, 0.2, -0.2), palm: F.d(0.1, 0, -1), pole: F.d(-1, -0.2, 0.3), curl: 1.8 };
      s.speak = true;
      s.back = slung(F, w);
      w.handL = s.L.at;
      w.handR = s.R.at;
      break;
    }
  }
  s.pose = working(w);
  return s;
}

/** Somebody turned over in the air: every bit of him about `pivot`. */
export function tumbled(pose: LimbPose, pivot: V3, q: THREE.Quaternion): LimbPose {
  for (const l of Object.values(pose)) {
    l.p.sub(pivot).applyQuaternion(q).add(pivot);
    l.q.premultiply(q);
  }
  return pose;
}

/** Hung down his back by its strap, muzzle up over his left shoulder. */
export function slung(F: Frame, w: Work): Placed {
  const up = (w.torso ?? UP).clone().normalize();
  const back = F.f.clone().addScaledVector(up, -F.f.dot(up)).normalize().negate();
  const at = w.hips.clone().addScaledVector(w.pelvis ?? UP, 0.14).addScaledVector(up, 0.2).addScaledVector(back, 0.215);
  const dir = up.clone().multiplyScalar(0.86).addScaledVector(F.r, -0.5).normalize();
  return held(at, dir, back, V(0, 0, 0.02));
}

export function blendHand(a: HandOn, b: HandOn, k: number): HandOn {
  if (k <= 0) return a;
  if (k >= 1) return b;
  return {
    at: a.at.clone().lerp(b.at, k),
    thumb: a.thumb.clone().lerp(b.thumb, k).normalize(),
    palm: a.palm.clone().lerp(b.palm, k).normalize(),
    pole: a.pole.clone().lerp(b.pole, k).normalize(),
    curl: mix(a.curl, b.curl, k)
  };
}
