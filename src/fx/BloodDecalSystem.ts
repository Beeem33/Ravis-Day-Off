import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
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

/** A pool spreading out: its instance, where it is, how big it gets. */
interface Growing {
  pool: THREE.Material;
  idx: number;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  target: THREE.Vector3; // final scale
  t: number;
  duration: number;
}

/**
 * BloodDecalSystem — projects splatter/bullet-hole quads onto surfaces.
 * Textures are generated procedurally on canvases; decals live in a pool
 * and the oldest are recycled once the cap is reached. Decals are clipped
 * to the face they land on (no overhang into doorways), wall splatter
 * grows slow drips, and pools spread out over a few seconds.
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
  private decals: THREE.Mesh[] = [];
  /**
   * Flat holes and splats, drawn instanced: one draw call per texture
   * however many there are, instead of one each. An SMG puts hundreds of
   * holes in a room in a minute; as single meshes that was hundreds of draw
   * calls, each lit by every light. Each pool is a ring: past its cap the
   * oldest is overwritten.
   */
  private pools = new Map<THREE.Material, { im: THREE.InstancedMesh; next: number; used: number; cap: number }>();
  /** Every placement in order (for the warm-up's mark and trim). */
  private log: ({ m: THREE.Mesh } | { pool: THREE.Material; idx: number })[] = [];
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
  private max = 900; // blood stays for the whole shift; only the very oldest is recycled past this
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
    return this.material(roughness, {
      map: tex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      side: THREE.DoubleSide
    });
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

  /**
   * Clip a decal's footprint to the face of the surface it's on, so it
   * can't hang past a wall's end into a doorway or off a desk edge.
   * Surfaces are axis-aligned boxes, so the face rectangle comes straight
   * from the object's world bounding box.
   */
  private clipToSurface(mesh: THREE.Mesh, n: THREE.Vector3, surface: THREE.Object3D, sx: number, sy: number): boolean {
    const box = new THREE.Box3().setFromObject(surface);
    if (box.isEmpty()) return true;
    // Face tangent axes
    const u = Math.abs(n.y) > 0.5 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const v = new THREE.Vector3().crossVectors(n, u).normalize();
    u.crossVectors(v, n).normalize();
    const extent = (axis: THREE.Vector3): [number, number] => {
      const c = new THREE.Vector3();
      box.getCenter(c);
      const size = new THREE.Vector3();
      box.getSize(size);
      const half = Math.abs(axis.x) * size.x / 2 + Math.abs(axis.y) * size.y / 2 + Math.abs(axis.z) * size.z / 2;
      const center = axis.dot(c);
      return [center - half, center + half];
    };
    const [u0, u1] = extent(u);
    const [v0, v1] = extent(v);
    // Decal's footprint radius along u/v given its in-plane rotation
    const localX = new THREE.Vector3(1, 0, 0).applyQuaternion(mesh.quaternion);
    const localY = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion);
    const hu = Math.abs(localX.dot(u)) * sx / 2 + Math.abs(localY.dot(u)) * sy / 2;
    const hv = Math.abs(localX.dot(v)) * sx / 2 + Math.abs(localY.dot(v)) * sy / 2;
    const faceU = u1 - u0;
    const faceV = v1 - v0;
    if (faceU < 0.08 || faceV < 0.08) return false; // thin edge — nothing to paint on
    // Shrink if bigger than the face
    let k = 1;
    if (hu * 2 > faceU) k = Math.min(k, faceU / (hu * 2));
    if (hv * 2 > faceV) k = Math.min(k, faceV / (hv * 2));
    if (k < 1) mesh.scale.multiplyScalar(k);
    const huK = hu * k;
    const hvK = hv * k;
    // Slide the centre back inside the face
    const pu = mesh.position.dot(u);
    const pv = mesh.position.dot(v);
    const cu = Math.min(Math.max(pu, u0 + huK), u1 - huK);
    const cv = Math.min(Math.max(pv, v0 + hvK), v1 - hvK);
    mesh.position.addScaledVector(u, cu - pu).addScaledVector(v, cv - pv);
    return true;
  }

  /** How many decals are placed. The shader warm-up uses it as a mark. */
  get count(): number {
    return this.log.length;
  }

  /** Drop every decal placed after mark `n` — undoes the warm-up ones. */
  trimTo(n: number): void {
    while (this.log.length > n) {
      const e = this.log.pop()!;
      if ('m' in e) {
        const i = this.decals.indexOf(e.m);
        if (i >= 0) this.decals.splice(i, 1);
        this.drop(e.m);
      } else {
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
      p = { im, next: 0, used: 0, cap };
      this.pools.set(mat, p);
    }
    mesh.updateMatrix();
    const idx = p.next;
    p.im.setMatrixAt(idx, mesh.matrix);
    this.log.push({ pool: mat, idx });
    p.next = (p.next + 1) % p.cap;
    p.used = Math.min(p.cap, p.used + 1);
    p.im.count = p.used;
    p.im.instanceMatrix.needsUpdate = true;
    return idx;
  }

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
  }

  /** Out of the scene (a projected one's own geometry freed). */
  private drop(m: THREE.Mesh): void {
    m.removeFromParent();
    if (m.geometry !== this.geo) m.geometry.dispose();
  }

  /**
   * Everything on a surface that's about to move (a door kicked in off its
   * hinges): every splat, hole, pool and drip whose centre is inside `box`
   * is lifted off the world and put on `parent`, where it stays, so it goes
   * down with the door instead of hanging where the door was.
   */
  adopt(box: THREE.Box3, parent: THREE.Object3D): number {
    parent.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    let n = 0;
    for (const [mat, pool] of this.pools) {
      let changed = false;
      for (let i = 0; i < pool.used; i++) {
        pool.im.getMatrixAt(i, m);
        p.setFromMatrixPosition(m);
        if (m.elements[0] === 0 && m.elements[5] === 0) continue;
        if (!box.containsPoint(p)) continue;
        const mesh = new THREE.Mesh(this.geo, mat);
        m.decompose(mesh.position, mesh.quaternion, mesh.scale);
        mesh.renderOrder = pool.im.renderOrder;
        parent.attach(mesh);
        pool.im.setMatrixAt(i, BloodDecalSystem.ZERO);
        const g = this.growing.findIndex((x) => x.pool === mat && x.idx === i);
        if (g >= 0) this.growing.splice(g, 1);
        changed = true;
        n++;
      }
      if (changed) pool.im.instanceMatrix.needsUpdate = true;
    }
    for (const d of this.decals) {
      if (d.parent !== this.scene || !box.containsPoint(d.position)) continue;
      parent.attach(d);
      n++;
    }
    // Drips: lifted out of their instances as meshes of their own, on the door
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      if (!box.containsPoint(d.pos)) continue;
      const strip = new THREE.Mesh(this.dripGeo, this.dripMat);
      strip.position.copy(d.pos);
      strip.quaternion.copy(d.quat);
      strip.scale.set(d.w, Math.max(0.001, d.length), 1);
      const bead = new THREE.Mesh(this.geo, this.dripMat);
      bead.position.copy(d.pos).y -= d.length;
      bead.quaternion.copy(d.quat);
      bead.scale.setScalar(d.w * 1.8);
      strip.renderOrder = bead.renderOrder = 3;
      this.scene.add(strip, bead);
      parent.attach(strip);
      parent.attach(bead);
      this.dripIM!.setMatrixAt(d.idx, BloodDecalSystem.ZERO);
      this.beadIM!.setMatrixAt(d.idx, BloodDecalSystem.ZERO);
      this.dripIM!.instanceMatrix.needsUpdate = this.beadIM!.instanceMatrix.needsUpdate = true;
      this.drips.splice(i, 1);
      n++;
    }
    return n;
  }

  /**
   * Place a decal on a surface.
   * @param point  world hit point
   * @param normal world surface normal
   * @param surface the object hit — used to clip the decal to its face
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
    mesh.position.copy(point).addScaledVector(n, 0.012 + Math.random() * 0.006);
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

    // On a surface that isn't flat (a cave's rock, marked `projectDecals`): laid over its folds,
    // projected onto its own triangles, rather than a flat card that floats off it or sinks in
    if (surface && (surface as THREE.Mesh).isMesh && surface.userData.projectDecals) {
      surface.updateWorldMatrix(true, false);
      const sz = new THREE.Vector3(Math.abs(mesh.scale.x), Math.abs(mesh.scale.y), Math.max(0.5, Math.max(mesh.scale.x, mesh.scale.y) * 0.8));
      const geo = new DecalGeometry(surface as THREE.Mesh, mesh.position.clone().addScaledVector(n, -0.015), new THREE.Euler().setFromQuaternion(mesh.quaternion), sz);
      if (!geo.getAttribute('position') || geo.getAttribute('position').count === 0) {
        geo.dispose();
        return;
      }
      const pm = new THREE.Mesh(geo, mat);
      pm.renderOrder = 2;
      this.scene.add(pm);
      this.decals.push(pm);
      this.log.push({ m: pm });
      if (this.decals.length > this.max) this.drop(this.decals.shift()!);
      return;
    }
    // Keep it on the face it hit
    if (surface && !this.clipToSurface(mesh, n, surface, mesh.scale.x, mesh.scale.y)) return;

    // Holes, splats and pools into their instanced pools
    if (kind !== 'pool') {
      this.instance(mat, mesh);
      if (kind === 'blood' && Math.abs(n.y) < 0.5) this.spawnDrips(mesh, n, surface);
      return;
    }
    // Pools seep outward instead of appearing fully formed (their instance grown in update)
    const target = mesh.scale.clone();
    mesh.scale.multiplyScalar(0.08);
    const idx = this.instance(mat, mesh);
    const prev = this.growing.findIndex((x) => x.pool === mat && x.idx === idx);
    if (prev >= 0) this.growing.splice(prev, 1);
    this.growing.push({ pool: mat, idx, pos: mesh.position.clone(), quat: mesh.quaternion.clone(), target, t: 0, duration: 5 + Math.random() * 3 });
  }

  private spawnDrips(decal: THREE.Mesh, n: THREE.Vector3, surface?: THREE.Object3D): void {
    const count = 1 + Math.floor(Math.random() * 3);
    const up = new THREE.Vector3(0, 1, 0);
    const across = new THREE.Vector3().crossVectors(up, n).normalize();
    // How far down the face we're allowed to run
    let floorLimit = -Infinity;
    if (surface) {
      const box = new THREE.Box3().setFromObject(surface);
      if (!box.isEmpty()) floorLimit = box.min.y + 0.01;
    }
    this.ensureDrips();
    for (let i = 0; i < count; i++) {
      const idx = this.dripNext;
      this.dripNext = (this.dripNext + 1) % this.maxDrips;
      const old = this.drips.findIndex((d) => d.idx === idx);
      if (old >= 0) this.drips.splice(old, 1);
      const w = 0.008 + Math.random() * 0.012;
      const start = decal.position
        .clone()
        .addScaledVector(across, (Math.random() - 0.5) * decal.scale.x * 0.5)
        .addScaledVector(up, (Math.random() - 0.5) * decal.scale.y * 0.3)
        .addScaledVector(n, 0.004);
      const maxLen = Math.min(0.15 + Math.random() * 0.45, Math.max(0.05, start.y - floorLimit));
      // Face along the normal with local Y pointing world-up so the strip hangs down
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      const localY = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
      const ang = Math.atan2(localY.clone().cross(up).dot(n), localY.dot(up));
      quat.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), ang));
      const d: Drip = { idx, pos: start, quat, w, length: 0, maxLength: maxLen, speed: 0.02 + Math.random() * 0.05 };
      this.drips.push(d);
      this.dripIM!.count = Math.max(this.dripIM!.count, idx + 1);
      this.beadIM!.count = this.dripIM!.count;
      this.setDrip(d);
    }
  }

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
    for (let i = this.growing.length - 1; i >= 0; i--) {
      const g = this.growing[i];
      g.t += dt;
      const k = Math.min(1, g.t / g.duration);
      const e = 1 - Math.pow(1 - k, 2.2); // fast start, long tail
      const p = this.pools.get(g.pool)!;
      M.compose(g.pos, g.quat, S.set(g.target.x * (0.08 + 0.92 * e), g.target.y * (0.08 + 0.92 * e), 1));
      p.im.setMatrixAt(g.idx, M);
      p.im.instanceMatrix.needsUpdate = true;
      if (k >= 1) this.growing.splice(i, 1);
    }
  }
}
