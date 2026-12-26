import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mergeVertices } from '../core/mergeVertices';

/**
 * LabKit — what the laboratory's models are put together from.
 *
 * A prop is made of parts, each in one of a handful of finishes (matte,
 * satin, metal, glass, fluid, glow, or a printed label off one shared sheet),
 * and its colour is on its vertices, so a room of a thousand coloured parts
 * is still only a handful of draw calls once it's folded (mergeStatic).
 *
 * The lab has four real lights. What the tanks, the strips under the shelves
 * and the screens throw on what's round them is worked out once, at each
 * vertex (bakeGlow), and added in the shader: it costs nothing to draw.
 */

export type Finish = 'matte' | 'satin' | 'metal' | 'glass' | 'fluid' | 'glow' | 'label' | 'lit';

/** A lamp that's only baked: where it is, what it throws, how far. */
export interface GlowLamp {
  p: THREE.Vector3;
  c: THREE.Color;
  r: number;
}

// ------------------------------------------------------------ reflections

let env: THREE.CanvasTexture | null = null;
/** What the lab's steel and glass have in them: a dark room, strips along its ceiling, tanks either side. */
function roomReflection(): THREE.CanvasTexture {
  if (env) return env;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#2b3436');
  sky.addColorStop(0.32, '#3a4648');
  sky.addColorStop(0.5, '#5c6b6a');
  sky.addColorStop(0.56, '#39423f');
  sky.addColorStop(1, '#141817');
  g.fillStyle = sky;
  g.fillRect(0, 0, 512, 256);
  const pool = (x: number, y: number, rx: number, ry: number, col: string): void => {
    g.save();
    g.translate(x, y);
    g.scale(rx, ry);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    r.addColorStop(0, col);
    r.addColorStop(0.45, col);
    r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };
  for (const [x, y, w] of [[40, 52, 70], [160, 34, 90], [285, 50, 70], [400, 30, 95], [480, 66, 50], [230, 78, 40], [95, 84, 36], [350, 82, 40]]) pool(x, y, w * 0.6, 9, '#f2fbff');
  for (const x of [70, 330]) pool(x, 128, 14, 34, '#6cf08c');
  for (const x of [205, 440]) pool(x, 128, 16, 38, '#5cb0ff');
  pool(130, 120, 20, 8, '#ffd9a0');
  env = new THREE.CanvasTexture(c);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.SRGBColorSpace;
  return env;
}

// --------------------------------------------------------------- finishes

/** The lab's clock, for the lights that blink. */
export const labTime = { value: 0 };

/** Adds what bakeGlow worked out, over the surface's own colour. */
export function takesGlow<T extends THREE.MeshStandardMaterial | THREE.MeshLambertMaterial>(m: T): T {
  m.userData.takesGlow = true;
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute vec3 bake;\nvarying vec3 vBake;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBake = bake;');
    s.fragmentShader = 'varying vec3 vBake;\n' + s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * vBake;');
  };
  return m;
}

/**
 * What a place's models are finished in: its eight materials, and the sheet
 * its labels are printed on. The laboratory's is `labSet()`; another level
 * makes its own (`kitSet`), with its own room in the steel.
 */
export interface KitSet<P extends string = string> {
  mats: Record<Finish, THREE.Material>;
  print(g: THREE.BufferGeometry, name: P): THREE.BufferGeometry;
}

/**
 * The eight finishes, `e` reflected in the shiny ones and `sheet` what the
 * labels are cut from. `plain`: the matte ones shaded the cheap way, for a
 * place with a great many lamps and walls the whole width of the picture.
 */
export function kitFinishes(e: THREE.Texture, sheet: THREE.Texture, plain = false): Record<Finish, THREE.Material> {
  const fluid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, transparent: true, opacity: 0.88, envMap: e, envMapIntensity: 0.6 });
  fluid.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.55;');
  };
  const glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  glow.onBeforeCompile = (s) => {
    s.uniforms.uLab = labTime;
    s.vertexShader = 'attribute float blink;\nuniform float uLab;\nvarying float vOn;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vOn = blink == 0.0 ? 1.0 : 0.12 + 0.88 * step(0.45, fract(uLab * (0.35 + 1.4 * fract(blink * 7.31)) + blink * 3.7));');
    s.fragmentShader = 'varying float vOn;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vOn;');
  };
  const print = { map: sheet, transparent: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 };
  const label = takesGlow(plain ? new THREE.MeshLambertMaterial(print) : new THREE.MeshStandardMaterial({ ...print, roughness: 0.75 }));
  const fin: Record<Finish, THREE.Material> = {
    matte: takesGlow(plain ? new THREE.MeshLambertMaterial({ vertexColors: true }) : new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 })),
    satin: takesGlow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, envMap: e, envMapIntensity: 0.55 })),
    metal: takesGlow(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.8, envMap: e, envMapIntensity: 1.1 })),
    glass: new THREE.MeshStandardMaterial({ color: 0xd6f2f2, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, envMap: e, envMapIntensity: 1.6 }),
    fluid,
    glow,
    label,
    lit: new THREE.MeshBasicMaterial({ map: sheet, transparent: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 })
  };
  for (const f of Object.keys(fin) as Finish[]) fin[f].userData.kit = f;
  return fin;
}

let labs: KitSet<Print> | null = null;
export function labSet(): KitSet<Print> {
  return (labs ??= { mats: kitFinishes(roomReflection(), labSheet().tex), print: (g, name) => cutPrint(g, labSheet().where.get(name)!) });
}
export function finishes(): Record<Finish, THREE.Material> {
  return labSet().mats;
}

/** The reflections alone, for a material of the lab's own. */
export function reflects(m: THREE.MeshStandardMaterial, k: number): THREE.MeshStandardMaterial {
  m.envMap = roomReflection();
  m.envMapIntensity = k;
  return m;
}

// --------------------------------------------------------------- geometry

