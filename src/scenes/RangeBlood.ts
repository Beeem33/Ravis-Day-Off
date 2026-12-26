import * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';
import type { ParticleManager } from '../fx/ParticleManager';
import type { BloodDecalSystem } from '../fx/BloodDecalSystem';

/** How hard a wound bleeds, by where it is: the throat worst, an arm least. */
const FLOW: Record<string, number> = { chest: 1, gut: 1, throat: 1.25, back: 0.9, arm: 0.7, leg: 0.85 };
/** And how wide it soaks out into his clothes at most (m). */
const SOAK: Record<string, number> = { chest: 0.17, gut: 0.17, throat: 0.15, back: 0.17, arm: 0.1, leg: 0.12 };

interface Bleeder {
  e: Enemy;
  kind: string;
  /** The hitbox the wound's on, the wound on it and out of him there, in its frame. */
  box: THREE.Object3D;
  local: THREE.Vector3;
  out: THREE.Vector3;
  t: number;
  flow: number;
  /** Not one he'll die of: it slows to nothing over this long (s). */
  ebb: number;
  /** The hands on it, by bone name, and the blood soaking into each (slot, or −1 while it's not there yet). */
  hands: string[];
  handSlots: number[];
  /** The patch on his clothes round it. */
  slot: number;
  /** Drops owed (fractions carried over), and splats on the floor owed. */
  drops: number;
  splats: number;
  /** Where the wound was last frame: what it's carrying the drops along at. */
  last: THREE.Vector3;
  vel: THREE.Vector3;
  /** The last heartbeat's pump (the beat count), so each beat spurts once. */
  beat: number;
  /** Seconds he's been down (−1 while he's on his feet), and the pools left under him so far. */
  down: number;
  pools: number;
  /** Drops still in the air, to mark the floor where they land. */
  falling: { at: THREE.Vector3; when: number; size: number }[];
}

/**
 * The range's slow deaths, bleeding: the wound he's clutching pours. Blood
 * wells out between his fingers in heavy drops, spurting with each beat of
 * his heart, and falls, spattering the floor along his stagger in a trail
 * of splashes; it soaks out into his suit round the hole and runs down him,
 * and his hands come away red. Once he's down it's a pool spreading out
 * from under the wound, and his clothes go on soaking a while.
 */
export class RangeBlood {
  private bleeding = new Map<Enemy, Bleeder>();
  private static _w = new THREE.Vector3();
  private static _n = new THREE.Vector3();
  private static _v = new THREE.Vector3();

  constructor(
    private readonly o: {
      particles: () => ParticleManager;
      decals: () => BloodDecalSystem;
      floorAt: (p: THREE.Vector3) => number;
    }
  ) {}

  /** A wound he'll clutch and bleed from: on `box`, at `local`, `out` of him there (both in its frame). */
  start(e: Enemy, kind: string, box: THREE.Object3D, local: THREE.Vector3, out: THREE.Vector3, hands: string[], ebb = 0): void {
    const v = e.visual;
    if (!v || this.bleeding.has(e)) return;
    box.updateWorldMatrix(true, false);
    const at = box.localToWorld(local.clone());
    this.bleeding.set(e, {
      e,
      kind,
      box,
      local: local.clone(),
      out: out.clone(),
      t: 0,
      flow: FLOW[kind] ?? 1,
      ebb,
      hands,
      handSlots: hands.map(() => -1),
      slot: v.addBlood(at, 0.045),
      drops: 0,
      splats: 0,
      last: at.clone(),
      vel: new THREE.Vector3(),
      beat: 0,
      down: -1,
      pools: 0,
      falling: []
    });
  }

  reset(): void {
    this.bleeding.clear();
  }

