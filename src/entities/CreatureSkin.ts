import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { skinOf, type Field } from './sculpt';

/**
 * What the alien animals are grown out of: seamless hide over a distance
 * field (`hide`), jointed limbs swept along a line (`sweep`), thorns, hairs,
 * teeth and claws (`thorn`) — all of it position, normal, uv and a painted
 * colour, so everything on one joint is one mesh of one material, and
 * `once` keeps each piece: the first of a kind is built, the rest of the
 * pack share it.
 */
export type P3 = readonly [number, number, number];
type Tint = (x: number, y: number, z: number, n: THREE.Vector3, c: THREE.Color, crease: number) => void;

const kept = new Map<string, THREE.BufferGeometry>();
/** The piece called `key`, built the first time it's asked for. (Shared: never changed or disposed.) */
export function once(key: string, make: () => THREE.BufferGeometry[]): THREE.BufferGeometry {
  let g = kept.get(key);
  if (!g) {
    const parts = make();
    g = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)!;
    g.computeBoundingSphere();
    kept.set(key, g);
  }
  return g;
}

function geometry(pos: number[] | Float32Array, nor: number[] | Float32Array, uv: number[], col: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** How many times round the skin's texture goes in a metre. */
const TEX = 1.9;

/**
 * Hide over the field `f`, on a grid `cell` apart. `tint` paints it, given
 * how open each point is (`crease`: 0 deep in a fold, 1 out in the clear),
 * and the folds are darkened on top of that. The texture's laid on from
 * whichever side each part faces, so it's never stretched.
 */
export function hide(f: Field, box: [P3, P3], cell: number, tint: Tint, fold = 0.045): THREE.BufferGeometry {
  const s = skinOf(f, new THREE.Box3(new THREE.Vector3(...box[0]), new THREE.Vector3(...box[1])), cell);
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const at = new Map<number, number>();
  const n = new THREE.Vector3();
  const c = new THREE.Color();
  const put = (i: number, side: number): number => {
    const key = i * 3 + side;
    const have = at.get(key);
    if (have !== undefined) return have;
    const [x, y, z] = [s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]];
    n.set(s.nor[i * 3], s.nor[i * 3 + 1], s.nor[i * 3 + 2]);
    const crease = THREE.MathUtils.clamp(f(x + n.x * fold, y + n.y * fold, z + n.z * fold) / fold, 0, 1);
    tint(x, y, z, n, c, crease);
    c.multiplyScalar(0.38 + 0.62 * crease);
    const o = pos.length / 3;
    pos.push(x, y, z);
    nor.push(n.x, n.y, n.z);
    col.push(c.r, c.g, c.b);
    if (side === 0) uv.push(z * TEX, y * TEX);
    else if (side === 1) uv.push(z * TEX, x * TEX);
    else uv.push(x * TEX, y * TEX);
    at.set(key, o);
    return o;
  };
  for (let t = 0; t < s.idx.length; t += 3) {
    const [a, b, d] = [s.idx[t], s.idx[t + 1], s.idx[t + 2]];
    const ax = Math.abs(s.nor[a * 3] + s.nor[b * 3] + s.nor[d * 3]);
    const ay = Math.abs(s.nor[a * 3 + 1] + s.nor[b * 3 + 1] + s.nor[d * 3 + 1]);
    const az = Math.abs(s.nor[a * 3 + 2] + s.nor[b * 3 + 2] + s.nor[d * 3 + 2]);
    const side = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    idx.push(put(a, side), put(b, side), put(d, side));
  }
  return geometry(pos, nor, uv, col, idx);
}

/**
 * A limb swept along a line through `pts`, its thickness `r(u, a)`: `u` how
 * far along, `a` the angle round it (0 toward +X; a quarter turn on, up for
 * one running forward, forward for one hanging down). Both ends closed.
 */
