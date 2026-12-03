import * as THREE from 'three';
import type { ICar, PoliceRig, RoadPos, StreetBlocker } from '../scenes/StreetContracts';
import type { CarRig } from '../scenes/Level8Contracts';
import type { RoadNet } from '../entities/RoadNet';
import { policeCruiser } from '../environment/StreetProps';
import { Enemy } from '../entities/Enemy';
import { armWithAK } from '../entities/AkModel';
import { boxAt, makeBox, makeHit, sat } from '../entities/DriveCar';

/**
 * Roadblock — the highway patrol across the road: cruisers slewed across
 * two of the three lanes (two to a lane, lights going), one gap always left
 * open (laid out so the cars never close it, however they're slewed), and
 * officers out on foot, a couple of them out in the gap itself. The traffic
 * queues up behind the cars in the shut lanes (hazards: to the traffic and
 * the AI drivers it's a car stopped there); the cars are solid (blockers) to
 * everything that drives — until something hits one hard enough, and it's
 * knocked out of the way: spun off across the road, solid to nobody.
 */

/** A stopped car, as the traffic and the drivers see one: where it is, and that it isn't going anywhere. */
class Stopped implements ICar {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly at: RoadPos;
  yaw = 0;
  speed = 0;
  readonly steerAngle = 0;
  readonly pitch = 0;
  readonly roll = 0;
  readonly slide = 0;
  onImpact = null;
  constructor(
    at: RoadPos,
    readonly halfLength: number,
    readonly halfWidth: number
  ) {
    this.at = { ...at };
  }
  update(): void {}
  place(): void {}
  applyTo(_rig: CarRig): void {}
}

export interface Officer {
  e: Enemy;
  /** Where he stands, and whether he's out in the open lane. */
  at: THREE.Vector3;
  inLane: boolean;
  fireCd: number;
  burst: number;
  /** Run down or shot: off his feet, his ragdoll going. */
  down: boolean;
}

/** A cruiser knocked flying: its tumble across the road, until it settles. */
interface Knocked {
  i: number;
  v: THREE.Vector3;
  w: THREE.Vector3;
  base: number;
  rest: boolean;
}

/** Half the gap left open: room for him, not a lot more. */
const GAP_HALF = 2.15;
const _a = makeBox();
const _b = makeBox();
const _h = makeHit();

export class Roadblock {
  readonly cars: PoliceRig[] = [];
  readonly hazards: ICar[] = [];
  readonly blockers: StreetBlocker[] = [];
  readonly officers: Officer[] = [];
  readonly group = new THREE.Group();
  /** The middle of the gap left open (its offset), and the line across the road where the cars are. */
  readonly openD: number;
  readonly s: number;
  private t = 0;
  /** Each car's blocker (null once it's been knocked away), and the ones knocked flying. */
  private carBlocker: (StreetBlocker | null)[] = [];
  private knocked: Knocked[] = [];

  constructor(net: RoadNet, s: number, lanes: number[], openIndex: number) {
    this.s = s;
    this.openD = lanes[openIndex];
    const f = net.sample('highway', s);
    const roadYaw = Math.atan2(-f.tangent.x, -f.tangent.z);
    const shut = lanes.filter((_, i) => i !== openIndex);
    // Where each shut lane's cars go across the road: packed out from the gap's edges toward the
    // road's, slewed only as far as fits (a car slewed across is wider than a lane, and two of them
    // either side of the open one would otherwise close it between them)
    const across = new Map<number, { d: number; slew: number }>();
    for (const side of [-1, 1]) {
      const mine = shut.filter((d) => Math.sign(d - this.openD) === side).sort((a, b) => Math.abs(a - this.openD) - Math.abs(b - this.openD));
      if (!mine.length) continue;
      const edge = this.openD + side * GAP_HALF;
      const far = side > 0 ? f.halfRight - 0.4 : -f.halfLeft + 0.4;
      const span = Math.max(2.2 * mine.length, Math.abs(far - edge));
      // A car's width across the road slewed θ: 2(2.6 sin θ + cos θ). The most slew that fits, overlapping a little
      let slew = 1.05;
      while (slew > 0.25 && mine.length * 2 * (2.6 * Math.sin(slew) + Math.cos(slew)) - (mine.length - 1) * 0.5 > span) slew -= 0.05;
      const half = 2.6 * Math.sin(slew) + Math.cos(slew);
      mine.forEach((d, k) => across.set(d, { d: edge + side * (half + k * (2 * half - 0.5)), slew }));
    }
    let n = 0;
    for (const d of shut) {
      const lay = across.get(d) ?? { d, slew: 1.05 };
      // Two to a shut lane: slewed across it, one ahead of the other, opposite ways
      for (const [ds, turn] of [
        [0, lay.slew],
        [-7.5, -lay.slew * 0.9]
      ] as [number, number][]) {
        const rig = policeCruiser();
        const at = { road: 'highway' as const, s: s + ds, d: lay.d };
        const pos = net.point(at, new THREE.Vector3());
        const yaw = roadYaw + turn * (n % 2 ? 1 : -1);
        rig.group.position.copy(pos);
        rig.group.rotation.set(0, yaw, 0);
        this.group.add(rig.group);
        this.cars.push(rig);
        const b: StreetBlocker = { centre: pos.clone().setY(pos.y + 0.8), halfX: 1.0, halfZ: 2.6, yaw, minY: pos.y - 0.5, maxY: pos.y + 1.6 };
        this.blockers.push(b);
        this.carBlocker.push(b);
        n++;
      }
      // To the traffic and the drivers: the lane's stopped dead at the first of them
      this.hazards.push(new Stopped({ road: 'highway', s: s - 9, d }, 4, 1.7));
      const h = this.hazards[this.hazards.length - 1];
      net.point(h.at, h.position);
      h.yaw = roadYaw;
    }
    // Officers: two out in the open lane waving him down (at its edges), the rest behind the cars
    const spots: [number, number, boolean][] = [
      [-15, this.openD - 1.25, true],
      [-24, this.openD + 1.3, true],
      [-3, shut[0] + 0.4, false],
      [-12, shut[0] - 0.9, false],
      [-4, shut[shut.length - 1] + 0.6, false]
    ];
    spots.forEach(([ds, d, inLane], i) => {
      const at = net.point({ road: 'highway', s: s + ds, d }, new THREE.Vector3());
      const e = new Enemy(at.clone(), roadYaw + Math.PI, 40 + i, { name: 'HIGHWAY PATROL', security: true });
      armWithAK(e);
      e.setAiming(true);
      this.officers.push({ e, at, inLane, fireCd: 1 + Math.random() * 2, burst: 0, down: false });
    });
  }

