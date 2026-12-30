import * as THREE from 'three';

/**
 * Tumble — small hard things that spill, roll and clatter: cans out of a
 * machine, a vent's cover coming down. Each is a handful of points on a
 * weight that can turn (a can's is its two ends, with its own thickness round
 * them; a plate's its corners), pushed out of the floor and the furniture and
 * each other wherever they touch, and dragging where they do. Nothing's laid
 * anywhere: they stop when they've run out of go.
 *
 * It's stepped finely however slowly frames come, and costs nothing once it's
 * all still.
 */
export interface Tumbler {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  v: THREE.Vector3;
  w: THREE.Vector3;
  /** Its corners (or a can's two ends), from its middle; and how thick it is round them. */
  pts: THREE.Vector3[];
  r: number;
  /** One over how hard it is to turn about each of its own axes. */
  ease: THREE.Vector3;
  /** A can: rolls against others like it. */
  can: boolean;
  /** Not in it (still on its shelf, or in somebody's hand). */
  off: boolean;
  still: boolean;
  calm: number;
  /** Through the furniture till it's this far along Z (out of the front of the machine). */
  outAt: number | null;
  /** Where it's making for along the floor, if it has somewhere to be. */
  to: THREE.Vector3 | null;
}

/** Somebody's feet, or whatever else they've to go round: a post that can be moving. */
export interface Post {
  x: number;
  z: number;
  r: number;
  top: number;
  vx: number;
  vz: number;
}

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const GRAV = 9.8;
const _q = new THREE.Quaternion();
const _iq = new THREE.Quaternion();
const _a = V();
const _b = V();
const _c = V();
const _d = V();
const _n = V();
const _t = V();
const _u = V();
const _vp = V();
const _pa = V();
const _pb = V();
const _axA = V();
const _axB = V();

export class Tumble {
  readonly list: Tumbler[] = [];
  readonly boxes: THREE.Box3[] = [];
  readonly posts: Post[] = [];
  /** One of them's come down on something hard, this fast (m/s). */
  onKnock: ((b: Tumbler, speed: number) => void) | null = null;

  can(p: THREE.Vector3, r = 0.033, h = 0.122): Tumbler {
    const l = h / 2 - r;
    const i = 1 / ((3 * r * r + h * h) / 12);
    return this.put({ pts: [V(0, l, 0), V(0, -l, 0)], r, ease: V(i, 1 / ((r * r) / 2), i), can: true }, p);
  }