export function sweep(pts: P3[], segs: number, sides: number, r: (u: number, a: number) => number, tint: (u: number, a: number, c: THREE.Color) => void): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const len = curve.getLength();
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const p = new THREE.Vector3();
  const t = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const c = new THREE.Color();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPoint(u, p);
    curve.getTangent(u, t);
    side.set(1, 0, 0).addScaledVector(t, -t.x).normalize();
    up.crossVectors(t, side);
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const rr = r(u, a);
      pos.push(p.x + (side.x * Math.cos(a) + up.x * Math.sin(a)) * rr, p.y + (side.y * Math.cos(a) + up.y * Math.sin(a)) * rr, p.z + (side.z * Math.cos(a) + up.z * Math.sin(a)) * rr);
      uv.push(u * len * TEX, (k / sides) * 0.5);
      tint(u, a, c);
      col.push(c.r, c.g, c.b);
      if (i < segs && k < sides) {
        const o = i * (sides + 1) + k;
        idx.push(o, o + 1, o + sides + 1, o + 1, o + sides + 2, o + sides + 1);
      }
    }
  }
  const ring = sides + 1;
  for (const [i, flip] of [[0, true], [segs, false]] as const) {
    const o = pos.length / 3;
    curve.getPoint(i / segs, p);
    pos.push(p.x, p.y, p.z);
    uv.push((i / segs) * len * TEX, 0.25);
    tint(i / segs, 0, c);
    col.push(c.r, c.g, c.b);
    for (let k = 0; k < sides; k++) flip ? idx.push(o, i * ring + k + 1, i * ring + k) : idx.push(o, i * ring + k, i * ring + k + 1);
  }
  const g = geometry(pos, new Float32Array(pos.length), uv, col, idx);
  g.computeVertexNormals();
  const N = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i <= segs; i++) {
    const [a, b] = [i * ring, i * ring + sides];
    t.set(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize();
    N.setXYZ(a, t.x, t.y, t.z);
    N.setXYZ(b, t.x, t.y, t.z);
  }
  return g;
}

export interface Spike {
  at: P3;
  dir: P3;
  len: number;
  r: number;
  root: number;
  tip: number;
  /** Its point swept this far (of its length) toward `to`. */
  hook?: number;
  to?: P3;
}

/** Thorns, hairs, teeth, claws: tapered points standing out of the hide, all in one piece. `sides` 3 for hairs, more for teeth. */
export function spikes(list: Spike[], sides = 4, rings = 1): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const d = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const to = new THREE.Vector3();
  const c = new THREE.Color();
  const tip = new THREE.Color();
  for (const s of list) {
    d.set(...s.dir).normalize();
    a.set(Math.abs(d.y) < 0.9 ? 0 : 1, Math.abs(d.y) < 0.9 ? 1 : 0, 0).cross(d).normalize();
    b.crossVectors(d, a);
    if (s.to) to.set(...s.to).normalize();
    else to.set(0, 0, 0);
    tip.setHex(s.tip);
    const o = pos.length / 3;
    for (let i = 0; i <= rings; i++) {
      const u = i / (rings + 1);
      const h = (s.hook ?? 0) * s.len * u * u;
      for (let k = 0; k < sides; k++) {
        const w = (k / sides) * Math.PI * 2;
        const nx = a.x * Math.cos(w) + b.x * Math.sin(w);
        const ny = a.y * Math.cos(w) + b.y * Math.sin(w);
        const nz = a.z * Math.cos(w) + b.z * Math.sin(w);
        const r = s.r * Math.pow(1 - u, 0.75);
        pos.push(s.at[0] + d.x * s.len * u + to.x * h + nx * r, s.at[1] + d.y * s.len * u + to.y * h + ny * r, s.at[2] + d.z * s.len * u + to.z * h + nz * r);
        nor.push(nx, ny, nz);
        uv.push(k / sides, u * 0.2);
        c.setHex(s.root).lerp(tip, Math.min(1, u * 1.5));
        col.push(c.r, c.g, c.b);
        if (i < rings) {
          const [p, q] = [o + i * sides + k, o + i * sides + ((k + 1) % sides)];
          idx.push(p, q, p + sides, q, q + sides, p + sides);
        }
      }
    }
    const e = pos.length / 3;
    const h = (s.hook ?? 0) * s.len;
    pos.push(s.at[0] + d.x * s.len + to.x * h, s.at[1] + d.y * s.len + to.y * h, s.at[2] + d.z * s.len + to.z * h);
    nor.push(d.x, d.y, d.z);
    uv.push(0.5, 0.2);
    col.push(tip.r, tip.g, tip.b);
    for (let k = 0; k < sides; k++) idx.push(e - sides + k, e - sides + ((k + 1) % sides), e);
  }
  return geometry(pos, nor, uv, col, idx);
}

/** A ball, painted (an eye, a joint). */
export function ball(at: P3, r: number, s: P3, hex: number, w = 10, h = 8): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, w, h);
  g.scale(...s);
  g.translate(...at);
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
