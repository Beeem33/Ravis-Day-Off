import * as THREE from 'three';
import { cover, cutTo, fromSheet, type Ground, groundNear, type Smear, Smears, solidAt, trianglesIn } from './BloodPatch';
import { bulletHoleCanvas, type HoleKind } from './BulletHoleArt';

export type DecalKind = 'blood' | 'bullethole' | 'pool';

/** A run of blood down a wall: one instance of the strip and one of the bead at its foot. */
interface Drip {
  idx: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  w: number;
  length: number;
  maxLength: number;
  speed: number;
}

/** A pool spreading out: its instance, where it is, how big it gets; or, cut to what it's on, the cut of it. */
interface Growing {
  pool: THREE.Material | null;
  idx: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  target: THREE.Vector3; // final scale
  cut: { in: Smears; s: Smear } | null;
  t: number;
  duration: number;
}

/** One thing laid down: a card in its picture's pool (`gen`: which time round), a cut one, or a drip. */
type Laid = { pool: THREE.Material; idx: number; gen: number } | { in: Smears; s: Smear } | { drip: Drip };

/** The sheet they're all painted on, for the cut ones: this many across and down, this big each. */
const ACROSS = 5;
const TILE = 192;

/**
 * BloodDecalSystem — projects splatter/bullet-hole quads onto surfaces.
 * Textures are generated procedurally on canvases; decals live in a pool
 * and the oldest are recycled once the cap is reached. Blood that lands clear
 * of any edge is a flat card; anywhere it wouldn't all have something under
 * it, it's cut to what there is (BloodPatch). What's on something that moves
 * goes with it. Wall splatter grows slow drips, as far down as there's wall,
 * and pools spread out over a few seconds.
 *
 * The decals are `lit`: shaded by the scene's lights like the surface
 * under them, so blood looks the same wherever it's spilt, and in the dark
 * is only seen where a light (the torch, a muzzle flash) actually falls.
 * `lit: false` shows them at full strength whatever the lighting.
 */
export class BloodDecalSystem {
  private bloodMats: THREE.Material[] = [];
  private poolMats: THREE.Material[] = [];
  /** Bullet holes, a few of each kind of surface's. */
  private holeMats: Record<HoleKind, THREE.Material[]>;
  private holeSet = new Set<THREE.Material>();
  private dripMat: THREE.Material;
  private lit: boolean;
  /** Alien blood: yellow-green, not red. */
  private alien: boolean;
  /** Not blood at all: something orange splattered about (a canteen's curry), painted the same way. */
  private orange: boolean;
  /** The cut ones: the world's, and whatever's on each thing that moves, on it. */
  private cuts: Smears | null = null;
  private movers = new Map<THREE.Object3D, Smears>();
  private sheet: THREE.Material | null = null;
  private tiles = new Map<THREE.Material, HTMLCanvasElement>();
  /** What's on each thing, and how it was stood: moved since, its blood's to go with it; gone, so's that. */
  private stuck = new Map<THREE.Object3D, { m: THREE.Matrix4; laid: Laid[] }>();
  /**
   * Flat holes and splats, drawn instanced: one draw call per texture
   * however many there are, instead of one each. An SMG puts hundreds of
   * holes in a room in a minute; as single meshes that was hundreds of draw
   * calls, each lit by every light. Each pool is a ring: past its cap the
   * oldest is overwritten.
   */
  private pools = new Map<THREE.Material, { im: THREE.InstancedMesh; next: number; used: number; cap: number; gen: Uint16Array }>();
  /** Every placement in order (for the warm-up's mark and trim). */
  private log: ({ in: Smears; s: Smear } | { pool: THREE.Material; idx: number })[] = [];
  private static ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  /**
   * Drips are instanced too (a strip and a bead each, two instanced meshes
   * for all of them); as meshes of their own a wall shot up made hundreds of
   * lit draw calls, and the level got slower the longer the fight went on.
   */
  private drips: Drip[] = [];
  private dripIM: THREE.InstancedMesh | null = null;
  private beadIM: THREE.InstancedMesh | null = null;
  private dripNext = 0;
  private growing: Growing[] = [];
  private static tmpM = new THREE.Matrix4();
  private static tmpS = new THREE.Vector3();
  private static tmpP = new THREE.Vector3();
  private geo = new THREE.PlaneGeometry(1, 1);
  private dripGeo: THREE.PlaneGeometry;
  private max = 900; // how much of it's cut can stay (and a third of that, drips)
  private maxDrips = 300;