/** A box with its edges taken off, 44 triangles: what catches the light on anything made of sheet or board. */
export function chamferBox(w: number, h: number, d: number, c: number): THREE.BufferGeometry {
  c = Math.min(c, w * 0.49, h * 0.49, d * 0.49);
  const X = w / 2;
  const Y = h / 2;
  const Z = d / 2;
  const at = (sx: number, sy: number, sz: number, a: number): [number, number, number] =>
    a === 0 ? [sx * X, sy * (Y - c), sz * (Z - c)] : a === 1 ? [sx * (X - c), sy * Y, sz * (Z - c)] : [sx * (X - c), sy * (Y - c), sz * Z];
  const pos: number[] = [];
  const nor: number[] = [];
  const tri = (p: number[], q: number[], r: number[]): void => {
    const ax = q[0] - p[0], ay = q[1] - p[1], az = q[2] - p[2];
    const bx = r[0] - p[0], by = r[1] - p[1], bz = r[2] - p[2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    if (nx * (p[0] + q[0] + r[0]) + ny * (p[1] + q[1] + r[1]) + nz * (p[2] + q[2] + r[2]) < 0) {
      pos.push(...p, ...r, ...q);
      nor.push(-nx, -ny, -nz, -nx, -ny, -nz, -nx, -ny, -nz);
    } else {
      pos.push(...p, ...q, ...r);
      nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    }
  };
  const quad = (a: number[], b: number[], e: number[], f: number[]): void => {
    tri(a, b, e);
    tri(a, e, f);
  };
  for (const s of [-1, 1]) {
    quad(at(s, -1, -1, 0), at(s, 1, -1, 0), at(s, 1, 1, 0), at(s, -1, 1, 0));
    quad(at(-1, s, -1, 1), at(1, s, -1, 1), at(1, s, 1, 1), at(-1, s, 1, 1));
    quad(at(-1, -1, s, 2), at(1, -1, s, 2), at(1, 1, s, 2), at(-1, 1, s, 2));
    for (const t of [-1, 1]) {
      quad(at(s, t, -1, 0), at(s, t, 1, 0), at(s, t, 1, 1), at(s, t, -1, 1));
      quad(at(s, -1, t, 0), at(s, 1, t, 0), at(s, 1, t, 2), at(s, -1, t, 2));
      quad(at(-1, s, t, 1), at(1, s, t, 1), at(1, s, t, 2), at(-1, s, t, 2));
      for (const u of [-1, 1]) tri(at(s, t, u, 0), at(s, t, u, 1), at(s, t, u, 2));
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

const UP = new THREE.Vector3(0, 1, 0);
export type P3 = [number, number, number];

/** Parts, placed in a prop's own space (and in spaces within it: see `in`), folded into one mesh per finish. */
export class LabKit<P extends string = Print> {
  constructor(private set: KitSet<P> = labSet() as unknown as KitSet<P>) {}
  private parts: Partial<Record<Finish, THREE.BufferGeometry[]>> = {};
  private at = new THREE.Matrix4();
  private o = new THREE.Object3D();
  private col = new THREE.Color();

  /** Everything `fn` adds goes in at this place, turned like this (and scaled). */
  in(x: number, y: number, z: number, rx: number, ry: number, rz: number, fn: () => void, s = 1): this {
    const was = this.at.clone();
    this.o.position.set(x, y, z);
    this.o.rotation.set(rx, ry, rz);
    this.o.scale.setScalar(s);
    this.o.updateMatrix();
    this.at.multiply(this.o.matrix);
    fn();
    this.at.copy(was);
    return this;
  }

  add(f: Finish, colour: number, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, blink = 0): this {
    this.o.position.set(x, y, z);
    this.o.rotation.set(rx, ry, rz);
    this.o.scale.set(sx, sy, sz);
    this.o.updateMatrix();
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    g.applyMatrix4(this.o.matrix).applyMatrix4(this.at);
    const printed = f === 'label' || f === 'lit';
    for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal' && !(printed && a === 'uv') && !(a === 'color' && !printed && f !== 'glass')) g.deleteAttribute(a);
    const n = g.attributes.position.count;
    if (!printed && f !== 'glass') {
      this.col.setHex(colour);
      const had = g.attributes.color as THREE.BufferAttribute | undefined;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        c[i * 3] = this.col.r * (had ? had.getX(i) : 1);
        c[i * 3 + 1] = this.col.g * (had ? had.getY(i) : 1);
        c[i * 3 + 2] = this.col.b * (had ? had.getZ(i) : 1);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    if (f === 'glow') g.setAttribute('blink', new THREE.BufferAttribute(new Float32Array(n).fill(blink), 1));
    (this.parts[f] ??= []).push(g);
    return this;
  }

  /** A box with its edges taken off by `c` (0: a plain box; so is one too small for it to show). */
  box(f: Finish, colour: number, w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, c = Math.min(0.006, Math.min(w, h, d) * 0.2)): this {
    return this.add(f, colour, c > (Math.max(w, h, d) < 0.14 ? 0.0032 : 0.0012) ? chamferBox(w, h, d, c) : new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
  }

  /** A long flat thing cut up every `cell` metres, so what's thrown on it by a lamp shows. */
  slab(f: Finish, colour: number, w: number, h: number, d: number, x = 0, y = 0, z = 0, cell = 0.2, rx = 0, ry = 0, rz = 0): this {
    const s = (v: number): number => Math.max(1, Math.min(40, Math.round(v / cell)));
    return this.add(f, colour, new THREE.BoxGeometry(w, h, d, s(w), s(h), s(d)), x, y, z, rx, ry, rz);
  }

  cyl(f: Finish, colour: number, rt: number, rb: number, h: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 12, open = false): this {
    return this.add(f, colour, new THREE.CylinderGeometry(rt, rb, h, seg, 1, open), x, y, z, rx, ry, rz);
  }

  ball(f: Finish, colour: number, r: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 12): this {
    return this.add(f, colour, new THREE.SphereGeometry(r, seg, Math.max(5, Math.round(seg * 0.65))), x, y, z, 0, 0, 0, sx, sy, sz);
  }

  ring(f: Finish, colour: number, R: number, r: number, x = 0, y = 0, z = 0, rx = Math.PI / 2, ry = 0, rz = 0, seg = 20, tube = 6, arc = Math.PI * 2): this {
    return this.add(f, colour, new THREE.TorusGeometry(R, r, tube, seg, arc), x, y, z, rx, ry, rz);
  }

  /** Turned about Y: [radius, height] from the bottom up (outside), and back down for an inside. */
  turn(f: Finish, colour: number, pts: [number, number][], x = 0, y = 0, z = 0, seg = 16, rx = 0, ry = 0, rz = 0): this {
    // (three's lathe smooths across every corner: a crease is two points a hair apart)
    const v: THREE.Vector2[] = [];
    pts = pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-5);
    const small = pts.every((p) => p[0] < 0.08);
    pts.forEach(([r, h], i) => {
      const a = pts[i - 1];
      const b = pts[i + 1];
      if (a && b) {
        const u = Math.atan2(h - a[1], r - a[0]);
        const w = Math.atan2(b[1] - h, b[0] - r);
        const turn = Math.abs(Math.atan2(Math.sin(w - u), Math.cos(w - u)));
        // (a corner in small glass is nothing but a glint: no crease)
        if (turn > 0.7 && !(small && (f === 'glass' || f === 'fluid'))) {
          const la = Math.hypot(r - a[0], h - a[1]);
          const lb = Math.hypot(b[0] - r, b[1] - h);
          const e = Math.min(0.0025, la * 0.2, lb * 0.2);
          v.push(new THREE.Vector2(r + ((a[0] - r) / la) * e, h + ((a[1] - h) / la) * e), new THREE.Vector2(r + ((b[0] - r) / lb) * e, h + ((b[1] - h) / lb) * e));
          return;
        }
      }
      v.push(new THREE.Vector2(r, h));
    });
    // (where it closes on its axis every other triangle has no size: left out)
    const g = new THREE.LatheGeometry(v, seg);
    const at = g.attributes.position as THREE.BufferAttribute;
    const was = g.index!.array;
    const keep: number[] = [];
    const same = (i: number, j: number): boolean => Math.abs(at.getX(i) - at.getX(j)) + Math.abs(at.getY(i) - at.getY(j)) + Math.abs(at.getZ(i) - at.getZ(j)) < 1e-6;
    for (let i = 0; i < was.length; i += 3) if (!same(was[i], was[i + 1]) && !same(was[i + 1], was[i + 2]) && !same(was[i], was[i + 2])) keep.push(was[i], was[i + 1], was[i + 2]);
    g.setIndex(keep);
    return this.add(f, colour, g, x, y, z, rx, ry, rz);
  }

  /** A hose or a bent rod through the points. */
  hose(f: Finish, colour: number, pts: P3[], r: number, seg = 16, round = 6): this {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
    return this.add(f, colour, new THREE.TubeGeometry(c, seg, r, round, false));
  }

  /** A straight rod from one point to another. */
  rod(f: Finish, colour: number, a: P3, b: P3, r: number, seg = 8, r1 = r): this {
    const p = new THREE.Vector3(...a);
    const q = new THREE.Vector3(...b);
    const d = q.clone().sub(p);
    const L = d.length();
    const g = new THREE.CylinderGeometry(r1, r, L, seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.divideScalar(L)));
    const m = p.add(q).multiplyScalar(0.5);
    return this.add(f, colour, g, m.x, m.y, m.z);
  }

  /** A dome-headed screw or bolt looking along +Z (turn it to look elsewhere). */
  bolt(x: number, y: number, z: number, r = 0.008, rx = 0, ry = 0, hex = false, colour = 0xa8b0b6): this {
    return this.add('metal', colour, new THREE.CylinderGeometry(r * 0.8, r, r * 0.8, hex ? 6 : 7).rotateX(Math.PI / 2), x, y, z, rx, ry, 0);
  }

  /** A row of small lights: `n` along x from x0, `gap` apart, each lit or blinking. */
  leds(cols: number[], x: number, y: number, z: number, gap: number, w = 0.012, h = 0.008, blink = 0.5): this {
    cols.forEach((c, i) => this.add('glow', c, new THREE.PlaneGeometry(w, h), x + i * gap, y, z, 0, 0, 0, 1, 1, 1, blink && (i * 7919 + Math.round((x + y * 3 + z * 5) * 977)) % 3 ? 0.05 + (((i + 1) * 0.377 + Math.abs(x) * 1.7 + y * 2.3) % 0.9) : 0));
    return this;
  }

  /** The material one of its finishes is drawn with. */
  finish(f: Finish): THREE.Material {
    return this.set.mats[f];
  }

  /** A shape laid out 0..1 with `name` off the sheet on it, for `add('label' | 'lit', …)`. */
  cut(g: THREE.BufferGeometry, name: P): THREE.BufferGeometry {
    return this.set.print(g, name);
  }

  /** Something printed (or, `lit`, on a screen), off the sheet: facing +Z. */
  print(name: P, w: number, h: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, lit = false): this {
    return this.add(lit ? 'lit' : 'label', 0xffffff, this.set.print(new THREE.PlaneGeometry(w, h), name), x, y, z, rx, ry, rz);
  }

  /** Printed round a cylinder's side, facing +Z, `arc` of it. */
  wrap(name: P, r: number, h: number, arc: number, x = 0, y = 0, z = 0, ry = 0, lit = false): this {
    return this.add(lit ? 'lit' : 'label', 0xffffff, this.set.print(new THREE.CylinderGeometry(r, r, h, Math.max(3, Math.round(arc * 5)), 1, true, -arc / 2, arc), name), x, y, z, 0, ry, 0);
  }

  /**
   * One mesh per finish, into `into`. With `split`, one per finish per
   * `split` metres of it: folded together again later (mergeStatic) they
   * draw as one, but a bullet's only tried on the ones in its way.
   */
  build(into = new THREE.Group(), split = 0): THREE.Group {
    const M = this.set.mats;
    const at = new THREE.Vector3();
    for (const f of Object.keys(this.parts) as Finish[]) {
      const by = new Map<string, THREE.BufferGeometry[]>();
      for (const g of this.parts[f]!) {
        let key = '';
        if (split) {
          g.computeBoundingBox();
          g.boundingBox!.getCenter(at);
          key = `${Math.floor(at.x / split)},${Math.floor(at.y / split)},${Math.floor(at.z / split)}`;
        }
        const l = by.get(key);
        if (l) l.push(g);
        else by.set(key, [g]);
      }
      for (const list of by.values()) {
        const m = new THREE.Mesh(mergeGeometries(list, false)!, M[f]);
        m.renderOrder = ORDER[f];
        into.add(m);
      }
    }
    this.parts = {};
    return into;
  }
}

/** Labels over what they're on, what's in the glass before the glass. */
export const ORDER: Record<Finish, number> = { matte: 0, satin: 0, metal: 0, glow: 0, label: 1, lit: 1, fluid: 2, glass: 3 };

/** After mergeStatic has made new meshes of them: their order again. */
export function reorder(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    const k = m && !Array.isArray(m) && ORDER[m.userData.kit as Finish];
    if (k) o.renderOrder = k;
  });
}

/**
 * Corners that are the same in every way made one, in the lab's meshes under
 * `root`: the picture's the same for a good deal less than half the work.
 * (mergeStatic leaves every triangle with three of its own, and its bullets
 * keep to the list it made: so after it, and before bakeGlow.)
 */
export function weld(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || m.geometry.index || !(m.material.userData.kit || m.material.userData.takesGlow)) return;
    const was = m.geometry;
    const atts = Object.entries(was.attributes) as [string, THREE.BufferAttribute][];
    const n = was.attributes.position.count;
    // Every corner as a row of whole numbers
    const wide = atts.reduce((s, [, a]) => s + a.itemSize, 0);
    const row = new Int32Array(n * wide);
    let c = 0;
    for (const [name, a] of atts) {
      const src = a.array;
      const by = name === 'position' ? 2e4 : name === 'normal' ? 500 : 4000;
      for (let j = 0; j < a.itemSize; j++, c++) for (let i = 0, p = j, q = c; i < n; i++, p += a.itemSize, q += wide) row[q] = Math.round(src[p] * by);
    }
    let size = 16;
    while (size < n * 2) size *= 2;
    const table = new Int32Array(size).fill(-1);
    const first = new Uint32Array(n);
    const index = new Uint32Array(n);
    let count = 0;
    for (let i = 0; i < n; i++) {
      const at = i * wide;
      let h = 7;
      for (let j = 0; j < wide; j++) h = Math.imul(h ^ row[at + j], 0x5bd1e995) ^ (h >>> 13);
      let slot = (h ^ (h >>> 15)) & (size - 1);
      for (;;) {
        const k = table[slot];
        if (k < 0) {
          table[slot] = count;
          first[count] = i;
          index[i] = count++;
          break;
        }
        const other = first[k] * wide;
        let j = 0;
        while (j < wide && row[other + j] === row[at + j]) j++;
        if (j === wide) {
          index[i] = k;
          break;
        }
        slot = (slot + 1) & (size - 1);
      }
    }
    const g = new THREE.BufferGeometry();
    for (const [name, a] of atts) {
      const out = new Float32Array(count * a.itemSize);
      for (let i = 0; i < count; i++) for (let j = 0; j < a.itemSize; j++) out[i * a.itemSize + j] = a.array[first[i] * a.itemSize + j];
      g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
    }
    g.setIndex(new THREE.BufferAttribute(count > 65535 ? index : new Uint16Array(index), 1));
    was.computeBoundingSphere();
    g.boundingSphere = was.boundingSphere!.clone();
    was.dispose();
    m.geometry = g;
  });
}

