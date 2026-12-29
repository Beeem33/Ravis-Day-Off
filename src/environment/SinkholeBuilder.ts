import { glowSprite } from '../entities/AlienCreatures';
import { mergeVertices } from '../core/mergeVertices';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './OfficeLevelBuilder';
import { triplanar, fbm, frondTexture, leafTexture, ridged, type Level16Data } from './Level16Builder';
import { caveRock } from './Level16CaveBuilder';
import { air, clearAir, part, whole } from './AlienAir';
import { crag, hard, sheet, shelfClump, stone } from './AlienCrag';
import { capCluster, crystalCluster, dripstone, fernGeometry, giantMushroom, leviathan, moundGeometry, rng, shelf as shelfPlate, spores, tube, tuftGeometry, bulbStalk } from './AlienFlora';
import {
  DENS,
  HOLE,
  HOLE_R,
  LEDGES,
  OPEN,
  POOL,
  ROOF,
  SHY,
  SUN,
  TOP,
  TUNNEL,
  angleOf,
  edgeAt,
  edgeD,
  edgeS,
  floorY,
  inTunnel,
  ledgeFace,
  ledgeMean,
  ledgeTop,
  offHole,
  onSurface,
  polar,
  roofEdge,
  roofUnder,
  roofed,
  smooth,
  surfaceY,
  wallFace,
  wallMean
} from './SinkholeWorld';

/**
 * SinkholeBuilder — the great sinkhole itself: what SinkholeWorld says is
 * there, drawn. Broken rock in beds, ledges, horns of it reaching out over
 * the drops; half the top roofed with a ragged slab of the surface, and the
 * star's light coming down past its edge in shafts; water falling the height
 * of it; and everything that's taken root down here.
 */

export type GripKind = 'plain' | 'crust' | 'breath' | 'shy';
export interface GripSpot {
  at: THREE.Vector3;
  /** Out of the rock it's grown on. */
  n: THREE.Vector3;
  kind: GripKind;
}
export interface SinkExtras {
  /** The rock as triangles, for loose bodies. */
  caveTri: { pos: Float32Array; idx: Uint32Array };
  eggs: { mesh: THREE.Group; at: THREE.Vector3; eaten: boolean }[];
  drips: { top: THREE.Vector3; floor: number; t: number; every: number }[];
  lightAt: (p: THREE.Vector3, out: THREE.Color, dir?: THREE.Vector3) => THREE.Color;
  grips: GripSpot[];
  /** The mat of roots stopping up the hole in the roof, and the knots that hold it there. */
  mat: { group: THREE.Group; knots: { mesh: THREE.Mesh; at: THREE.Vector3; hp: number }[] };
  /** What moves by the clock: the falls, the pool, the beams (uT); the second beam's strength (uK). */
  clocks: THREE.ShaderMaterial[];
  beam2: THREE.ShaderMaterial;
  beam1: THREE.ShaderMaterial;
  eyes: { obj: THREE.Object3D; at: THREE.Vector3 }[];
  /** Where the falls land. */
  falls: { foot: THREE.Vector3; top: THREE.Vector3 };
  skyMat: THREE.ShaderMaterial;
}

interface Light {
  p: THREE.Vector3;
  c: THREE.Color;
  r: number;
  k: number;
}
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
/** What the rock's own colour is multiplied by, bed by bed. */
const BEDS = [[1.06, 0.78, 0.66], [0.78, 0.76, 0.86], [1.1, 0.94, 0.7], [0.62, 0.62, 0.74], [1.0, 0.7, 0.68], [0.72, 0.84, 0.78], [0.94, 0.84, 0.76]];

const NOISE = `
  float h1(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
    return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }
  float fb(vec2 p){ float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += vn(p) * a; p = p * 2.1 + 1.7; a *= 0.5; } return s; }`;

/** A plant's share of the light that's been laid on the rock it stands on (`stand`, per plant), over what the star gives it. */
function shaded<M extends THREE.Material>(mat: M): M {
  mat.onBeforeCompile = ((was) => (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
    was.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 stand; varying vec3 vStand;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvStand = stand;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStand;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vStand * (0.62 + 0.38 * normal.y);');
  })(mat.onBeforeCompile);
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => key.call(mat) + '|stand';
  return mat;
}
/**
 * The level's second lamp (the scene's `fill`, the light where he is, for
 * him and the creatures) isn't for what has its light laid on it already.
 */
