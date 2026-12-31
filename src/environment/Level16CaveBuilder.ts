import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './OfficeLevelBuilder';
import { makeCanvas } from './Level8Builder';
import { fbm, ridged, type Level16Data } from './Level16Builder';
import { air, airOn, fold, foldNodes, oneOfEach, paintGlow, part, whole } from './AlienAir';
import { Passage, type Sample } from './CavePassage';
import { CaveRockwork, SIGHT, type Inst } from './CaveRockwork';
import { shelfClump, type Probe } from './AlienCrag';
import { buildGate, type AlienGate } from './AlienGate';
import { rng, shelf as shelfPlate, capCluster, crystalCluster, giantMushroom, dripstone, pillar, glowworms, pools, spores, beams } from './AlienFlora';
import { wetFlesh } from '../entities/AlienCreatures';

/**
 * Level16CaveBuilder — Level 16, part 2: the cave.
 *
 * One long winding passage through the rock, smooth-walled and wet, opening
 * into chambers along the way, the last a great cavern; past it, up a tight
 * climbing way, a long straight stretch of it, and a bend with the night's
 * light coming round it (CaveAmbush: it doesn't stay standing). Water drips from the roof into puddles on the floor; clusters of
 * alien egg-cocoons cling to the walls (he can eat them); glowing fungus and
 * crystals; stalactites; holes in the walls the hounds come out of.
 *
 * The passage follows a curve (CavePassage), its floor height, width and
 * height varying along it; its rock's CaveRockwork's.
 *
 * It returns the same shape of data as the canyon's builder (with the parts
 * the cave hasn't got left empty), so the one scene plays both.
 */

// ================================================================ the passage

const PATH: [number, number, number][] = [
  [0, 0, 6],
  [0, 0, -8],
  [-6, -0.4, -22],
  [-4, -1, -38],
  [6, -1.5, -54],
  [10, -2, -68],
  [4, -2.6, -82],
  [-8, -3, -96],
  [-11, -3.2, -110],
  [-3, -3.6, -124],
  [0, -3.8, -142],
  [5, -3.5, -156],
  [9.5, -2.7, -168],
  [11.5, -1.9, -178],
  [12, -1.1, -188],
  [12, -0.6, -196],
  [9, -0.4, -203],
  [1, -0.3, -207.5],
  [-8, -0.3, -209],
  [-15, -0.3, -213],
  [-18, -0.3, -221]
];
/** Where it opens out: a chamber's middle (along the curve's z) and how wide. */
const CHAMBERS = [
  { z: -38, w: 9, h: 9 },
  { z: -82, w: 10, h: 10 },
  { z: -142, w: 13, h: 14 }
];
/**
 * Where it closes in: a squeeze's middle (z), its half-length, and how narrow
 * and low it gets there — just room for him to get through, the walls and
 * roof close round him.
 */
const SQUEEZES = [
  { z: -24, len: 6, w: 2.25, h: 2.75 },
  { z: -66, len: 7, w: 2.1, h: 2.6 },
  { z: -112, len: 6, w: 2.3, h: 2.7 },
  { z: -160, len: 5, w: 2.3, h: 2.8 }
];

/** The cave's own passage, from the gate down to where it bends away out of it. */
export const CAVE = new Passage({
  path: PATH,
  chambers: CHAMBERS,
  squeezes: SQUEEZES
});
export const caveFloor = (x: number, z: number): number => CAVE.floor(x, z);
export const caveOffAxis = (x: number, z: number): { d: number; w: number; cx: number; cz: number } => CAVE.offAxis(x, z);
export const caveRoof = (x: number, z: number): number => CAVE.roof(x, z);
export const caveGround = (x: number, z: number): number => CAVE.ground(x, z);
export const caveSolid = (x: number, y: number, z: number): boolean => CAVE.solid(x, y, z);
export const caveNormal = (x: number, y: number, z: number): THREE.Vector3 => CAVE.normal(x, y, z);
export const caveConfine = (p: THREE.Vector3, r: number): boolean => CAVE.confine(p, r);
/** The way out: round the last bend. Where that is, and how far along (samples) he's to be to have made it. */
export const WAY_OUT = { at: new THREE.Vector3(1, -0.3, -207.5), i: CAVE.nearest(6.2, -205).i };
/** Between these the roof comes down, from the first to the last (samples). */
export const CAVE_IN = { from: CAVE.nearest(7, -161).i, to: CAVE.nearest(-1, -208).i };
const { samples } = CAVE;
const nearest = (x: number, z: number): { s: Sample; d: number; i: number } => CAVE.nearest(x, z);

/** The tracker's map goes down to here. */
const MAP_Z = -226;

// ================================================================ builder

export interface CaveExtras {
  /** The rock's surface as triangles (the walls, roof and floor as drawn): what loose bodies hit. */
  caveTri: { pos: Float32Array; idx: Uint32Array };
  /** The roof over the last of it, for when that comes down: where each piece lands, and how far along (samples) it is. */
  exit: { rocks: THREE.InstancedMesh; falls: { from: THREE.Vector3; to: THREE.Vector3; q: THREE.Quaternion; s: number; i: number }[] };
  eggs: { mesh: THREE.Group; at: THREE.Vector3; eaten: boolean }[];
  drips: { top: THREE.Vector3; floor: number; t: number; every: number }[];
  packs: { trigger: number; at: { x: number; z: number }[] }[];
  /** Eyes in the dark of each pack's hole, till it's come out. */
  eyes: { obj: THREE.Object3D; pack: number; at: THREE.Vector3 }[];
  /** What light there is at a point, from all that glows near it (for whatever moves: him, his arms, them). */
  lightAt: (p: THREE.Vector3, out: THREE.Color) => THREE.Color;
}

export class Level16CaveBuilder extends CaveRockwork {
  private colliders: Collider[] = [];
  /** What stands up from the floor too big to walk through. */
  private trunks: { x: number; z: number; r: number; h: number }[] = [];
  private glowMats: THREE.MeshStandardMaterial[] = [];
  private far: Level16Data['far'] = [];
  private eyes: CaveExtras['eyes'] = [];
  private gate!: AlienGate;

  constructor() {
    super(CAVE);
  }