// ---------------------------------------------------------- thrown light

/**
 * What the lamps throw on every vertex of `root`'s meshes whose material
 * takes it (see takesGlow). The meshes must stand still, and their geometry
 * be theirs alone.
 */
export function bakeGlow(root: THREE.Object3D, lamps: GlowLamp[]): void {
  root.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const box = new THREE.Box3();
  const still = new THREE.Matrix4();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || Array.isArray(m.material) || !m.material.userData.takesGlow || m.geometry.attributes.bake) return;
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    const nor = m.geometry.attributes.normal as THREE.BufferAttribute;
    const flat = m.matrixWorld.equals(still);
    nm.getNormalMatrix(m.matrixWorld);
    m.geometry.computeBoundingBox();
    box.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
    const near = lamps.filter((l) => box.distanceToPoint(l.p) < l.r).map((l) => [l.p.x, l.p.y, l.p.z, l.r * l.r, l.c.r, l.c.g, l.c.b]);
    const out = new Float32Array(pos.count * 3);
    if (near.length)
      for (let i = 0; i < pos.count; i++) {
        p.fromBufferAttribute(pos, i);
        n.fromBufferAttribute(nor, i);
        if (!flat) {
          p.applyMatrix4(m.matrixWorld);
          n.applyMatrix3(nm).normalize();
        }
        let r = 0;
        let g = 0;
        let b = 0;
        for (const l of near) {
          const dx = l[0] - p.x;
          const dy = l[1] - p.y;
          const dz = l[2] - p.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > l[3]) continue;
          const facing = (dx * n.x + dy * n.y + dz * n.z) / Math.sqrt(d2 + 1e-5);
          if (facing < -0.15) continue;
          const f = 1 - d2 / l[3];
          const k = (f * f * (facing * 0.87 + 0.13)) / (0.12 + d2);
          r += l[4] * k;
          g += l[5] * k;
          b += l[6] * k;
        }
        out[i * 3] = Math.min(1.6, r);
        out[i * 3 + 1] = Math.min(1.6, g);
        out[i * 3 + 2] = Math.min(1.6, b);
      }
    m.geometry.setAttribute('bake', new THREE.BufferAttribute(out, 3));
  });
}

// ------------------------------------------------------------------ flesh