  plate(p: THREE.Vector3, w: number, h: number, d: number): Tumbler {
    const x = w / 2;
    const y = h / 2;
    const z = d / 2;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 8; i++) pts.push(V(i & 1 ? x : -x, i & 2 ? y : -y, i & 4 ? z : -z));
    return this.put({ pts, r: 0.002, ease: V(3 / (y * y + z * z), 3 / (x * x + z * z), 3 / (x * x + y * y)), can: false }, p);
  }

  private put(o: Pick<Tumbler, 'pts' | 'r' | 'ease' | 'can'>, p: THREE.Vector3): Tumbler {
    const b: Tumbler = { ...o, p: p.clone(), q: new THREE.Quaternion(), v: V(), w: V(), off: true, still: false, calm: 0, outAt: null, to: null };
    this.list.push(b);
    return b;
  }

  /** Off it goes. */
  let(b: Tumbler, v: THREE.Vector3, w: THREE.Vector3): void {
    b.off = b.still = false;
    b.calm = 0;
    b.v.copy(v);
    b.w.copy(w);
  }

  get moving(): boolean {
    return this.list.some((b) => !b.off && !b.still);
  }

  update(dt: number): void {
    // Whatever's lying about gets kicked
    for (const b of this.list) {
      if (b.off || !b.still) continue;
      for (const o of this.posts) if (o.vx * o.vx + o.vz * o.vz > 0.04 && Math.hypot(b.p.x - o.x, b.p.z - o.z) < o.r + 0.07 && b.p.y < o.top) b.still = false;
    }
    if (!this.moving) return;
    const n = Math.max(1, Math.ceil(Math.min(dt, 0.1) * 150 - 0.01));
    const h = Math.min(dt, 0.1) / n;
    for (let i = 0; i < n; i++) this.step(h);
  }

  private step(h: number): void {
    const L = this.list;
    for (const b of L) {
      if (b.off || b.still) continue;
      b.v.y -= GRAV * h;
      b.v.multiplyScalar(Math.exp(-0.06 * h));
      b.p.addScaledVector(b.v, h);
      const s = b.w.length();
      if (s > 60) b.w.multiplyScalar(60 / s);
      if (s > 1e-4) b.q.premultiply(_q.setFromAxisAngle(_a.copy(b.w).divideScalar(s), Math.min(s, 60) * h)).normalize();
      if (b.outAt !== null && b.p.z > b.outAt) b.outAt = null;
      let down = 0;
      for (const o of b.pts) {
        _pa.copy(o).applyQuaternion(b.q);
        const x = b.p.x + _pa.x;
        const y = b.p.y + _pa.y;
        const z = b.p.z + _pa.z;
        if (y < b.r) {
          down++;
          this.push(b, _pa.setY(_pa.y - b.r), _n.set(0, 1, 0), b.r - y, 0.3);
        }
        if (b.outAt !== null) continue;
        for (const k of this.boxes) {
          const lo = k.min;
          const hi = k.max;
          if (x < lo.x - b.r || x > hi.x + b.r || y < lo.y - b.r || y > hi.y + b.r || z < lo.z - b.r || z > hi.z + b.r) continue;
          // Out by whichever face is nearest
          const e = [x - lo.x, hi.x - x, z - lo.z, hi.z - z, hi.y - y];
          let m = 0;
          for (let j = 1; j < 5; j++) if (e[j] < e[m]) m = j;
          _n.set(m === 0 ? -1 : m === 1 ? 1 : 0, m === 4 ? 1 : 0, m === 2 ? -1 : m === 3 ? 1 : 0);
          this.push(b, _pa.copy(o).applyQuaternion(b.q).addScaledVector(_n, -b.r), _n, e[m] + b.r, 0.25);
        }
      }
      for (const o of this.posts) {
        if (b.p.y > o.top) continue;
        const dx = b.p.x - o.x;
        const dz = b.p.z - o.z;
        const d = Math.hypot(dx, dz);
        if (d > o.r + b.r || d < 1e-4) continue;
        _n.set(dx / d, 0, dz / d);
        b.p.addScaledVector(_n, o.r + b.r - d);
        const on = (o.vx - b.v.x) * _n.x + (o.vz - b.v.z) * _n.z;
        if (on > 0) {
          b.v.addScaledVector(_n, on * 1.25);
          b.v.y += Math.min(0.5, on * 0.15);
        }
      }
      if (down) {
        const k = Math.exp(-h * (b.can ? 0.55 : 2.4));
        b.w.multiplyScalar(Math.exp(-h * (b.can ? 0.8 : 3.5)));
        b.v.x *= k;
        b.v.z *= k;
        if (b.to) this.steer(b, h);
        else {
          // (and a little that's the same however slow: it rolls to a stop, and doesn't creep)
          const g = Math.max(0, 1 - (0.14 * h) / Math.max(1e-4, Math.hypot(b.v.x, b.v.z)));
          b.v.x *= g;
          b.v.z *= g;
          b.w.multiplyScalar(g);
        }
      }
      b.calm = down && b.v.lengthSq() < 0.004 && b.w.lengthSq() < 0.5 ? b.calm + h : 0;
      if (b.calm > 0.4 && !b.to) {
        b.still = true;
        b.v.set(0, 0, 0);
        b.w.set(0, 0, 0);
      }
    }
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.off || !a.can || a.outAt !== null) continue;
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        if (b.off || !b.can || b.outAt !== null || (a.still && b.still)) continue;
        const dx = a.p.x - b.p.x;
        const dy = a.p.y - b.p.y;
        const dz = a.p.z - b.p.z;
        if (dx * dx + dy * dy + dz * dz < 0.0149) this.knock(a, b);
      }
    }
  }

  /** On its way somewhere: turned to roll that way, and hurried or held back so as to stop there. */
  private steer(b: Tumbler, h: number): void {
    const to = b.to!;
    const dx = to.x - b.p.x;
    const dz = to.z - b.p.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.16) {
      // Near enough: the last of it's its own
      b.to = null;
      b.v.x *= 0.45;
      b.v.z *= 0.45;
      b.w.multiplyScalar(0.45);
      return;
    }
    const v = Math.min(2, d * 2.6 + 0.09);
    const k = Math.min(1, h * 7);
    b.v.x += ((dx / d) * v - b.v.x) * k;
    b.v.z += ((dz / d) * v - b.v.z) * k;
    // (its length square to the way it's going)
    _a.set(0, 1, 0).applyQuaternion(b.q);
    const s = _a.x * dx + _a.z * dz;
    const c = _a.x * dz - _a.z * dx;
    b.q.premultiply(_q.setFromAxisAngle(_b.set(0, 1, 0), Math.atan2(s * Math.sign(c || 1), Math.abs(c)) * -k));
  }

  private turn(b: Tumbler, t: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(t).applyQuaternion(_iq.copy(b.q).invert()).multiply(b.ease).applyQuaternion(b.q);
  }

  /** Pushed at `r` (from its middle) along `n`, out of what it's `deep` in, and dragged. */
  private push(b: Tumbler, r: THREE.Vector3, n: THREE.Vector3, deep: number, bounce: number): void {
    _c.copy(r);
    b.p.addScaledVector(n, Math.max(0, deep - 0.0004) * 0.7);
    _vp.crossVectors(b.w, _c).add(b.v);
    const vn = _vp.dot(n);
    if (vn >= 0) return;
    if (vn < -0.7) this.onKnock?.(b, -vn);
    this.turn(b, _t.crossVectors(_c, n), _u);
    const j = (-vn * (1 + (vn < -0.45 ? bounce : 0))) / (1 + _d.crossVectors(_u, _c).dot(n));
    b.v.addScaledVector(n, j);
    b.w.addScaledVector(_u, j);
    _vp.crossVectors(b.w, _c).add(b.v);
    _vp.addScaledVector(n, -_vp.dot(n));
    const slip = _vp.length();
    if (slip < 1e-4) return;
    _vp.divideScalar(-slip);
    this.turn(b, _t.crossVectors(_c, _vp), _u);
    const g = Math.min(j * 0.34, slip / (1 + _d.crossVectors(_u, _c).dot(_vp)));
    b.v.addScaledVector(_vp, g);
    b.w.addScaledVector(_u, g);
  }

  /** Two cans: where they come nearest, and apart from there. */
  private knock(a: Tumbler, b: Tumbler): void {
    const l = a.pts[0].y;
    _axA.set(0, 1, 0).applyQuaternion(a.q);
    _axB.set(0, 1, 0).applyQuaternion(b.q);
    _a.subVectors(a.p, b.p);
    const ab = _axA.dot(_axB);
    const da = _axA.dot(_a);
    const db = _axB.dot(_a);
    const den = 1 - ab * ab;
    let s = den > 1e-4 ? (ab * db - da) / den : 0;
    s = Math.max(-l, Math.min(l, s));
    const t = Math.max(-l, Math.min(l, ab * s + db));
    s = Math.max(-l, Math.min(l, ab * t - da));
    _pa.copy(_axA).multiplyScalar(s);
    _pb.copy(_axB).multiplyScalar(t);
    _n.copy(_a).add(_pa).sub(_pb);
    const d = _n.length();
    const deep = a.r + b.r - d;
    if (deep <= 0 || d < 1e-5) return;
    _n.divideScalar(d);
    const ka = a.still ? 0 : 1;
    const kb = b.still ? 0 : 1;
    a.p.addScaledVector(_n, (deep * 0.5 * ka) / Math.max(1, ka + kb) * 1.2);
    b.p.addScaledVector(_n, (-deep * 0.5 * kb) / Math.max(1, ka + kb) * 1.2);
    _pa.addScaledVector(_n, -a.r);
    _pb.addScaledVector(_n, b.r);
    const va = _vp.crossVectors(a.w, _pa).add(a.v).dot(_n);
    const vb = _vp.crossVectors(b.w, _pb).add(b.v).dot(_n);
    const vn = va - vb;
    if (vn >= 0) return;
    const ua = this.turn(a, _t.crossVectors(_pa, _n), _u).clone();
    const ub = this.turn(b, _t.crossVectors(_pb, _n), _u);
    const j = (-vn * (vn < -0.4 ? 1.3 : 1)) / (2 + _d.crossVectors(ua, _pa).dot(_n) + _d.crossVectors(ub, _pb).dot(_n));
    a.v.addScaledVector(_n, j);
    a.w.addScaledVector(ua, j);
    b.v.addScaledVector(_n, -j);
    b.w.addScaledVector(ub, -j);
    if (vn < -0.12) {
      a.still = b.still = false;
      a.calm = b.calm = 0;
    }
    if (vn < -0.8) this.onKnock?.(a, -vn);
  }
}