  /**
   * Which cruiser (still standing) a car's footprint — at (x, z) facing yaw,
   * its half width and length, at height y — runs into: its index, or −1.
   */
  hitBy(x: number, z: number, yaw: number, hw: number, hl: number, y: number): number {
    boxAt(x, z, yaw, hw, hl, _a);
    for (let i = 0; i < this.carBlocker.length; i++) {
      const b = this.carBlocker[i];
      if (!b || y + 1.2 < b.minY || y > b.maxY) continue;
      const dx = b.centre.x - x;
      const dz = b.centre.z - z;
      if (dx * dx + dz * dz > 64) continue;
      boxAt(b.centre.x, b.centre.z, b.yaw, b.halfX, b.halfZ, _b);
      if (sat(_a, _b, 0, 0, _h)) return i;
    }
    return -1;
  }

  /**
   * Cruiser i rammed by something going at `v`, from `from`: knocked flying,
   * on the way it was hit and out from where, spinning; solid to no one now.
   */
  knock(i: number, v: THREE.Vector3, from: THREE.Vector3): void {
    const b = this.carBlocker[i];
    if (!b) return;
    this.carBlocker[i] = null;
    const k = this.blockers.indexOf(b);
    if (k >= 0) this.blockers.splice(k, 1);
    const g = this.cars[i].group;
    const sp = Math.hypot(v.x, v.z);
    const ox = g.position.x - from.x;
    const oz = g.position.z - from.z;
    const ol = Math.hypot(ox, oz) || 1;
    const out = new THREE.Vector3(v.x * 0.7 + (ox / ol) * sp * 0.5, Math.min(9, 2.5 + sp * 0.16), v.z * 0.7 + (oz / ol) * sp * 0.5);
    const side = Math.sign(ox * -v.z + oz * v.x) || 1;
    const w = new THREE.Vector3((Math.random() - 0.5) * 3, side * (2.5 + sp * 0.12), side * (1.5 + Math.random() * 2.5));
    this.knocked.push({ i, v: out, w, base: g.position.y, rest: false });
  }

  /** The lights going; the cruisers that have been knocked flying tumbling to a stop. */
  update(dt: number): void {
    this.t += dt;
    for (const k of this.knocked) {
      if (k.rest) continue;
      const g = this.cars[k.i].group;
      k.v.y -= 22 * dt;
      g.position.addScaledVector(k.v, dt);
      g.rotation.x += k.w.x * dt;
      g.rotation.y += k.w.y * dt;
      g.rotation.z += k.w.z * dt;
      if (g.position.y <= k.base) {
        g.position.y = k.base;
        // Down on the road: a bounce if it came down hard, the tarmac taking the speed and the spin off it
        if (k.v.y < -3) k.v.y *= -0.3;
        else k.v.y = 0;
        const fr = Math.max(0, 1 - 3 * dt);
        k.v.x *= fr;
        k.v.z *= fr;
        k.w.multiplyScalar(Math.max(0, 1 - 4 * dt));
        // And down flat, on its wheels or its roof, whichever is nearer
        for (const ax of ['x', 'z'] as const) {
          const r = g.rotation[ax];
          const flat = Math.round(r / Math.PI) * Math.PI;
          g.rotation[ax] = r + (flat - r) * Math.min(1, 6 * dt);
        }
        if (Math.hypot(k.v.x, k.v.z) < 0.3 && k.w.length() < 0.2 && k.v.y === 0) k.rest = true;
      }
    }
    this.cars.forEach((c, i) => {
      const ph = (this.t * 2.2 + i * 0.37) % 1;
      const flash = (a: number): number => (Math.sin(ph * 2 * Math.PI * 4) > 0 && (ph - a + 1) % 1 < 0.5 ? 3 : 0);
      c.lightRed.emissiveIntensity = flash(0);
      c.lightBlue.emissiveIntensity = flash(0.5);
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.officers) o.e.root.removeFromParent();
  }
}