/** One lump of a body: a limb from a to b, its thickness from ra to rb, melted into the rest over k. */
export interface Lump {
  a: P3;
  b?: P3;
  ra: number;
  rb?: number;
  k?: number;
  /** Cut out of it instead. */
  cut?: boolean;
  /** Squashed: its thickness along each axis against ra (round lumps only). */
  s?: P3;
}

/**
 * A body grown out of lumps that run into each other: the surface of their
 * smooth union, on a grid `cell` apart (surface nets), its creases darkened.
 * `skin` moves the surface out (+) or in at a point: folds, ribs, veins.
 */
export function flesh(lumps: Lump[], cell: number, skin?: (x: number, y: number, z: number) => number, tint?: (x: number, y: number, z: number, c: THREE.Color) => void): THREE.BufferGeometry {
  const L = lumps.map((l) => {
    const b = l.b ?? l.a;
    const dx = b[0] - l.a[0];
    const dy = b[1] - l.a[1];
    const dz = b[2] - l.a[2];
    return { x: l.a[0], y: l.a[1], z: l.a[2], dx, dy, dz, q: 1 / Math.max(1e-9, dx * dx + dy * dy + dz * dz), ra: l.ra, rb: l.rb ?? l.ra, k: l.k ?? 0.03, cut: !!l.cut, s: l.s };
  });
  // How far it is to one of them; and to the lot of them (or to `near`, those that count hereabouts)
  const to = (l: (typeof L)[number], x: number, y: number, z: number): number => {
    const px = x - l.x;
    const py = y - l.y;
    const pz = z - l.z;
    if (l.s) return (Math.hypot(px / l.s[0], py / l.s[1], pz / l.s[2]) - l.ra) * Math.min(l.s[0], l.s[1], l.s[2]);
    const t = Math.max(0, Math.min(1, (px * l.dx + py * l.dy + pz * l.dz) * l.q));
    const ax = px - l.dx * t;
    const ay = py - l.dy * t;
    const az = pz - l.dz * t;
    return Math.sqrt(ax * ax + ay * ay + az * az) - (l.ra + (l.rb - l.ra) * t);
  };
  const d = (x: number, y: number, z: number, near = L): number => {
    let v = 1e3;
    for (const l of near) {
      const e = to(l, x, y, z);
      if (l.cut) {
        const h = Math.max(0, l.k - Math.abs(v + e)) / l.k;
        v = Math.max(v, -e) + h * h * l.k * 0.25;
      } else if (e - v < l.k) {
        const h = Math.max(0, l.k - Math.abs(v - e)) / l.k;
        v = Math.min(v, e) - h * h * l.k * 0.25;
      }
    }
    return v;
  };
  const f = skin ? (x: number, y: number, z: number, near = L): number => d(x, y, z, near) - skin(x, y, z) : d;
  const blend = Math.max(...L.map((l) => l.k));
  const lo = [1e3, 1e3, 1e3];
  const hi = [-1e3, -1e3, -1e3];
  for (const l of lumps) {
    if (l.cut) continue;
    for (const [c, r] of [[l.a, l.ra], [l.b ?? l.a, l.rb ?? l.ra]] as const)
      for (let i = 0; i < 3; i++) {
        const e = r * (l.s?.[i] ?? 1) + 0.03 + cell * 2;
        lo[i] = Math.min(lo[i], c[i] - e);
        hi[i] = Math.max(hi[i], c[i] + e);
      }
  }
  const N = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / cell) + 1);
  const [nx, ny, nz] = N;
  const val = new Float32Array(nx * ny * nz).fill(1);
  // Only the blocks the surface can be in are looked at point by point
  const B = 5;
  const reach = B * cell * 0.9 + 0.02;
  const bw = Math.ceil(nx / B);
  const bh = Math.ceil(ny / B);
  const about: (typeof L)[] = [];
  for (let bz = 0; bz < nz; bz += B)
    for (let by = 0; by < ny; by += B)
      for (let bx = 0; bx < nx; bx += B) {
        const mx = lo[0] + (bx + B / 2) * cell;
        const my = lo[1] + (by + B / 2) * cell;
        const mz = lo[2] + (bz + B / 2) * cell;
        const mid = f(mx, my, mz);
        const all = Math.abs(mid) > reach * 1.6;
        const near = all ? L : L.filter((l) => to(l, mx, my, mz) < Math.abs(mid) + blend + reach * 2 + 0.05);
        about[bx / B + bw * (by / B + (bh * bz) / B)] = near;
        for (let z = bz; z < Math.min(nz, bz + B); z++)
          for (let y = by; y < Math.min(ny, by + B); y++)
            for (let x = bx; x < Math.min(nx, bx + B); x++) val[x + nx * (y + ny * z)] = all ? mid : f(lo[0] + x * cell, lo[1] + y * cell, lo[2] + z * cell, near);
      }
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  for (let z = 0; z < nz - 1; z++)
    for (let y = 0; y < ny - 1; y++)
      for (let x = 0; x < nx - 1; x++) {
        const o = x + nx * (y + ny * z);
        let inside = 0;
        for (const c of corner) if (val[o + c] < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [a, b] of edges) {
          const va = val[o + corner[a]];
          const vb = val[o + corner[b]];
          if (va < 0 === vb < 0) continue;
          const t = va / (va - vb);
          sx += (a & 1) + ((b & 1) - (a & 1)) * t;
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
          sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
          n++;
        }
        id[o] = pos.length / 3;
        pos.push(lo[0] + (x + sx / n) * cell, lo[1] + (y + sy / n) * cell, lo[2] + (z + sz / n) * cell);
      }
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, e: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (flip) idx.push(a, c, b, a, e, c);
    else idx.push(a, b, c, a, c, e);
  };
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const o = x + nx * (y + ny * z);
        const v = val[o] < 0;
        if (v !== val[o + 1] < 0) quad(id[o], id[o - nx], id[o - nx - nx * ny], id[o - nx * ny], v);
        if (v !== val[o + nx] < 0) quad(id[o], id[o - nx * ny], id[o - nx * ny - 1], id[o - 1], v);
        if (v !== val[o + nx * ny] < 0) quad(id[o], id[o - 1], id[o - 1 - nx], id[o - nx], v);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Creases: how soon, going out from the skin, there's more of him in the way
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.length);
  const c = new THREE.Color();
  for (let i = 0; i < pos.length / 3; i++) {
    const x = pos[i * 3];
    const y = pos[i * 3 + 1];
    const z = pos[i * 3 + 2];
    const near = about[Math.floor((x - lo[0]) / cell / B) + bw * (Math.floor((y - lo[1]) / cell / B) + bh * Math.floor((z - lo[2]) / cell / B))];
    let ao = 0;
    for (const e of [0.012, 0.035]) ao += Math.min(1, Math.max(0, f(x + nor.getX(i) * e, y + nor.getY(i) * e, z + nor.getZ(i) * e, near) / e));
    c.setScalar(0.28 + 0.72 * Math.pow(ao / 2, 1.3));
    tint?.(x, y, z, c);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Any geometry, smoothed over its seams, as it would be if it had been poured. */
export function smoothed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = new THREE.BufferGeometry();
  p.setAttribute('position', g.attributes.position);
  if (g.index) p.setIndex(g.index);
  const m = mergeVertices(p, 1e-4);
  m.computeVertexNormals();
  return m;
}

// -------------------------------------------------------------- the sheet