function unfilled<M extends THREE.Material>(mat: M): M {
  mat.onBeforeCompile = ((was) => (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
    was.call(mat, sh, r);
    const loop = /(#pragma unroll_loop_start\s+for \( int i = 0; i < NUM_DIR_LIGHTS; i \+\+ \) \{)([\s\S]*?)(\}\s+#pragma unroll_loop_end)/;
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(loop, '$1\n#if UNROLLED_LOOP_INDEX < 1\n$2\n#endif\n$3'));
  })(mat.onBeforeCompile);
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => key.call(mat) + '|unfilled';
  return mat;
}
/** Moss on the rock where it's been sown (`moss`, per corner): in the low places of the stone first, broken up by its grain. */
function mossy<M extends THREE.Material>(mat: M): M {
  mat.onBeforeCompile = ((was) => (sh: THREE.WebGLProgramParametersWithUniforms, r: THREE.WebGLRenderer) => {
    was.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float moss; varying float vMoss;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMoss = moss;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vMoss;').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        // (close to, the grain of the stone itself)
        float nr = 1.0 - smoothstep(5.0, 22.0, vViewPosition.z);
        if (nr > 0.0) {
          float airTiny = tpSample(map, tpScale * 3.7).r;
          diffuseColor.rgb *= mix(1.0, 0.45 + 1.1 * airTiny, nr);
          tpH += (airTiny - 0.5) * 0.4 * nr;
        }
        float mk = smoothstep(0.42, 0.62, vMoss + (0.5 - airFine.r) * 0.9 + (airBig.b - 0.5) * 1.3) * step(0.01, vMoss);
        vec3 mc = mix(vec3(0.055, 0.12, 0.05), vec3(0.17, 0.2, 0.06), clamp(airBig.r * 1.5 - 0.3, 0.0, 1.0));
        mc = mix(mc, vec3(0.05, 0.13, 0.12), smoothstep(0.5, 0.62, airBig.g));
        diffuseColor.rgb = mix(diffuseColor.rgb, mc * (0.35 + 1.5 * airFine.r), mk * 0.92);
        airWet *= 1.0 - mk;
      }`
    )
    // Broken, not worn: every face of it its own way, whatever's been smoothed between them
    .replace(
      '#include <normal_fragment_begin>',
      `#include <normal_fragment_begin>
      {
        vec3 fN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        if (dot(fN, normal) < 0.0) fN = -fN;
        normal = normalize(mix(normal, fN, 0.62));
        nonPerturbedNormal = normal;
      }`
    );
  })(mat.onBeforeCompile);
  const key = mat.customProgramCacheKey;
  mat.customProgramCacheKey = () => key.call(mat) + '|mossy';
  return mat;
}

export class SinkholeBuilder {
  private group = new THREE.Group();
  private shootables: THREE.Object3D[] = [];
  private colliders: Collider[] = [];
  private lights: Light[] = [];
  private lit = new Map<number, Light[]>();
  private glowMats: THREE.MeshStandardMaterial[] = [];
  private rock!: THREE.MeshStandardMaterial;
  private loose!: THREE.MeshStandardMaterial;
  private bio!: THREE.MeshStandardMaterial;
  private leaf!: THREE.MeshStandardMaterial;
  private leafy!: THREE.MeshStandardMaterial;
  private frond!: THREE.MeshStandardMaterial;
  /** The rock, waiting for all the lights before its own is laid on it. */
  private bare: { g: THREE.BufferGeometry; mat: THREE.Material; hit: boolean; dim?: number }[] = [];
  private tri: { pos: number[]; idx: number[] } = { pos: [], idx: [] };
  private R = rng(4242);

  build(): Level16Data & SinkExtras {
    const rockT = caveRock();
    this.rock = air(mossy(triplanar(new THREE.MeshStandardMaterial({ map: rockT, bumpMap: rockT, bumpScale: 2.3, vertexColors: true, roughness: 0.88, metalness: 0.0, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }), 0.36, 1)), { rock: true });
    this.loose = air(triplanar(new THREE.MeshStandardMaterial({ map: rockT, bumpMap: rockT, bumpScale: 1.5, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }), 0.7, 1), { rock: true });
    this.bio = air(shaded(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, side: THREE.DoubleSide })), { lum: true, own: true });
    const leafT = leafTexture();
    const frondT = frondTexture();
    this.frond = air(shaded(new THREE.MeshStandardMaterial({ map: frondT, alphaTest: 0.45, vertexColors: true, roughness: 0.65, side: THREE.DoubleSide })), { sway: 0.05, own: true });
    this.leafy = air(shaded(triplanar(new THREE.MeshStandardMaterial({ map: leafT, bumpMap: leafT, bumpScale: 1.4, vertexColors: true, roughness: 0.85 }), 0.9, 1)), { sway: 0.01, own: true });
    this.leaf = air(shaded(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })), { lum: true, own: true, sway: 0.06 });
    clearAir();
    for (const m of [this.rock, this.loose, this.bio, this.frond, this.leafy, this.leaf]) unfilled(m);
    // Where the light that gets in lands, thrown back up the shaft
    const patch = polar(118, 25, 5);
    this.lights.push({ p: patch, c: new THREE.Color(1, 0.86, 0.7), r: 46, k: 12 });
    this.lights.push({ p: polar(118, 12, 12), c: new THREE.Color(0.9, 0.85, 0.9), r: 40, k: 10 });
    this.buildWalls();
    this.buildFloor();
    for (const l of LEDGES) this.buildLedge(l);
    this.buildRoof();
    this.buildSurface();
    this.buildTunnel();
    const grips = this.buildHorns();
    this.buildBoulders();
    this.buildBones();
    const eggs = this.buildEggs();
    this.buildGrowth();
    this.buildRoots();
    const mat = this.buildMat();
    const eyes = this.buildEyes();
    const clocks: THREE.ShaderMaterial[] = [];
    const falls = this.buildFalls(clocks);
    const { beam1, beam2 } = this.buildBeams(clocks);
    const skyMat = this.buildSky();
    clocks.push(skyMat);
    this.group.add(spores(160, 34, 22, [0xffe2b8, 0xbfe8ff, 0xffc8f0], 0.55));
    this.layLight();
    const dummyMat = (u: Record<string, { value: unknown }>): THREE.ShaderMaterial => new THREE.ShaderMaterial({ uniforms: u });
    const far = V(0, -999, 999);
    const drips: SinkExtras['drips'] = [polar(150, 19), polar(214, 27), polar(262, 26), polar(290, 25), polar(84, 21)].map((p, i) => ({ top: p.clone().setY(ROOF - 0.5), floor: this.under(p.x, p.z, [46, 35, 23, 23, 0][i]), t: Math.random() * 3, every: 1.6 + Math.random() * 2.4 }));
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      start: { pos: V(0, floorY(0, 45), 45), yaw: 0 },
      door: { slab: new THREE.Object3D(), collider: { box: new THREE.Box3(far, far), disabled: true }, button: far.clone(), buttonMat: new THREE.MeshStandardMaterial(), light: new THREE.PointLight(), open: () => {} },
      tablet: { obj: new THREE.Object3D(), at: far.clone(), beacon: new THREE.MeshStandardMaterial() },
      portal: { group: new THREE.Group(), disc: dummyMat({ uT: { value: 0 }, uK: { value: 0 } }), at: polar(13, 31, TOP) },
      trunks: [],
      water: dummyMat({ uT: { value: 0 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } }),
      bubbleSpots: [{ x: POOL.x, z: POOL.z, y: POOL.y, r: 4 }],
      sky: dummyMat({ uT: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector2() } }),
      planets: [],
      far: [],
      dispose: () => [rockT, leafT, frondT].forEach((t) => t.dispose()),
      terrain: this.group.children[0] as THREE.Mesh,
      mapCanvas: this.buildMap(),
      mapBounds: { x0: -40, x1: 40, z0: -40, z1: 56 },
      specimens: [],
      station: { update: () => {} },
      chunks: [],
      trapSpots: [polar(160, 15), polar(228, 19), polar(330, 16)].map((p) => p.setY(floorY(p.x, p.z))),
      note: { at: far.clone(), obj: new THREE.Object3D(), cologne: far.clone() },
      glowMats: this.glowMats,
      arenaTrees: [],
      caveGate: { box: new THREE.Box3(far.clone(), far.clone()), disabled: true },
      groundFog: dummyMat({ uT: { value: 0 }, uScale: { value: 1 }, uAlpha: { value: 0 } }),
      caveTri: { pos: new Float32Array(this.tri.pos), idx: new Uint32Array(this.tri.idx) },
      eggs,
      drips,
      lightAt: (p, out, dir) => this.lightAt(p, null, out, dir),
      grips,
      mat,
      clocks,
      beam1,
      beam2,
      eyes,
      falls,
      skyMat
    };
  }

  // ------------------------------------------------------------- the rock

  private rockGeo(g: THREE.BufferGeometry | THREE.BufferGeometry[], hit = true, mat: THREE.Material = this.rock, dim = 1): void {
    for (const x of Array.isArray(g) ? g : [g]) this.bare.push({ g: x, mat, hit, dim });
  }
  /** A coarse sheet of it for loose bodies to land on. */
  private solid(cols: number, rows: number, at: (i: number, j: number) => THREE.Vector3 | null): void {
    const { pos, idx } = this.tri;
    const b = pos.length / 3;
    const ok: boolean[] = [];
    for (let i = 0; i <= cols; i++)
      for (let j = 0; j <= rows; j++) {
        const p = at(i, j);
        ok.push(!!p);
        pos.push(p?.x ?? 0, p?.y ?? -50, p?.z ?? 0);
      }
    const n = rows + 1;
    for (let i = 0; i < cols; i++)
      for (let j = 0; j < rows; j++) {
        const [a, c] = [i * n + j, (i + 1) * n + j];
        if (!(ok[a] && ok[c] && ok[a + 1] && ok[c + 1])) continue;
        idx.push(b + a, b + c, b + a + 1, b + c, b + c + 1, b + a + 1);
      }
  }

  /** The shaft's wall, all the way round and up over the rim, the way in cut through it. */
  private buildWalls(): void {
    const cols = 400;
    const ups: number[] = [];
    for (let y = -1.4; y < TOP - 1.5; y += y < 14 ? 0.52 : 0.62) ups.push(y);
    const lip = [[0, -0.7], [0.12, -0.25], [0.5, 0.02], [1.3, 0.1], [2.6, 0.02], [4.4, -0.35]];
    const rows = ups.length + lip.length - 1;
    const at = (i: number, j: number, p: THREE.Vector3): number => {
      const deg = (i / cols) * 360;
      const a = deg % 360;
      if (j < ups.length) {
        const y = ups[j];
        const f = wallFace(a, y);
        polar(a, f.r, y + (f.r - wallMean(a, y)) * 0.05).toArray();
        p.copy(polar(a, f.r, y));
        return f.ao * (0.7 + 0.3 * smooth(-0.5, 3, y));
      }
      const [o, h] = lip[j - ups.length];
      const f = wallFace(a, TOP - 1.6);
      p.copy(polar(a, f.r + o + 0.1));
      p.y = surfaceY(p.x, p.z) + h + Math.max(-0.1, crag(a * 0.56 + 300, o).out * 0.12);
      return f.ao;
    };
    this.rockGeo(sheet(cols, rows, at, false, 20, (m) => m.z > 0 && (m.x / 5.0) ** 2 + ((m.y - TUNNEL.h * 0.5) / 3.85) ** 2 < 1));
    this.solid(90, 24, (i, j) => {
      const a = ((i / 90) * 360) % 360;
      const y = -1 + j * 2.85;
      const p = polar(a, wallMean(a, y), y);
      return inTunnel(p.x, p.z) && p.z > 0 && y < 4.5 ? null : p;
    });
  }

  private buildFloor(): void {
    // Rings of it, out from the middle
    const cols = 150;
    const rows = 58;
    const g = sheet(
      cols,
      rows,
      (i, j, p) => {
        const a = ((i / cols) * 360) % 360;
        const r = 0.02 + (j / rows) * 35.5;
        p.copy(polar(a, r));
        p.y = floorY(p.x, p.z);
        const wet = 1 - smooth(POOL.r * 0.7, POOL.r * 1.5, Math.hypot(p.x - POOL.x, p.z - POOL.z));
        return 0.95 - wet * 0.45 + (ridged(p.x * 0.35, p.z * 0.35) - 0.5) * 0.35;
      },
      true,
      15
    );
    this.rockGeo(g);
    this.solid(40, 14, (i, j) => {
      const p = polar(((i / 40) * 360) % 360, (j / 14) * 35);
      return p.setY(floorY(p.x, p.z));
    });
  }

  private buildLedge(l: (typeof LEDGES)[number]): void {
    const span = l.a1 - l.a0;
    const cols = Math.round((span * Math.PI * 25) / 180 / 0.42);
    const low = l.under > 0 ? l.under : -1.2;
    const downs: number[] = [];
    for (let d = 0; l.y - d > low; d += d < 6 ? 0.45 : 0.62) downs.push(d);
    const deg = (i: number): number => l.a0 + 0.12 + (i / cols) * (span - 0.24);
    // Its face, from the lip down; one that hangs over the floor goes back in underneath
    const back = l.under > 0 ? 14 : 0;
    this.rockGeo(
      sheet(
        cols,
        downs.length + back - 1,
        (i, j, p) => {
          const a = deg(i);
          const f0 = ledgeFace(l, a, l.y);
          if (j < downs.length) {
            const y = l.y - downs[j];
            const f = ledgeFace(l, a, y);
            p.copy(polar(a, Math.min(f.r, 36.5), y));
            if (j === 0) p.y = ledgeTop(l, p.x, p.z);
            return f.ao * (0.75 + 0.25 * smooth(0, 3, downs[j]));
          }
          const u = (j - downs.length + 1) / back;
          const f = ledgeFace(l, a, low + 0.1);
          const r = Math.min(37, f.r + (37 - f.r) * u);
          const k = crag(r * 0.9 + 77, a * 0.45);
          p.copy(polar(a, r, low - k.out * 0.45 * smooth(0, 0.2, u) + u * 0.5));
          void f0;
          return k.ao * 0.8;
        },
        false,
        18
      )
    );
    // Its top, from the lip back into the wall
    const depth = 24;
    this.rockGeo(
      sheet(
        cols,
        depth,
        (i, j, p) => {
          const a = deg(i);
          const r0 = Math.min(36, ledgeFace(l, a, l.y).r);
          const r1 = Math.max(r0 + 0.02, wallMean(a, l.y) + 3.4);
          const u = j / depth;
          p.copy(polar(a, r0 + (r1 - r0) * u));
          const b = crag(p.x * 1.1 + 40, p.z * 1.1);
          p.y = ledgeTop(l, p.x, p.z) + (j ? Math.max(-0.05, b.out * 0.05) : 0);
          return 0.72 + 0.3 * b.ao;
        },
        true,
        18
      )
    );
    const n = Math.max(4, Math.round(span / 4));
    this.solid(n, 6, (i, j) => {
      const a = l.a0 + 0.2 + (i / n) * (span - 0.4);
      const r0 = Math.min(36, ledgeFace(l, a, l.y).r);
      const p = polar(a, r0 + (37 - r0) * (j / 6));
      return p.setY(ledgeTop(l, p.x, p.z));
    });
    this.solid(n, 5, (i, j) => {
      const a = l.a0 + 0.2 + (i / n) * (span - 0.4);
      const y = l.y - (j / 5) * (l.y - low);
      return polar(a, Math.min(36, ledgeMean(l, a) + 0.1), y);
    });
  }

  /** The roof over the most of it: its broken underside, its ragged edge, and the surface on top of it. */
  private buildRoof(): void {
    const S0 = -31;
    const S1 = 31;
    const cols = 118;
    const under = 74;
    const lip = 7;
    const top = 34;
    const back = (s: number): number => -Math.sqrt(Math.max(4, 35 * 35 - s * s));
    const prof = (s: number, j: number, p: THREE.Vector3): number => {
      const e = roofEdge(s);
      const d0 = back(s);
      if (j <= under) {
        const u = j / under;
        const d = d0 + (e - d0) * (1 - Math.pow(1 - u, 1.35));
        const q = roofUnder(s, d);
        p.copy(edgeAt(s, d, q.y));
        return q.ao;
      }
      if (j <= under + lip) {
        const u = (j - under) / (lip + 1);
        const y0 = roofUnder(s, e).y;
        const at = edgeAt(s, e);
        const y1 = surfaceY(at.x, at.z) - 0.2;
        const k = crag(s * 1.1 + 900, u * 4);
        p.copy(edgeAt(s, e + Math.sin(u * Math.PI) * 0.7 + k.out * 0.45, y0 + (y1 - y0) * u));
        return k.ao;
      }
      const u = (j - under - lip) / top;
      const d = e + (d0 - e) * u;
      p.copy(edgeAt(s, d));
      const k = crag(s + 60, d + 90);
      p.y = surfaceY(p.x, p.z) + Math.max(-0.1, k.out * 0.1);
      return 0.75 + 0.25 * k.ao;
    };
    this.rockGeo(sheet(cols, under + lip + top, (i, j, p) => prof(S0 + (i / cols) * (S1 - S0), j, p), false, 12, (m) => offHole(m) < HOLE_R - 0.15));
    // The hole's own sides
    const across = V(SUN.y, -SUN.x, 0).normalize();
    const other = new THREE.Vector3().crossVectors(SUN, across);
    this.rockGeo(
      sheet(
        40,
        14,
        (i, j, p) => {
          const a = ((i % 40) / 40) * Math.PI * 2;
          const v = -5.4 + (j / 14) * 10.6;
          const k = crag((i % 40) * 0.42 + 1300, v);
          const r = HOLE_R + 0.15 - k.out * 0.2 + Math.pow(Math.abs(v) / 5.4, 4) * 1.1;
          p.copy(HOLE).addScaledVector(SUN, v).addScaledVector(across, Math.cos(a) * r).addScaledVector(other, Math.sin(a) * r);
          return k.ao;
        },
        false,
        20
      )
    );
    // Stalactites off it
    const drip = [0, 1, 2].map((v) => dripstone(v));
    const list: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 130; k++) {
      const s = S0 + 6 + this.R() * (S1 - S0 - 12);
      const e = roofEdge(s);
      const d = e - 0.8 - Math.pow(this.R(), 1.5) * (e - back(s) - 6);
      const q = roofUnder(s, d);
      const p = edgeAt(s, d, q.y + 0.35);
      if (offHole(p) < HOLE_R + 1 || Math.hypot(p.x, p.z) > 27) continue;
      const len = 0.8 + Math.pow(this.R(), 2.5) * 5.2;
      const w = 0.35 + len * 0.16;
      list.push(this.bareGeo(drip[k % 3], new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, this.R() * 6), V(w * 1.7, len, w * 1.7))));
    }
    this.rockGeo(this.merged(list), true, this.loose);
  }

  /** A piece ready to be merged into the rock: hard-edged, its colour on it. */
  private bareGeo(g: THREE.BufferGeometry, m?: THREE.Matrix4, ao: (p: THREE.Vector3) => number = () => 0.85): THREE.BufferGeometry {
    const c = g.clone();
    for (const k of Object.keys(c.attributes)) if (k !== 'position' && k !== 'normal') c.deleteAttribute(k);
    if (m) c.applyMatrix4(m);
    const p = c.getAttribute('position') as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const v = V(0, 0, 0);
    const q = new THREE.Color();
    for (let i = 0; i < p.count; i++) stone(v.fromBufferAttribute(p, i), ao(v), q).toArray(col, i * 3);
    c.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return c.index ? c : c;
  }
  private merged(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
    const g = mergeGeometries(flat, false)!;
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }

  /** Out over the rim: a plain of broken rock running off to the crags round it. */
  private buildSurface(): void {
    const cols = 130;
    const rows = 46;
    this.rockGeo(
      sheet(
        cols,
        rows,
        (i, j, p) => {
          const a = ((i / cols) * 360) % 360;
          const u = j / rows;
          const r0 = wallFace(a, TOP - 1.6).r + 2.4;
          p.copy(polar(a, r0 + (96 - r0) * Math.pow(u, 1.45)));
          const k = crag(p.x * 0.5 + 70, p.z * 0.5 + 12);
          const r = Math.hypot(p.x, p.z);
          p.y = surfaceY(p.x, p.z) + k.out * (0.14 + 2.4 * smooth(58, 76, r));
          return 0.6 + 0.4 * k.ao;
        },
        true,
        26
      ),
      false
    );
    // Off to the edge of the sky: range behind range of it, broken rock all the way up
    this.rockGeo(
      sheet(
        230,
        58,
        (i, j, p) => {
          const a = ((i / 230) * 360) % 360;
          const u = j / 58;
          const r = 94 + Math.pow(u, 1.25) * 330;
          p.copy(polar(a, r));
          const w = fbm(p.x * 0.011 + 3, p.z * 0.011) * 26;
          const one = Math.pow(ridged((p.x + w) * 0.0125 + 1.3, (p.z - w) * 0.0125 + 6), 2.1);
          const two = ridged(p.x * 0.034 + 9, p.z * 0.034);
          const k = crag(p.x * 0.11 + 30, p.z * 0.11 + 9);
          const up = smooth(92, 170, r);
          p.y = surfaceY(p.x * (94 / r), p.z * (94 / r)) + up * (one * 118 + two * two * 26 + k.out * 2.6 - 14) - 26 * smooth(330, 424, r);
          return 0.55 + 0.45 * k.ao;
        },
        true,
        58
      ),
      false
    );
  }

  /** The way in: the last of the cave, opening out of the wall. */
  private buildTunnel(): void {
    // (its mouth just proud of the wall, spread wide enough to run into it all round)
    const MOUTH = 33.2;
    const R = 40;
    const rows = 42;
    this.rockGeo(
      sheet(
        R,
        rows,
        (i, j, p) => {
          const a = ((i % R) / R) * Math.PI * 2;
          const z = MOUTH + (j / rows) * (TUNNEL.z1 - MOUTH);
          const k = crag((i % R) * 0.55 + 2100, z * 0.8);
          const flare = 1 + 0.8 * Math.pow(1 - smooth(MOUTH, MOUTH + 5, z), 2);
          const w = (TUNNEL.w + 0.55 - k.out * 0.28) * flare;
          const h = (TUNNEL.h * 0.5 + 0.1 - k.out * 0.24) * flare;
          const cx = 0;
          let y = TUNNEL.h * 0.5 + Math.sin(a) * h;
          const x = cx + Math.cos(a) * w * (Math.abs(Math.cos(a)) < 0.2 ? 1 : 1);
          const f = floorY(x, z);
          if (y < f + 0.1) y = f - 0.06;
          p.set(x, y, z);
          return k.ao * (0.45 + 0.55 * (1 - smooth(TUNNEL.z0 + 4, TUNNEL.z0 + 18, z)));
        },
        false,
        17
      )
    );
    // Its mouth: broken rock all round it
    const list: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 34; k++) {
      const a = -0.35 + ((k + this.R() * 0.9) / 34) * (Math.PI + 0.7);
      const big = Math.pow(this.R(), 2);
      const o = 0.2 + this.R() * 0.5 + big * 0.9;
      const x = Math.cos(a) * (5.0 + o);
      const y = TUNNEL.h * 0.5 + Math.sin(a) * (3.9 + o);
      list.push(this.boulder(300 + k, V(x, y, 33.5 + this.R() * 0.6 - Math.abs(x) * 0.09), 0.5 + big * 1.25));
    }
    this.rockGeo(this.merged(list));
    list.length = 0;
    // Its far end, fallen in behind him
    for (let k = 0; k < 34; k++) {
      const s = 0.7 + this.R() * 1.3;
      list.push(this.boulder(k, V((this.R() - 0.5) * 5.4, 0.2 + this.R() * 4.4, TUNNEL.z1 - 4.2 + this.R() * 2.6), s));
    }
    this.rockGeo(this.merged(list));
    this.shine(V(-1.7, 2.6, 40), 0x54b8e8, 9, 1.6);
    this.shine(V(1.8, 1.4, 47), 0x54d8c8, 8, 1.4);
  }

  private stones = new Map<number, THREE.BufferGeometry>();
  private boulder(k: number, at: THREE.Vector3, s: number): THREE.BufferGeometry {
    const big = s > 0.75 ? 2 : s > 0.4 ? 1 : 0;
    const v = (k % 9) + big * 9;
    let g = this.stones.get(v);
    if (!g) this.stones.set(v, (g = this.stone(k % 9, [0.3, 0.6, 1.4][big], [3, 6, 9][big])));
    const c = g.clone();
    c.applyMatrix4(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(new THREE.Euler(k * 0.7, k * 1.7, k * 0.31)), V(s, s, s)));
    return this.bareGeo(c);
  }
  /** One broken rock, a metre in the middle: `s` how big it'll be, for how fine its breaks are. */
  private stone(k: number, s: number, n: number): THREE.BufferGeometry {
    const g = mergeVertices(bareIco(n));
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const v = V(0, 0, 0);
    // Knocked flat on a few sides, chipped along its edges, and rough all over
    const cut = Array.from({ length: 9 }, (_, f) => {
      const a = k * 2.3 + f * 2.4;
      const e = Math.sin(f * 1.9 + k * 1.3) * 1.2;
      return { n: V(Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)), d: 0.6 + 0.26 * Math.abs(Math.sin(k * 1.7 + f * 2.9)) };
    });
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      let r = 1 + fbm(v.x * 1.6 + k * 7.1, v.y * 1.6 + v.z * 2.1) * 0.5;
      for (const c of cut) {
        const d = c.n.dot(v);
        if (d > 0.3) r = Math.min(r, (c.d + fbm(v.x * 3 + k, v.y * 3 + v.z * 3) * 0.1) / d);
      }
      const q = crag((v.x + v.z) * s * 1.6 + k * 11, v.y * s * 1.6 + v.z * 0.7);
      r += (q.out * 0.05 + fbm(v.x * 7 + k, v.y * 7 - v.z * 6, 2) * 0.09) * Math.min(1, 0.8 / s + 0.3);
      p.setXYZ(i, v.x * r, v.y * r, v.z * r);
    }
    g.computeVertexNormals();
    return hard(g);
  }

  /** What there is to stand on at (x, z) from about height `y`. */
  private under(x: number, z: number, y: number): number {
    let g = y > TOP - 5 && onSurface(x, z) ? surfaceY(x, z) : floorY(x, z);
    const deg = angleOf(x, z);
    const r = Math.hypot(x, z);
    for (const l of LEDGES) if (Math.abs(l.y - y) < 4 && deg > l.a0 && deg < l.a1 && r > ledgeFace(l, deg, l.y).r + 0.1) g = Math.max(g, ledgeTop(l, x, z));
    return g;
  }

  private buildBoulders(): void {
    const list: THREE.BufferGeometry[] = [];
    let k = 100;
    // Down the foot of the walls, and out across the floor
    for (let i = 0; i < 62; i++) {
      const a = this.R() * 360;
      const p = polar(a, 22 + this.R() * 9);
      if (p.z > 0 && Math.abs(p.x) < 4.5) continue;
      const s = 0.4 + Math.pow(this.R(), 2) * 2.0;
      p.y = floorY(p.x, p.z) + s * 0.15;
      list.push(this.boulder(k++, p, s));
      if (s > 0.9) this.colliders.push({ box: new THREE.Box3(V(p.x - s * 0.62, p.y - 1, p.z - s * 0.62), V(p.x + s * 0.62, p.y + s * 0.6, p.z + s * 0.62)) });
    }
    // On the ledges, back against the wall mostly
    for (const l of LEDGES)
      for (let i = 0; i < 13; i++) {
        const a = l.a0 + 3 + this.R() * (l.a1 - l.a0 - 6);
        const e = ledgeMean(l, a);
        if (e > 30) continue;
        const p = polar(a, e + 0.8 + (1 - Math.pow(this.R(), 2.2)) * (31 - e));
        const s = 0.18 + Math.pow(this.R(), 2.5) * 0.95;
        p.y = ledgeTop(l, p.x, p.z) + s * 0.1;
        list.push(this.boulder(k++, p, s));
        if (s > 0.55) this.colliders.push({ box: new THREE.Box3(V(p.x - s * 0.6, p.y - 0.6, p.z - s * 0.6), V(p.x + s * 0.6, p.y + s * 0.55, p.z + s * 0.6)) });
      }
    // Up on the surface
    for (let i = 0; i < 90; i++) {
      const p = polar(this.R() * 360, 30 + this.R() * 34);
      const s = 0.3 + Math.pow(this.R(), 2.6) * 2.6;
      p.y = surfaceY(p.x, p.z) + s * 0.1;
      if (Math.abs(angleOf(p.x, p.z) - 13) < 9 && Math.hypot(p.x, p.z) < 52) continue;
      list.push(this.boulder(k++, p, s));
    }
    for (let i = 0; i < list.length; i += 13) this.rockGeo(this.merged(list.slice(i, i + 13)));
  }

  // ------------------------------------------------------------- what the grabber takes hold of

  /** Horns of rock out over the drops from the wall, and on the end of each the flesh. */
  private buildHorns(): GripSpot[] {
    const out: GripSpot[] = [];
    const horn = (deg: number, r: number, y: number, kind: GripKind, from: { r: number; y: number; deg?: number }, thick = 1): void => {
      const tip = polar(deg, r, y);
      const root = polar(from.deg ?? deg, from.r, from.y);
      const mid = root.clone().lerp(tip, 0.55);
      mid.y = Math.max(root.y, tip.y) + 1.6;
      const crook = tip.clone().add(V(0, 1.5, 0)).addScaledVector(polar(deg, 1), 0.5);
      const c = new THREE.CatmullRomCurve3([root, mid, crook, tip.clone().add(V(0, 0.35, 0))]);
      const g = tube(c, 40, 16, (u, a) => {
        const k = crag(u * 16 + deg * 3, a * 2.4 + 5);
        return thick * (1.75 - 1.32 * Math.pow(u, 0.7)) * (1 - k.out * 0.1) + 0.12 * Math.sin(u * 40 + a);
      });
      const m = mergeSeam(g);
      this.rockGeo(this.bareGeo(hard(m), undefined, (p) => 0.75 + 0.35 * fbm(p.x, p.y + p.z)));
      out.push({ at: tip, n: V(0, -1, 0), kind });
      this.shine(tip.clone().add(V(0, -0.8, 0)), 0xff4a8a, 9, 1.8);
    };
    horn(37, 19.8, 15.4, 'plain', { r: 34, y: 17.5 });
    horn(344, 19.2, 26.4, 'crust', { r: 33.5, y: 28.5 });
    horn(247, 19.8, 40.2, 'breath', { r: 34, y: 42.5 });
    // (the shy one's on the end of a root of rock hanging from the roof)
    {
      const c = new THREE.CatmullRomCurve3([polar(177, 21.2, ROOF + 1.4), polar(176, 20.6, 59), polar(177, 20.0, 56.8), SHY.clone().add(V(0, 0.3, 0))]);
      const g = mergeSeam(tube(c, 30, 14, (u, a) => 1.25 - 0.9 * Math.pow(u, 0.6) + 0.1 * Math.sin(u * 30 + a * 2) + 0.12 * Math.sin(a * 3 + u * 5)));
      this.rockGeo(this.bareGeo(hard(g)));
      out.push({ at: SHY.clone(), n: V(0, -1, 0), kind: 'shy' });
    }
    // (well round from the last one: let go of it and there's nothing between him and that)
    horn(33, 21.4, 60.8, 'plain', { r: 32.5, y: 60.5 }, 0.9);
    // Up on the surface, a great hook of it leaning out over the drop
    horn(12, 24.4, 74.6, 'plain', { r: 35, y: 66 }, 1.25);
    return out;
  }

  // ------------------------------------------------------------- light

  private shine(p: THREE.Vector3, color: number, r: number, k: number): void {
    this.lights.push({ p: p.clone(), c: new THREE.Color(color), r, k });
  }
  private static key(x: number, y: number, z: number): number {
    return (Math.floor(x / 10) + 20) * 10000 + (Math.floor(y / 10) + 20) * 100 + Math.floor(z / 10) + 20;
  }
  /** Points across the open mouth, for how much of the sky a place can see. */
  private sky: THREE.Vector3[] = [];
  private lightAt(p: THREE.Vector3, n: THREE.Vector3 | null, out: THREE.Color, dir?: THREE.Vector3): THREE.Color {
    if (!this.sky.length) {
      for (let s = -22; s <= 22; s += 11) for (let d = -2; d <= 25; d += 8.5) if (Math.hypot(s, d) < 25 && d > roofEdge(s) + 0.5) this.sky.push(edgeAt(s, d, TOP + 1.5));
      const K = SinkholeBuilder.key;
      for (const l of this.lights) {
        const seen = new Set<number>();
        for (let x = l.p.x - l.r; x < l.p.x + l.r + 10; x += 10)
          for (let y = l.p.y - l.r; y < l.p.y + l.r + 10; y += 10)
            for (let z = l.p.z - l.r; z < l.p.z + l.r + 10; z += 10) {
              const k = K(Math.min(x, l.p.x + l.r), Math.min(y, l.p.y + l.r), Math.min(z, l.p.z + l.r));
              if (seen.has(k)) continue;
              seen.add(k);
              const a = this.lit.get(k);
              if (a) a.push(l);
              else this.lit.set(k, [l]);
            }
      }
    }
    out.setRGB(0, 0, 0);
    dir?.set(0, 0, 0);
    const L = SinkholeBuilder.L;
    // ---- The sky, as much of it as there is up there
    if (p.y > TOP - 1.4 && Math.hypot(p.x, p.z) > 25) {
      const f = n ? 0.55 + 0.45 * n.y : 0.8;
      out.setRGB(0.5 * f, 0.5 * f, 0.72 * f);
      dir?.set(0, 1, 0);
    } else {
      let e = 0;
      for (const s of this.sky) {
        L.subVectors(s, p);
        const d2 = L.lengthSq();
        const d = Math.sqrt(d2);
        L.multiplyScalar(1 / d);
        const f = (45 * 2.05 * Math.max(0.05, L.y) * (n ? Math.max(0, (n.dot(L) + 0.3) / 1.3) : 0.6)) / (d2 + 60);
        e += f;
        dir?.addScaledVector(L, f);
      }
      // (under a ledge that hangs over it: only what comes in at the side)
      const deg = angleOf(p.x, p.z);
      for (const l of LEDGES) if (l.under > 0 && p.y < l.under + 0.5 && deg > l.a0 && deg < l.a1 && Math.hypot(p.x, p.z) > l.r) e *= 0.35;
      if (inTunnel(p.x, p.z) && p.z > 29 && p.y < 7) e *= Math.exp(-(p.z - 29) * 0.4);
      e = (e * 2.5) / (1 + e * 0.9);
      out.setRGB(0.4 * e, 0.52 * e, 0.86 * e);
    }
    for (const l of this.lit.get(SinkholeBuilder.key(p.x, p.y, p.z)) ?? []) {
      L.subVectors(l.p, p);
      const d2 = L.lengthSq();
      if (d2 > l.r * l.r) continue;
      if (l.r > 30 && inTunnel(p.x, p.z) && p.z > 33) continue;
      const u = 1 - d2 / (l.r * l.r);
      const d = Math.sqrt(d2);
      L.multiplyScalar(1 / Math.max(d, 1e-3));
      const soft = l.r > 30 ? 60 : 1 / 0.42;
      const f = ((u * u * soft * 0.42) / (soft * 0.42 + d2 * 0.42)) * l.k * (n ? Math.max(0, (n.dot(L) + 0.35) / 1.35) : 0.7);
      if (f <= 0) continue;
      out.r += l.c.r * f;
      out.g += l.c.g * f;
      out.b += l.c.b * f;
      dir?.addScaledVector(L, f);
    }
    return out;
  }
  private static readonly L = new THREE.Vector3();

  private layLight(): void {
    const p = V(0, 0, 0);
    const n = V(0, 0, 0);
    const d = V(0, 0, 0);
    const c = new THREE.Color();
    for (const b of this.bare) {
      const P = b.g.getAttribute('position') as THREE.BufferAttribute;
      const Nm = b.g.getAttribute('normal') as THREE.BufferAttribute;
      const C = b.g.getAttribute('color') as THREE.BufferAttribute;
      const bake = new Float32Array(P.count * 3);
      const moss = b.mat === this.rock ? new Float32Array(P.count) : null;
      const from = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) {
        p.fromBufferAttribute(P, i);
        n.fromBufferAttribute(Nm, i);
        // (the side of it that faces into the shaft, or up out of it)
        const deep = p.y < TOP - 1.5;
        const inward = deep ? n.x * -p.x + n.z * -p.z + n.y * 6 : n.y;
        const s = b.mat === this.rock && inward < 0 && !(deep && p.y > ROOF - 4 && n.y < 0) && Math.hypot(p.x, p.z) > 12 && inTunnel(p.x, p.z) === false ? -1 : 1;
        if (s < 0 && b.hit) n.negate();
        this.lightAt(p, n, c, d).toArray(bake, i * 3);
        if (b.mat === this.rock) this.stain(p, C, i);
        d.toArray(from, i * 3);
        // Moss on what faces up into the light
        if (moss && n.y > 0.35) moss[i] = smooth(0.35, 0.85, n.y) * (deep ? 0.52 : 0.16) + (deep ? 0.75 : 0.5) * fbm(p.x * 0.21, p.z * 0.21 + p.y * 0.1) + 0.12 * Math.min(1, bake[i * 3 + 1]);
      }
      if (moss) b.g.setAttribute('moss', new THREE.BufferAttribute(moss, 1));
      b.g.setAttribute('bake', new THREE.BufferAttribute(bake, 3));
      b.g.setAttribute('bakeDir', new THREE.BufferAttribute(from, 3));
      b.g.computeBoundingSphere();
      const m = new THREE.Mesh(b.g, b.mat);
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
      if (b.hit) this.shootables.push(m);
    }
    this.bare.length = 0;
    this.layStanding();
  }

  /** Its beds, each its own colour: rust, ochre, slate, a green one; darker where water's run down it. */
  private stain(p: THREE.Vector3, C: THREE.BufferAttribute, i: number): void {
    const a = Math.atan2(p.z, p.x);
    const cx = Math.cos(a) * 2.4;
    const cz = Math.sin(a) * 2.4;
    const q = (p.y + fbm(cx + 4, cz + p.y * 0.04) * 9 + fbm(p.x * 0.4, p.z * 0.4 + p.y * 0.5, 2) * 1.6) / 4.7 + 40;
    const f = q - Math.floor(q);
    const b0 = BEDS[(Math.floor(q) * 7) % BEDS.length];
    const b1 = BEDS[((Math.floor(q) + 1) * 7) % BEDS.length];
    const k = smooth(0.8, 1, f);
    const run = 1 - 0.42 * smooth(0.12, 0.42, fbm(a * 14 + 7, p.y * 0.05, 3)) * (p.y < TOP - 2 ? 1 : 0);
    const t = 0.86 * run;
    C.setXYZ(i, C.getX(i) * (b0[0] + (b1[0] - b0[0]) * k) * t, C.getY(i) * (b0[1] + (b1[1] - b0[1]) * k) * t, C.getZ(i) * (b0[2] + (b1[2] - b0[2]) * k) * t);
  }

  // ------------------------------------------------------------- what grows

  private standing: THREE.InstancedMesh[] = [];
  private layStanding(): void {
    const m = new THREE.Matrix4();
    const p = V(0, 0, 0);
    const c = new THREE.Color();
    for (const im of this.standing) {
      const a = new Float32Array(im.count * 3);
      im.geometry.computeBoundingBox();
      const up = im.geometry.boundingBox!.max.y * 0.6 + 0.05;
      const down = im.geometry.boundingBox!.min.y < -0.6;
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m);
        this.lightAt(p.set(0, down ? -0.5 : up, 0).applyMatrix4(m), null, c);
        c.toArray(a, i * 3);
      }
      im.geometry.setAttribute('stand', new THREE.InstancedBufferAttribute(a, 3));
    }
    this.standing.length = 0;
  }

  private inst(geo: THREE.BufferGeometry, mat: THREE.Material, list: { m: THREE.Matrix4; c?: THREE.Color }[], shadow = false): void {
    if (!list.length) return;
    // In lumps by where they are, so what's behind him isn't drawn
    const cells = new Map<string, typeof list>();
    for (const it of list) {
      const e = it.m.elements;
      const k = `${Math.floor(angleOf(e[12], e[14]) / 60)},${Math.floor(e[13] / 24)}`;
      const a = cells.get(k);
      if (a) a.push(it);
      else cells.set(k, [it]);
    }
    for (const l of cells.values()) {
      // (its own copy of the shape, sharing all of it: only the light on each is its own; laid at the end, once every light's in)
      const own = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(geo.attributes)) own.setAttribute(k, a);
      own.setIndex(geo.index);
      const im = new THREE.InstancedMesh(own, mat, l.length);
      this.standing.push(im);
      l.forEach((it, i) => {
        im.setMatrixAt(i, it.m);
        im.setColorAt(i, it.c ?? WHITE);
      });
      im.computeBoundingSphere();
      im.castShadow = shadow;
      im.receiveShadow = true;
      this.group.add(im);
    }
  }
  private put(p: THREE.Vector3, s: number, sy = s, yaw = this.R() * 6.28, n?: THREE.Vector3): THREE.Matrix4 {
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    if (n) q.premultiply(new THREE.Quaternion().setFromUnitVectors(UP, n));
    return new THREE.Matrix4().compose(p, q, V(s, sy, s));
  }
  /** A place on a ledge, `u` 0 at its lip .. 1 at the wall. */
  private onLedge(i: number, deg: number, u: number): THREE.Vector3 {
    const l = LEDGES[i];
    const e = Math.min(31, ledgeFace(l, deg, l.y).r + 0.35);
    const p = polar(deg, e + (Math.max(e + 0.5, wallFace(deg, l.y + 0.8).r - 0.4) - e) * u);
    return p.setY(ledgeTop(l, p.x, p.z));
  }
  private wallAt(deg: number, y: number): { p: THREE.Vector3; n: THREE.Vector3 } {
    const f = (a: number, h: number): THREE.Vector3 => polar((a + 360) % 360, wallFace((a + 360) % 360, h).r, h);
    const p = f(deg, y);
    const a = f(deg + 0.6, y).sub(f(deg - 0.6, y));
    const b = f(deg, y + 0.35).sub(f(deg, y - 0.35));
    const n = b.cross(a).normalize();
    if (n.x * p.x + n.z * p.z > 0) n.negate();
    return { p, n };
  }

  private buildGrowth(): void {
    const R = this.R;
    const tint = (h: number, s: number, l: number): THREE.Color => new THREE.Color().setHSL(h, s, l);
    // The low stuff: thick where there's light and water
    const ferns: { m: THREE.Matrix4; c?: THREE.Color }[] = [];
    const tufts: typeof ferns = [];
    const mounds: typeof ferns = [];
    const bulbs: typeof ferns = [];
    const caps: typeof ferns = [];
    const stood = [[14, 24.6, 10.2], [344, 23.6, 21], [261, 25.6, 23.3], [243, 24.6, 35], [177.5, 26, 46], [52, 24.4, 50]].map(([a, r, y]) => polar(a, r, y));
    const drop = (p: THREE.Vector3, k: number): void => {
      if (k < 0.34) ferns.push({ m: this.put(p, 0.55 + R() * 0.75), c: tint(R() < 0.6 ? 0.28 + R() * 0.12 : 0.86 + R() * 0.1, 0.5, 0.42) });
      else if (k < 0.72) tufts.push({ m: this.put(p, 0.6 + R() * 0.9), c: tint(0.2 + R() * 0.16, 0.45, 0.4) });
      else if (k < 0.93) mounds.push({ m: this.put(p.clone().add(V(0, -0.08, 0)), 0.3 + R() * 0.6), c: tint(R() < 0.6 ? 0.24 + R() * 0.12 : 0.9, 0.42, 0.34) });
      else {
        const hue = [0x4ae0d0, 0xffb060, 0xc080ff][Math.floor(R() * 3)];
        const it = { m: this.put(p, 0.6 + R() * 0.45), c: new THREE.Color(hue) };
        if (stood.some((q) => Math.abs(q.y - p.y) < 3 && Math.hypot(q.x - p.x, q.z - p.z) < 3.2)) return;
        bulbs.push(it);
        this.shine(p.clone().add(V(0, 0.7, 0)), hue, 4.5, 0.8);
      }
    };
    LEDGES.forEach((l, i) => {
      for (let k = 0; k < 120; k++) {
        const a = l.a0 + 2.5 + R() * (l.a1 - l.a0 - 5);
        if (ledgeMean(l, a) > 29) continue;
        // (in drifts, not sown evenly)
        const p = this.onLedge(i, a, R() < 0.35 ? R() * 0.08 : R());
        if (fbm(p.x * 0.35, p.z * 0.35 + i * 9) < -0.12) continue;
        if (DENS.some((d) => Math.abs(d.a - a) < 6 && Math.abs(d.y - l.y) < 4 && Math.hypot(p.x, p.z) > 27)) continue;
        drop(p, R());
      }
    });
    for (let k = 0; k < 330; k++) {
      const p = polar(R() * 360, 6 + R() * 24);
      const w = Math.hypot(p.x - POOL.x, p.z - POOL.z);
      if (w < POOL.r + 0.6 || (p.z > 12 && Math.abs(p.x) < 2.6)) continue;
      if (fbm(p.x * 0.22, p.z * 0.22 + 4) < -0.05) continue;
      drop(p.setY(floorY(p.x, p.z)), R());
    }
    for (let k = 0; k < 160; k++) {
      const p = polar(R() * 360, 30 + R() * 26);
      if (fbm(p.x * 0.12, p.z * 0.12) < 0) continue;
      p.y = surfaceY(p.x, p.z);
      (R() < 0.6 ? tufts : mounds).push({ m: this.put(p, 0.5 + R() * 0.8), c: new THREE.Color().setHSL(0.09 + R() * 0.08, 0.4, 0.4) });
    }
    this.inst(fernGeometry(), this.frond, ferns);
    this.inst(tuftGeometry(), this.leaf, tufts);
    this.inst(moundGeometry(), this.leafy, mounds);
    this.inst(bulbStalk(), this.bio, bulbs);

    // ---- Great mushrooms, in stands: over the pool's far bank, and up on the dark ledges
    const spots: [number, number, number, number][] = [
      // ledge (-1 the floor), angle, how far back, how big
      [-1, 236, 22, 1.5], [-1, 247, 25, 1.1], [-1, 224, 25.5, 0.9], [-1, 318, 24, 1.25], [-1, 327, 27, 0.85], [-1, 196, 23, 1.2], [-1, 187, 27, 0.8], [-1, 73, 27, 0.7],
      [0, 44, 0.8, 0.62], [1, 336, 0.82, 0.8], [1, 331, 0.55, 0.45], [3, 262, 0.75, 0.6], [4, 236, 0.8, 0.85], [4, 230, 0.6, 0.45], [5, 150, 0.45, 0.95], [5, 146, 0.8, 0.6], [5, 171, 0.86, 0.8], [6, 48, 0.8, 0.7]
    ];
    const shrooms = [0, 1, 2].map((v) => giantMushroom(v));
    const by: { m: THREE.Matrix4; c?: THREE.Color }[][] = [[], [], []];
    spots.forEach(([i, a, back, s], k) => {
      const v = k % 3;
      const p = i < 0 ? polar(a, back) : this.onLedge(i, a, back);
      if (i < 0) p.y = floorY(p.x, p.z);
      p.y -= 0.12;
      const hue = [0x58d8e8, 0xd070e0, 0x70a0ff, 0xf0a060][(k + (i > 3 ? 1 : 0)) % 4];
      by[v].push({ m: this.put(p, s), c: new THREE.Color(hue).lerp(WHITE, 0.25) });
      const h = shrooms[v].h * s;
      this.shine(p.clone().add(V(0, h * 0.7, 0)), hue, 8 + s * 4, 2.2 * s);
      const st = shrooms[v].stem * s * 0.8;
      this.colliders.push({ box: new THREE.Box3(V(p.x - st, p.y - 0.5, p.z - st), V(p.x + st, p.y + h * 0.8, p.z + st)) });
    });
    by.forEach((l, v) => this.inst(shrooms[v].geo, this.bio, l, true));

    // ---- Shelves of fungus up the walls
    const plates: { m: THREE.Matrix4; c?: THREE.Color }[][] = [[], [], [], [], []];
    for (let k = 0; k < 84; k++) {
      const a = R() * 360;
      const y = 3 + Math.pow(R(), 1.2) * 54;
      if (DENS.some((d) => Math.abs(d.a - a) < 7 && Math.abs(d.y - y) < 4)) continue;
      const at = this.wallAt(a, y);
      const s = 0.7 + R() * 1.5;
      const hue = [0x50c8e0, 0x60e0b8, 0xb888ff, 0xffa868][Math.floor(R() * 4)];
      const got = shelfClump((du, dv) => this.wallAt(a + (du / 32) * 57.3, y + dv), s);
      for (const g of got) plates[g.v].push({ m: g.m, c: new THREE.Color(hue).lerp(WHITE, 0.2) });
      if (got.length) this.shine(at.p.clone().addScaledVector(at.n, 0.8), hue, 6, 1.1);
    }
    plates.forEach((l, v) => this.inst(shelfPlate(v), this.bio, l));

    // ---- Caps along the foot of the rock, crystals out of it on the dark side
    for (let k = 0; k < 70; k++) {
      const i = Math.floor(R() * LEDGES.length);
      const l = LEDGES[i];
      const a = l.a0 + 4 + R() * (l.a1 - l.a0 - 8);
      if (ledgeMean(l, a) > 28) continue;
      const p = this.onLedge(i, a, 0.86 + R() * 0.12);
      const hue = [0x58d0e8, 0xffb070, 0xb890ff][i % 3];
      caps.push({ m: this.put(p, 1 + R() * 1.4), c: new THREE.Color(hue) });
      if (k % 2) this.shine(p.clone().add(V(0, 0.4, 0)), hue, 3.6, 0.7);
    }
    this.inst(capCluster(0), this.bio, caps);
    const crystal = air(shaded(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.15 })), { lum: true, own: true });
    const gems: { m: THREE.Matrix4; c?: THREE.Color }[][] = [[], []];
    for (const [a, y, s] of [[212, 38, 1.3], [218, 41.5, 0.9], [224, 45, 1.6], [150, 51, 1.4], [178, 49, 0.9], [205, 26, 1.8], [193, 17, 1.5], [170, 31, 2.0], [152, 14, 1.1], [240, 49, 1.7], [130, 40, 1.8]] as const) {
      const at = this.wallAt(a, y);
      const hue = y > 34 ? 0xa070ff : 0x5090ff;
      gems[Math.round(y) % 2].push({ m: this.put(at.p.clone().addScaledVector(at.n, -0.25), s, s, R() * 6, at.n), c: new THREE.Color(hue) });
      this.shine(at.p.clone().addScaledVector(at.n, 0.9 * s), hue, 8, 2.1);
    }
    gems.forEach((l, v) => this.inst(crystalCluster(v), crystal, l));
  }

  /** Roots, vines and rags of moss: thick over the roof's broken edge, off the ledges' lips, up the walls. */
  private buildRoots(): void {
    const R = this.R;
    // A few kinds of strand, a metre long, hanging from the origin
    const strand = (v: number): THREE.BufferGeometry => {
      const q = rng(300 + v);
      const parts: THREE.BufferGeometry[] = [];
      const c = new THREE.CatmullRomCurve3([V(0, 0.06, 0), V((q() - 0.5) * 0.05, -0.3, (q() - 0.5) * 0.05), V((q() - 0.5) * 0.09, -0.65, (q() - 0.5) * 0.09), V((q() - 0.5) * 0.05, -1, 0)]);
      parts.push(part(tube(c, 12, 5, (u) => 0.014 * (1.1 - u * 0.75)), (p, k) => void k.setRGB(0.3, 0.24, 0.22).multiplyScalar(0.8 + 0.5 * Math.sin(p.y * 40) * 0.2), 0));
      if (v > 0)
        for (let k = 0; k < 16; k++) {
          const u = 0.1 + q() * 0.88;
          const at = c.getPointAt(u);
          const a = q() * 6.28;
          const l = 0.05 + q() * 0.05;
          const g = new THREE.PlaneGeometry(0.02, l, 1, 2);
          g.translate(0, -l / 2, 0);
          g.rotateX(0.5 + q() * 0.6);
          g.rotateY(a);
          g.translate(at.x, at.y, at.z);
          parts.push(part(g, (_p, k2) => void k2.setRGB(0.32, 0.5, 0.36), v === 2 && k % 4 === 0 ? 1.1 : 0));
        }
      return whole(parts);
    };
    const kinds = [strand(0), strand(1), strand(2)];
    const lists: { m: THREE.Matrix4; c?: THREE.Color }[][] = [[], [], []];
    const hang = (p: THREE.Vector3, len: number, w = 1): void => {
      const k = Math.floor(R() * 3);
      lists[k].push({ m: new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, R() * 6), V(len * w * 0.55, len, len * w * 0.55)), c: new THREE.Color().setHSL(0.28 + R() * 0.15, 0.25, 0.6 + R() * 0.3) });
    };
    for (let k = 0; k < 420; k++) {
      const s = -25 + R() * 50;
      const e = roofEdge(s);
      if (Math.abs(e) > Math.sqrt(26 * 26 - Math.min(675, s * s))) continue;
      const d = e - R() * R() * 3;
      hang(edgeAt(s, d, roofUnder(s, d).y + 0.3), 1.6 + Math.pow(R(), 2.2) * 11);
    }
    for (let k = 0; k < 260; k++) {
      const a = R() * 360;
      const f = wallFace(a, TOP - 1.6);
      const p = polar(a, f.r - 0.05);
      if (roofed(p.x, p.z)) continue;
      hang(p.setY(TOP - 1.9), 1.5 + Math.pow(R(), 2) * 9);
    }
    for (const l of LEDGES)
      for (let k = 0; k < 46; k++) {
        const a = l.a0 + 1 + R() * (l.a1 - l.a0 - 2);
        const f = ledgeFace(l, a, l.y - 0.4);
        if (f.r > 31) continue;
        hang(polar(a, f.r - 0.08, l.y - 0.2), 0.8 + Math.pow(R(), 2) * 4.5);
      }
    const vine = air(shaded(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })), { lum: true, own: true });
    kinds.forEach((g, i) => this.inst(g, vine, lists[i]));
    // The thick ones: great roots of whatever stood up there, down the walls and across the roof
    const list: THREE.BufferGeometry[] = [];
    const root = (pts: THREE.Vector3[], r: number, seed: number): void => {
      const c = new THREE.CatmullRomCurve3(pts);
      const g = mergeSeam(tube(c, Math.round(c.getLength() * 2.2), 7, (u, a) => r * (1.05 - u * 0.8) * (1 + 0.16 * Math.sin(a * 3 + u * 26 + seed)) + 0.02 * Math.sin(u * 90 + seed)));
      list.push(this.rooty(g, seed));
    };
    for (let k = 0; k < 26; k++) {
      const a0 = (k / 26) * 360 + R() * 9;
      const pts: THREE.Vector3[] = [];
      let a = a0;
      const n = 5 + Math.floor(R() * 7);
      let y = TOP - 0.2;
      for (let i = 0; i < n; i++) {
        const f = this.wallAt((a + 360) % 360, y);
        pts.push(f.p.addScaledVector(f.n, 0.12));
        a += (R() - 0.5) * 9;
        y -= 2 + R() * 2.6;
      }
      root(pts, 0.16 + R() * 0.26, k);
    }
    for (let k = 0; k < 16; k++) {
      const s = -22 + (k / 15) * 44 + R() * 2;
      const e = roofEdge(s);
      const lie = (d: number, h: number): THREE.Vector3 => { const q = edgeAt(s, d); return q.setY(surfaceY(q.x, q.z) + h); };
      const pts = [lie(e - 6, -0.25), lie(e - 4, 0.02), lie(e - 2, 0.06), lie(e - 0.4, 0.05), edgeAt(s, e + 0.75, TOP - 1.3), edgeAt(s + (R() - 0.5) * 3, e + 0.5, ROOF - 0.5), edgeAt(s + (R() - 0.5) * 5, e - 1.5 - R() * 3, ROOF - 3 - R() * 3), edgeAt(s + (R() - 0.5) * 6, e - 2 - R() * 4, ROOF - 6 - R() * 7)];
      root(pts, 0.13 + R() * 0.17, k + 50);
    }
    this.rockGeo(this.merged(list), false, this.loose);
  }
  private rooty(g: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
    const c = this.bareGeo(g);
    const col = c.getAttribute('color') as THREE.BufferAttribute;
    const p = c.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < col.count; i++) {
      const k = 0.7 + 0.5 * fbm(p.getX(i) * 3 + seed, p.getY(i) * 2);
      col.setXYZ(i, 0.42 * k, 0.33 * k, 0.29 * k);
    }
    return c;
  }

  /** The bones of what fell in once: its ribs over the way in from the cave, its skull by the pool. */
  private buildBones(): void {
    const B = leviathan((x, z) => {
      const p = V(x, 0, z).applyAxisAngle(UP, -0.35).add(V(-1, 0, 21));
      return floorY(p.x, p.z);
    });
    const g = B.geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
    const m = new THREE.Matrix4().makeRotationY(-0.35).setPosition(-1, 0, 21);
    g.applyMatrix4(m);
    this.rockGeo(this.merged([g]), true, this.loose);
    for (const f of B.feet) {
      const p = V(f.x, 0, f.z).applyMatrix4(m);
      const r = f.r * 0.85;
      this.colliders.push({ box: new THREE.Box3(V(p.x - r, -1, p.z - r), V(p.x + r, floorY(p.x, p.z) + f.h, p.z + r)) });
    }
  }

  // ------------------------------------------------------------- the mat over the hole

  private buildMat(): SinkExtras['mat'] {
    const group = new THREE.Group();
    const at = HOLE.clone().addScaledVector(SUN, -3.6);
    group.position.copy(at);
    const R = rng(77);
    const list: THREE.BufferGeometry[] = [];
    const a1 = V(SUN.y, -SUN.x, 0).normalize();
    const a2 = new THREE.Vector3().crossVectors(SUN, a1);
    const on = (a: number, r: number, h = 0): THREE.Vector3 => V(0, 0, 0).addScaledVector(a1, Math.cos(a) * r).addScaledVector(a2, Math.sin(a) * r).addScaledVector(SUN, h);
    // Woven: ropes of it across each other every way, and a plug of moss behind
    for (let k = 0; k < 34; k++) {
      const a = R() * 6.28;
      const b = a + Math.PI + (R() - 0.5) * 1.6;
      const r = 3.0 + R() * 0.8;
      const c = new THREE.CatmullRomCurve3([on(a, r, 0.7), on(a + 0.3, r * 0.5, -0.2 - R() * 0.5), on(b + 0.3, r * 0.4, -0.25 - R() * 0.5), on(b, r, 0.7)]);
      list.push(this.rooty(mergeSeam(tube(c, 20, 6, (u, q) => (0.09 + (k % 4) * 0.045) * (1 + 0.2 * Math.sin(q * 2 + u * 22)))), k));
    }
    // The knots it hangs by: let down out of it on cords, where they can be seen from under it
    const hangs = ([[0.4, 1.7, 3.3], [2.6, 1.5, 2.5], [4.6, 1.8, 4.0]] as const).map(([a, r, drop]) => {
      const top = on(a, r, -0.2);
      const end = top.clone().add(V(0, -drop, 0));
      list.push(this.rooty(mergeSeam(tube(new THREE.CatmullRomCurve3([top, top.clone().add(V(0.12, -drop * 0.4, 0.08)), end.clone().add(V(-0.08, drop * 0.25, 0)), end.clone().add(V(0, 0.3, 0))]), 16, 7, (u, q) => 0.1 * (1 + 0.25 * Math.sin(q * 3 + u * 20)) + 0.16 * Math.pow(u, 6))), 3));
      return end;
    });
    const plug = new THREE.CircleGeometry(3.1, 28, 0, Math.PI * 2);
    const pp = plug.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) {
      const q = on(Math.atan2(pp.getY(i), pp.getX(i)), Math.hypot(pp.getX(i), pp.getY(i)), 0.25 + R() * 0.25);
      pp.setXYZ(i, q.x, q.y, q.z);
    }
    plug.computeVertexNormals();
    list.push(this.rooty(plug, 5));
    for (let k = 0; k < 40; k++) {
      const p = on(R() * 6.28, R() * 2.8, -0.3);
      const c = new THREE.CatmullRomCurve3([p, p.clone().add(V((R() - 0.5) * 0.4, -0.8, 0)), p.clone().add(V((R() - 0.5) * 0.6, -1.4 - R() * 1.6, (R() - 0.5) * 0.4))]);
      list.push(this.rooty(mergeSeam(tube(c, 8, 4, (u) => 0.035 * (1 - u * 0.8))), k));
    }
    const g = this.merged(list);
    const n = g.getAttribute('position').count;
    const bake = new Float32Array(n * 3).fill(0.12);
    const c = new THREE.Color();
    this.lightAt(at.clone().add(V(0, -1, 0)), null, c);
    for (let i = 0; i < n; i++) c.toArray(bake, i * 3);
    g.setAttribute('bake', new THREE.BufferAttribute(bake, 3));
    const bd = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) bd[i * 3 + 1] = -1;
    g.setAttribute('bakeDir', new THREE.BufferAttribute(bd, 3));
    const m = new THREE.Mesh(g, this.loose);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    // Swollen, lit from inside
    const knots = hangs.map((end, i) => {
      const geo = new THREE.IcosahedronGeometry(0.62, 4);
      const p = geo.getAttribute('position') as THREE.BufferAttribute;
      const v = V(0, 0, 0);
      for (let k = 0; k < p.count; k++) {
        v.fromBufferAttribute(p, k);
        const s = 1 + 0.22 * Math.sin(v.x * 9 + i) * Math.sin(v.y * 8) + 0.12 * Math.sin(v.z * 17);
        p.setXYZ(k, v.x * s, v.y * s * 1.25, v.z * s);
      }
      geo.computeVertexNormals();
      const k = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: 0xa84a20, emissive: 0xff7a20, emissiveIntensity: 1.5, roughness: 0.25, clearcoat: 0.8 }));
      k.position.copy(end);
      k.add(glowSprite(0xff7a20, 3.4, 0.55));
      group.add(k);
      return { mesh: k, at: at.clone().add(k.position), hp: 3 };
    });
    this.group.add(group);
    return { group, knots };
  }

  // ------------------------------------------------------------- eggs, eyes

  private buildEggs(): SinkExtras['eggs'] {
    const out: SinkExtras['eggs'] = [];
    const shell = new THREE.MeshPhysicalMaterial({ color: 0xe8b0a0, emissive: 0xc04a20, emissiveIntensity: 0.5, roughness: 0.18, clearcoat: 1, transparent: true, opacity: 0.72 });
    const yolk = new THREE.MeshBasicMaterial({ color: 0xff9a50, toneMapped: false });
    const add = (deg: number, y: number, n: number): void => {
      for (let k = 0; k < n; k++) {
        const at = this.wallAt(deg + (k - n / 2) * 0.9 + this.R() * 0.4, y + (this.R() - 0.5) * 0.8);
        const g = new THREE.Group();
        const s = 0.2 + this.R() * 0.07;
        const e = new THREE.SphereGeometry(s, 18, 14);
        e.scale(1, 1.4, 1);
        const inner = new THREE.Mesh(new THREE.SphereGeometry(s * 0.5, 12, 8), yolk);
        g.add(inner, new THREE.Mesh(e, shell));
        g.position.copy(at.p).addScaledVector(at.n, 0.1);
        g.quaternion.setFromUnitVectors(UP, at.n.clone().add(V(0, 0.7, 0)).normalize());
        this.group.add(g);
        out.push({ mesh: g, at: g.position.clone(), eaten: false });
      }
      const at = this.wallAt(deg, y);
      this.shine(at.p.addScaledVector(at.n, 0.6), 0xff8040, 4.5, 1.1);
    };
    add(17, 11.9, 4);
    add(328, 22.7, 4);
    add(287, 25, 3);
    add(243, 36.8, 4);
    add(178, 47.8, 4);
    add(34, 51.8, 4);
    return out;
  }

  private buildEyes(): SinkExtras['eyes'] {
    const out: SinkExtras['eyes'] = [];
    const g = new THREE.SphereGeometry(0.075, 10, 8);
    const m = [0xffd23a, 0x9aff5a, 0xff6a4a].map((c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false }));
    DENS.forEach((d, i) => {
      if (i < 1) return;
      const f = wallMean(d.a, d.y) + d.deep * 0.55;
      const e = new THREE.Group();
      const gap = 0.16 + this.R() * 0.12;
      for (const s of i % 3 === 0 ? [-1.5, -0.5, 0.5, 1.5] : [-1, 1]) {
        const o = new THREE.Mesh(g, m[i % 3]);
        o.position.set(s * gap, i % 3 === 0 ? Math.abs(s) * 0.1 : 0, 0);
        o.scale.set(1, 0.7, 0.6);
        e.add(o);
      }
      e.position.copy(polar(d.a, f, d.y - 0.2));
      e.lookAt(0, d.y, 0);
      this.group.add(e);
      out.push({ obj: e, at: e.position.clone() });
    });
    return out;
  }

  // ------------------------------------------------------------- water

  /** Water over the rim, falling the whole height of it into the pool, and the mist it throws up. */
  private buildFalls(clocks: THREE.ShaderMaterial[]): SinkExtras['falls'] {
    const deg = 281;
    const lip = polar(deg, wallFace(deg, TOP - 1.6).r - 0.2, TOP - 0.6);
    const foot = polar(deg, 18.6, POOL.y);
    const out = polar(deg, -1);
    const side = V(-out.z, 0, out.x);
    // Its arc: out over the edge, and down
    const H = lip.y - foot.y;
    const run = Math.hypot(lip.x - foot.x, lip.z - foot.z);
    const at = (u: number): THREE.Vector3 => lip.clone().addScaledVector(out, run * Math.pow(u, 0.42)).setY(lip.y - H * u);
    const layers = 3;
    const pos: number[] = [];
    const uv: number[] = [];
    const lay: number[] = [];
    const idx: number[] = [];
    const N = 70;
    const M = 14;
    for (let l = 0; l < layers; l++) {
      const b = pos.length / 3;
      for (let j = 0; j <= N; j++) {
        const u = j / N;
        const c = at(u * u * 0.4 + u * 0.6).addScaledVector(out, l * (0.25 + u * 0.55) - 0.2);
        const w = 1.7 + u * 1.5 + l * 0.35;
        for (let i = 0; i <= M; i++) {
          const s = (i / M) * 2 - 1;
          const bow = (1 - s * s) * (0.35 + u * 0.5);
          pos.push(c.x + side.x * s * w + out.x * bow, c.y, c.z + side.z * s * w + out.z * bow);
          uv.push(s, H - (c.y - foot.y));
          lay.push(l);
        }
      }
      for (let j = 0; j < N; j++)
        for (let i = 0; i < M; i++) {
          const a = b + j * (M + 1) + i;
          idx.push(a, a + 1, a + M + 1, a + 1, a + M + 2, a + M + 1);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('lay', new THREE.Float32BufferAttribute(lay, 1));
    g.setIndex(idx);
    const water = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFog: { value: new THREE.Vector3() }, uDens: { value: 0 } },
      vertexShader: `attribute float lay; varying vec2 vQ; varying float vL; varying float vY; varying float vD;
        uniform float uT;
        void main(){ vQ = uv; vL = lay; vY = position.y; vec3 p = position;
          p.xz += sin(uv.y * 0.6 - uT * 5.0 + lay * 2.0 + uv.x * 3.0) * 0.06 * min(1.0, uv.y * 0.05);
          vec4 mv = viewMatrix * vec4(p, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uT; uniform vec3 uFog; uniform float uDens; varying vec2 vQ; varying float vL; varying float vY; varying float vD;
        ${NOISE}
        void main(){
          // (falling faster the further it's come)
          float d = sqrt(vQ.y + 0.6);
          float x = vQ.x * (2.6 + vL) + vL * 7.0;
          float a = fb(vec2(x * 1.6, d * 2.1 - uT * 2.6));
          float b = vn(vec2(x * 7.0, d * 3.4 - uT * 4.4 + 9.0));
          float s = smoothstep(0.3, 0.72, a * 0.75 + b * 0.38);
          float edge = 1.0 - smoothstep(0.62, 1.0, abs(vQ.x) + (vn(vec2(d * 6.0 - uT * 5.0, vL * 5.0)) - 0.5) * 0.45);
          // Torn to rags as it comes down
          float rag = smoothstep(0.0, 0.5, a + 0.42 - vQ.y * 0.006);
          vec3 shade = mix(vec3(0.20, 0.30, 0.42), vec3(0.62, 0.74, 0.86), s);
          float sun = smoothstep(47.0, 60.0, vY);
          vec3 c = mix(shade * 0.72, vec3(1.0, 0.95, 0.84) * (0.55 + s * 0.6), sun);
          c += vec3(0.10, 0.16, 0.2) * smoothstep(14.0, 0.0, vY);
          float al = edge * rag * (0.26 + 0.62 * s) * (vL > 1.5 ? 0.55 : 1.0);
          float f = 1.0 - exp(-uDens * uDens * vD * vD);
          gl_FragColor = vec4(mix(c, uFog, f * 0.75), al * (1.0 - f * 0.45));
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const m = new THREE.Mesh(g, water);
    m.renderOrder = 3;
    m.frustumCulled = false;
    this.group.add(m);
    clocks.push(water);
    // ---- The stream feeding it, up on the surface; the pool it falls in
    const pool = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFog: { value: new THREE.Vector3() }, uDens: { value: 0 }, uFoot: { value: foot } },
      vertexShader: 'varying vec3 vP; varying float vD; void main(){ vP = position; vec4 mv = viewMatrix * vec4(position, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `uniform float uT; uniform vec3 uFog; uniform float uDens; uniform vec3 uFoot; varying vec3 vP; varying float vD;
        ${NOISE}
        void main(){
          vec2 q = vP.xz;
          vec2 o = q - uFoot.xz; float r = length(o);
          float ring = sin(r * 3.4 - uT * 7.0) * exp(-r * 0.16);
          vec2 w = vec2(vn(q * 1.9 + uT * 0.6), vn(q * 1.9 - uT * 0.5 + 7.0)) - 0.5 + (vec2(vn(q * 5.0 + uT), vn(q * 5.0 - uT + 3.0)) - 0.5) * 0.6;
          vec3 N = normalize(vec3(w.x * 0.32 + o.x / max(r, 0.2) * ring * 0.2, 1.0, w.y * 0.32 + o.y / max(r, 0.2) * ring * 0.2));
          vec3 V = normalize(vP - cameraPosition); vec3 R = reflect(V, N);
          float fr = 0.06 + 0.94 * pow(1.0 - max(dot(-V, N), 0.0), 4.0);
          // The open sky up there, seen in it where it is
          vec2 up = q + R.xz / max(R.y, 0.08) * 66.0;
          float d = dot(up, vec2(${Math.cos(OPEN).toFixed(3)}, ${Math.sin(OPEN).toFixed(3)}));
          float open = smoothstep(3.0, 7.0, d) * (1.0 - smoothstep(23.0, 30.0, length(up)));
          vec3 c = mix(vec3(0.03, 0.10, 0.12), vec3(0.05, 0.08, 0.13), fr) + open * fr * vec3(0.95, 0.88, 0.85) * 0.95 + open * 0.05;
          c += vec3(1.0, 0.9, 0.75) * pow(max(dot(R, vec3(${SUN.x.toFixed(3)}, ${SUN.y.toFixed(3)}, ${SUN.z.toFixed(3)})), 0.0), 220.0) * 0.8;
          // Foam where the falls land, breaking up and drifting out
          float foam = smoothstep(0.35, 0.8, fb(q * 1.7 - o / max(r, 0.3) * uT * 1.1) + 0.75 - r * 0.17);
          c = mix(c, vec3(0.72, 0.82, 0.9) * 0.8, foam * 0.85);
          float f = 1.0 - exp(-uDens * uDens * vD * vD);
          gl_FragColor = vec4(mix(c, uFog, f), 0.9);
        }`,
      transparent: true,
      depthWrite: false
    });
    const pg = new THREE.CircleGeometry(POOL.r + 5, 48);
    pg.rotateX(-Math.PI / 2);
    pg.translate(POOL.x, POOL.y, POOL.z);
    const pm = new THREE.Mesh(pg, pool);
    pm.renderOrder = 2;
    this.group.add(pm);
    clocks.push(pool);
    // ---- Mist: soft puffs rolling out from the foot of it, and drifting up beside it
    const n = 46;
    const mp = new Float32Array(n * 3);
    const ms = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const hi = i % 3 === 0;
      mp.set([foot.x + (this.R() - 0.5) * 5, hi ? 2 + this.R() * 34 : 0.4, foot.z + (this.R() - 0.5) * 5], i * 3);
      ms.set([this.R() * 100, hi ? 7 + this.R() * 5 : 5 + this.R() * 4], i * 2);
    }
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
    mg.setAttribute('sd', new THREE.BufferAttribute(ms, 2));
    const mist = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uScale: { value: 1 }, uFoot: { value: foot } },
      vertexShader: `attribute vec2 sd; uniform float uT; uniform float uScale; uniform vec3 uFoot; varying float vA; varying float vS; varying float vY;
        void main(){ float t = fract(uT * 0.09 + sd.x * 0.137); vec3 p = position;
          vec2 o = p.xz - uFoot.xz; p.xz += normalize(o + 0.01) * t * (p.y < 1.0 ? 9.0 : 2.5); p.y += t * (p.y < 1.0 ? 2.6 : 5.0) ;
          vec4 mv = viewMatrix * vec4(p, 1.0); float d = -mv.z; vS = sd.x; vY = p.y;
          vA = sin(t * 3.1416) * smoothstep(1.5, 6.0, d);
          gl_PointSize = min(sd.y * (0.6 + t) * uScale / max(d, 0.5), 700.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform float uT; varying float vA; varying float vS; varying float vY;
        ${NOISE}
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = length(q); if (r > 1.0) discard;
          float k = pow(1.0 - r, 1.4) * (0.35 + 0.9 * fb(q * 1.6 + vS + uT * 0.1));
          gl_FragColor = vec4(mix(vec3(0.42, 0.55, 0.68), vec3(0.95, 0.86, 0.74), smoothstep(20.0, 52.0, vY)), k * vA * 0.15); }`,
      transparent: true,
      depthWrite: false
    });
    const pts = new THREE.Points(mg, mist);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    pts.onBeforeRender = (r) => void (mist.uniforms.uScale.value = r.domElement.height);
    this.group.add(pts);
    clocks.push(mist);
    // The spout: the stream's bed, a trough of rock out over the edge
    const list = [0, 1, 2, 3, 4, 5].map((k) => this.boulder(700 + k, lip.clone().addScaledVector(side, (k % 2 ? 1 : -1) * (2.0 + (k % 3) * 0.35)).addScaledVector(out, -1.6 + Math.floor(k / 2) * 0.9).add(V(0, 0.1, 0)), 0.8 + (k % 3) * 0.25));
    this.rockGeo(this.merged(list));
    const sg = new THREE.PlaneGeometry(3.2, 34, 4, 30);
    sg.rotateX(-Math.PI / 2);
    sg.rotateY(Math.atan2(out.x, out.z));
    const sp = sg.getAttribute('position') as THREE.BufferAttribute;
    const c0 = lip.clone().addScaledVector(out, -17);
    for (let i = 0; i < sp.count; i++) {
      const x = sp.getX(i) + c0.x;
      const z = sp.getZ(i) + c0.z;
      sp.setXYZ(i, x, Math.max(lip.y + 0.1, surfaceY(x, z) + 0.05), z);
    }
    const stream = pool.clone();
    stream.uniforms.uFoot.value = lip.clone().addScaledVector(out, -300);
    const sm = new THREE.Mesh(sg, stream);
    sm.renderOrder = 2;
    this.group.add(sm);
    clocks.push(stream);
    return { foot, top: lip };
  }

  // ------------------------------------------------------------- the light in the air

  /** Sheets of light standing in the air along the way it falls: `at` where each comes down, how wide, how long. */
  private shafts(at: { p: THREE.Vector3; w: number; l: number; k: number }[], strength: number): THREE.ShaderMaterial {
    const base = new THREE.PlaneGeometry(1, 1, 1, 10);
    base.translate(0, 0.5, 0);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('foot', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => [b.p.x, b.p.y, b.p.z])), 3));
    g.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(at.flatMap((b) => [b.w, b.l, b.k])), 3));
    g.instanceCount = at.length;
    const m = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uK: { value: strength }, uSun: { value: SUN } },
      vertexShader: `attribute vec3 foot; attribute vec3 size; uniform vec3 uSun; varying vec2 vQ; varying float vF; varying float vS; varying float vY; varying float vK;
        void main(){ vec3 at = foot + uSun * position.y * size.y; vec3 eye = at - cameraPosition;
          vec3 side = normalize(cross(uSun, eye)); vec3 p = at + side * position.x * size.x;
          vQ = vec2(position.x * 2.0, position.y); vS = foot.x * 0.7 + foot.z * 1.3; vY = p.y; vK = size.z;
          // (edge on to him, or right by his eye, there's nothing of it to see)
          vec3 along = uSun * dot(eye, uSun); vF = smoothstep(0.5, 7.0, length(eye - along));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `uniform float uT; uniform float uK; varying vec2 vQ; varying float vF; varying float vS; varying float vY; varying float vK;
        ${NOISE}
        void main(){
          float a = pow(max(1.0 - vQ.x * vQ.x, 0.0), 1.6);
          a *= 0.4 + 0.9 * vn(vec2(vQ.x * 2.4 + vS, uT * 0.05 + vS * 3.0));
          a *= 0.62 + 0.55 * fb(vec2(vQ.x * 1.4 + vS, vQ.y * 5.0 - uT * 0.04));
          a *= smoothstep(0.0, 0.1, vQ.y) * (1.0 - smoothstep(0.78, 1.0, vQ.y));
          a *= mix(0.55, 1.15, smoothstep(0.0, 60.0, vY));
          gl_FragColor = vec4(mix(vec3(1.0, 0.80, 0.56), vec3(1.0, 0.93, 0.82), smoothstep(5.0, 60.0, vY)) * a * vF * uK * vK, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.group.add(mesh);
    return m;
  }

  private buildBeams(clocks: THREE.ShaderMaterial[]): { beam1: THREE.ShaderMaterial; beam2: THREE.ShaderMaterial } {
    const R = rng(12);
    const at: { p: THREE.Vector3; w: number; l: number; k: number }[] = [];
    for (let k = 0; k < 34; k++) {
      const s = -20 + R() * 40;
      const d = roofEdge(s) + 0.6 + Math.pow(R(), 1.4) * 19;
      if (Math.hypot(s, d) > 25.5) continue;
      const top = edgeAt(s, d, TOP);
      // Down till it lands: the floor, or the wall it meets first
      let l = 0;
      const p = top.clone();
      while (p.y > 0.4 && l < 90) {
        l += 0.6;
        p.addScaledVector(SUN, -0.6);
        const deg = angleOf(p.x, p.z);
        if (Math.hypot(p.x, p.z) > wallMean(deg, p.y) + 0.5) break;
      }
      at.push({ p, w: 1.6 + Math.pow(R(), 2) * 6.5, l: l + 3, k: 0.55 + R() * 0.75 });
    }
    const beam1 = this.shafts(at, 0.13);
    const l2 = HOLE.clone().sub(SHY).length() + 30;
    const f2 = SHY.clone().addScaledVector(SUN, -26);
    const beam2 = this.shafts([{ p: f2, w: 4.0, l: l2, k: 1 }, { p: f2.clone().add(V(0.4, 0, 0.3)), w: 2.2, l: l2, k: 1.2 }, { p: f2.clone().add(V(-0.5, 0, 0.4)), w: 1.3, l: l2, k: 1.3 }], 0);
    clocks.push(beam1, beam2);
    return { beam1, beam2 };
  }

  /** The sky over it, early in its day: a low violet haze warm toward the star, high thin cloud, the great planet pale in it. */
  private buildSky(): THREE.ShaderMaterial {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uSun: { value: SUN }, uPl: { value: V(0.72, 0.3, 0.42).normalize() } },
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `uniform float uT; uniform vec3 uSun; uniform vec3 uPl; varying vec3 vD;
        ${NOISE}
        void main(){
          vec3 d = normalize(vD); float up = max(d.y, 0.0); float s = max(dot(d, uSun), 0.0);
          vec3 c = mix(vec3(0.80, 0.62, 0.62), vec3(0.36, 0.42, 0.66), smoothstep(0.0, 0.42, up));
          c = mix(c, vec3(0.15, 0.19, 0.42), smoothstep(0.35, 1.0, up));
          // The planet, huge and faint, its lit edge toward the star
          float pd = acos(clamp(dot(d, uPl), -1.0, 1.0)); float pr = 0.27;
          if (pd < pr) {
            vec3 ax = normalize(cross(uPl, vec3(0.0, 1.0, 0.0))); vec3 ay = cross(ax, uPl);
            vec2 q = vec2(dot(d, ax), dot(d, ay)) / sin(pr); float z = sqrt(max(0.0, 1.0 - dot(q, q)));
            vec3 n = normalize(ax * q.x + ay * q.y - uPl * z);
            float l = smoothstep(-0.25, 0.8, dot(n, uSun));
            float b = 0.5 + 0.5 * sin(q.y * 17.0 + fb(q * 2.4) * 5.0);
            vec3 pc = mix(vec3(0.80, 0.60, 0.56), vec3(0.62, 0.46, 0.58), b);
            c = mix(c, c * 0.72 + pc * l * 0.72, smoothstep(0.0, 0.06, z) * 0.8);
          }
          float rd = length(vec2(dot(d - uPl, normalize(cross(uPl, vec3(0.35, 1.0, 0.0)))), dot(d - uPl, normalize(vec3(0.35, 1.0, 0.0))) * 5.5));
          c += vec3(0.5, 0.42, 0.46) * smoothstep(0.34, 0.37, rd) * (1.0 - smoothstep(0.52, 0.56, rd)) * (0.35 + 0.4 * vn(vec2(rd * 90.0, 1.0))) * step(0.0, dot(d, uPl)) * (pd < pr && d.y > uPl.y ? 0.0 : 1.0) * 0.7;
          vec2 p = d.xz / (d.y + 0.16);
          float cl = fb(p * 0.7 + uT * 0.004) ; float c2 = fb(p * 2.3 - uT * 0.006);
          float k = smoothstep(0.46, 0.8, cl * 0.75 + c2 * 0.32) * smoothstep(0.02, 0.2, up);
          c = mix(c, mix(vec3(0.72, 0.62, 0.72), vec3(1.0, 0.92, 0.82), s), k * 0.55);
          c += vec3(1.0, 0.86, 0.66) * (pow(s, 6.0) * 0.28 + pow(s, 40.0) * 0.4 + smoothstep(0.9993, 0.9998, s) * 2.0);
          gl_FragColor = vec4(min(c, vec3(1.6)), 1.0);
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 40, 24), mat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.group.add(sky);
    return mat;
  }

  /** The tracker's picture of it, from above: each ledge, its height. */
  private buildMap(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 480;
    c.height = 576;
    const g = c.getContext('2d')!;
    g.fillStyle = '#04130c';
    g.fillRect(0, 0, 480, 576);
    const X = (x: number): number => (x + 40) * 6;
    const Z = (z: number): number => (z + 40) * 6;
    const ringAt = (f: (a: number) => number, a0: number, a1: number): void => {
      for (let a = a0; a <= a1; a += 1) {
        const p = polar(a, f(a));
        g.lineTo(X(p.x), Z(p.z));
      }
    };
    g.beginPath();
    ringAt((a) => wallMean(a % 360, 4), 0, 360);
    g.fillStyle = '#0a2a1a';
    g.fill();
    g.fillRect(X(-2.5), Z(30), 30, 130);
    LEDGES.forEach((l) => {
      g.beginPath();
      ringAt((a) => Math.min(33, ledgeMean(l, a)), l.a0 + 0.1, l.a1 - 0.1);
      for (let a = l.a1; a >= l.a0; a--) {
        const p = polar(a, 33);
        g.lineTo(X(p.x), Z(p.z));
      }
      g.closePath();
      g.fillStyle = `rgba(${40 + l.y * 2}, ${150 + l.y * 1.6}, 110, 0.55)`;
      g.fill();
      g.strokeStyle = '#7dffb0';
      g.lineWidth = 1.5;
      g.stroke();
      const m = polar((l.a0 + l.a1) / 2, 28);
      g.fillStyle = '#eafff2';
      g.font = 'bold 15px "Courier New", monospace';
      g.textAlign = 'center';
      if (l.a1 - l.a0 > 20) g.fillText(`+${Math.round(l.y)}`, X(m.x), Z(m.z) + (l.under > 0 ? 18 : 0));
    });
    g.fillStyle = 'rgba(60,150,200,0.6)';
    g.beginPath();
    g.arc(X(POOL.x), Z(POOL.z), POOL.r * 5.4, 0, 7);
    g.fill();
    return c;
  }
}

const WHITE = new THREE.Color(1, 1, 1);

function bareIco(n: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, n);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

/** A tube's two edges where it closes round, made the one. */
function mergeSeam(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const c = g.clone();
  for (const k of Object.keys(c.attributes)) if (k !== 'position') c.deleteAttribute(k);
  c.computeVertexNormals();
  return c;
}

export { edgeD, edgeS };
export const roofEdgeAt = roofEdge;
void ROOF;
