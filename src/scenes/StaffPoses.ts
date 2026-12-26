import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';

/**
 * StaffPoses — what people at work look like, as held poses for an Enemy
 * (Enemy.pose): typing, the little things done at a desk between calls,
 * and a blend between any two poses. Shared by every office floor.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The little things people at a desk do between calls. */
export type DeskAct = 'stretch' | 'ear' | 'chin' | 'rub' | 'scratch' | 'neighbour' | 'point';
export const ACT_LEN: Record<DeskAct, number> = { stretch: 3.2, ear: 2.6, chin: 3.4, rub: 1.8, scratch: 1.6, neighbour: 4.2, point: 2.4 };

export type Pose = NonNullable<Enemy['pose']>;

/**
 * A phone for a hand (Enemy.holdProp's frame: +X up the thumb, −Y out of the
 * palm): stood along the thumb, its back in the palm and its screen the way
 * the palm faces, which is at his ear or at his eyes, whichever it's held to.
 */
export function handPhone(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.148, 0.01, 0.072), new THREE.MeshLambertMaterial({ color: 0x15171a })));
  const s = new THREE.Mesh(new THREE.PlaneGeometry(0.134, 0.062), new THREE.MeshBasicMaterial({ color: 0xc4e0ff, transparent: true }));
  s.rotation.x = Math.PI / 2;
  s.position.y = -0.0056;
  g.add(s);
  return g;
}

/** What a desk act looks like at `u` seconds in. Sat, body frame (his head's about 1.25 up, sat). */
export function deskActPose(act: DeskAct, u: number, ph: number): Pose {
  const w = Math.sin(u * 5 + ph);
  switch (act) {
    case 'stretch':
      // Back in the chair, hands laced behind the head, elbows out
      return { handR: V(0.08, 1.32, 0.09), handL: V(-0.08, 1.32, 0.09), elbow: V(1, 0.4, 0.3), curl: 0.6, shift: V(0, 0.01, 0.07), head: new THREE.Euler(0.22, 0, 0) };
    case 'ear':
      // Pressing the earpiece in to hear the caller, the other hand still on the keys
      return { handR: V(0.13, 1.19, 0.01), palmR: V(-1, 0, 0), thumbR: V(0, 0, -1), handL: V(-0.12, 0.795, -0.47), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.35, shift: V(0, 0, -0.05), head: new THREE.Euler(-0.08, 0, 0.12) };
    case 'chin':
      // Elbow on the desk, chin on the hand, reading the screen
      return { handR: V(0.05, 1.21, -0.13), palmR: V(-0.3, 0, 1), thumbR: V(0, 1, 0), handL: V(-0.12, 0.8, -0.4), curl: 0.75, shift: V(0, -0.03, -0.1), head: new THREE.Euler(0.05, 0, 0.06) };
    case 'rub':
      // Tired: the heels of both hands into the eyes
      return { handR: V(0.04, 1.2, -0.11 + 0.01 * w), handL: V(-0.04, 1.2, -0.11 - 0.01 * w), curl: 0.4, shift: V(0, 0, -0.06), head: new THREE.Euler(-0.15, 0, 0) };
    case 'scratch':
      return { handR: V(0.05, 1.37 + 0.012 * Math.sin(u * 18), 0.02), handL: V(-0.12, 0.795, -0.47), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.5, head: new THREE.Euler(-0.1, 0, -0.08) };
    case 'neighbour': {
      // Turned to the next desk to say something, a hand going
      const s = ph % 2 < 1 ? 1 : -1;
      return { handR: V(0.2 * s + 0.04 * w, 0.96 + 0.04 * Math.sin(u * 3.3), -0.3), handL: V(-0.12, 0.8, -0.42), curl: 0.2, head: new THREE.Euler(0.05, -0.85 * s, 0), twist: -0.3 * s };
    }
    case 'point':
      // Something on the screen: leant in, pointing at it
      return { handR: V(0.12, 0.98, -0.58), handL: V(-0.12, 0.795, -0.47), palmL: V(0, -1, 0), thumbL: V(1, 0, 0), curl: 0.2, shift: V(0, 0, -0.12), head: new THREE.Euler(0.08, 0, 0) };
  }
}

/** Part way from pose `a` to `b` (hands, lean, head, the hand shapes). */
export function mixPose(a: Pose, b: Pose, k: number): Pose {
  const v = (x?: THREE.Vector3, y?: THREE.Vector3, d?: THREE.Vector3) => (x || y ? (x ?? d ?? y!).clone().lerp(y ?? d ?? x!, k) : undefined);
  // (a direction goes round to the other one, by way of a little off to the side if they're opposite; it never jumps)
  const turn = (x?: THREE.Vector3, y?: THREE.Vector3) => {
    if (!x || !y) return k < 0.5 ? x : y;
    const d = x.clone().normalize().lerp(y.clone().normalize(), k);
    if (d.lengthSq() < 0.05) d.add(V(0.2, 0.2, 0.1));
    return d.normalize();
  };
  const zero = V(0, 0, 0);
  const ha = a.head ?? new THREE.Euler();
  const hb = b.head ?? new THREE.Euler();
  return {
    handR: v(a.handR, b.handR),
    handL: v(a.handL, b.handL),
    palmR: turn(a.palmR, b.palmR),
    thumbR: turn(a.thumbR, b.thumbR),
    palmL: turn(a.palmL, b.palmL),
    thumbL: turn(a.thumbL, b.thumbL),
    elbow: turn(a.elbow, b.elbow),
    curl: (a.curl ?? 0.3) + ((b.curl ?? 0.3) - (a.curl ?? 0.3)) * k,
    shift: v(a.shift ?? zero, b.shift ?? zero),
    twist: (a.twist ?? 0) + ((b.twist ?? 0) - (a.twist ?? 0)) * k,
    head: new THREE.Euler(ha.x + (hb.x - ha.x) * k, ha.y + (hb.y - ha.y) * k, ha.z + (hb.z - ha.z) * k)
  };
}

/**
 * Somebody sat typing, in their body's frame: leant in a little, wrists just
 * over the keyboard at the front of the desk, palms down, the fingers going;
 * now and then the right hand off to the mouse beside it. `where` is which
 * kind of desk (the call floor's, reception's raised work surface, or the one in the
 * office at the end, its mouse a little further off).
 */
export function typingPose(t: number, ph: number, where: 'desk' | 'reception' | 'office'): NonNullable<Enemy['pose']> {
  const hy = where === 'reception' ? 0.825 : 0.795;
  const hz = where === 'reception' ? -0.4 : -0.47;
  const tapR = Math.max(0, Math.sin(t * 15 + ph)) * 0.012;
  const tapL = Math.max(0, Math.sin(t * 13 + ph * 1.7 + 1)) * 0.012;
  const mouse = Math.sin(t * 0.4 + ph) > 0.6;
  return {
    handR: mouse ? (where === 'office' ? V(0.35, 0.768, -0.44) : V(0.3, hy - 0.005, hz + 0.02)) : V(0.12, hy + tapR, hz),
    handL: V(-0.12, hy + tapL, hz),
    palmR: V(0, -1, 0),
    thumbR: V(-1, 0, 0),
    palmL: V(0, -1, 0),
    thumbL: V(1, 0, 0),
    curl: 0.3,
    shift: V(0, 0, -0.09)
  };
}