export type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export const text = (g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, col: string, font = 'bold', align: CanvasTextAlign = 'center', face = 'Arial'): void => {
  g.font = `${font} ${size}px ${face}`;
  g.textAlign = align;
  g.fillStyle = col;
  g.fillText(s, x, y);
};
/** Small print: lines of it that aren't quite words. */
export const lines = (g: CanvasRenderingContext2D, x: number, y: number, w: number, n: number, gap: number, col = 'rgba(40,46,54,0.75)', t = 1.6): void => {
  g.fillStyle = col;
  for (let i = 0; i < n; i++) {
    let at = x;
    const end = x + w * (i === n - 1 ? 0.55 : 0.86 + 0.14 * Math.sin(i * 7));
    let k = i * 13 + 5;
    while (at < end) {
      const len = 4 + ((k * 37) % 13);
      g.fillRect(at, y + i * gap, Math.min(len, end - at), t);
      at += len + 3;
      k++;
    }
  }
};
export const triangle = (g: CanvasRenderingContext2D, x: number, y: number, s: number, fill: string, line: string): void => {
  g.beginPath();
  g.moveTo(x, y - s);
  g.lineTo(x + s * 1.1, y + s * 0.9);
  g.lineTo(x - s * 1.1, y + s * 0.9);
  g.closePath();
  g.fillStyle = fill;
  g.fill();
  g.lineWidth = s * 0.13;
  g.lineJoin = 'round';
  g.strokeStyle = line;
  g.stroke();
};
const biohazard = (g: CanvasRenderingContext2D, x: number, y: number, s: number, col: string): void => {
  g.strokeStyle = col;
  g.lineWidth = s * 0.17;
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
    g.beginPath();
    g.arc(x + Math.cos(a) * s * 0.52, y + Math.sin(a) * s * 0.52, s * 0.42, a + 0.62, a - 0.62 + Math.PI * 2);
    g.stroke();
  }
  g.lineWidth = s * 0.09;
  g.beginPath();
  g.arc(x, y, s * 0.42, 0, Math.PI * 2);
  g.stroke();
};
const sign = (top: string, bg: string, head: string, body: string[], icon: 'bio' | 'volt' | 'rad' | 'none'): Draw => (g, w, h) => {
  g.fillStyle = '#f0ede2';
  g.fillRect(0, 0, w, h);
  g.fillStyle = bg;
  g.fillRect(4, 4, w - 8, h * 0.27);
  text(g, top, w / 2, h * 0.22, h * 0.17, head);
  if (icon !== 'none') {
    const x = w * 0.2;
    const y = h * 0.66;
    const s = h * 0.24;
    triangle(g, x, y, s, '#f2c21c', '#16181a');
    g.fillStyle = '#16181a';
    if (icon === 'bio') biohazard(g, x, y + s * 0.3, s * 0.42, '#16181a');
    else if (icon === 'volt') {
      g.beginPath();
      g.moveTo(x + s * 0.12, y - s * 0.5);
      g.lineTo(x - s * 0.25, y + s * 0.25);
      g.lineTo(x - s * 0.02, y + s * 0.2);
      g.lineTo(x - s * 0.12, y + s * 0.75);
      g.lineTo(x + s * 0.27, y - s * 0.02);
      g.lineTo(x + s * 0.04, y + s * 0.03);
      g.closePath();
      g.fill();
    } else {
      for (let i = 0; i < 3; i++) {
        const a = -Math.PI / 2 + Math.PI + (i * Math.PI * 2) / 3;
        g.beginPath();
        g.moveTo(x, y + s * 0.3);
        g.arc(x, y + s * 0.3, s * 0.5, a - 0.5, a + 0.5);
        g.fill();
      }
      g.fillStyle = '#f2c21c';
      g.beginPath();
      g.arc(x, y + s * 0.3, s * 0.14, 0, Math.PI * 2);
      g.fill();
    }
  }
  const x = icon === 'none' ? w / 2 : w * 0.66;
  body.forEach((b, i) => text(g, b, x, h * (0.5 + i * (0.42 / Math.max(2, body.length))), h * (body.length > 2 ? 0.115 : 0.14), '#1a1d20'));
  g.strokeStyle = '#1a1d20';
  g.lineWidth = 3;
  g.strokeRect(3, 3, w - 6, h - 6);
  // Years of it: rust runs from the screws
  g.fillStyle = 'rgba(90,60,25,0.16)';
  for (const u of [0.06, 0.94]) g.fillRect(w * u - 2, h * 0.1, 4, h * (0.4 + u * 0.3));
};
const label = (name: string, sub: string, band: string, tri = false): Draw => (g, w, h) => {
  g.fillStyle = '#eeeade';
  g.fillRect(0, 0, w, h);
  g.fillStyle = band;
  g.fillRect(0, 0, w, h * 0.2);
  g.fillRect(0, h * 0.92, w, h * 0.08);
  text(g, name, w * (tri ? 0.38 : 0.5), h * 0.5, Math.min(h * 0.27, (w * (tri ? 1.05 : 1.45)) / name.length), '#15181b');
  text(g, sub, w * (tri ? 0.38 : 0.5), h * 0.66, h * 0.13, '#4a4f55', '');
  lines(g, w * 0.08, h * 0.74, w * 0.6, 3, h * 0.06, 'rgba(50,55,60,0.6)', 1.2);
  if (tri) {
    g.save();
    g.translate(w * 0.82, h * 0.5);
    g.rotate(Math.PI / 4);
    g.fillStyle = '#fff';
    g.strokeStyle = '#c8281e';
    g.lineWidth = 3;
    g.fillRect(-h * 0.13, -h * 0.13, h * 0.26, h * 0.26);
    g.strokeRect(-h * 0.13, -h * 0.13, h * 0.26, h * 0.26);
    g.restore();
    text(g, '!', w * 0.82, h * 0.58, h * 0.23, '#15181b');
  }
};
const page = (title: string, kind: number): Draw => (g, w, h) => {
  g.fillStyle = '#e9e6da';
  g.fillRect(0, 0, w, h);
  text(g, title, w * 0.08, h * 0.09, h * 0.05, '#24282c', 'bold', 'left', 'Georgia, serif');
  g.fillStyle = '#24282c';
  g.fillRect(w * 0.08, h * 0.115, w * 0.84, 1.5);
  lines(g, w * 0.08, h * 0.16, w * 0.84, kind === 1 ? 6 : 9, h * 0.034);
  if (kind === 0) {
    g.strokeStyle = '#9a3028';
    g.lineWidth = 1.5;
    g.beginPath();
    for (let i = 0; i < 60; i++) g.lineTo(w * 0.1 + (i / 59) * w * 0.8, h * 0.72 - Math.exp(-((i - 22) ** 2) / 60) * h * 0.18 - Math.exp(-((i - 42) ** 2) / 18) * h * 0.1 + Math.sin(i * 2) * 1.2);
    g.stroke();
    g.strokeStyle = '#33383c';
    g.strokeRect(w * 0.1, h * 0.5, w * 0.8, h * 0.24);
    lines(g, w * 0.08, h * 0.8, w * 0.84, 4, h * 0.034);
  } else if (kind === 1) {
    // A form: boxes, ticks, somebody's initials
    for (let i = 0; i < 8; i++) {
      g.strokeStyle = '#44494e';
      g.lineWidth = 1;
      g.strokeRect(w * 0.1, h * (0.42 + i * 0.055), w * 0.05, w * 0.05);
      lines(g, w * 0.2, h * (0.44 + i * 0.055), w * 0.55, 1, 4);
      if (i % 3) {
        g.strokeStyle = '#1f3f9a';
        g.lineWidth = 2;
        g.beginPath();
        g.moveTo(w * 0.1, h * (0.435 + i * 0.055));
        g.lineTo(w * 0.125, h * (0.455 + i * 0.055));
        g.lineTo(w * 0.17, h * (0.41 + i * 0.055));
        g.stroke();
      }
    }
    text(g, 'Dr. M.', w * 0.72, h * 0.94, h * 0.05, '#1f3f9a', 'italic', 'center', 'Georgia, serif');
  } else {
    g.strokeStyle = '#33383c';
    g.lineWidth = 1.2;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) g.strokeRect(w * (0.1 + i * 0.2), h * (0.52 + j * 0.06), w * 0.2, h * 0.06);
    lines(g, w * 0.12, h * 0.56, w * 0.76, 6, h * 0.06, 'rgba(30,50,130,0.7)');
  }
  // A ring off a mug
  if (kind !== 1) {
    g.strokeStyle = 'rgba(110,70,30,0.22)';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(w * 0.75, h * 0.8, w * 0.16, 0.5, 6);
    g.stroke();
  }
};
const readout = (big: string, small: string, col: string): Draw => (g, w, h) => {
  g.fillStyle = '#050b0c';
  g.fillRect(0, 0, w, h);
  text(g, small, w * 0.06, h * 0.26, h * 0.2, col, '', 'left', 'monospace');
  g.shadowColor = col;
  g.shadowBlur = 6;
  text(g, big, w * 0.94, h * 0.82, h * 0.52, col, 'bold', 'right', 'monospace');
  g.shadowBlur = 0;
};
const dial = (unit: string, v: number, red = 0.75): Draw => (g, w, h) => {
  const x = w / 2;
  const y = h / 2;
  const r = w * 0.48;
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#ecebe2';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  const a0 = Math.PI * 0.75;
  const A = Math.PI * 1.5;
  g.strokeStyle = '#c02c20';
  g.lineWidth = r * 0.12;
  g.beginPath();
  g.arc(x, y, r * 0.78, a0 + A * red, a0 + A);
  g.stroke();
  g.strokeStyle = '#1b1e21';
  for (let i = 0; i <= 20; i++) {
    const a = a0 + (i / 20) * A;
    g.lineWidth = i % 5 ? 1.5 : 3;
    g.beginPath();
    g.moveTo(x + Math.cos(a) * r * 0.86, y + Math.sin(a) * r * 0.86);
    g.lineTo(x + Math.cos(a) * r * (i % 5 ? 0.74 : 0.64), y + Math.sin(a) * r * (i % 5 ? 0.74 : 0.64));
    g.stroke();
  }
  text(g, unit, x, y + r * 0.62, r * 0.28, '#1b1e21');
  const a = a0 + v * A;
  g.strokeStyle = '#111';
  g.lineWidth = 3.5;
  g.beginPath();
  g.moveTo(x - Math.cos(a) * r * 0.2, y - Math.sin(a) * r * 0.2);
  g.lineTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7);
  g.stroke();
  g.fillStyle = '#111';
  g.beginPath();
  g.arc(x, y, r * 0.1, 0, Math.PI * 2);
  g.fill();
};

