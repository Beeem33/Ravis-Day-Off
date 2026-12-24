import * as THREE from 'three';
import { Enemy } from './Enemy';
import type { HitmanVisual } from './HitmanVisual';
import { dolphin } from '../environment/Level21Props';

/**
 * Nikhil, who isn't in the van: up out of the sea on the back of a dolphin,
 * one hand on its fin and his cap going round in the other.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const G = 9.8;
/** How much bigger than the others it is: it has a man on it. */
const BIG = 1.5;
/** Where he's sat on it, his feet's own ground (its frame, metres): just behind the fin. */
const SEAT = V(0, -0.5, 0.62);
/** The top of the fin, where his left hand is. */
const FIN = V(-0.02, 0.56, 0.24);

export interface Ride {
  /** Off the van's line, and ahead of its middle; `gain` metres a second on it. */
  side: number;
  ahead: number;
  gain: number;
  /** When it comes out of the water, and how long it's in the air. */
  leaps: [number, number][];
  /** Along the top of the water the rest of the time (else it's under). */
  skims: boolean;
}

export class DolphinRider {
  readonly group = new THREE.Group();
  private readonly fish: THREE.Mesh;
  private readonly bend: { value: number };
  private readonly man: Enemy;
  private inAir = false;
  private owed = 0;
  private lean = 0;
  private pitch = 0;

  constructor() {
    const { m, bend } = dolphin();
    this.bend = bend;
    this.fish = m;
    m.scale.setScalar(BIG);
    m.castShadow = m.receiveShadow = true;
    m.frustumCulled = false;
    this.group.rotation.order = 'YXZ';
    this.group.visible = false;
    this.group.add(m);

    const e = (this.man = new Enemy(SEAT.clone(), 0, 3, { name: 'NIKHIL', civilian: true }));
    const hv = (e as unknown as { hitman: HitmanVisual | null }).hitman;
    const cap = hv?.model.getObjectByName('HitmanCap');
    const held = cap?.clone(true);
    e.restyleCrew({ cap: false });
    if (held) {
      // His cap, off his head and in his fist by the peak
      held.visible = true;
      held.traverse((o) => (o.visible = true));
      held.position.set(0, 0, 0);
      held.quaternion.identity();
      const box = new THREE.Box3().setFromObject(held);
      held.position.sub(box.getCenter(new THREE.Vector3())).add(V(0, 0.02, 0.08));
      const grip = new THREE.Group();
      grip.add(held);
      e.holdProp(grip, 0.05, 'R');
    }
    this.group.add(e.root);
    e.position.copy(SEAT);
    e.setSitAmount(0.62);
    // Astride: his thighs out round its sides, his shins straight down them
    const rig = e as unknown as Record<'legL' | 'legR' | 'shinL' | 'shinR', THREE.Group>;
    rig.legL.rotation.z = -0.5;
    rig.legR.rotation.z = 0.5;
    rig.shinL.rotation.z = 0.42;
    rig.shinR.rotation.z = -0.42;
    e.setMood(0.62, 1.12, 1, 0);
    e.root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      o.castShadow = o.receiveShadow = true;
      o.frustumCulled = false;
    });
  }

  /** How high its middle is over the water, `s` into the shot. */
  private height(s: number, r: Ride): number {
    const top = -0.06 + 0.07 * Math.sin(s * 5.2);
    let low = r.skims ? top : -3;
    for (const [at, T] of r.leaps) {
      const u = s - at;
      const y = ((G * T) / 2) * u - 0.5 * G * u * u - 0.3;
      if (u >= 0 && u <= T) return y;
      // Up from under before it; under and up again after
      if (u < 0 && (u > -0.35 || (r.leaps[0][0] === at && r.gain > 0))) low = Math.min(low, Math.max(-3, y));
      if (u > T) low = Math.min(low, Math.max(y, -1.25 + 1.9 * (u - T - 0.2)));
    }
    return low;
  }

  /** `place` and `splash` as for Dolphins, but `splash` is told how much. */
  update(
    s: number, dt: number, cut: boolean, heading: number, r: Ride,
    place: (side: number, ahead: number, out: THREE.Vector3) => THREE.Vector3,
    splash: (p: THREE.Vector3, n: number) => void
  ): void {
    const g = this.group;
    const y = this.height(s, r);
    const vy = (this.height(s + 0.03, r) - this.height(s - 0.03, r)) / 0.06;
    place(r.side, r.ahead + r.gain * s, g.position);
    const sea = g.position.y;
    g.position.y = sea + y;
    const want = THREE.MathUtils.clamp(Math.atan2(vy, 9.5), -0.75, 0.75);
    const ease = cut ? 1 : Math.min(1, dt * 14);
    this.pitch += (want - this.pitch) * ease;
    g.rotation.set(this.pitch, heading, 0.09 * Math.sin(s * 3.3));
    const air = y > 0.35;
    this.bend.value = 0.03 + (air ? 0.09 : 0) + 0.035 * Math.sin(s * 9);

    // Water off it: out, in, and along
    const at = g.position.clone().setY(sea);
    if (!cut && air !== this.inAir) splash(at, air ? 150 : 210);
    this.inAir = air;
    if (!air && y > -0.7) {
      this.owed += dt * 80;
      const n = Math.floor(this.owed);
      this.owed -= n;
      if (n) splash(at, n);
    }

    // Him: thrown back as it climbs, over its neck as it drops; his cap round and round
    const e = this.man;
    this.lean += (-0.08 - this.pitch * 0.45 - this.lean) * (cut ? 1 : Math.min(1, dt * 7));
    const w = s * 8.5;
    const fin = FIN.clone().sub(SEAT);
    e.pose = {
      handL: fin,
      palmL: V(1, 0, -0.1), thumbL: V(0, 0.25, -1),
      handR: V(0.27 + 0.16 * Math.cos(w), 1.6 + 0.07 * Math.sin(s * 5), -0.02 + 0.16 * Math.sin(w)),
      curl: 0.95,
      lean: this.lean,
      head: new THREE.Euler(0.12 - this.pitch * 0.5, -0.35 + 0.25 * Math.sin(s * 2.2), 0.12 * Math.sin(s * 4.1))
    };
    e.setMood(air ? 0.85 : 0.5 + 0.2 * Math.abs(Math.sin(s * 6)), 1.12, 1, 0);
    e.update(dt);
  }
}
