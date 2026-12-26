import * as THREE from 'three';
import { Enemy } from './Enemy';
import type { HitmanVisual } from './HitmanVisual';
import { dolphin } from '../environment/Level21Props';
import type { WaterBurst } from '../fx/WaterBurst';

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
  /** How wet it is, since it was last under. */
  private wet = 0;
  /** Till the sea's marked again; and where it went in, and since when (for what comes back up). */
  private mark = 0;
  private gone = -1;
  private readonly goneAt = new THREE.Vector3();
  private readonly was: THREE.Vector3[] = [];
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

  /** Down the length of it and up the man: points on them (its frame, metres), how wide they are there. */
  private body(): { p: THREE.Vector3; w: number; man: boolean }[] {
    const out: { p: THREE.Vector3; w: number; man: boolean }[] = [];
    for (let i = 0; i <= 12; i++) {
      const z = -1.18 + (2.28 * i) / 12;
      const w = z < -0.9 ? 0.05 : 0.2 * Math.sqrt(Math.max(0.03, 1 - Math.pow((z + 0.15) / 1.15, 2)));
      out.push({ p: V(0, -this.bend.value * z * z, z).multiplyScalar(BIG), w: w * BIG, man: false });
    }
    // (his feet, his knees, his hips, his chest, his head)
    for (const [x, y, w] of [[0.3, 0.05, 0.12], [-0.3, 0.05, 0.12], [0.24, 0.4, 0.14], [-0.24, 0.4, 0.14], [0, 0.75, 0.22], [0, 1.1, 0.24], [0, 1.45, 0.14]]) out.push({ p: V(x, SEAT.y + y, SEAT.z), w, man: true });
    return out;
  }

  /**
   * The water it moves: thrown up all the way along it as it goes through the top of the sea, off
   * it in strings while it's in the air, and up again after it out of the hole it leaves.
   */
  private throwWater(dt: number, sea: number, heading: number, water: WaterBurst, breach: (x: number, z: number, force: number) => void): void {
    const r = Math.random;
    const fwd = V(-Math.sin(heading), 0, -Math.cos(heading));
    const right = V(-fwd.z, 0, fwd.x);
    this.group.updateMatrixWorld(true);
    const pts = this.body();
    const at = pts.map((b) => b.p.clone().applyMatrix4(this.group.matrixWorld));
    const fresh = this.was.length !== at.length || dt <= 0;
    const vel = at.map((p, i) => (fresh ? V(0, 0, 0) : p.clone().sub(this.was[i]).divideScalar(dt)));
    at.forEach((p, i) => (this.was[i] ??= V(0, 0, 0)).copy(p));
    if (fresh) return;
    this.mark -= dt;
    let through = false;
    let under = 0;
    for (let i = 0; i < pts.length; i++) if (at[i].y < sea) under++;
    const side = (): number => (r() < 0.5 ? -1 : 1);

    const cross = (p: THREE.Vector3, v: THREE.Vector3, w: number): void => {
      through = true;
      const hard = THREE.MathUtils.clamp((Math.abs(v.y) - 0.6) / 5.5, 0, 1);
      const out = v.y > 0;
      const ahead = Math.max(0, v.dot(fwd));
      const start = (q: THREE.Vector3, s: number): THREE.Vector3 => q.copy(p).setY(sea - 0.03).addScaledVector(right, s * w * (0.7 + 0.5 * r())).addScaledVector(fwd, (r() - 0.5) * 0.7);
      if (out) {
        // Dragged up with it, and falling away either side
        const go = (q: THREE.Vector3, o: THREE.Vector3): void => {
          const s = side();
          start(q, s);
          const up = r();
          o.copy(fwd).multiplyScalar(ahead * (0.45 + 0.4 * up)).addScaledVector(right, s * (0.3 + 1.9 * r())).setY(0.5 + v.y * (0.12 + 0.72 * up * up) + r());
        };
        water.sheet(dt * (30 + 230 * hard), go, sea, [0.13, 0.4], 0.6);
        water.drop(dt * (260 + 6500 * hard), go, sea, [0.0022, 0.013]);
      } else {
        // Pushed out from under it: up and away to the sides, the most of it, curling over
        const go = (q: THREE.Vector3, o: THREE.Vector3): void => {
          const s = side();
          start(q, s);
          const a = 0.5 + 0.75 * r();
          const k = (1.4 + 4.0 * Math.pow(r(), 1.8)) * (0.35 + 0.75 * hard);
          o.copy(fwd).multiplyScalar(ahead * (0.3 + 0.45 * r())).addScaledVector(right, s * Math.cos(a) * k * 0.8).setY(Math.sin(a) * k * 1.15 + 0.4);
        };
        water.sheet(dt * (30 + 280 * hard), go, sea, [0.15, 0.46], 0.62);
        water.drop(dt * (260 + 9500 * hard), go, sea, [0.0022, 0.014]);
      }
      if (this.mark <= 0) {
        this.mark = 0.09;
        breach(p.x, p.z, 0.22 + 0.85 * hard);
      }
    };
    // Where the top of the sea cuts it: along the fish, and up through the man
    for (let i = 1; i <= 12; i++) {
      const a = at[i - 1].y - sea;
      const b = at[i].y - sea;
      if (a * b >= 0) continue;
      const u = a / (a - b);
      cross(at[i - 1].clone().lerp(at[i], u), vel[i - 1].clone().lerp(vel[i], u), THREE.MathUtils.lerp(pts[i - 1].w, pts[i].w, u));
    }
    for (let i = 17; i < pts.length; i++) if ((at[i - 1].y - sea) * (at[i].y - sea) < 0) cross(at[i], vel[i], pts[i].w);

    // Pouring off whatever's out of the water, less and less
    if (under > pts.length * 0.6) this.wet = 1;
    else this.wet *= Math.exp(-dt * 1.5);
    if (this.wet > 0.04) {
      const high = at.map((p, i) => i).filter((i) => at[i].y > sea + 0.15);
      if (high.length) {
        const off = (q: THREE.Vector3, o: THREE.Vector3): void => {
          // (the tail's the last out: the most of it's from there, and from his feet)
          const i = high[Math.min(high.length - 1, Math.floor(high.length * Math.pow(r(), 0.75)))];
          q.copy(at[i]).addScaledVector(right, (r() - 0.5) * 2 * pts[i].w).addScaledVector(fwd, (r() - 0.5) * 0.24);
          q.y -= pts[i].w * (0.4 + 0.6 * r());
          o.copy(vel[i]).multiplyScalar(0.9 + 0.08 * r()).add(V((r() - 0.5) * 0.7, (r() - 0.6) * 0.7, (r() - 0.5) * 0.7));
        };
        water.drop(dt * 2200 * this.wet, off, sea, [0.002, 0.009]);
        water.sheet(dt * 70 * this.wet * this.wet, off, sea, [0.06, 0.2], 0.42);
      }
    }

    // And after it's gone in: the hole shuts, and what was in it goes straight up
    const all = under === pts.length;
    if (through && vel[6].y < -1.5) {
      this.gone = 0;
      this.goneAt.copy(at[8]).setY(sea);
    } else if (this.gone >= 0) {
      this.gone += dt;
      this.goneAt.addScaledVector(fwd, 5 * dt);
      const u = (this.gone - 0.05) / 0.2;
      if (u > 0 && u < 1 && all) {
        const up = (q: THREE.Vector3, o: THREE.Vector3): void => {
          q.copy(this.goneAt).add(V((r() - 0.5) * 0.36, 0, (r() - 0.5) * 0.36));
          const k = r();
          o.copy(fwd).multiplyScalar(4.4 + r() * 1.6).add(V((r() - 0.5) * 1.5, 1.2 + 4.4 * k * (1 - 0.5 * u), (r() - 0.5) * 1.5));
        };
        water.sheet(dt * 170, up, sea, [0.12, 0.34], 0.7);
        water.drop(dt * 5000, up, sea, [0.0022, 0.013]);
      } else if (u >= 1) this.gone = -1;
    }
  }

  /** `place` as for Dolphins; `breach` is told where it goes through the top of the sea, and how hard. */
  update(
    s: number, dt: number, cut: boolean, heading: number, r: Ride,
    place: (side: number, ahead: number, out: THREE.Vector3) => THREE.Vector3,
    water: WaterBurst, breach: (x: number, z: number, force: number) => void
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
    if (cut) {
      this.was.length = 0;
      this.gone = -1;
      this.wet = 1;
    }
    this.throwWater(cut ? 0 : dt, sea, heading, water, breach);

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