  constructor(
    private scene: THREE.Scene,
    opts: { lit?: boolean; max?: number; alien?: boolean; orange?: boolean } = {}
  ) {
    this.lit = opts.lit ?? true;
    this.alien = opts.alien ?? false;
    this.orange = opts.orange ?? false;
    if (opts.max) {
      this.max = opts.max;
      this.maxDrips = Math.min(this.maxDrips, Math.round(opts.max / 3));
    }
    for (let i = 0; i < 6; i++) this.bloodMats.push(this.makeMaterial(this.drawSplatter(i * 7 + 1, false), 0.65));
    for (let i = 0; i < 4; i++) this.poolMats.push(this.makeMaterial(this.drawSplatter(i * 13 + 3, true), 0.58));
    const holes = (kind: HoleKind, n: number): THREE.Material[] => Array.from({ length: n }, (_, i) => {
      const m = this.makeMaterial(bulletHoleCanvas(kind, i + 1), 0.9);
      this.holeSet.add(m);
      return m;
    });
    this.holeMats = { plaster: holes('plaster', 5), metal: holes('metal', 3), wood: holes('wood', 3) };
    this.dripMat = this.material(0.65, {
      color: this.orange ? 0xb0500a : this.alien ? 0x6a7a10 : 0x5a0a0c,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      side: THREE.DoubleSide
    });
    // Drip strip anchored at its TOP so scaling Y grows it downward
    this.dripGeo = new THREE.PlaneGeometry(1, 1);
    this.dripGeo.translate(0, -0.5, 0);
    this.ensureDrips();
    ((scene.userData.bloodSystems ??= []) as BloodDecalSystem[]).push(this);
  }

  /**
   * Lit: shaded by the lights like the surface under it (Lambert: a wall
   * sprayed over and over is layer on layer of these, each shaded per pixel
   * by every light, and the physical model cost two and a half times as much
   * for a sheen nobody saw in the dark). Unlit: flat colour.
   */
  private material(_roughness: number, params: THREE.MeshBasicMaterialParameters): THREE.Material {
    return this.lit ? new THREE.MeshLambertMaterial(params) : new THREE.MeshBasicMaterial(params);
  }

  private makeMaterial(canvas: HTMLCanvasElement, roughness: number): THREE.Material {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = this.material(roughness, {
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide
    });
    this.tiles.set(mat, canvas);
    return mat;
  }

