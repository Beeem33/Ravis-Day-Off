import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';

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
 * In a dark level the decals are `lit`: shaded by the scene's lights like
 * the surface under them, so blood is only seen where a light (the torch,
 * a muzzle flash) actually falls. Unlit, they show at full strength
 * whatever the lighting — right for the bright floors, a glow in the dark.
 */
export class BloodDecalSystem {
  private bloodMats: THREE.Material[] = [];
  private poolMats: THREE.Material[] = [];
  private holeMat!: THREE.Material;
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
    this.lit = opts.lit ?? false;
    this.alien = opts.alien ?? false;
    this.orange = opts.orange ?? false;
    if (opts.max) {
      this.max = opts.max;
      this.maxDrips = Math.min(this.maxDrips, Math.round(opts.max / 3));
    }
    for (let i = 0; i < 4; i++) this.bloodMats.push(this.makeMaterial(this.drawSplatter(i * 7 + 1, false), 0.65));
    for (let i = 0; i < 2; i++) this.poolMats.push(this.makeMaterial(this.drawSplatter(i * 13 + 3, true), 0.58));
    this.holeMat = this.makeMaterial(this.drawBulletHole(), 0.9);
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

  /** Seeded-ish random splatter blob painting. */
  private drawSplatter(seed: number, pool: boolean): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    let s = seed;
    const rnd = () => {
      s = (s * 16807) % 2147483647;
      return (s % 1000) / 1000;
    };
    const cx = 64;
    const cy = 64;
    const blobs = pool ? 14 : 22;
    for (let i = 0; i < blobs; i++) {
      const ang = rnd() * Math.PI * 2;
      const dist = pool ? rnd() * 26 : Math.pow(rnd(), 1.6) * 52;
      const r = pool ? 12 + rnd() * 22 : 2 + rnd() * 11 * (1 - dist / 70);
      const x = cx + Math.cos(ang) * dist;
      const y = cy + Math.sin(ang) * dist;
      const shade = 30 + rnd() * 60;
      g.fillStyle = this.orange
        ? `rgba(${170 + shade}, ${70 + shade * 0.8}, ${4 + rnd() * 12}, ${pool ? 0.85 : 0.55 + rnd() * 0.4})`
        : this.alien
        ? `rgba(${80 + shade * 0.8}, ${110 + shade}, ${10 + rnd() * 20}, ${pool ? 0.85 : 0.55 + rnd() * 0.4})`
        : `rgba(${110 + shade}, ${6 + rnd() * 12}, ${8 + rnd() * 10}, ${pool ? 0.85 : 0.55 + rnd() * 0.4})`;
      g.beginPath();
      g.ellipse(x, y, r, r * (0.5 + rnd() * 0.7), ang, 0, Math.PI * 2);
      g.fill();
    }
    if (!pool) {
      for (let i = 0; i < 6; i++) {
        const ang = rnd() * Math.PI * 2;
        g.strokeStyle = this.orange ? `rgba(${200 + rnd() * 40}, ${90 + rnd() * 40}, 10, ${0.5 + rnd() * 0.3})` : this.alien ? `rgba(${100 + rnd() * 40}, ${140 + rnd() * 50}, 14, ${0.5 + rnd() * 0.3})` : `rgba(${120 + rnd() * 50}, 8, 10, ${0.5 + rnd() * 0.3})`;
        g.lineWidth = 1 + rnd() * 2.5;
        g.beginPath();
        g.moveTo(cx, cy);
        g.lineTo(cx + Math.cos(ang) * (30 + rnd() * 32), cy + Math.sin(ang) * (30 + rnd() * 32));
        g.stroke();
      }
    }
    return c;
  }

  private drawBulletHole(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 1, 32, 32, 30);
    grad.addColorStop(0, 'rgba(10,8,6,0.95)');
    grad.addColorStop(0.25, 'rgba(28,24,20,0.8)');
    grad.addColorStop(0.6, 'rgba(60,55,48,0.28)');
    grad.addColorStop(1, 'rgba(60,55,48,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    g.strokeStyle = 'rgba(20,17,14,0.6)';
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + Math.random();
      g.beginPath();
      g.moveTo(32 + Math.cos(a) * 5, 32 + Math.sin(a) * 5);
      g.lineTo(32 + Math.cos(a) * (12 + Math.random() * 10), 32 + Math.sin(a) * (12 + Math.random() * 10));
      g.stroke();
    }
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
      const cap = mat === this.holeMat ? 700 : 220;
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
    surface?: THREE.Object3D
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
      mat = this.holeMat;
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
      mesh.rotateZ(Math.random() * Math.PI * 2);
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