  /** Done with this one's wound (a worse one's coming): what's on him stays. */
  forget(e: Enemy): void {
    this.bleeding.delete(e);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const b of [...this.bleeding.values()]) {
      // Cleared away
      if (!b.e.root.parent && !b.e.model?.parent) {
        this.bleeding.delete(b.e);
        continue;
      }
      this.step(b, dt);
      if ((b.down > 9 || (b.ebb > 0 && b.t > b.ebb + 1)) && !b.falling.length) this.bleeding.delete(b.e);
    }
  }

  private step(b: Bleeder, dt: number): void {
    const { e } = b;
    const v = e.visual!;
    b.t += dt;
    const t = b.t;
    const sm = THREE.MathUtils.smoothstep;
    if (!e.breathing && b.down < 0) b.down = 0;
    else if (b.down >= 0) b.down += dt;
    const down = b.down;

    // The wound now, and how it's moving
    b.box.updateWorldMatrix(true, false);
    const W = RangeBlood._w.copy(b.local).addScaledVector(b.out, 0.025);
    b.box.localToWorld(W);
    const n = RangeBlood._n.copy(b.out).transformDirection(b.box.matrixWorld);
    const vel = RangeBlood._v.copy(W).sub(b.last).divideScalar(dt);
    if (vel.length() > 4) vel.setLength(4);
    b.vel.lerp(vel, Math.min(1, dt * 10));
    b.last.copy(W);
    const floor = this.o.floorAt(W);

    // His heart: a pump every 0.7 s or so, faster at first, slowing as he goes
    const rate = 1.55 - 0.35 * Math.min(1, t / 6);
    const phase = t * rate;
    const pump = Math.pow(Math.max(0, Math.sin(phase * Math.PI * 2)), 2);
    const fading = b.ebb > 0 ? Math.max(0, 1 - t / b.ebb) ** 1.5 * 0.7 : down < 0 ? 1 - 0.35 * sm(t, 1, 6) : Math.max(0, 1 - down / 1.6) * 0.5;

    // ---- Drops off him: through his fingers and off the bottom of his hands, more on every beat
    const particles = this.o.particles();
    const perSec = 36 * b.flow * (0.45 + 0.75 * pump) * fading;
    b.drops += perSec * dt;
    const handAt = b.hands.length && t > 0.4 && down < 0;
    while (b.drops >= 1) {
      b.drops--;
      const p = new THREE.Vector3();
      if (handAt && Math.random() < 0.5) {
        // Run down and off a hand that's over it
        const h = b.hands[Math.floor(Math.random() * b.hands.length)];
        v.boneWorld(h, p);
        p.lerp(W, 0.35);
        p.y -= 0.03 + Math.random() * 0.03;
      } else {
        p.copy(W).addScaledVector(n, 0.01);
        p.x += (Math.random() - 0.5) * 0.07;
        p.z += (Math.random() - 0.5) * 0.07;
        p.y -= Math.random() * 0.05;
      }
      // Let go of slowly, with what he's doing: it falls behind as he lurches
      const dv = b.vel.clone().multiplyScalar(0.8);
      dv.addScaledVector(n, 0.15 + Math.random() * 0.25);
      dv.x += (Math.random() - 0.5) * 0.18;
      dv.z += (Math.random() - 0.5) * 0.18;
      dv.y += -0.1 - Math.random() * 0.35;
      particles.bloodDrop(p, dv, 0.045 + Math.random() * 0.05, floor);
      this.mark(b, p, dv, floor);
    }
    // A spurt between his fingers on each pump: a short jet out of him that arcs over and falls
    const beat = Math.floor(phase + 0.25);
    if (beat !== b.beat && down < 0 && t > 0.15 && fading > 0.05) {
      b.beat = beat;
      if (Math.random() < 0.75) {
        const k = 0.6 + 0.4 * fading;
        const count = 5 + Math.floor(Math.random() * 5);
        for (let i = 0; i < count; i++) {
          const p = W.clone().addScaledVector(n, 0.02);
          const dv = n.clone().multiplyScalar((0.7 + Math.random() * 1.1) * k * b.flow);
          dv.x += (Math.random() - 0.5) * 0.35;
          dv.z += (Math.random() - 0.5) * 0.35;
          dv.y += (Math.random() - 0.3) * 0.4;
          dv.add(b.vel);
          particles.bloodDrop(p, dv, 0.05 + Math.random() * 0.05, floor);
          if (i % 2 === 0) this.mark(b, p, dv, floor);
        }
      }
    }

    // ---- The floor: the drops in the air coming down as splashes
    for (let i = b.falling.length - 1; i >= 0; i--) {
      const f = b.falling[i];
      if (t < f.when) continue;
      b.falling.splice(i, 1);
      this.o.decals().place('blood', f.at, V_UP, f.size);
    }
    // Down: a pool spreading from under the wound, and another as it keeps coming
    if (down >= 0.35 && b.pools === 0) this.pool(b, W, floor, 0.75 + 0.35 * b.flow);
    if (down >= 1.8 && b.pools === 1) this.pool(b, W, floor, 1.1 + 0.5 * b.flow);

    // ---- His clothes: soaking out round the hole and running down him (out round it, once he's lying in it)
    const soak = SOAK[b.kind] ?? 0.15;
    const r = 0.045 + (soak - 0.045) * sm(t, 0.1, 4.5) + (down >= 0 ? 0.05 * sm(down, 0, 6) : 0);
    const run = (b.kind === 'throat' ? 0.42 : b.kind === 'arm' ? 0.18 : 0.3) * sm(t, 0.3, 5);
    v.setBlood(b.slot, r, run);
    // His hands red from it, the longer they're on it the more
    if (handAt) {
      for (let i = 0; i < b.hands.length; i++) {
        if (b.handSlots[i] < 0) {
          const at = v.restPoint(v.boneWorld(b.hands[i], new THREE.Vector3()), b.hands[i]);
          // (the hand at rest hangs down from the wrist: the middle of it is below the bone)
          at.y -= 0.06;
          b.handSlots[i] = v.addBloodAt(at, 0.02);
        }
        v.setBlood(b.handSlots[i], 0.02 + 0.07 * sm(t, 0.4, 2.2), 0.04 * sm(t, 1, 3));
      }
    }
  }

  /** A drop let go of at p with velocity dv: where it'll land, and when (it's marked then). Not every one: the floor would fill. */
  private mark(b: Bleeder, p: THREE.Vector3, dv: THREE.Vector3, floor: number): void {
    b.splats += 0.28;
    if (b.splats < 1) return;
    b.splats -= 1;
    const h = Math.max(0.01, p.y - floor);
    // Falling from h with dv.y up: time to the floor
    const g = 9.8;
    const tf = (dv.y + Math.sqrt(dv.y * dv.y + 2 * g * h)) / g;
    const at = new THREE.Vector3(p.x + dv.x * tf, floor + 0.012, p.z + dv.z * tf);
    // A drop from higher, falling faster, splashes wider
    const size = 0.06 + Math.random() * 0.07 + Math.min(0.08, h * 0.05) + (Math.random() < 0.12 ? 0.12 : 0);
    b.falling.push({ at, when: b.t + tf, size });
  }

  private pool(b: Bleeder, W: THREE.Vector3, floor: number, size: number): void {
    b.pools++;
    const at = new THREE.Vector3(W.x + (Math.random() - 0.5) * 0.1, floor + 0.01, W.z + (Math.random() - 0.5) * 0.1);
    this.o.decals().place('pool', at, V_UP, size);
  }
}

const V_UP = new THREE.Vector3(0, 1, 0);