  build(): Level16Data & CaveExtras {
    this.materials();
    const mesh = this.buildPassage();
    for (const m of this.shootables) m.updateMatrixWorld(true);
    const eggs = this.buildEggs();
    const holes = this.buildHoles();
    this.buildGrowth(holes);
    const drips = this.buildDrips();
    const exit = this.buildWayOut();
    const dummyMat = (u: Record<string, { value: unknown }>): THREE.ShaderMaterial => new THREE.ShaderMaterial({ uniforms: u });
    const far = new THREE.Vector3(0, -999, 999);
    this.buildCocoons();
    this.group.add(spores(90, 24, 7, [0x7ac8e0, 0x9ad8d0], 0.7), spores(420, 17, 6, [0xffffff], 1, true));
    // Every light's in: on to the rock with it
    this.layLight();
    const unmap = paintGlow({ x0: -32, x1: 32, z0: -228, z1: 14 }, this.glows, caveFloor, 6);
    const traps: THREE.Vector3[] = [-12, -47, -56, -100, -125].map((z) => {
      const { s } = nearest(0, z);
      const off = (Math.sin(z) * 0.5) * s.w * 0.5;
      const x = s.p.x + s.t.z * off;
      const zz = s.p.z - s.t.x * off;
      return new THREE.Vector3(x, caveGround(x, zz), zz);
    });
    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      start: { pos: new THREE.Vector3(0, caveGround(0, 2), 2), yaw: 0 },
      door: { slab: new THREE.Object3D(), collider: { box: new THREE.Box3(far, far), disabled: true }, button: far.clone(), buttonMat: new THREE.MeshStandardMaterial(), light: new THREE.PointLight(), open: () => {} },
      tablet: { obj: new THREE.Object3D(), at: far.clone(), beacon: new THREE.MeshStandardMaterial() },
      portal: { group: new THREE.Group(), disc: dummyMat({ uT: { value: 0 }, uK: { value: 0 } }), at: WAY_OUT.at.clone() },
      trunks: this.trunks,
      water: dummyMat({ uT: { value: 0 }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 } }),
      bubbleSpots: drips.map((d) => ({ x: d.top.x, z: d.top.z, y: d.floor + 0.02, r: 0.4 })),
      sky: dummyMat({ uT: { value: 0 }, uFlash: { value: 0 }, uFlashDir: { value: new THREE.Vector2() } }),
      planets: [],
      far: this.far,
      dispose: () => {
        unmap();
        this.rockT.dispose();
      },
      terrain: mesh,
      mapCanvas: this.buildMap(),
      mapBounds: { x0: -30, x1: 30, z0: MAP_Z, z1: 12 },
      specimens: [],
      station: { update: () => {} },
      chunks: this.chunks,
      trapSpots: traps,
      note: { at: far.clone(), obj: new THREE.Object3D(), cologne: far.clone() },
      glowMats: this.glowMats,
      arenaTrees: [],
      caveGate: { box: new THREE.Box3(far.clone(), far.clone()), disabled: true },
      gate: this.gate,
      groundFog: dummyMat({ uT: { value: 0 }, uScale: { value: 1 }, uAlpha: { value: 0 } }),
      caveTri: this.caveTri,
      exit,
      eggs,
      drips,
      packs: holes,
      eyes: this.eyes,
      lightAt: (p, out) => this.lightAt(p, null, out)
    };
  }

  /** The passage, open at the far end and shut by the gate behind him at the near one. */
  private buildPassage(): THREE.Mesh {
    const chunks = this.tube();
    const mesh = chunks[0];
    const [first] = samples;
    // The gate he came in by, shut behind him: its back, filling the way
    this.gate = buildGate(true);
    this.gate.group.position.set(first.p.x, first.p.y + 0.03, first.p.z + 0.55);
    this.group.add(this.gate.group);
    this.far.push({ obj: this.gate.group, at: this.gate.group.position.clone(), r: SIGHT });
    this.gate.group.traverse((o) => void ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && this.shootables.push(o)));
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-6, -2, first.p.z - 0.15), new THREE.Vector3(6, 7, first.p.z + 2)) });
    this.shine(new THREE.Vector3(-1.7, 3.1, 4.9), 0xffb468, 8, 1.5);
    this.shine(new THREE.Vector3(1.7, 3.1, 4.9), 0xffb468, 8, 1.5);
    return mesh;
  }

  /** What grows where: the colours of its light, by how far in: two near each other to a stretch, so it reads as the one place. */
  private hue(z: number): number {
    const l = z > -27 ? [0x44bcdc, 0x4accc0] : z > -58 ? [0x4aa0d8, 0x4cc4c0] : z > -98 ? [0x9068e0, 0x7274e0] : z > -124 ? [0xe09a50, 0xd8b060] : [0x44a4e0, 0x54c0dc];
    return l[Math.floor(Math.random() * l.length)];
  }

  /**
   * Everything that lives here, and the light of it: shelves of fungus up the
   * walls and caps along their feet; great mushrooms standing in the first
   * cavern and the last; the second a geode, crystals out of every side; lights
   * strung on threads from the roofs, and a sky of them over the last. A cleft
   * in the first cavern's roof lets the outside in, in shafts. And the rock's
   * own growths: stalactites, stalagmites, pillars where they've met, rubble,
   * the bones of what came in before him.
   */
  private buildGrowth(holes: CaveExtras['packs']): void {
    const V3 = THREE.Vector3;
    const up = new V3(0, 1, 0);
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const put = (p: THREE.Vector3, r: THREE.Quaternion, x: number, y = x, z = x): THREE.Matrix4 => new THREE.Matrix4().compose(p, r.clone(), new V3(x, y, z));
    const tight = (z: number): boolean => SQUEEZES.some((c) => Math.abs(c.z - z) < c.len);
    const nearHole = (p: THREE.Vector3, d: number): boolean => holes.some((h) => h.at.some((a) => Math.hypot(a.x - p.x, a.z - p.z) < d));
    const chamber = (z: number): number => CHAMBERS.findIndex((c) => Math.abs(c.z - z) < 9);
    const shelf: Inst[][] = [[], [], [], [], []];
    /** Clear of the rock all round at `p`, out to `r`. */
    const room = (p: THREE.Vector3, r: number): boolean => {
      for (let a = 0; a < 12; a++) {
        const d = new V3(Math.cos((a * Math.PI) / 6), 0, Math.sin((a * Math.PI) / 6));
        if (caveSolid(p.x + d.x * r, p.y, p.z + d.z * r)) return false;
        this.rc.set(p, d);
        this.rc.far = r;
        if (this.rc.intersectObjects(this.shootables, false).length) return false;
      }
      this.rc.set(p, up);
      this.rc.far = r * 0.7;
      return !this.rc.intersectObjects(this.shootables, false).length;
    };
    /** The rock about a point on it: across it and up it (what's put on it goes by this). */
    const onWall = (r: { p: THREE.Vector3; n: THREE.Vector3 }): { probe: Probe; f: THREE.Vector3 } => {
      const f = new V3(r.n.x, 0, r.n.z).normalize();
      const x = new V3().crossVectors(up, f).normalize();
      return { f, probe: (du, dv) => this.findRock(r.p.clone().addScaledVector(x, du).add(new V3(0, dv, 0)), f) };
    };
    const caps: Inst[][] = [[], []];
    const cryst: Inst[][] = [[], []];
    const drip: Inst[][] = [[], [], []];
    const pillars: Inst[][] = [[], []];
    const stones: Inst[] = [];
    const bones: Inst[] = [];
    const worms: { p: THREE.Vector3; s: number; c: THREE.Color }[] = [];
    // ---- Up the walls: a clump of shelves every few metres, and caps growing at their foot
    for (let i = 16; i < samples.length - 12; i += 5 + Math.floor(Math.random() * 6)) {
      const z = samples[i].p.z;
      const side = Math.random() < 0.5 ? -1 : 1;
      if (chamber(z) !== 1 && Math.random() < (tight(z) ? 0.55 : 0.88)) {
        const w = CAVE.wallPoint(i, side, 0.5 + Math.random() * (tight(z) ? 0.9 : 2.2));
        const r = this.findRock(w.p, w.n, -0.04);
        if (r && !nearHole(r.p, 2.6)) {
          const c = this.hue(z);
          const s = tight(z) ? 0.2 + Math.random() * 0.14 : 0.26 + Math.random() * 0.36;
          const { f, probe } = onWall(r);
          const l = shelfClump(probe, s);
          for (const it of l) shelf[it.v].push({ m: it.m, c: new THREE.Color(c).lerp(new THREE.Color(0xffffff), 0.08) });
          if (l.length) this.shine(r.p.clone().addScaledVector(f, 0.75 * s + 0.35).add(new V3(0, -0.15, 0)), c, 3.6 + s * 4.5, 0.75 + s * 1.3);
        }
      }
      for (let k = 0; k < 1 + Math.floor(Math.random() * 2.4); k++) {
        const s = 0.7 + Math.random() * 1.1;
        const ii = i + Math.floor(Math.random() * 6);
        let off = 0.6 + Math.random() * 0.08;
        let p = CAVE.floorAt(ii, side * off);
        // (as near the wall as it'll go with all of it out of the rock)
        while (off > 0.4 && !room(p.clone().add(new V3(0, 0.2 * s, 0)), 0.42 * s)) p = CAVE.floorAt(ii, side * (off -= 0.04));
        if (off <= 0.4 || nearHole(p, 2)) continue;
        const c = this.hue(p.z);
        q.setFromEuler(e.set((Math.random() - 0.5) * 0.3, Math.random() * 6.28, (Math.random() - 0.5) * 0.3));
        caps[k % 2].push({ m: put(p, q, s), c: new THREE.Color(c) });
        this.shine(p.clone().add(new V3(0, 0.22 * s, 0)), c, 2.4 * s, 0.5 * s);
      }
    }
    // ---- The great mushrooms: the first cavern's, and the last's
    const giants = [0, 1, 2].map((v) => giantMushroom(v));
    const big: Inst[][] = [[], [], []];
    const stood: { x: number; z: number; r: number }[] = [];
    const stand = (ci: number, dz: number, off: number, v: number, sc: number): void => {
      const { i } = nearest(0, CHAMBERS[ci].z + dz);
      const g = giants[v];
      // In from the wall till its cap, and all under it, stands clear of the rock (and of the caps already there)
      const sd = Math.sign(off);
      let at = Math.abs(off);
      let p = CAVE.floorAt(i, off);
      const fits = (): boolean =>
        room(p.clone().add(new V3(0, g.h * sc * 0.97, 0)), g.r * sc * 1.1) &&
        room(p.clone().add(new V3(0, g.h * sc * 0.5, 0)), g.stem * sc * 1.6) &&
        !stood.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < Math.max(t.r, g.r * sc) + 0.3);
      while (at > 0.3 && !fits()) p = CAVE.floorAt(i, sd * (at -= 0.03));
      if (at <= 0.3 || nearHole(p, 2.4)) return;
      stood.push({ x: p.x, z: p.z, r: g.r * sc });
      const c = this.hue(p.z);
      q.setFromAxisAngle(up, off > 0 ? Math.PI : 0);
      big[v].push({ m: put(p.clone().add(new V3(0, -0.1, 0)), q, sc), c: new THREE.Color(c) });
      const in1 = new V3(samples[i].p.x - p.x, 0, samples[i].p.z - p.z).normalize();
      this.shine(p.clone().addScaledVector(in1, 0.5).add(new V3(0, g.h * sc * 0.78, 0)), c, 6.5 + g.r * sc * 1.6, 2.4);
      this.glows.push({ x: p.x, z: p.z, r: g.r * sc * 2.4, color: c, k: 0.55 });
      this.trunks.push({ x: p.x, z: p.z, r: g.stem * sc, h: g.h * sc });
      for (const kid of g.kids) this.trunks.push({ x: p.x + (off > 0 ? -kid.x : kid.x) * sc, z: p.z + (off > 0 ? -kid.z : kid.z) * sc, r: kid.r * sc, h: kid.h * sc });
    };
    stand(0, 5.5, -0.7, 0, 1);
    stand(0, 1, 0.74, 1, 0.95);
    stand(0, -4.5, -0.72, 1, 1.05);
    stand(0, -6, 0.7, 2, 1);
    stand(0, -1.5, -0.76, 2, 0.9);
    stand(2, 8, 0.72, 1, 1.1);
    stand(2, 5, -0.74, 1, 1.35);
    stand(2, 0.5, 0.74, 0, 1.5);
    stand(2, 2, -0.7, 2, 1.2);
    stand(2, 10, -0.7, 0, 0.9);
    giants.forEach((g, v) => this.instanced(g.geo, this.bio, big[v]));
    // ---- The geode: crystals from the second cavern's floor, walls and roof; odd ones elsewhere
    const crystal = air(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0.15 }), { lum: true, own: true });
    const grow = (p: THREE.Vector3, n: THREE.Vector3, s: number, c: number, k = 1): void => {
      q.setFromUnitVectors(up, n.clone().add(new V3((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4)).normalize());
      cryst[Math.random() < 0.5 ? 0 : 1].push({ m: put(p, q, s), c: new THREE.Color(c) });
      this.shine(p.clone().addScaledVector(n, 1.1 * s), c, 2.6 + s * 2.5, (0.55 + s * 0.55) * k);
    };
    for (let k = 0; k < 30; k++) {
      const { i } = nearest(0, CHAMBERS[1].z + (Math.random() - 0.5) * 17);
      const c = this.hue(samples[i].p.z);
      const s = 0.4 + Math.random() ** 2 * 1.5;
      if (k % 3 === 2) {
        const f = CAVE.floorAt(i, (Math.random() - 0.5) * 1.1);
        const r = this.roofOver(f.x, f.z);
        if (r) grow(r.p, r.n, s * 0.9, c);
      } else {
        const w = CAVE.wallPoint(i, k % 2 ? 1 : -1, 0.1 + Math.random() * 4.5);
        const r = this.findRock(w.p, w.n, -0.05);
        if (r && !nearHole(r.p, 2.8)) grow(r.p, r.n, s, c);
      }
    }
    for (let i = 24; i < samples.length - 8; i += 14 + Math.floor(Math.random() * 14)) {
      if (chamber(samples[i].p.z) === 1) continue;
      const w = CAVE.wallPoint(i, Math.random() < 0.5 ? 1 : -1, 0.4 + Math.random() * 2.6);
      const r = this.findRock(w.p, w.n, -0.04);
      if (r && !nearHole(r.p, 2.8)) grow(r.p, r.n, 0.22 + Math.random() * 0.4, this.hue(r.p.z), 0.8);
    }
    cryst.forEach((l, v) => this.instanced(crystalCluster(v), crystal, l));
    // ---- Roofs: over the last cavern, and patches of the others, a sky of them
    const blue = new THREE.Color();
    const sky = (z0: number, z1: number, n: number): void => {
      for (let k = 0; k < n; k++) {
        const { i } = nearest(0, z0 + Math.random() * (z1 - z0));
        const f = CAVE.floorAt(i, (Math.random() + Math.random() - 1) * 0.95);
        const r = this.roofOver(f.x, f.z);
        if (!r || r.p.y < f.y + 3.2) continue;
        blue.setHSL(0.5 + Math.random() * 0.11, 0.9, 0.6);
        worms.push({ p: r.p.clone().addScaledVector(r.n, 0.03), s: 0.06 + Math.random() ** 3 * 0.17, c: blue.clone() });
      }
    };
    sky(-129, -147, 520);
    sky(-29, -47, 190);
    sky(-74, -91, 60);
    sky(-9, -18, 60);
    sky(-94, -104, 60);
    this.group.add(glowworms(worms));
    for (const [z, k, r] of [[-133, 1.3, 9], [-138, 1.8, 10], [-143, 1.6, 10], [-34, 0.9, 7], [-41, 0.9, 7], [-13, 0.6, 5], [-99, 0.6, 5]]) {
      const { s } = nearest(0, z);
      this.shine(new V3(s.p.x, s.p.y + s.h * 0.86, s.p.z), 0x2a8cff, r, k, 0);
      this.glows.push({ x: s.p.x, z: s.p.z, r: r * 0.9, color: 0x1a5ab0, k: 0.28 });
    }
    // ---- The cleft: the star's light down through the first cavern's roof, and a thinner one before the last door
    for (const [z, off, n] of [[-36, 0.12, 5], [-134, -0.2, 3]]) {
      const { i } = nearest(0, z);
      const f = CAVE.floorAt(i, off);
      const lean = new V3(0.16, 1, 0.12).normalize();
      const roof = this.roofOver(f.x, f.z);
      if (!roof) continue;
      const H = roof.p.y - f.y;
      const at: { x: number; y: number; z: number; w: number; l: number }[] = [];
      const slit: number[] = [];
      for (let k = 0; k <= n * 3; k++) {
        const u = k / (n * 3) - 0.5;
        const x = f.x + lean.x * H + u * 2.3;
        const zz = f.z + lean.z * H + u * 1.1 + Math.sin(k * 2.3) * 0.16;
        const r = this.roofOver(x, zz);
        const y = (r ? r.p.y : roof.p.y) - 0.05;
        const w = 0.13 * (1 - (2 * u) ** 2) * (0.6 + 0.4 * Math.sin(k * 1.7) ** 2);
        slit.push(x + w * 0.4, y, zz - w, x - w * 0.4, y, zz + w);
        if (k % 3 === 1) at.push({ x: x - lean.x * H, y: f.y, z: zz - lean.z * H, w: 0.35 + Math.random() * 0.6, l: H * 1.02 });
      }
      const ix: number[] = [];
      for (let k = 0; k < slit.length / 6 - 1; k++) ix.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(slit, 3));
      g.setIndex(ix);
      const crack = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xc4d8ff, toneMapped: false, side: THREE.DoubleSide, fog: false }));
      const shaft = beams(at, 1, { dir: lean, color: new V3(0.3, 0.38, 0.52) });
      const both = new THREE.Group();
      both.add(crack, shaft);
      this.group.add(both);
      this.far.push({ obj: both, at: f.clone(), r: 40 });
      this.shine(f.clone().add(new V3(0, 1.1, 0)), 0x9cbcff, 6, 1.7);
      this.shine(f.clone().addScaledVector(lean, H * 0.93), 0x9cbcff, 4, 1.1, 0);
    }
    // ---- The rock's own: hanging from the roof (none low enough to meet his head)
    const hang = (x: number, z: number, l: number, w: number): void => {
      const r = this.roofOver(x, z);
      if (!r) return;
      const room = r.p.y - caveFloor(x, z) - 2.35;
      const L = Math.min(l, room);
      if (L < 0.12) return;
      q.setFromEuler(e.set((Math.random() - 0.5) * 0.08, Math.random() * 6.28, (Math.random() - 0.5) * 0.08));
      drip[Math.floor(Math.random() * 3)].push({ m: put(r.p, q, w, L, w), at: r.p.clone().add(new V3(0, -L * 0.5, 0)) });
    };
    for (let k = 0; k < 210; k++) {
      const i = 6 + Math.floor(Math.random() * (samples.length - 12));
      const f = CAVE.floorAt(i, (Math.random() + Math.random() - 1) * 0.9);
      const s = samples[i];
      const l = 0.3 + Math.random() ** 2 * s.h * 0.34;
      // (in bunches: a long one, its short ones round it)
      hang(f.x, f.z, l, 0.55 + l * 0.42);
      for (let j = 0; j < 2; j++) hang(f.x + (Math.random() - 0.5) * 0.9, f.z + (Math.random() - 0.5) * 0.9, l * (0.2 + Math.random() * 0.5), 0.4 + l * 0.2);
    }
    // Standing up from the floor's edges, out of his way
    for (let k = 0; k < 120; k++) {
      const i = 6 + Math.floor(Math.random() * (samples.length - 14));
      const p = CAVE.floorAt(i, (Math.random() < 0.5 ? -1 : 1) * (0.63 + Math.random() * 0.1));
      if (nearHole(p, 2.2)) continue;
      const l = 0.25 + Math.random() ** 2 * (chamber(samples[i].p.z) >= 0 ? 2.2 : 0.9);
      q.setFromEuler(e.set(Math.PI + (Math.random() - 0.5) * 0.12, Math.random() * 6.28, (Math.random() - 0.5) * 0.12));
      const w = 0.7 + l * 0.6;
      drip[Math.floor(Math.random() * 3)].push({ m: put(p, q, w, l, w), at: p.clone().add(new V3(0, l * 0.5, 0)) });
    }
    // And met in the middle: pillars, at the caverns' sides
    for (const [z, off, w] of [[-33.5, 0.78, 4], [-44, -0.78, 4.6], [-77, 0.78, 3.6], [-88, -0.76, 4.2], [-136, 0.8, 5], [-145, -0.78, 5.4], [-131, -0.8, 4.2]]) {
      const { i } = nearest(0, z);
      const p = CAVE.floorAt(i, off);
      const r = this.roofOver(p.x, p.z) ?? { p: p.clone().add(new V3(0, samples[i].h * 0.7, 0)) };
      const H = r.p.y - p.y;
      if (H < 1.5 || nearHole(p, 3)) continue;
      const at = p.clone().add(new V3(0, H * 0.45, 0)).lerp(new V3(samples[i].p.x, p.y + H * 0.45, samples[i].p.z), 0.12);
      q.setFromAxisAngle(up, Math.random() * 6);
      pillars[pillars[0].length > pillars[1].length ? 1 : 0].push({ m: put(p.clone().add(new V3(0, -0.15, 0)), q, w * 0.2, H + 0.45, w * 0.2), at });
      this.trunks.push({ x: p.x, z: p.z, r: w * 0.14, h: H });
    }
    drip.forEach((l, v) => {
      const g = dripstone(v);
      // (dark as the roof where it comes out of it, paler down to the drip at its point)
      const gp = g.getAttribute('position');
      const col = new Float32Array(gp.count * 3);
      for (let k = 0; k < gp.count; k++) col.fill(0.15 + 0.19 * THREE.MathUtils.smoothstep(-gp.getY(k), 0, 0.5), k * 3, k * 3 + 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      this.instanced(g, this.loosen, l);
    });
    pillars.forEach((l, v) => {
      const g = pillar(v);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.4), 3));
      this.instanced(g, this.rock, l);
    });
    // ---- Rubble along the walls' feet; small stuff anywhere
    {
      const g = this.rubble();
      for (let k = 0; k < 260; k++) {
        const i = 4 + Math.floor(Math.random() * (samples.length - 10));
        const edge = k % 3 !== 0;
        const p2 = CAVE.floorAt(i, edge ? (Math.random() < 0.5 ? -1 : 1) * (0.6 + Math.random() * 0.12) : (Math.random() - 0.5) * 1.1);
        const s2 = edge ? 0.1 + Math.random() ** 2 * 0.42 : 0.03 + Math.random() * 0.06;
        q.setFromEuler(e.set(Math.random() * 6, Math.random() * 6, Math.random() * 6));
        stones.push({ m: put(p2, q, s2, s2, s2 * (0.8 + Math.random() * 0.5)), at: p2.clone().add(new V3(0, s2, 0)) });
      }
      this.instanced(g, this.loosen, stones);
    }
    // ---- Bones, by the holes they were dragged to
    {
      const sh = new THREE.CylinderGeometry(0.018, 0.018, 0.34, 7, 3);
      const kn = [-1, 1].flatMap((a) => [-1, 1].map((b) => new THREE.SphereGeometry(0.03, 7, 6).translate(b * 0.018, a * 0.17, 0)));
      const g = whole([sh, ...kn].map((x) => part(x, 0xb4a88c)));
      for (const h of holes)
        for (let k = 0; k < 16; k++) {
          const a = h.at[k % h.at.length];
          const p = new V3(a.x + (Math.random() - 0.5) * 3, 0, a.z + (Math.random() - 0.5) * 3);
          const o = caveOffAxis(p.x, p.z);
          if (o.d > o.w * 0.68) continue;
          p.y = caveFloor(p.x, p.z) + 0.025;
          q.setFromEuler(e.set(Math.PI / 2 + (Math.random() - 0.5) * 0.3, 0, Math.random() * 6.28));
          const s = 0.6 + Math.random() * 1.1;
          bones.push({ m: put(p, q, s) });
        }
      this.instanced(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), bones, 26);
    }
    shelf.forEach((l, v) => l.length && this.instanced(shelfPlate(v), this.bio, l));
    caps.forEach((l, v) => this.instanced(capCluster(v), this.bio, l, 36));
  }

  /**
   * Egg clusters on the walls. Each egg is a swollen, lumpy, translucent sac,
   * pale at the top and bruise-dark at the root, glistening wet, a net of dark
   * red veins climbing it from the base and branching; through the shell a
   * warm glow and the dark curled shape of what's growing in it; strings of
   * slime hanging off it. They sit in a fleshy nest stuck to the rock, the
   * nest's own veins running out across the wall, slime running down from it
   * to a glistening pool on the floor. He can eat them (the scene).
   */
  private buildEggs(): CaveExtras['eggs'] {
    const eggs: CaveExtras['eggs'] = [];
    const R = 0.22;
    const SY = 1.45;
    const shell = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.16,
      metalness: 0,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      sheen: 0.7,
      sheenColor: new THREE.Color(0xffb0c0),
      transparent: true,
      opacity: 0.8
    });
    const vein = new THREE.MeshStandardMaterial({ color: 0x4a0618, emissive: 0x7a0a1c, emissiveIntensity: 0.45, roughness: 0.25, metalness: 0.1 });
    const slime = new THREE.MeshPhysicalMaterial({ color: 0x6a7a30, roughness: 0.03, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.55, emissive: 0x0c1206, depthWrite: false });
    const flesh = wetFlesh(2, { clearcoat: 1, rough: 0.25 });
    // A point on the egg's surface: height y (−1 root … 1 tip) round angle a, pushed out by `out`
    const onEgg = (y: number, a: number, out = 0): THREE.Vector3 => {
      const r = R * Math.sqrt(Math.max(0, 1 - y * y)) * (1 + 0.05 * Math.sin(a * 3 + y * 5)) + out;
      return new THREE.Vector3(Math.cos(a) * r, y * R * SY, Math.sin(a) * r);
    };
    // Three of them, each its own lumps and its own veins (shared by every egg)
    const variants = [0, 1, 2].map((v) => {
      let seed = 17 + v * 31;
      const rnd = (): number => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
      };
      const geo = new THREE.SphereGeometry(R, 40, 30);
      const pa = geo.getAttribute('position') as THREE.BufferAttribute;
      const col = new Float32Array(pa.count * 3);
      const c = new THREE.Color();
      for (let i = 0; i < pa.count; i++) {
        const x = pa.getX(i);
        const y = pa.getY(i);
        const z = pa.getZ(i);
        const a = Math.atan2(z, x);
        const yy = y / R;
        // Lumpy, bulging where something pushes from inside, pinched toward the root
        const lump = 1 + fbm(x * 18 + v * 3, z * 18 + y * 12) * 0.12 + Math.max(0, Math.sin(a * 2 + v) * Math.sin(yy * 2.4)) * 0.09 - Math.abs(Math.sin(a * 5 + v)) * 0.025 - Math.max(0, -yy - 0.6) * 0.25;
        pa.setXYZ(i, x * lump, y * SY, z * lump);
        // Pale bruised flesh: cream at the tip, pink, purple-black at the root; mottled
        // Sickly: a yellowed tip, a grey-pink middle gone bruise-purple and black at the root; blotched
        c.setHex(0xd8c890).lerp(new THREE.Color(0xa87878), THREE.MathUtils.clamp(0.5 - yy * 0.6, 0, 1)).lerp(new THREE.Color(0x2a0820), THREE.MathUtils.clamp(-yy - 0.2, 0, 1));
        const blot = fbm(x * 22 + 5, z * 22 + y * 9 + v);
        if (blot > 0.25) c.lerp(new THREE.Color(0x5a3a1a), Math.min(1, (blot - 0.25) * 3));
        c.multiplyScalar(0.7 + fbm(x * 40, y * 40 + v) * 0.3);
        col.set([c.r, c.g, c.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.computeVertexNormals();
      // The veins: up from the root, wandering round it, branching, thinning toward the tip
      const tubes: THREE.BufferGeometry[] = [];
      const climb = (y0: number, a0: number, len: number, rad: number, depth: number): void => {
        const pts: THREE.Vector3[] = [];
        let a = a0;
        let y = y0;
        const n = 9;
        for (let k = 0; k <= n; k++) {
          pts.push(onEgg(Math.min(0.93, y), a, 0.004));
          y += len / n;
          a += (rnd() - 0.5) * 0.5;
          if (depth < 2 && k === 4 && rnd() < 0.8) climb(y, a + (rnd() < 0.5 ? 0.5 : -0.5), len * 0.55, rad * 0.62, depth + 1);
        }
        tubes.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, rad, 5, false));
      };
      for (let k = 0; k < 8; k++) climb(-0.95, (k / 8) * Math.PI * 2 + rnd() * 0.5, 1.2 + rnd() * 0.5, 0.0045, 0);
      const veins = mergeGeometries(tubes, false)!;
      // Strings of slime from its lower side, sagging, a bead on the end of each
      const strands: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 2; k++) {
        const a = rnd() * Math.PI * 2;
        const p0 = onEgg(-0.55, a);
        const L = 0.12 + rnd() * 0.22;
        const crv = new THREE.CatmullRomCurve3([p0, p0.clone().add(new THREE.Vector3(Math.cos(a) * 0.03, -L * 0.5, Math.sin(a) * 0.03)), p0.clone().add(new THREE.Vector3(Math.cos(a) * 0.02, -L, Math.sin(a) * 0.02))]);
        strands.push(new THREE.TubeGeometry(crv, 10, 0.0035, 5, false));
        const bead = new THREE.SphereGeometry(0.009, 8, 6);
        bead.scale(1, 1.4, 1);
        bead.translate(p0.x + Math.cos(a) * 0.02, p0.y - L, p0.z + Math.sin(a) * 0.02);
        strands.push(bead.toNonIndexed());
      }
      const drool = mergeGeometries(strands.map((g) => (g.index ? g.toNonIndexed() : g)), false)!;
      return { geo, veins, drool };
    });
    // What's in it: curled up, its head tucked, a dark shape against the glow; the veins and the slime with it, all one mesh
    const curl = new THREE.TorusGeometry(0.085, 0.042, 10, 20, Math.PI * 1.6);
    curl.rotateY(Math.PI / 2);
    const head = new THREE.SphereGeometry(0.04, 12, 10);
    head.translate(0, 0.07, 0.03);
    const coreGeo = new THREE.SphereGeometry(0.09, 14, 12);
    coreGeo.scale(0.9, 1.4, 0.9);
    const inner = variants.map((v) => whole([part(coreGeo.clone(), 0xe04a18, 0.85), part(curl.clone(), 0x14040a), part(head.clone(), 0x14040a), part(v.veins, 0x7a0a1c, 0.35), part(v.drool, 0x6a7a30, 0.04)]));

    // ---- The clusters
    const spots = [40, 70, 110, 150, 190, 220, 250, 270, 300, 320, 350];
    spots.forEach((si, c) => {
      if (si >= samples.length) return;
      const side = c % 2 ? 1 : -1;
      const w0 = CAVE.wallPoint(si, side, 0.4 + (c % 3) * 0.5, 0);
      const base = this.onRock(w0.p, w0.n, -0.12);
      const cl = new THREE.Group();
      this.group.add(cl);
      this.far.push({ obj: cl, at: base.p.clone(), r: 40 });
      this.shine(base.p.clone().addScaledVector(base.n, 0.6), 0xff5426, 4.8, 1.05);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), base.n);
      // The nest: a lumpy fleshy mound on the rock
      const nestGeo = new THREE.SphereGeometry(0.75, 28, 18);
      const np = nestGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < np.count; i++) {
        const x = np.getX(i);
        const y = np.getY(i);
        const z = np.getZ(i);
        const k = 1 + fbm(x * 4 + c, y * 4) * 0.25;
        np.setXYZ(i, x * k, y * k * 0.75, z * 0.32 * k);
      }
      nestGeo.computeVertexNormals();
      const nest = new THREE.Mesh(nestGeo, flesh);
      nest.position.copy(base.p);
      nest.quaternion.copy(q);
      cl.add(nest);
      // The nest's veins: out from under it across the wall, branching (a couple of metres of them)
      const vt: THREE.BufferGeometry[] = [];
      const u = new THREE.Vector3().crossVectors(base.n, new THREE.Vector3(0, 1, 0)).normalize();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + Math.random() * 0.4;
        const pts: THREE.Vector3[] = [];
        let d = 0.3;
        let aa = a;
        for (let j = 0; j < 7; j++) {
          const p = base.p.clone().addScaledVector(u, Math.cos(aa) * d).add(new THREE.Vector3(0, Math.sin(aa) * d * 0.8, 0));
          // pressed onto the rock itself (and no further than there's rock to be found)
          const r = this.findRock(p, base.n, 0.012);
          if (!r) break;
          pts.push(r.p);
          d += 0.22 + Math.random() * 0.1;
          aa += (Math.random() - 0.5) * 0.45;
        }
        if (pts.length >= 3) vt.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 30, 0.014 - k * 0.0008, 6, false));
      }
      if (vt.length) cl.add(new THREE.Mesh(mergeGeometries(vt, false)!, vein));
      // Slime run down the wall from it, and a pool on the floor under it
      for (let k = 0; k < 3; k++) {
        const x0 = (Math.random() - 0.5) * 0.8;
        const top = this.onRock(base.p.clone().addScaledVector(u, x0).add(new THREE.Vector3(0, -0.35, 0)), base.n, 0.02).p;
        const floor = caveFloor(top.x + base.n.x * 0.3, top.z + base.n.z * 0.3);
        const mid = this.onRock(top.clone().add(new THREE.Vector3(0, -(top.y - floor) * 0.5, 0)), base.n, 0.02).p;
        const crv = new THREE.CatmullRomCurve3([top, mid, new THREE.Vector3(mid.x, floor + 0.02, mid.z).addScaledVector(base.n, 0.1)]);
        cl.add(new THREE.Mesh(new THREE.TubeGeometry(crv, 16, 0.012 + Math.random() * 0.012, 6, false), slime));
      }
      {
        const fp = base.p.clone().addScaledVector(base.n, 0.6);
        const pool = new THREE.Mesh(new THREE.CircleGeometry(0.3 + Math.random() * 0.2, 24), slime);
        pool.rotation.x = -Math.PI / 2;
        pool.position.set(fp.x, caveFloor(fp.x, fp.z) + 0.025, fp.z);
        pool.scale.set(1.3, 0.8, 1);
        pool.renderOrder = 2;
        cl.add(pool);
      }
      fold(cl);
      // The eggs on it
      const n = 3 + (c % 4);
      for (let k = 0; k < n; k++) {
        const g = new THREE.Group();
        const off = new THREE.Vector3((Math.random() - 0.5) * 1.0, (Math.random() - 0.5) * 0.8, 0);
        // On the nest, on the rock: its root just into the flesh
        g.position.copy(this.onRock(base.p.clone().add(off.applyQuaternion(q)), base.n, 0.2).p);
        g.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), base.n.clone().add(new THREE.Vector3(0, 0.9, 0)).normalize());
        const vr = variants[(c + k) % 3];
        const egg = new THREE.Mesh(vr.geo, shell);
        egg.renderOrder = 1;
        g.add(new THREE.Mesh(inner[(c + k) % 3], this.bio), egg);
        g.scale.setScalar(0.8 + Math.random() * 0.5);
        cl.add(g);
        eggs.push({ mesh: g, at: g.position.clone(), eaten: false });
      }
    });
    return eggs;
  }

  /**
   * Cocoons: man-sized bundles wound tight in pale silk, wet, lumpy with what's
   * inside, some hung from the roof on strands, some stuck to the walls, one
   * or two split and empty. Not to be eaten.
   */
  private buildCocoons(): void {
    const silk = new THREE.MeshPhysicalMaterial({ color: 0x9a9484, roughness: 0.55, sheen: 0.6, sheenColor: new THREE.Color(0xf0f0e0), sheenRoughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.3 });
    const strand = new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.4, transparent: true, opacity: 0.8 });
    const wet = new THREE.MeshPhysicalMaterial({ color: 0x3a1420, roughness: 0.2, clearcoat: 1 });
    const make = (len: number, split: boolean): THREE.Group => {
      const g = new THREE.Group();
      const prof: THREE.Vector2[] = [];
      for (let k = 0; k <= 16; k++) {
        const u = k / 16;
        prof.push(new THREE.Vector2(0.001 + Math.sin(u * Math.PI) ** 0.7 * 0.28 * (1 + 0.15 * Math.sin(u * 9)), (u - 0.5) * len));
      }
      const body = new THREE.LatheGeometry(prof, 28);
      const bp = body.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < bp.count; i++) {
        const x = bp.getX(i);
        const y = bp.getY(i);
        const z = bp.getZ(i);
        // Lumps where what's inside presses out: a shoulder, a knee, a face
        const k = 1 + fbm(x * 6, y * 5 + z * 6) * 0.18 + Math.max(0, Math.sin(y * 4.2)) * 0.06;
        bp.setXYZ(i, x * k, y, z * k);
      }
      body.computeVertexNormals();
      g.add(new THREE.Mesh(body, silk));
      if (split) {
        // Torn open down its front, dark and wet inside, empty
        const gash = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), wet);
        gash.scale.set(0.5, len * 1.6, 0.4);
        gash.position.set(0, 0.05, 0.2);
        g.add(gash);
      }
      // Wound round and round with strands, and across
      const wraps: THREE.BufferGeometry[] = [];
      for (let k = 0; k < 9; k++) {
        const pts: THREE.Vector3[] = [];
        const ph = Math.random() * 6;
        const turns = 2 + Math.random() * 2;
        for (let j = 0; j <= 40; j++) {
          const u = j / 40;
          const y = (u - 0.5) * len * 0.95;
          const r = Math.sin(u * Math.PI) ** 0.7 * 0.29 + 0.012;
          const a = ph + u * turns * Math.PI * 2 * (k % 2 ? 1 : -1);
          pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
        }
        wraps.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.006, 4, false));
      }
      g.add(new THREE.Mesh(mergeGeometries(wraps, false)!, strand));
      return g;
    };
    // Up the passage: hung from the roof (strands up to it), or stuck to a wall
    const rc = new THREE.Raycaster();
    for (const m of this.shootables) m.updateMatrixWorld(true);
    let k = 0;
    for (let i = 60; i < samples.length - 30; i += 34 + Math.floor(Math.random() * 16), k++) {
      const s = samples[i];
      if (SQUEEZES.some((q) => Math.abs(s.p.z - q.z) < q.len)) continue;
      const len = 1.4 + Math.random() * 0.5;
      const c = make(len, k % 4 === 3);
      const all = new THREE.Group();
      all.add(c);
      this.group.add(all);
      this.far.push({ obj: all, at: s.p.clone(), r: 38 });
      if (k % 2 === 0) {
        // Hung: find the rock over it
        const side = new THREE.Vector3(-s.t.z, 0, s.t.x);
        const at = s.p.clone().addScaledVector(side, (Math.random() - 0.5) * s.w * 0.7);
        rc.set(new THREE.Vector3(at.x, s.p.y + 1.5, at.z), new THREE.Vector3(0, 1, 0));
        const hit = rc.intersectObjects(this.shootables, false)[0];
        const roof = hit ? hit.point.y : s.p.y + s.h;
        const hangY = Math.max(s.p.y + 2.3 + len / 2, roof - 0.5 - len / 2);
        c.position.set(at.x, hangY, at.z);
        c.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * 6, (Math.random() - 0.5) * 0.25);
        // Its strands up to the rock
        const top = new THREE.Vector3(at.x, hangY + len / 2 - 0.05, at.z);
        const st: THREE.BufferGeometry[] = [];
        for (let j = 0; j < 4; j++) {
          const a = (j / 4) * Math.PI * 2;
          const end = new THREE.Vector3(at.x + Math.cos(a) * 0.4, roof + 0.2, at.z + Math.sin(a) * 0.4);
          st.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([top, top.clone().lerp(end, 0.5).add(new THREE.Vector3(0, -0.05, 0)), end]), 8, 0.007, 4, false));
        }
        all.add(new THREE.Mesh(mergeGeometries(st, false)!, strand));
      } else {
        // Stuck to the wall, leaning, its foot near the floor
        const w0 = CAVE.wallPoint(i, k % 4 === 1 ? 1 : -1, 0.9 + len * 0.4, 0);
        const w = this.onRock(w0.p, w0.n, 0.24);
        c.position.copy(w.p);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0).addScaledVector(w.n, -0.25).normalize());
      }
      fold(all);
    }
  }

  /** Water dripping from the roof: where it falls from, and still black pools where it lands. */
  private buildDrips(): CaveExtras['drips'] {
    const drips: CaveExtras['drips'] = [];
    const at: { x: number; z: number; r: number }[] = [];
    for (let i = 10; i < samples.length - 10; i += 9) {
      const s = samples[i];
      const side = new THREE.Vector3(-s.t.z, 0, s.t.x);
      const off = (Math.random() - 0.5) * s.w * 1.1;
      const x = s.p.x + side.x * off;
      const z = s.p.z + side.z * off;
      const roof = this.roofOver(x, z);
      drips.push({ top: new THREE.Vector3(x, (roof ? roof.p.y : s.p.y + s.h * 0.9) - 0.1, z), floor: caveFloor(x, z), t: Math.random() * 3, every: 0.8 + Math.random() * 2.5 });
      at.push({ x, z, r: 0.35 + Math.random() * 0.55 });
    }
    // The caverns' own: wide ones, their mushrooms and crystals standing in them upside down
    for (const [z, off, r] of [[-40, -0.22, 2.3], [-31, 0.2, 1.5], [-80, 0.22, 2], [-86, -0.2, 1.4], [-133, 0.24, 2.2], [-140, -0.24, 2.9]]) {
      const p = CAVE.floorAt(nearest(0, z).i, off);
      at.push({ x: p.x, z: p.z, r });
    }
    this.group.add(pools(at, caveFloor));
    return drips;
  }

  /**
   * Holes in the walls where the hounds live; for each, the pack that comes
   * out of it (when he gets past `trigger`, going on along z).
   */
  private buildHoles(): CaveExtras['packs'] {
    const out: CaveExtras['packs'] = [];
    const dark = new THREE.MeshBasicMaterial({ color: 0x010102, side: THREE.BackSide });
    for (const [zc, side, trig, n] of [
      [-38, 1, -26, 4],
      [-82, -1, -68, 5],
      [-118, 1, -106, 4]
    ]) {
      const { i } = nearest(0, zc);
      const w = CAVE.wallPoint(i, side, 0.8, 0.2);
      const hole = new THREE.Mesh(new THREE.SphereGeometry(1.3, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), dark);
      hole.position.copy(w.p);
      hole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), w.n.clone().negate());
      hole.scale.set(1, 1.3, 1.4);
      this.group.add(hole);
      const lip: THREE.BufferGeometry = new THREE.TorusGeometry(1.3, 0.38, 12, 34);
      lip.deleteAttribute('uv');
      {
        const lp = lip.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < lp.count; k++) {
          const x = lp.getX(k);
          const y = lp.getY(k);
          const f = 0.86 + ridged(x * 0.9 + zc, y * 0.9) * 0.34;
          lp.setXYZ(k, x * f, y * f, lp.getZ(k) * (0.8 + f * 0.6));
        }
      }
      const rim = new THREE.Object3D();
      rim.position.copy(w.p).addScaledVector(w.n, 0.1);
      rim.lookAt(rim.position.clone().add(w.n));
      rim.scale.set(1, 1.3, 1);
      rim.updateMatrix();
      lip.applyMatrix4(rim.matrix);
      lip.computeVertexNormals();
      this.bare.push({ g: lip, z0: w.p.z - 2, z1: w.p.z + 2 });
      this.chunks.push({ mesh: hole, lo: 0, hi: SIGHT, z0: w.p.z - 2, z1: w.p.z + 2 });
      // In it, watching: eyes, a pair to each of them
      const pairs: THREE.BufferGeometry[] = [];
      for (let k = 0; k < n; k++) {
        const x = (k - (n - 1) / 2) * 0.46;
        const y = -0.35 + ((k * 7) % 3) * 0.33;
        for (const s of [-1, 1]) pairs.push(part(new THREE.SphereGeometry(0.034, 8, 6).scale(1.25, 0.8, 0.6).translate(x + s * 0.075, y, (k % 2) * 0.16), 0xff5a2a, 1));
      }
      const eyes = new THREE.Mesh(whole(pairs), this.bio);
      eyes.position.copy(w.p).addScaledVector(w.n, 0.12);
      eyes.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), w.n);
      this.group.add(eyes);
      this.eyes.push({ obj: eyes, pack: out.length, at: eyes.position.clone() });
      const at: { x: number; z: number }[] = [];
      for (let k = 0; k < n; k++) {
        const p = w.p.clone().addScaledVector(w.n, 0.9 + (k % 2) * 0.6);
        const along = new THREE.Vector3(-w.n.z, 0, w.n.x).multiplyScalar((k - (n - 1) / 2) * 0.8);
        p.add(along);
        at.push({ x: p.x, z: p.z });
      }
      out.push({ trigger: trig, at });
    }
    return out;
  }

  /**
   * The last of it: a straight stretch, and a bend with the night's light
   * coming round it, so it's the light he finds first. And the roof over all
   * that, in lumps, for when it comes down.
   */
  private buildWayOut(): CaveExtras['exit'] {
    const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
    this.shine(V(-6, 2, -208.6), 0x9fb4ff, 15, 3.4);
    this.shine(V(2.6, 1.9, -206.4), 0x93aaf6, 12, 2);
    this.shine(V(8.6, 1.5, -202.4), 0x86a0f0, 9, 1.1);
    this.shine(V(12.2, 1.2, -196), 0x7a96e6, 8, 0.55);
    const falls: CaveExtras['exit']['falls'] = [];
    const R = rng(77);
    const N = 230;
    for (let k = 0; k < N; k++) {
      const u = (k + R()) / N;
      const i = Math.round(THREE.MathUtils.lerp(CAVE_IN.from, CAVE_IN.to, u));
      const s = 0.35 + R() ** 1.6 * 1.35;
      const to = CAVE.floorAt(i, (R() * 2 - 1) * 0.72);
      // (heaped: the later of them on the ones before)
      const pile = R();
      to.y += s * 0.3 + pile * pile * samples[i].h * 0.62;
      falls.push({ from: to.clone().setY(samples[i].p.y + samples[i].h + 1.4 + R()), to, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6)), s, i: i + pile * 5 });
    }
    falls.sort((a, b) => a.i - b.i);
    const g = this.rubble(0.17);
    const [bake, from] = [new Float32Array(N * 3), new Float32Array(N * 3)];
    g.setAttribute('bake', new THREE.InstancedBufferAttribute(bake, 3));
    g.setAttribute('bakeDir', new THREE.InstancedBufferAttribute(from, 3));
    const rocks = new THREE.InstancedMesh(g, this.loosen, N);
    const c = new THREE.Color();
    const dir = V(0, 0, 0);
    falls.forEach((f, i) => {
      rocks.setMatrixAt(i, new THREE.Matrix4().compose(f.from, f.q, V(f.s, f.s, f.s)));
      this.lightAt(f.to.clone().add(V(0, 0.4, 0)), null, c, dir).multiplyScalar(1.2).toArray(bake, i * 3);
      dir.toArray(from, i * 3);
    });
    this.lit.clear();
    rocks.frustumCulled = false;
    rocks.visible = false;
    this.group.add(rocks);
    return { rocks, falls };
  }

  /** The tracker's map: the passage drawn from above. */
  private buildMap(): HTMLCanvasElement {
    const W = 240;
    const L = 12 - MAP_Z;
    const H = Math.round((W * L) / 60);
    const c = makeCanvas(W, H);
    const g = c.getContext('2d')!;
    g.fillStyle = '#081008';
    g.fillRect(0, 0, W, H);
    const px = (x: number): number => ((x + 30) / 60) * W;
    const pz = (z: number): number => ((z - MAP_Z) / L) * H;
    g.strokeStyle = '#4a7a5a';
    g.lineCap = 'round';
    for (const s of samples) {
      g.lineWidth = (s.w * 2 * W) / 60;
      g.beginPath();
      g.moveTo(px(s.p.x), pz(s.p.z));
      g.lineTo(px(s.p.x + s.t.x * 0.6), pz(s.p.z + s.t.z * 0.6));
      g.stroke();
    }
    return c;
  }
}
