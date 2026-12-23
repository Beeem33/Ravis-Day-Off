import * as THREE from 'three';
import type { Collider } from './OfficeLevelBuilder';

/** From its middle to where somebody's body meets it, and to where furniture does. */
const REACH = 0.29;
const FOOT = 0.25;

interface Chair {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  spin: number;
  /** Whoever's sat in it: it goes nowhere till they're up. */
  by: object | null;
}

/**
 * The desk chairs of a call floor, on their castors. Somebody jumping up
 * sends theirs shooting back from the desk; and anybody who runs into one
 * shoves it out of the way rather than running through it. They stop at the
 * furniture and the walls (the level's colliders), and block nobody.
 *
 * All drawn together, a piece per material.
 */
export class RollingChairs {
  readonly group = new THREE.Group();
  private readonly list: Chair[] = [];
  private pieces: THREE.InstancedMesh[] = [];
  private static o = new THREE.Object3D();

  /** One stood at (x, z); at yaw 0 whoever's in it faces −Z. */
  add(x: number, z: number, yaw: number): void {
    this.list.push({ x, z, yaw, vx: 0, vz: 0, spin: 0, by: null });
  }

  /** Once they're all in: `model` is one of them, stood at the origin. */
  build(model: THREE.Group): this {
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const im = new THREE.InstancedMesh(m.geometry.clone().applyMatrix4(m.matrixWorld), m.material, this.list.length);
      im.frustumCulled = false;
      this.pieces.push(im);
      this.group.add(im);
    });
    this.list.forEach((_, i) => this.place(i));
    return this;
  }

  private place(i: number): void {
    const c = this.list[i];
    const o = RollingChairs.o;
    o.position.set(c.x, 0, c.z);
    o.rotation.set(0, c.yaw, 0);
    o.updateMatrix();
    for (const p of this.pieces) {
      p.setMatrixAt(i, o.matrix);
      p.instanceMatrix.needsUpdate = true;
    }
  }

  /** `who` is sat in the one nearest `at`. */
  sit(who: object, at: THREE.Vector3): void {
    let best: Chair | null = null;
    let near = 0.6;
    for (const c of this.list) {
      const d = Math.hypot(c.x - at.x, c.z - at.z);
      if (d < near) {
        near = d;
        best = c;
      }
    }
    if (best) best.by = who;
  }

  /** `who`, facing `yaw`, is up out of theirs in a hurry: it goes back from under them. */
  leap(who: object, yaw: number): void {
    const c = this.list.find((o) => o.by === who);
    if (!c) return;
    c.by = null;
    const out = 3 + Math.random() * 0.7;
    const off = (Math.random() - 0.5) * 1.3;
    c.vx = Math.sin(yaw) * out + Math.cos(yaw) * off;
    c.vz = Math.cos(yaw) * out - Math.sin(yaw) * off;
    c.spin = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 3);
  }

  /** `who` won't be getting up out of theirs. */
  free(who: object): void {
    for (const c of this.list) if (c.by === who) c.by = null;
  }

  /** Somebody's at `p`, `r` across: any chair they're into gives way. */
  meet(p: THREE.Vector3, r: number): void {
    if (p.y > 0.6 || p.y < -0.6) return;
    const reach = REACH + r;
    for (const c of this.list) {
      if (c.by) continue;
      let dx = c.x - p.x;
      let dz = c.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d >= reach) continue;
      if (d > 0.02) {
        dx /= d;
        dz /= d;
      } else {
        dx = Math.sin(c.yaw);
        dz = Math.cos(c.yaw);
      }
      // As fast as it takes to be clear of them, and no more than a shove's worth over
      const want = Math.min(5.5, (reach - d) * 14);
      const now = c.vx * dx + c.vz * dz;
      if (now >= want) continue;
      c.vx += (want - now) * dx;
      c.vz += (want - now) * dz;
      c.spin += (dx * c.vz - dz * c.vx) * 0.6 + (Math.random() - 0.5) * 0.5;
    }
  }

  update(dt: number, colliders: Collider[]): void {
    for (let i = 0; i < this.list.length; i++) {
      const c = this.list[i];
      const v = Math.hypot(c.vx, c.vz);
      if (v < 0.02 && Math.abs(c.spin) < 0.02) continue;
      const into = RollingChairs.into(c.x, c.z, colliders);
      const nx = c.x + c.vx * dt;
      const nz = c.z + c.vz * dt;
      // (one tucked under its desk to begin with can come out from there, never further in)
      if (RollingChairs.into(nx, c.z, colliders) <= into) c.x = nx;
      else {
        c.vx *= -0.25;
        c.spin *= 0.6;
      }
      if (RollingChairs.into(c.x, nz, colliders) <= Math.max(into, RollingChairs.into(c.x, c.z, colliders))) c.z = nz;
      else {
        c.vz *= -0.25;
        c.spin *= 0.6;
      }
      c.yaw += c.spin * dt;
      // Castors on carpet
      const drag = Math.max(0, v - (0.9 + v * 1.9) * dt) / (v || 1);
      c.vx *= drag;
      c.vz *= drag;
      c.spin *= Math.exp(-2.6 * dt);
      this.place(i);
    }
  }

  /** How far a chair stood there would be into the furniture. */
  private static into(x: number, z: number, colliders: Collider[]): number {
    let deep = 0;
    for (const { box, disabled } of colliders) {
      if (disabled || box.min.y > 0.9 || box.max.y < 0.05) continue;
      const a = Math.min(x + FOOT - box.min.x, box.max.x - x + FOOT);
      const b = Math.min(z + FOOT - box.min.z, box.max.z - z + FOOT);
      if (a > 0 && b > 0) deep += Math.min(a, b);
    }
    return deep;
  }
}