  /**
   * One splat of blood, painted (seeded, so each texture's its own): a pool
   * is one spread of it with a ragged, lobed edge; a splat is a drop that's
   * hit and burst, its edge crenellated, thrown-off droplets round it that
   * get smaller and longer the further they flew, a spine or two of it
   * running out. Each shape is laid down once, solid, over a thinner film of
   * it a little wider (so the edge is the colour blood is where it's thin,
   * and overlaps never show as rings), in the dark red of real blood rather
   * than paint.
   */
  private drawSplatter(seed: number, pool: boolean): HTMLCanvasElement {
    const N = 256;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d')!;
    let s = seed * 2654435761;
    const rnd = (): number => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // Thick (k 0) to thin (k 1): the blood's own colour
    const col = (k: number, a: number): string =>
      this.orange
        ? `rgba(${Math.round(150 + 55 * k)}, ${Math.round(58 + 40 * k)}, 8, ${a})`
        : this.alien
          ? `rgba(${Math.round(66 + 40 * k)}, ${Math.round(92 + 50 * k)}, 10, ${a})`
          : `rgba(${Math.round(70 + 62 * k)}, ${Math.round(3 + 9 * k)}, ${Math.round(5 + 8 * k)}, ${a})`;
    // A blob round (x, y), radius r, its edge wobbled by a few slow waves and `crenel` of fine scalloping
    type Blob = { x: number; y: number; r: number; waves: number[][]; crenel: number; cf: number; cp: number };
    const blob = (x: number, y: number, r: number, wobble: number, crenel: number): Blob => {
      const waves: number[][] = [];
      for (let i = 0; i < 4; i++) waves.push([2 + Math.floor(rnd() * 5), (wobble * (0.4 + rnd())) / (i + 1), rnd() * Math.PI * 2]);
      return { x, y, r, waves, crenel, cf: 14 + Math.floor(rnd() * 14), cp: rnd() * 6.28 };
    };
    const trace = (b: Blob, grow: number): void => {
      g.beginPath();
      for (let i = 0; i <= 120; i++) {
        const a = (i / 120) * Math.PI * 2;
        let k = 1;
        for (const [f, amp, ph] of b.waves) k += amp * Math.sin(f * a + ph);
        k += b.crenel * Math.abs(Math.sin(b.cf * a * 0.5 + b.cp));
        const rr = Math.max(0.5, b.r * k + grow);
        const x = b.x + Math.cos(a) * rr;
        const y = b.y + Math.sin(a) * rr;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
    };
    // A drop flung off: an elongated bead along the way it flew, with a tail of a smaller one behind
    type Drop = { x: number; y: number; r: number; ang: number; len: number };
    const dropPath = (d: Drop, grow: number): void => {
      g.beginPath();
      g.ellipse(d.x, d.y, d.r * d.len + grow, d.r + grow, d.ang, 0, Math.PI * 2);
      if (d.len > 1.6) {
        const tx = d.x - Math.cos(d.ang) * d.r * (d.len + 1.2);
        const ty = d.y - Math.sin(d.ang) * d.r * (d.len + 1.2);
        g.moveTo(tx + d.r * 0.45 + grow, ty);
        g.ellipse(tx, ty, d.r * 0.45 + grow, d.r * 0.4 + grow, d.ang, 0, Math.PI * 2);
      }
    };
    const cx = N / 2;
    const cy = N / 2;
    const blobs: Blob[] = [];
    const drops: Drop[] = [];
    if (pool) {
      // One spread, lobed where it ran further one way than another
      const R = 62 + rnd() * 14;
      blobs.push(blob(cx, cy, R, 0.16, 0.012));
      const lobes = 3 + Math.floor(rnd() * 4);
      for (let i = 0; i < lobes; i++) {
        const a = rnd() * Math.PI * 2;
        const d = R * (0.45 + rnd() * 0.5);
        blobs.push(blob(cx + Math.cos(a) * d, cy + Math.sin(a) * d, R * (0.3 + rnd() * 0.35), 0.22, 0.015));
      }
      // A few drops that landed apart from it
      const n = 3 + Math.floor(rnd() * 6);
      for (let i = 0; i < n; i++) {
        const a = rnd() * Math.PI * 2;
        const d = R * (1.25 + rnd() * 0.5);
        drops.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, r: 1.5 + rnd() * 3.5, ang: a, len: 1 + rnd() * 0.6 });
      }
    } else {
      // The drop itself, burst on landing
      const R = 22 + rnd() * 14;
      blobs.push(blob(cx, cy, R, 0.1, 0.06 + rnd() * 0.05));
      if (rnd() < 0.6) {
        const a = rnd() * Math.PI * 2;
        blobs.push(blob(cx + Math.cos(a) * R * 0.6, cy + Math.sin(a) * R * 0.6, R * (0.4 + rnd() * 0.3), 0.15, 0.05));
      }
      // Thrown off it: mostly toward a side or two (the way it was going), smaller and longer the further they went
      const sides = 1 + Math.floor(rnd() * 3);
      const dirs: number[] = [];
      for (let i = 0; i < sides; i++) dirs.push(rnd() * Math.PI * 2);
      const n = 14 + Math.floor(rnd() * 16);
      for (let i = 0; i < n; i++) {
        const a = rnd() < 0.75 ? dirs[Math.floor(rnd() * sides)] + (rnd() - 0.5) * 1.1 : rnd() * Math.PI * 2;
        const f = Math.pow(rnd(), 0.8);
        const d = R * 1.15 + f * (N * 0.46 - R * 1.15);
        drops.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, r: Math.max(0.9, (1 - f * 0.8) * (2 + rnd() * 4)), ang: a, len: 1 + f * (1 + rnd() * 2.2) });
      }
      // A spine or two running out of it: beads getting smaller
      const spines = Math.floor(rnd() * 3);
      for (let i = 0; i < spines; i++) {
        const a = dirs[i % sides] + (rnd() - 0.5) * 0.5;
        let d = R * 0.8;
        let r = R * 0.28;
        while (r > 1.2 && d < N * 0.45) {
          drops.push({ x: cx + Math.cos(a) * d, y: cy + Math.sin(a) * d, r, ang: a, len: 1.3 });
          d += r * 1.7;
          r *= 0.78;
        }
      }
    }
    // The thin film round the edge of it all
    g.fillStyle = col(1, 0.5);
    for (const b of blobs) {
      trace(b, 2.2);
      g.fill();
    }
    for (const d of drops) {
      dropPath(d, 0.8);
      g.fill();
    }
    // And the blood itself, solid
    g.fillStyle = col(0.12, 1);
    for (const b of blobs) {
      trace(b, 0);
      g.fill();
    }
    for (const d of drops) {
      dropPath(d, 0);
      g.fill();
    }
    // Deeper where it's pooled thickest, toward the middle
    g.globalCompositeOperation = 'source-atop';
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, pool ? 80 : 34);
    grad.addColorStop(0, 'rgba(25, 0, 2, 0.35)');
    grad.addColorStop(1, 'rgba(25, 0, 2, 0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, N, N);
    // The wet sheen across it (faint: the lights do the rest)
    const sx = cx + (rnd() - 0.5) * 30;
    const sy = cy + (rnd() - 0.5) * 30;
    const sheen = g.createRadialGradient(sx, sy, 0, sx, sy, pool ? 50 : 16);
    sheen.addColorStop(0, 'rgba(255, 190, 190, 0.07)');
    sheen.addColorStop(1, 'rgba(255, 190, 190, 0)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, N, N);
    g.globalCompositeOperation = 'source-over';
    return c;
  }

  /** Every picture on one sheet, for the cut ones: they're one draw between them. */
  private sheetMat(): THREE.Material {
    if (this.sheet) return this.sheet;
    const c = document.createElement('canvas');
    c.width = c.height = ACROSS * TILE;
    const g = c.getContext('2d')!;
    let i = 0;
    for (const of of this.tiles.values()) {
      g.drawImage(of, (i % ACROSS) * TILE, Math.floor(i / ACROSS) * TILE, TILE, TILE);
      i++;
    }
    // (and what a drip's made of, last)
    const drip = this.dripMat as THREE.MeshBasicMaterial;
    g.globalAlpha = drip.opacity;
    g.fillStyle = `#${drip.color.getHexString()}`;
    g.fillRect((i % ACROSS) * TILE, Math.floor(i / ACROSS) * TILE, TILE, TILE);
    const m = this.makeMaterial(c, 0.65);
    this.tiles.delete(m);
    fromSheet(m, ACROSS);
    return (this.sheet = m);
  }

  /** Which square of it a picture's on (a drip's: null). */
  private cellOf(mat: THREE.Material | null): [number, number] {
    const at = mat ? [...this.tiles.keys()].indexOf(mat) : this.tiles.size;
    return [at % ACROSS, ACROSS - 1 - Math.floor(at / ACROSS)];
  }

  /** Where cut blood goes: the world's, or `on`'s own if that's something that moves. */
  private cutsOn(on: THREE.Object3D | null): Smears {
    if (!on) return (this.cuts ??= new Smears(this.scene, this.sheetMat(), Math.max(9000, this.max * 48)));
    let s = this.movers.get(on);
    if (!s || !s.mesh.parent) this.movers.set(on, (s = new Smears(on, this.sheetMat(), 3000)));
    return s;
  }

  private remember(on: THREE.Object3D | null, what: Laid): void {
    if (!on) return;
    let k = this.stuck.get(on);
    if (!k) this.stuck.set(on, (k = { m: on.matrixWorld.clone(), laid: [] }));
    k.laid.push(what);
    if (k.laid.length > 400) k.laid.splice(0, 100);
  }

  /** Corners of a card (its matrix) as they'd be in `into`'s own frame: two triangles of it. */
  private static card(m: THREE.Matrix4, into: THREE.Matrix4 | null): number[][] {
    const M = into ? new THREE.Matrix4().multiplyMatrices(into, m) : m;
    const n = new THREE.Vector3().setFromMatrixColumn(M, 2).normalize();
    const p = new THREE.Vector3();
    return [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
      p.set(x / 2, y / 2, 0).applyMatrix4(M);
      return [p.x, p.y, p.z, n.x, n.y, n.z, (x + 1) / 2, (y + 1) / 2];
    });
  }

  /** One thing that's been laid down, taken off where it is and put on `parent`, which it'll move with. */
  private lift(what: Laid, parent: THREE.Object3D, inv: THREE.Matrix4): boolean {
    const on = this.cutsOn(parent);
    const mid = new THREE.Vector3();
    if ('drip' in what) {
      const d = what.drip;
      if (d.idx < 0) return false;
      const M = new THREE.Matrix4();
      const cell = this.cellOf(null);
      M.compose(new THREE.Vector3(d.pos.x, d.pos.y - d.length / 2, d.pos.z), d.quat, new THREE.Vector3(d.w, Math.max(0.001, d.length), 1));
      on.add(BloodDecalSystem.card(M, inv), cell, mid.copy(d.pos).applyMatrix4(inv));
      M.compose(new THREE.Vector3(d.pos.x, d.pos.y - d.length, d.pos.z), d.quat, new THREE.Vector3(d.w * 1.8, d.w * 1.8, 1));
      on.add(BloodDecalSystem.card(M, inv), cell, mid);
      this.dripIM!.setMatrixAt(d.idx, BloodDecalSystem.ZERO);
      this.beadIM!.setMatrixAt(d.idx, BloodDecalSystem.ZERO);
      this.dripIM!.instanceMatrix.needsUpdate = this.beadIM!.instanceMatrix.needsUpdate = true;
      const at = this.drips.indexOf(d);
      if (at >= 0) this.drips.splice(at, 1);
      this.dripOf[d.idx] = null;
      d.idx = -1;
      return true;
    }
    if ('in' in what) {
      if (what.s.gone || what.in === on) return false;
      const { pts, cell } = what.in.take(what.s);
      const n = new THREE.Vector3();
      for (const c of pts) {
        mid.set(c[0], c[1], c[2]).applyMatrix4(inv);
        n.set(c[3], c[4], c[5]).transformDirection(inv);
        c.splice(0, 6, mid.x, mid.y, mid.z, n.x, n.y, n.z);
      }
      const s = on.add(pts, cell, what.s.at.clone().applyMatrix4(inv));
      what.in.lose(what.s);
      const g = this.growing.find((x) => x.cut?.s === what.s);
      if (g) {
        if (s) g.cut = { in: on, s };
        else this.growing.splice(this.growing.indexOf(g), 1);
      }
      return true;
    }
    const pool = this.pools.get(what.pool)!;
    if (pool.gen[what.idx] !== what.gen) return false;
    const M = BloodDecalSystem.tmpM;
    pool.im.getMatrixAt(what.idx, M);
    if (M.elements[0] === 0 && M.elements[5] === 0) return false;
    const g = this.growing.find((x) => x.pool === what.pool && x.idx === what.idx);
    // (still spreading: all of it, shown as far as it's got)
    if (g) M.compose(g.pos, g.quat, g.target);
    const s = on.add(BloodDecalSystem.card(M, inv), this.cellOf(what.pool), mid.setFromMatrixPosition(M).applyMatrix4(inv));
    if (g) {
      if (s) {
        g.pool = null;
        g.cut = { in: on, s };
        on.spread(s, BloodDecalSystem.spreadOf(g));
      } else this.growing.splice(this.growing.indexOf(g), 1);
    }
    pool.im.setMatrixAt(what.idx, BloodDecalSystem.ZERO);
    pool.im.instanceMatrix.needsUpdate = true;
    pool.gen[what.idx]++;
    return true;
  }

  /** One thing that's been laid down, gone. */
  private wipe(what: Laid): void {
    if ('drip' in what) {
      const { idx } = what.drip;
      if (idx < 0) return;
      this.dripIM!.setMatrixAt(idx, BloodDecalSystem.ZERO);
      this.beadIM!.setMatrixAt(idx, BloodDecalSystem.ZERO);
      this.dripIM!.instanceMatrix.needsUpdate = this.beadIM!.instanceMatrix.needsUpdate = true;
      const at = this.drips.indexOf(what.drip);
      if (at >= 0) this.drips.splice(at, 1);
      this.dripOf[idx] = null;
      what.drip.idx = -1;
      return;
    }
    const cut = 'in' in what ? what.s : null;
    const g = this.growing.findIndex((x) => (cut ? x.cut?.s === cut : x.pool === (what as { pool: THREE.Material }).pool && x.idx === (what as { idx: number }).idx));
    if ('in' in what) {
      if (what.s.gone) return;
      what.in.lose(what.s);
    } else {
      const pool = this.pools.get(what.pool)!;
      if (pool.gen[what.idx] !== what.gen) return;
      pool.im.setMatrixAt(what.idx, BloodDecalSystem.ZERO);
      pool.im.instanceMatrix.needsUpdate = true;
      pool.gen[what.idx]++;
    }
    if (g >= 0) this.growing.splice(g, 1);
  }

  /** Whatever's been bled on and has moved since takes it along; whatever's been taken away takes it too. */
  private follow(): void {
    for (const [o, k] of this.stuck) {
      const a = o.matrixWorld.elements;
      const b = k.m.elements;
      if (!o.parent) {
        for (const w of k.laid) this.wipe(w);
        this.stuck.delete(o);
        continue;
      }
      let moved = false;
      for (let i = 0; i < 15 && !moved; i++) if (Math.abs(a[i] - b[i]) > 2e-4) moved = true;
      if (!moved) continue;
      const inv = k.m.clone().invert();
      for (const w of k.laid) this.lift(w, o, inv);
      // (from now on it goes straight on it)
      o.userData.carry ??= o;
      this.stuck.delete(o);
    }
  }

  /** One of everything drawn somewhere out of sight, so the first of a fight compiles and uploads nothing (trimTo takes them back). */
  warm(at: THREE.Vector3): void {
    const m = new THREE.Mesh(this.geo, this.bloodMats[0]);
    m.position.copy(at);
    m.rotation.x = -Math.PI / 2;
    for (const mat of [this.bloodMats[0], this.poolMats[0], this.holeMats.plaster[0]]) this.instance(mat, m);
    const on = this.cutsOn(null);
    m.updateMatrix();
    const s = on.add(BloodDecalSystem.card(m.matrix, null), this.cellOf(this.bloodMats[0]), at);
    if (s) this.log.push({ in: on, s });
  }

  /** How many decals are placed. The shader warm-up uses it as a mark. */
  get count(): number {
    return this.log.length;
  }

  /** Drop every decal placed after mark `n` — undoes the warm-up ones. */
  trimTo(n: number): void {
    while (this.log.length > n) {
      const e = this.log.pop()!;
      if ('in' in e) e.in.lose(e.s);
      else {
        const p = this.pools.get(e.pool)!;
        p.im.setMatrixAt(e.idx, BloodDecalSystem.ZERO);
        p.im.instanceMatrix.needsUpdate = true;
        if ((p.next - 1 + p.cap) % p.cap === e.idx) {
          p.next = e.idx;
          p.used = Math.max(0, p.used - 1);
          p.im.count = p.used;
        }
      }
    }
  }

  /** Into its texture's instanced pool (made on first use). */
  private instance(mat: THREE.Material, mesh: THREE.Mesh): number {
    let p = this.pools.get(mat);
    if (!p) {
      const cap = this.holeSet.has(mat) ? 260 : 220;
      const im = new THREE.InstancedMesh(this.geo, mat, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      im.frustumCulled = false;
      im.renderOrder = 2;
      this.scene.add(im);
      p = { im, next: 0, used: 0, cap, gen: new Uint16Array(cap) };
      this.pools.set(mat, p);
    }
    mesh.updateMatrix();
    const idx = p.next;
    p.im.setMatrixAt(idx, mesh.matrix);
    p.gen[idx]++;
    this.log.push({ pool: mat, idx });
    p.next = (p.next + 1) % p.cap;
    p.used = Math.min(p.cap, p.used + 1);
    p.im.count = p.used;
    p.im.instanceMatrix.needsUpdate = true;
    return idx;
  }

  private static readonly feel = new THREE.Raycaster();
  private swept = 0;
  /** Whatever's on something that isn't there any more goes too: `gone` asked of a few of them each time. */
  sweep(gone: (p: THREE.Vector3) => boolean, n = 40): void {
    let left = n;
    let skip = this.swept;
    let all = 0;
    for (const p of this.pools.values()) {
      all += p.used;
      if (skip >= p.used) {
        skip -= p.used;
        continue;
      }
      for (let i = skip; i < p.used && left > 0; i++, left--) {
        p.im.getMatrixAt(i, BloodDecalSystem.tmpM);
        const at = BloodDecalSystem.tmpP.setFromMatrixPosition(BloodDecalSystem.tmpM);
        if (at.y < -100 || !gone(at)) continue;
        p.im.setMatrixAt(i, BloodDecalSystem.tmpM.makeScale(0, 0, 0).setPosition(0, -300, 0));
        p.im.instanceMatrix.needsUpdate = true;
        const k = this.growing.findIndex((g) => g.pool === p.im.material && g.idx === i);
        if (k >= 0) this.growing.splice(k, 1);
      }
      skip = 0;
    }
    this.swept = this.swept + n >= all ? 0 : this.swept + n;
    const cut = this.cuts?.all;
    if (!cut?.length) return;
    for (let i = 0; i < Math.min(n, cut.length); i++) {
      const s = cut[(this.sweptCut = (this.sweptCut + 1) % cut.length)];
      if (gone(s.at)) this.wipe({ in: this.cuts!, s });
      if (!cut.length) return;
    }
  }
  private sweptCut = 0;

  /**
   * Everything on a surface that's about to move (a door kicked in off its
   * hinges): every splat, hole, pool and drip whose centre is inside `box`
   * is lifted off the world and put on `parent`, where it stays, so it goes
   * down with the door instead of hanging where the door was.
   */
  adopt(box: THREE.Box3, parent: THREE.Object3D): number {
    parent.updateWorldMatrix(true, false);
    const inv = parent.matrixWorld.clone().invert();
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const mine: Laid[] = [];
    for (const [mat, pool] of this.pools)
      for (let i = 0; i < pool.used; i++) {
        pool.im.getMatrixAt(i, m);
        if (m.elements[0] === 0 && m.elements[5] === 0) continue;
        if (box.containsPoint(p.setFromMatrixPosition(m))) mine.push({ pool: mat, idx: i, gen: pool.gen[i] });
      }
    if (this.cuts) for (const s of this.cuts.all) if (box.containsPoint(s.at)) mine.push({ in: this.cuts, s });
    for (const d of this.dripOf) if (d && box.containsPoint(d.pos)) mine.push({ drip: d });
    let n = 0;
    for (const w of mine) if (this.lift(w, parent, inv)) n++;
    return n;
  }

  /**
   * Place a decal on a surface.
   * @param point  world hit point
   * @param normal world surface normal
   * @param surface the object hit: what it's cut to, and goes with if that moves
   */
  place(
    kind: DecalKind,
    point: THREE.Vector3,
    normal: THREE.Vector3,
    size?: number,
    /** Optional travel direction: the splatter is stretched along it (projected onto the surface). */
    stretchDir?: THREE.Vector3,
    stretch = 1,
    surface?: THREE.Object3D,
    /** What a bullet hole is in: a `surface` name (metal, wood; anything else is plaster). */
    into?: string
  ): void {
    let mat: THREE.Material;
    let scale: number;
    if (kind === 'blood') {
      mat = this.bloodMats[Math.floor(Math.random() * this.bloodMats.length)];
      scale = size ?? 0.5 + Math.random() * 0.7;
    } else if (kind === 'pool') {
      mat = this.poolMats[Math.floor(Math.random() * this.poolMats.length)];
      scale = size ?? 1.2 + Math.random() * 0.8;
    } else {
      const of = this.holeMats[into === 'metal' || into === 'wood' ? into : 'plaster'];
      mat = of[Math.floor(Math.random() * of.length)];
      scale = size ?? 0.1 + Math.random() * 0.05;
    }
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.scale.setScalar(scale);
    const n = normal.clone().normalize();
    mesh.position.copy(point);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const proj = stretchDir ? stretchDir.clone().addScaledVector(n, -stretchDir.dot(n)) : null;
    if (proj && proj.lengthSq() > 1e-4 && stretch > 1) {
      proj.normalize();
      const localX = new THREE.Vector3(1, 0, 0).applyQuaternion(mesh.quaternion);
      const angle = Math.atan2(localX.clone().cross(proj).dot(n), localX.dot(proj));
      mesh.rotateZ(angle);
      mesh.scale.set(scale * stretch, scale * (0.55 + Math.random() * 0.25), 1);
      mesh.position.addScaledVector(proj, scale * stretch * 0.3);
    } else {
      // (a hole's painted lit from above: on a wall it stays about the right way up)
      mesh.rotateZ(kind === 'bullethole' && Math.abs(n.y) < 0.7 ? (Math.random() - 0.5) * 0.7 : Math.random() * Math.PI * 2);
    }

    const list = (this.scene.userData.bloodOn as (() => THREE.Object3D[]) | undefined)?.();
    let on = (surface as THREE.Mesh | undefined)?.isMesh ? surface! : null;
    // (a drip, a trail: only where it is. On a lift's deck it's to go with the deck)
    if (!on && list && kind !== 'bullethole') {
      const r = BloodDecalSystem.feel;
      r.layers.enableAll();
      r.set(mesh.position.clone().addScaledVector(n, 0.12), n.clone().negate());
      r.far = 0.3;
      const h = r.intersectObjects(list.filter((o) => o.userData.carry), false)[0];
      if (h && !h.object.userData.enemy && !h.object.userData.glass) {
        if (h.object.userData.noDecal) return;
        on = h.object;
      }
    }
    const carry = (on?.userData.carry as THREE.Object3D | undefined) ?? null;
    const rough = !!on?.userData.projectDecals;
    const { x: sx, y: sy } = mesh.scale;
    const drips = kind === 'blood' && Math.abs(n.y) < 0.5;
    let near: Ground[] | null = null;
    // (a hole's too small to hang over anything: it's only cut to a cave's rock, or put on what moves)
    if ((list || on) && (kind !== 'bullethole' || rough || carry)) {
      const all = kind === 'bullethole' ? [on!] : !list ? [on!] : on && !list.includes(on) ? [...list, on] : list;
      near = groundNear(all, mesh.position, Math.hypot(sx, sy) / 2 + (drips ? 0.7 : 0.1), on);
      const frame = new THREE.Matrix4().compose(mesh.position, mesh.quaternion, new THREE.Vector3(1, 1, 1));
      const deep = rough ? Math.max(0.25, Math.max(sx, sy) * 0.4) : 0;
      const z0 = rough ? -deep : kind === 'bullethole' ? -0.05 : kind === 'pool' ? -0.22 : -0.3;
      const z1 = rough ? deep : kind === 'blood' ? 0.12 : 0.05;
      const tris = trianglesIn(near, frame, -sx / 2, sx / 2, -sy / 2, sy / 2, z0, z1, rough ? 0.12 : 0.35);
      const under = cover(tris, sx, sy);
      if (!under.all || rough || carry) {
        const pts = cutTo(tris, sx, sy, z0, z1, under.grid, 0.006 + Math.random() * 0.004);
        if (!pts.length) return; // (nothing there for it to be on)
        const into = this.cutsOn(carry);
        const M = carry ? new THREE.Matrix4().copy(carry.matrixWorld).invert().multiply(frame) : frame;
        const p = new THREE.Vector3();
        const q = new THREE.Vector3();
        for (const c of pts) {
          const u = c[0] / sx + 0.5;
          const v = c[1] / sy + 0.5;
          p.set(c[0], c[1], c[2]).applyMatrix4(M);
          q.set(c[3], c[4], c[5]).transformDirection(M);
          c.splice(0, 6, p.x, p.y, p.z, q.x, q.y, q.z, u, v);
        }
        const s = into.add(pts, this.cellOf(mat), p.setFromMatrixPosition(M));
        if (!s) return;
        this.log.push({ in: into, s });
        if (!carry) this.remember(on, { in: into, s });
        if (kind === 'pool') {
          into.spread(s, 0.08);
          this.growing.push({ pool: null, idx: -1, pos: mesh.position, quat: mesh.quaternion, target: mesh.scale, cut: { in: into, s }, t: 0, duration: 5 + Math.random() * 3 });
        } else if (drips && !rough) this.spawnDrips(mesh, n, near, on, carry);
        return;
      }
    }
    mesh.position.addScaledVector(n, 0.012 + Math.random() * 0.006);

    // Holes, splats and pools into their instanced pools
    if (kind !== 'pool') {
      const idx = this.instance(mat, mesh);
      this.remember(on, { pool: mat, idx, gen: this.pools.get(mat)!.gen[idx] });
      if (drips) this.spawnDrips(mesh, n, near, on, null);
      return;
    }
    // Pools seep outward instead of appearing fully formed (their instance grown in update)
    const target = mesh.scale.clone();
    mesh.scale.multiplyScalar(0.08);
    const idx = this.instance(mat, mesh);
    this.remember(on, { pool: mat, idx, gen: this.pools.get(mat)!.gen[idx] });
    const prev = this.growing.findIndex((x) => x.pool === mat && x.idx === idx);
    if (prev >= 0) this.growing.splice(prev, 1);
    this.growing.push({ pool: mat, idx, pos: mesh.position.clone(), quat: mesh.quaternion.clone(), target, cut: null, t: 0, duration: 5 + Math.random() * 3 });
  }

  private spawnDrips(decal: THREE.Mesh, n: THREE.Vector3, near: Ground[] | null, on: THREE.Object3D | null, carry: THREE.Object3D | null): void {
    const count = 1 + Math.floor(Math.random() * 3);
    // Face along the normal with local Y as near up as the wall goes, so the strip hangs down it
    const up = new THREE.Vector3(0, 1, 0).addScaledVector(n, -n.y).normalize();
    const across = new THREE.Vector3().crossVectors(up, n).normalize();
    const quat = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, up, n));
    const wide = decal.scale.x * 0.25;
    const tall = decal.scale.y * 0.15;
    const wall = near ? trianglesIn(near, new THREE.Matrix4().compose(decal.position, quat, new THREE.Vector3(1, 1, 1)), -wide, wide, -tall - 0.65, tall, -0.06, 0.04, 0.7) : null;
    this.ensureDrips();
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * 2 * wide;
      const y = (Math.random() - 0.5) * 2 * tall;
      // As far as there's wall to run down
      let maxLen = 0.15 + Math.random() * 0.45;
      if (wall) {
        if (!solidAt(wall, x, y)) continue;
        let l = 0.03;
        while (l < maxLen && solidAt(wall, x, y - l)) l += 0.03;
        maxLen = Math.min(maxLen, l - 0.03);
        if (maxLen < 0.04) continue;
      }
      const w = 0.008 + Math.random() * 0.012;
      const start = decal.position.clone().addScaledVector(across, x).addScaledVector(up, y).addScaledVector(n, carry ? 0.014 : 0.004);
      const idx = this.dripNext;
      this.dripNext = (this.dripNext + 1) % this.maxDrips;
      const old = this.dripOf[idx];
      if (old) this.wipe({ drip: old });
      const d: Drip = { idx, pos: start, quat: quat.clone(), w, length: 0, maxLength: maxLen, speed: 0.02 + Math.random() * 0.05 };
      this.dripOf[idx] = d;
      // (on something that moves it's run already: it goes with it)
      if (carry) {
        d.length = maxLen * 0.6;
        this.lift({ drip: d }, carry, new THREE.Matrix4().copy(carry.matrixWorld).invert());
        continue;
      }
      this.drips.push(d);
      this.remember(on, { drip: d });
      this.dripIM!.count = Math.max(this.dripIM!.count, idx + 1);
      this.beadIM!.count = this.dripIM!.count;
      this.setDrip(d);
    }
  }
  /** Whose each strip is, run its length or not. */
  private dripOf: (Drip | null)[] = [];

  /** The drips' two instanced meshes (made up front, so the scene's warm-up compiles their material). */
  private ensureDrips(): void {
    if (this.dripIM) return;
    const mk = (g: THREE.BufferGeometry): THREE.InstancedMesh => {
      const im = new THREE.InstancedMesh(g, this.dripMat, this.maxDrips);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let k = 0; k < this.maxDrips; k++) im.setMatrixAt(k, BloodDecalSystem.ZERO);
      im.count = 0;
      im.frustumCulled = false;
      im.renderOrder = 3;
      this.scene.add(im);
      return im;
    };
    this.dripIM = mk(this.dripGeo);
    this.beadIM = mk(this.geo);
  }

  /** A drip's strip and bead, as long as it's run so far. */
  private setDrip(d: Drip): void {
    const M = BloodDecalSystem.tmpM;
    const S = BloodDecalSystem.tmpS;
    M.compose(d.pos, d.quat, S.set(d.w, Math.max(0.001, d.length), 1));
    this.dripIM!.setMatrixAt(d.idx, M);
    const P = BloodDecalSystem.tmpP.copy(d.pos);
    P.y -= d.length;
    M.compose(P, d.quat, S.setScalar(d.w * 1.8));
    this.beadIM!.setMatrixAt(d.idx, M);
    this.dripIM!.instanceMatrix.needsUpdate = true;
    this.beadIM!.instanceMatrix.needsUpdate = true;
  }

  /** How far out a pool's got: fast to start, a long tail. */
  private static spreadOf(g: Growing): number {
    return 0.08 + 0.92 * (1 - Math.pow(1 - Math.min(1, g.t / g.duration), 2.2));
  }

  /** Advance drips and spreading pools. Call once per frame. */
  update(dt: number): void {
    // (a drip that's run its length is done with: nothing more to do for it each frame)
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      // Slows as it runs and thins out
      d.length = Math.min(d.maxLength, d.length + d.speed * dt * (1 - 0.5 * (d.length / d.maxLength)));
      this.setDrip(d);
      if (d.length >= d.maxLength) this.drips.splice(i, 1);
    }
    const M = BloodDecalSystem.tmpM;
    const S = BloodDecalSystem.tmpS;
    this.follow();
    for (let i = this.growing.length - 1; i >= 0; i--) {
      const g = this.growing[i];
      g.t += dt;
      const k = Math.min(1, g.t / g.duration);
      const e = BloodDecalSystem.spreadOf(g);
      if (g.cut) {
        if (g.cut.s.gone) {
          this.growing.splice(i, 1);
          continue;
        }
        g.cut.in.spread(g.cut.s, e);
      } else {
        const p = this.pools.get(g.pool!)!;
        M.compose(g.pos, g.quat, S.set(g.target.x * e, g.target.y * e, 1));
        p.im.setMatrixAt(g.idx, M);
        p.im.instanceMatrix.needsUpdate = true;
      }
      if (k >= 1) this.growing.splice(i, 1);
    }
  }
}