const PRINTS = {
  acetone: [96, 72, label('ACETONE', 'C3H6O  99.8%', '#c8281e', true)],
  ethanol: [96, 72, label('ETHANOL', '70% v/v', '#e07b1c', true)],
  k6: [96, 72, label('K-6', 'SERUM  DO NOT INHALE', '#7a30c8', true)],
  naoh: [96, 72, label('NaOH', '2.0 M', '#2d62b8', true)],
  saline: [96, 72, label('SALINE', '0.9% NaCl', '#3a9a5a')],
  buffer: [96, 72, label('BUFFER', 'pH 7.4', '#2a9aa8')],
  marrow: [96, 72, label('MARROW', 'SUBJECT 54', '#8a2a2a')],
  growth: [96, 72, label('GROWTH', 'MEDIUM  4C', '#c8a02a')],
  ticks: [48, 96, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(245,250,250,0.92)';
    for (let i = 0; i < 9; i++) g.fillRect(w * 0.1, h * (0.08 + i * 0.105), w * (i % 2 ? 0.28 : 0.5), 2.4);
    for (let i = 0; i < 5; i++) text(g, String(500 - i * 100), w * 0.8, h * (0.115 + i * 0.21), h * 0.075, 'rgba(245,250,250,0.92)');
  }],
  bio: [224, 150, sign('BIOHAZARD', '#e0761a', '#16181a', ['LEVEL 4', 'AUTHORISED', 'STAFF ONLY'], 'bio')],
  volt: [192, 128, sign('DANGER', '#c8281e', '#fff', ['HIGH', 'VOLTAGE'], 'volt')],
  rad: [192, 128, sign('CAUTION', '#f2c21c', '#16181a', ['STRONG', 'MAGNETIC FIELD'], 'rad')],
  food: [192, 128, sign('NOTICE', '#2456a8', '#fff', ['NO FOOD OR DRINK', 'NO SUBJECTS'], 'none')],
  wash: [160, 160, (g, w, h) => {
    g.fillStyle = '#0c7a3c';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#eafff2';
    g.lineWidth = 4;
    g.strokeRect(6, 6, w - 12, h - 12);
    // An eye, and what comes up into it
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(34, 64);
    g.quadraticCurveTo(80, 18, 126, 64);
    g.quadraticCurveTo(80, 100, 34, 64);
    g.stroke();
    g.fillStyle = '#eafff2';
    g.beginPath();
    g.arc(80, 61, 13, 0, Math.PI * 2);
    g.fill();
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) g.fillRect(80 + s * (20 + i * 11), 98 - i * 5, 5, 14);
    text(g, 'EYE WASH', 80, 142, 24, '#eafff2');
  }],
  extinguisher: [96, 128, (g, w, h) => {
    g.fillStyle = '#c4231b';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#fff';
    g.fillRect(36, 40, 24, 52);
    g.fillRect(42, 26, 12, 14);
    g.fillRect(30, 26, 24, 6);
    text(g, 'FIRE', w / 2, 114, 18, '#fff');
  }],
  aid: [128, 96, (g, w, h) => {
    g.fillStyle = '#e9ece9';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#0c7a3c';
    g.fillRect(48, 12, 32, 72);
    g.fillRect(28, 32, 72, 32);
  }],
  oxygen: [128, 48, (g, w, h) => {
    g.fillStyle = '#eef0ec';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1c7a48';
    g.fillRect(0, 0, 40, h);
    text(g, 'O2', 20, 32, 24, '#fff');
    text(g, 'OXYGEN', 84, 22, 17, '#16181a');
    lines(g, 48, 30, 70, 3, 5);
  }],
  nitrogen: [128, 48, (g, w, h) => {
    g.fillStyle = '#eef0ec';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#16181a';
    g.fillRect(0, 0, 40, h);
    text(g, 'N2', 20, 32, 24, '#fff');
    text(g, 'NITROGEN', 84, 22, 14, '#16181a');
    lines(g, 48, 30, 70, 3, 5);
  }],
  sharps: [96, 96, (g, w, h) => {
    g.fillStyle = '#d8b018';
    g.fillRect(0, 0, w, h);
    biohazard(g, w / 2, h * 0.36, 24, '#16181a');
    text(g, 'SHARPS', w / 2, h * 0.8, 20, '#16181a');
    text(g, 'DO NOT OVERFILL', w / 2, h * 0.93, 9, '#16181a');
  }],
  barcode: [96, 48, (g, w, h) => {
    g.fillStyle = '#f0f0ea';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#111';
    for (let x = 8, k = 3; x < w - 8; k = (k * 31 + 7) % 97) {
      const b = 1 + (k % 4);
      g.fillRect(x, 6, b, 26);
      x += b + 1 + (k % 3);
    }
    text(g, 'S-54 0113', w / 2, 44, 10, '#111', '', 'center', 'monospace');
  }],
  keypad: [72, 108, (g, w, h) => {
    g.fillStyle = '#22272a';
    g.fillRect(0, 0, w, h);
    for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) {
      g.fillStyle = '#4a5256';
      g.fillRect(8 + i * 20, 10 + j * 24, 16, 19);
      g.fillStyle = '#5f686c';
      g.fillRect(8 + i * 20, 10 + j * 24, 16, 3);
      text(g, '123456789*0#'[j * 3 + i], 16 + i * 20, 26 + j * 24, 12, '#e8eef0');
    }
  }],
  vent: [128, 96, (g, w, h) => {
    g.fillStyle = '#15191b';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      g.fillStyle = '#5b6468';
      g.fillRect(6, 5 + i * 10, w - 12, 5);
      g.fillStyle = '#8d979b';
      g.fillRect(6, 5 + i * 10, w - 12, 1.5);
    }
  }],
  switches: [192, 128, (g, w, h) => {
    g.fillStyle = '#4b5558';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2a3032';
    g.lineWidth = 2;
    for (let j = 0; j < 2; j++) g.strokeRect(6, 6 + j * 60, w - 12, 54);
    const cap = ['PUMP A', 'PUMP B', 'PURGE', 'FEED', 'HEAT', 'COIL', 'VENT', 'SAMPLE', 'ARM', 'HOLD', 'DRAIN', 'ALARM'];
    cap.forEach((c, i) => {
      const x = 22 + (i % 6) * 30;
      const y = 22 + Math.floor(i / 6) * 60;
      text(g, c, x, y - 4, 7, '#dfe6e6');
      g.fillStyle = '#1b2022';
      g.fillRect(x - 6, y, 12, 28);
      g.fillStyle = i % 4 ? '#c9cfcf' : '#c8382a';
      g.fillRect(x - 4, y + (i % 3 ? 3 : 14), 8, 11);
    });
  }],
  ports: [192, 64, (g, w, h) => {
    g.fillStyle = '#23292c';
    g.fillRect(0, 0, w, h);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 12; i++) {
      g.fillStyle = '#0a0c0d';
      g.fillRect(8 + i * 15, 10 + j * 26, 11, 14);
      g.fillStyle = (i * 5 + j) % 3 ? '#4fe08a' : '#ffb040';
      g.fillRect(9 + i * 15, 25 + j * 26, 3, 2.4);
    }
  }],
  drain: [128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = '#59615f';
    g.beginPath();
    g.arc(64, 64, 62, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#050606';
    for (let r = 14; r < 58; r += 14)
      for (let i = 0; i < Math.round(r / 5); i++) {
        const a = (i / Math.round(r / 5)) * Math.PI * 2;
        g.beginPath();
        g.arc(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 4.6, 0, Math.PI * 2);
        g.fill();
      }
    g.strokeStyle = '#8c9693';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(64, 64, 60, 0, Math.PI * 2);
    g.stroke();
  }],
  bar: [96, 96, dial('BAR', 0.62)],
  psi: [96, 96, dial('PSI', 0.86, 0.7)],
  temp: [96, 96, dial('°C', 0.35, 0.8)],
  noteA: [120, 168, page('SUBJECT 54 — LOG', 0)],
  noteB: [120, 168, page('INTAKE FORM 7-C', 1)],
  noteC: [120, 168, page('DOSAGE TABLE', 2)],
  sticky: [64, 64, (g, w, h) => {
    g.fillStyle = '#f0dc58';
    g.fillRect(0, 0, w, h);
    text(g, 'feed', w / 2, 26, 18, '#26356a', 'italic', 'center', 'Georgia, serif');
    text(g, '#102 !!', w / 2, 48, 17, '#26356a', 'italic', 'center', 'Georgia, serif');
  }],
  board: [512, 300, (g, w, h) => {
    g.fillStyle = '#e8ecea';
    g.fillRect(0, 0, w, h);
    // What the last lecture left behind it
    g.fillStyle = 'rgba(70,90,110,0.08)';
    for (let i = 0; i < 9; i++) g.fillRect(20 + ((i * 97) % 380), 20 + ((i * 53) % 230), 90, 22);
    const ink = (s: string, x: number, y: number, z: number, col = '#1c2c6a'): void => text(g, s, x, y, z, col, 'italic', 'left', 'Georgia, serif');
    ink('K-6 uptake', 24, 42, 28);
    ink('dN/dt = rN (1 - N/K) + c·S²', 24, 82, 23);
    ink('S-54 → 12 mm plate  ✓', 24, 118, 20, '#1b7a3a');
    ink('S-77 → DO NOT TOUCH', 24, 146, 20, '#b02418');
    ink('S-102: 8.8 m reach (!!)', 24, 174, 20);
    g.strokeStyle = '#1c2c6a';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(300, 60);
    g.lineTo(300, 190);
    g.lineTo(480, 190);
    g.stroke();
    g.strokeStyle = '#b02418';
    g.beginPath();
    for (let i = 0; i <= 40; i++) g.lineTo(304 + i * 4.2, 186 - 112 / (1 + Math.exp(-(i - 22) / 3.4)));
    g.stroke();
    ink('week', 440, 212, 16);
    ink('mass', 246, 74, 16);
    // A drawing of one of them, arms too long
    g.strokeStyle = '#26292c';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(118, 214, 13, 0, Math.PI * 2);
    g.moveTo(118, 227);
    g.lineTo(118, 262);
    g.lineTo(106, 288);
    g.moveTo(118, 262);
    g.lineTo(130, 288);
    g.moveTo(118, 236);
    g.quadraticCurveTo(170, 220, 214, 268);
    g.moveTo(118, 236);
    g.quadraticCurveTo(66, 220, 30, 272);
    g.stroke();
    ink('← still growing', 226, 262, 19, '#b02418');
    ink('ask for more funding', 296, 290, 17);
  }],
  cork: [320, 200, (g, w, h) => {
    g.fillStyle = '#8a6a44';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = i % 2 ? 'rgba(60,40,20,0.25)' : 'rgba(190,150,100,0.25)';
      g.fillRect((i * 71) % w, (i * 113) % h, 2, 2);
    }
    const bits: [number, number, number, number, number, string][] = [[24, 22, 66, 88, -0.05, '#ece8da'], [104, 14, 74, 54, 0.04, '#cfd8dc'], [196, 24, 56, 76, -0.03, '#ece8da'], [260, 18, 48, 48, 0.08, '#f0dc58'], [108, 88, 60, 84, 0.06, '#e6ddc4'], [186, 116, 86, 62, -0.04, '#cfd8dc'], [30, 126, 62, 48, 0.05, '#f0a8a0']];
    bits.forEach(([x, y, a, b, r, c], i) => {
      g.save();
      g.translate(x + a / 2, y + b / 2);
      g.rotate(r);
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(-a / 2 + 3, -b / 2 + 4, a, b);
      g.fillStyle = c;
      g.fillRect(-a / 2, -b / 2, a, b);
      if (c === '#cfd8dc') {
        // A photograph: something in a corridor
        g.fillStyle = '#1a2226';
        g.fillRect(-a / 2 + 4, -b / 2 + 4, a - 8, b - 14);
        g.fillStyle = '#5f7076';
        g.beginPath();
        g.ellipse(0, -2, 6 + i, 15, 0.2, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = '#e8f8ff';
        g.fillRect(-4, -9, 2.4, 2.4);
        g.fillRect(3, -8, 2.4, 2.4);
      } else lines(g, -a / 2 + 6, -b / 2 + 14, a - 12, Math.floor((b - 18) / 8), 8);
      g.fillStyle = i % 2 ? '#c8281e' : '#2456a8';
      g.beginPath();
      g.arc(0, -b / 2 + 5, 4, 0, Math.PI * 2);
      g.fill();
      g.restore();
    });
    g.strokeStyle = '#b02418';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(57, 27);
    g.lineTo(141, 19);
    g.lineTo(229, 121);
    g.lineTo(61, 131);
    g.stroke();
  }],
  xray: [200, 280, (g, w, h) => {
    const b = g.createLinearGradient(0, 0, 0, h);
    b.addColorStop(0, '#7fb6d8');
    b.addColorStop(1, '#5a93bc');
    g.fillStyle = b;
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#0b1b2a';
    g.fillRect(10, 10, w - 20, h - 20);
    g.globalAlpha = 0.9;
    // A chest, too many ribs in it, and a second spine
    g.strokeStyle = 'rgba(210,235,250,0.85)';
    for (let i = 0; i < 11; i++) {
      const y = 58 + i * 15;
      g.lineWidth = 4 - i * 0.12;
      for (const s of [-1, 1]) {
        g.beginPath();
        g.moveTo(100 + s * 5, y);
        g.bezierCurveTo(100 + s * 58, y - 14, 100 + s * (74 - i), y + 22, 100 + s * (34 - i), y + 32);
        g.stroke();
      }
    }
    g.fillStyle = 'rgba(225,244,255,0.95)';
    for (let i = 0; i < 17; i++) {
      g.fillRect(93, 34 + i * 13, 14, 9);
      if (i > 5) g.fillRect(112 + Math.sin(i * 0.6) * 5, 34 + i * 13, 8, 7);
    }
    for (const s of [-1, 1]) {
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(100 + s * 8, 48);
      g.quadraticCurveTo(100 + s * 44, 34, 100 + s * 76, 54);
      g.stroke();
    }
    const glow = g.createRadialGradient(122, 128, 3, 122, 128, 34);
    glow.addColorStop(0, 'rgba(235,250,255,0.95)');
    glow.addColorStop(1, 'rgba(180,220,240,0)');
    g.fillStyle = glow;
    g.fillRect(80, 90, 84, 80);
    g.globalAlpha = 1;
    text(g, 'S-54  L', 158, 262, 13, '#e6f6ff', '', 'center', 'monospace');
  }],
  brain: [200, 140, (g, w, h) => {
    g.fillStyle = '#7fb6d8';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) {
      const x = 8 + (i % 3) * 63;
      const y = 8 + Math.floor(i / 3) * 63;
      g.fillStyle = '#081420';
      g.fillRect(x, y, 58, 58);
      g.fillStyle = '#9ccae2';
      g.beginPath();
      g.ellipse(x + 29, y + 29, 22 - i, 26 - i, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#2b4a5e';
      for (let k = 0; k < 9; k++) {
        const a = k * 0.7 + i;
        g.beginPath();
        g.ellipse(x + 29 + Math.cos(a) * 13, y + 29 + Math.sin(a) * 15, 5, 2.4, a, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#f4fcff';
      g.beginPath();
      g.arc(x + 33 + i, y + 24, 2 + i * 1.1, 0, Math.PI * 2);
      g.fill();
    }
  }],
  cold: [128, 56, readout('-80', 'CRYO °C', '#58d8ff')],
  warm: [128, 56, readout('37.0', 'INCUB °C', '#ffa040')],
  spin: [128, 56, readout('4200', 'RPM', '#5dff9a')],
  mass: [128, 56, readout('0.0542', 'g', '#e8f4ff')],
  clock: [128, 56, readout('02:47', 'SHIFT C', '#ff4a38')],
  dose: [160, 100, (g, w, h) => {
    g.fillStyle = '#06121c';
    g.fillRect(0, 0, w, h);
    text(g, 'INFUSION', 10, 18, 13, '#8fd0ff', 'bold', 'left');
    text(g, '125', 78, 66, 44, '#e8f8ff', 'bold', 'right', 'monospace');
    text(g, 'ml/h', 86, 66, 14, '#8fd0ff', '', 'left');
    for (let i = 0; i < 4; i++) {
      g.fillStyle = ['#1f6fb0', '#1f6fb0', '#2a8a4a', '#b03a2a'][i];
      g.fillRect(8 + i * 37, 78, 33, 15);
    }
    g.fillStyle = '#5dff9a';
    for (let i = 0; i < 12; i++) g.fillRect(118 + (i % 6) * 6, 26 + Math.floor(i / 6) * 10, 4, 7);
  }],
  vitals: [224, 150, (g, w, h) => {
    g.fillStyle = '#04080a';
    g.fillRect(0, 0, w, h);
    const trace = (y: number, col: string, f: (u: number) => number): void => {
      g.strokeStyle = col;
      g.lineWidth = 2;
      g.beginPath();
      for (let x = 6; x < 156; x += 1.5) g.lineTo(x, y - f(x / 24));
      g.stroke();
    };
    trace(42, '#5dff7a', (u) => (((u % 1) > 0.4 && (u % 1) < 0.46 ? 26 : 0) - ((u % 1) > 0.46 && (u % 1) < 0.5 ? 8 : 0) + Math.sin(u * 6.28) * 2));
    trace(86, '#40d0ff', (u) => 12 * Math.abs(Math.sin(u * 3.14)) ** 0.6);
    trace(128, '#ffd040', (u) => 9 * Math.sin(u * 2.4));
    text(g, '188', 214, 42, 32, '#5dff7a', 'bold', 'right', 'monospace');
    text(g, '71', 214, 88, 30, '#40d0ff', 'bold', 'right', 'monospace');
    text(g, '41.6', 214, 132, 26, '#ffd040', 'bold', 'right', 'monospace');
  }],
  scan: [256, 150, (g, w, h) => {
    g.fillStyle = '#050c14';
    g.fillRect(0, 0, w, h);
    text(g, 'RING 3   READY', 12, 20, 14, '#9fd8ff', 'bold', 'left', 'monospace');
    g.strokeStyle = '#2f7fb8';
    for (let i = 1; i < 6; i++) {
      g.beginPath();
      g.arc(72, 84, i * 10, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = '#ff8a3a';
    g.beginPath();
    g.ellipse(72, 84, 12, 22, 0.3, 0, Math.PI * 2);
    g.fill();
    for (let i = 0; i < 6; i++) {
      g.fillStyle = '#173a56';
      g.fillRect(140, 36 + i * 17, 104, 11);
      g.fillStyle = i === 4 ? '#ff5a3a' : '#4fb8ff';
      g.fillRect(140, 36 + i * 17, 24 + ((i * 47) % 78), 11);
    }
  }],
  touch: [160, 100, (g, w, h) => {
    g.fillStyle = '#0a1a1c';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 6; i++) {
      g.fillStyle = ['#1c6a5a', '#1c5a7a', '#6a4a1c'][i % 3];
      g.fillRect(8 + (i % 3) * 50, 24 + Math.floor(i / 3) * 36, 44, 30);
      text(g, ['STIR', 'HEAT', 'HOLD', 'FEED', 'LOG', 'VENT'][i], 30 + (i % 3) * 50, 43 + Math.floor(i / 3) * 36, 12, '#dff6f0');
    }
    text(g, 'PROTOCOL 9', 8, 16, 12, '#8ff0d8', 'bold', 'left', 'monospace');
  }],
  jars: [64, 64, (g, w, h) => {
    g.fillStyle = '#b9e8c8';
    g.fillRect(0, 0, w, h);
  }]
} satisfies Record<string, [number, number, Draw]>;

export type Print = keyof typeof PRINTS;

/** One sheet of prints, and where on it each is: [left, foot, width, height] in the texture's own terms. */
export interface PrintSheet {
  tex: THREE.CanvasTexture;
  where: Map<string, [number, number, number, number]>;
}

/** Everything in `prints` drawn onto one canvas: tallest first, along shelves, a gap round each for the mips. */
export function packSheet(prints: Record<string, [number, number, Draw]>, SW: number, SH: number): PrintSheet {
  const c = document.createElement('canvas');
  c.width = SW;
  c.height = SH;
  const g = c.getContext('2d')!;
  const where: PrintSheet['where'] = new Map();
  const PAD = 8;
  let x = PAD;
  let y = PAD;
  let row = 0;
  for (const [name, [w, h, draw]] of Object.entries(prints).sort((a, b) => b[1][1] - a[1][1])) {
    if (x + w + PAD > SW) {
      x = PAD;
      y += row + PAD;
      row = 0;
    }
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    draw(g, w, h);
    g.restore();
    where.set(name, [x / SW, 1 - (y + h) / SH, w / SW, h / SH]);
    x += w + PAD;
    row = Math.max(row, h);
  }
  if (y + row > SH) console.warn('LabKit: the label sheet is full', y + row);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, where };
}

let sheet: PrintSheet | null = null;
function labSheet(): PrintSheet {
  return (sheet ??= packSheet(PRINTS, 2048, 1024));
}

/** The part of the sheet at `r` onto a shape that's laid out 0..1. */
export function cutPrint(g: THREE.BufferGeometry, [u, v, w, h]: [number, number, number, number]): THREE.BufferGeometry {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u + uv.getX(i) * w, v + uv.getY(i) * h);
  return g;
}
