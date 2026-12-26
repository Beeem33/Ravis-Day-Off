import * as THREE from 'three';
import * as CANNON from 'cannon-es';

/**
 * OilSlicks — motor oil poured out of the back of the boss's car: the stream
 * of it falling from the bucket, the trail it lays along the road, and the
 * empties, thrown out after it and bouncing away down the tarmac. A car on
 * the oil (slickAt) has next to no grip.
 */

/** The bucket: its height, and its radius at the rim and the base. */
export const BUCKET = { h: 0.42, r: 0.185, r0: 0.155 };

/** One pouring's worth of oil on the road: a ribbon laid down as it lands. */
interface Trail {
  mesh: THREE.Mesh;
  /** Where it landed, how wide it'll spread there, which way's across, and how long it's been spreading. */
  pts: { x: number; y: number; z: number; w: number; nx: number; nz: number; t: number }[];
  /** Still being poured: its last point rides under the stream. */
  open: boolean;
  phase: number;
}

interface Empty {
  group: THREE.Object3D;
  world: CANNON.World;
  body: CANNON.Body;
  road: CANNON.Body;
  t: number;
  clankCd: number;
  hitCd: number;
}

const MAX_TRAILS = 5;
const TRAIL_PTS = 200;
const MAX_EMPTIES = 5;
/** Metres of trail to one repeat of its texture. */
const TILE = 7;

export class OilSlicks {
  private readonly trails: Trail[] = [];
  private readonly empties: Empty[] = [];
  private readonly slick: THREE.MeshStandardMaterial;
  private static mats: { steel: THREE.Material; inside: THREE.Material; oil: THREE.Material; label: THREE.Material } | null = null;
  /** What's overhead, for it to be seen in the oil. */
  readonly sky = { value: new THREE.Color(0.6, 0.66, 0.72) };
  /** An empty hitting the road: where, and how hard (0..1). */
  onClank: ((at: THREE.Vector3, hard: number) => void) | null = null;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly floorAt: (x: number, z: number) => number
  ) {
    this.slick = new THREE.MeshStandardMaterial({
      map: OilSlicks.film(),
      roughness: 0.12,
      metalness: 0.1,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
    // Wet: the sky in it, more of it the lower it's looked across, broken up where it's rippled
    this.slick.onBeforeCompile = (sh) => {
      sh.uniforms.uSky = this.sky;
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSky;').replace(
        '#include <opaque_fragment>',
        `{
  float gr = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 4.0);
  vec2 q = vMapUv * vec2(1.0, 7.0);
  float rip = sin(q.x * 15.0 + 2.6 * sin(q.y * 1.3) + 1.7 * sin(q.x * 6.0 - q.y * 0.6)) * 0.5 + 0.5;
  float fine = sin(q.x * 47.0 + q.y * 5.0 + 3.0 * sin(q.y * 2.1 + q.x * 9.0)) * 0.5 + 0.5;
  outgoingLight += uSky * gr * (0.03 + 0.2 * rip * rip * rip * rip + 0.05 * fine * rip);
}
#include <opaque_fragment>`
      );
    };
    // Its shader there from the start: a scrap of it under the road
    const g = new THREE.PlaneGeometry(0.1, 0.1);
    const warm = new THREE.Mesh(g, this.slick);
    warm.position.set(0, -80, 0);
    warm.receiveShadow = true;
    warm.frustumCulled = false;
    this.scene.add(warm);
  }

  /**
   * Oil lying on tarmac, along the way it was poured (v, tiling) and across
   * it (u): wet black with a ragged edge, runs and spatter out to the sides,
   * a thin film of colour where it's spread thinnest, the sky dull in it.
   */
  private static film(): THREE.CanvasTexture {
    const W = 256;
    const H = 1024;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    const img = g.createImageData(W, H);
    const TAU = Math.PI * 2;
    const waves = (seed: number): ((v: number) => number) => {
      const s = [2, 3, 5, 9, 14, 23, 37].map((n, i) => ({ n, a: [0.3, 0.26, 0.2, 0.13, 0.1, 0.07, 0.05][i], p: (Math.sin(seed * 91.7 + n * 12.3) * 0.5 + 0.5) * TAU }));
      return (v) => s.reduce((t, w) => t + w.a * Math.sin(v * TAU * w.n + w.p), 0);
    };
    const L = waves(1);
    const R = waves(2);
    const S = waves(3);
    // Spatter: drops flung out to either side of it
    const drops: { x: number; y: number; r: number }[] = [];
    for (let i = 0; i < 150; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      drops.push({ x: W / 2 + side * W * (0.3 + 0.2 * Math.random() ** 1.5), y: Math.random() * H, r: 1 + 5 * Math.random() ** 3 });
    }
    for (let y = 0; y < H; y++) {
      const v = y / H;
      const l = 0.17 + 0.075 * L(v);
      const r = 0.83 + 0.075 * R(v);
      const near = drops.filter((d) => {
        const dy = Math.abs(y - d.y);
        return Math.min(dy, H - dy) <= d.r * 3;
      });
      for (let x = 0; x < W; x++) {
        const u = x / W;
        const e = Math.min(u - l, r - u); // in from the edge
        let a = THREE.MathUtils.smoothstep(e, -0.012, 0.012);
        for (const d of near) {
          let dy = Math.abs(y - d.y);
          if (dy > H / 2) dy = H - dy;
          if (dy > d.r * 3) continue;
          // (drawn out along the road)
          const q = Math.hypot(x - d.x, dy / 2.4) / d.r;
          if (q < 1.2) a = Math.max(a, 1 - THREE.MathUtils.smoothstep(q, 0.8, 1.2));
        }
        // The film at its thin edge: bands of colour, faint
        const thin = Math.exp(-Math.max(0, e) * 26) * a;
        const band = e * 70 + S(v) * 1.6;
        const i = (y * W + x) * 4;
        const sky = 0.5 + 0.5 * Math.sin((u + 0.09 * S(v)) * 9 + 1.2);
        const base = 6 + 20 * sky ** 6 * THREE.MathUtils.smoothstep(e, 0.05, 0.2);
        img.data[i] = base + 34 * thin * (0.5 + 0.5 * Math.sin(band));
        img.data[i + 1] = base * 0.95 + 26 * thin * (0.5 + 0.5 * Math.sin(band + 2.1));
        img.data[i + 2] = base * 0.92 + 38 * thin * (0.5 + 0.5 * Math.sin(band + 4.2));
        img.data[i + 3] = 246 * a;
      }
    }
    g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  }

  private static materials(): NonNullable<typeof OilSlicks.mats> {
    return (OilSlicks.mats ??= {
      steel: new THREE.MeshStandardMaterial({ color: 0x8b9095, roughness: 0.42, metalness: 0.45 }),
      inside: new THREE.MeshStandardMaterial({ color: 0x0b0908, roughness: 0.16, metalness: 0.1, side: THREE.BackSide }),
      oil: new THREE.MeshStandardMaterial({ color: 0x080605, roughness: 0.07, metalness: 0.1 }),
      label: new THREE.MeshStandardMaterial({ color: 0x9a2a1c, roughness: 0.6 })
    });
  }

  /**
   * A steel oil bucket, stood on its base with its middle at the origin.
   * `oil` is what's in it: a disc of it, up and down the inside by `level` (0..1).
   */
  static bucket(): { group: THREE.Group; level(k: number): void; bail: THREE.Object3D } {
    const M = OilSlicks.materials();
    const { h, r, r0 } = BUCKET;
    const group = new THREE.Group();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0, rx = 0): THREE.Mesh => {
      const o = new THREE.Mesh(g, m);
      o.position.y = y;
      o.rotation.x = rx;
      o.castShadow = true;
      group.add(o);
      return o;
    };
    add(new THREE.CylinderGeometry(r, r0, h, 22, 1, true), M.steel);
    add(new THREE.CylinderGeometry(r - 0.009, r0 - 0.009, h - 0.012, 22, 1, true), M.inside, 0.006);
    add(new THREE.CircleGeometry(r0 - 0.007, 22), M.oil, -h / 2 + 0.012, -Math.PI / 2);
    add(new THREE.CircleGeometry(r0, 22), M.steel, -h / 2 + 0.004, Math.PI / 2);
    // Pressed ribs round it, the rolled rim, the painted band
    const at = (y: number): number => r0 + ((r - r0) * (y + h / 2)) / h;
    for (const y of [-h * 0.3, h * 0.32]) add(new THREE.TorusGeometry(at(y) + 0.001, 0.005, 5, 22), M.steel, y, Math.PI / 2);
    add(new THREE.TorusGeometry(r, 0.008, 6, 24), M.steel, h / 2, Math.PI / 2);
    add(new THREE.TorusGeometry(r0 + 0.005, 0.005, 5, 22), M.steel, -h / 2 + 0.004, Math.PI / 2);
    add(new THREE.CylinderGeometry(at(0.09) + 0.0015, at(-0.08) + 0.0015, 0.17, 22, 1, true), M.label, 0.005);
    const bail = new THREE.Group();
    bail.position.y = h / 2 - 0.02;
    const wire = new THREE.Mesh(new THREE.TorusGeometry(r + 0.006, 0.004, 5, 18, Math.PI), M.steel);
    wire.castShadow = true;
    bail.add(wire);
    bail.rotation.x = 1.45;
    group.add(bail);
    const oil = add(new THREE.CircleGeometry(1, 22), M.oil, 0, -Math.PI / 2);
    return {
      group,
      bail,
      level(k: number): void {
        const y = -h / 2 + 0.014 + k * (h - 0.05);
        oil.visible = k > 0.001;
        oil.position.y = y;
        const q = at(y) - 0.008;
        oil.scale.set(q, q, 1);
      }
    };
  }

  /** Oil's started coming down: a new trail of it on the road, for `lay` to go on with. */
  begin(): void {
    if (this.trails.length >= MAX_TRAILS) this.dropTrail(this.trails.shift()!);
    const g = new THREE.BufferGeometry();
    const at = (n: number): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(TRAIL_PTS * 2 * n), n).setUsage(THREE.DynamicDrawUsage) as THREE.BufferAttribute;
    g.setAttribute('position', at(3));
    g.setAttribute('uv', at(2));
    const N = at(3);
    for (let i = 0; i < N.count; i++) N.setXYZ(i, 0, 1, 0);
    g.setAttribute('normal', N);
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_PTS - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    g.setDrawRange(0, 0);
    const mesh = new THREE.Mesh(g, this.slick);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    this.trails.push({ mesh, pts: [], open: true, phase: Math.random() });
  }

  /** The stream's landing at (x, z), to spread `w` metres wide there: the trail carried on to there. */
  lay(x: number, z: number, w: number): void {
    const T = this.trails[this.trails.length - 1];
    if (!T || !T.open) return;
    const n = T.pts.length;
    const p = { x, y: this.floorAt(x, z) + 0.018, z, w, nx: 1, nz: 0, t: 0 };
    if (n < 2) T.pts.push(p);
    // (the last one's under the stream till it's come far enough on for the next)
    else if (Math.hypot(x - T.pts[n - 2].x, z - T.pts[n - 2].z) < 0.7) T.pts[n - 1] = p;
    else if (n < TRAIL_PTS) T.pts.push(p);
    else T.open = false;
  }

  /** The last of it's landed. */
  end(): void {
    const T = this.trails[this.trails.length - 1];
    if (T) T.open = false;
  }

  /** How far out it's spread, `t` seconds after landing. */
  private static spread(t: number): number {
    const u = Math.min(1, t / 0.5);
    return 0.16 + 0.84 * (1 - (1 - u) ** 2.4);
  }

  private spreadTrail(T: Trail, dt: number): void {
    const n = T.pts.length;
    // (all of it out as far as it goes: it lies there)
    if (n < 2 || (!T.open && T.pts[n - 1].t > 0.5)) return;
    const P = T.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const U = T.mesh.geometry.attributes.uv as THREE.BufferAttribute;
    let len = 0;
    for (let i = 0; i < n; i++) {
      const p = T.pts[i];
      const a = T.pts[Math.max(0, i - 1)];
      const b = T.pts[Math.min(n - 1, i + 1)];
      const d = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      p.nx = -(b.z - a.z) / d;
      p.nz = (b.x - a.x) / d;
      if (i > 0) len += Math.hypot(p.x - a.x, p.z - a.z);
      p.t += dt;
      // Drawn in to a point at either end
      const tip = i === 0 ? 0.05 : i === 1 ? 0.6 : i === n - 1 ? (T.open ? 1 : 0.05) : i === n - 2 && !T.open ? 0.55 : 1;
      const h = 0.5 * p.w * tip * OilSlicks.spread(p.t);
      P.setXYZ(i * 2, p.x + p.nx * h, p.y, p.z + p.nz * h);
      P.setXYZ(i * 2 + 1, p.x - p.nx * h, p.y, p.z - p.nz * h);
      const v = T.phase + len / TILE;
      U.setXY(i * 2, 0, v);
      U.setXY(i * 2 + 1, 1, v);
    }
    P.needsUpdate = U.needsUpdate = true;
    T.mesh.geometry.setDrawRange(0, (n - 1) * 6);
  }

  /** An empty let go of at `group`'s place in the world, going `vel`, turning `spin`. */
  toss(group: THREE.Object3D, vel: THREE.Vector3, spin: THREE.Vector3): void {
    if (this.empties.length >= MAX_EMPTIES) this.empties.shift()!.group.removeFromParent();
    this.scene.attach(group);
    const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -9.8, 0) });
    world.defaultContactMaterial.friction = 0.11;
    world.defaultContactMaterial.restitution = 0.42;
    const road = new CANNON.Body({ type: CANNON.Body.STATIC, shape: new CANNON.Plane() });
    road.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    const p = group.position;
    road.position.y = this.floorAt(p.x, p.z);
    world.addBody(road);
    const body = new CANNON.Body({ mass: 1.4, linearDamping: 0.05, angularDamping: 0.12 });
    body.addShape(new CANNON.Cylinder(BUCKET.r, BUCKET.r0, BUCKET.h, 12));
    body.position.set(p.x, p.y, p.z);
    body.quaternion.set(group.quaternion.x, group.quaternion.y, group.quaternion.z, group.quaternion.w);
    body.velocity.set(vel.x, vel.y, vel.z);
    body.angularVelocity.set(spin.x, spin.y, spin.z);
    world.addBody(body);
    const E: Empty = { group, world, body, road, t: 0, clankCd: 0, hitCd: 0 };
    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
      const v = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (v < 0.7 || E.clankCd > 0) return;
      E.clankCd = 0.09;
      this.onClank?.(group.position, Math.min(1, v / 5));
    });
    this.empties.push(E);
  }

  /** A step. `car`: Ravi's — an empty he drives into is knocked flying off the front of it (returns true when one is). */
  update(dt: number, car?: { position: THREE.Vector3; yaw: number; velocity: THREE.Vector3 }): boolean {
    let hit = false;
    for (const T of this.trails) this.spreadTrail(T, dt);
    for (let i = this.empties.length - 1; i >= 0; i--) {
      const E = this.empties[i];
      E.t += dt;
      E.clankCd -= dt;
      E.hitCd -= dt;
      const b = E.body;
      const floor = this.floorAt(b.position.x, b.position.z);
      // (over the edge of the deck there's nothing under it)
      E.road.position.y = floor < b.position.y - 3 ? floor - 0.01 : floor;
      // Bouncing along on its edges it turns over fast, but not into a blur
      const w = b.angularVelocity.length();
      if (w > 26) b.angularVelocity.scale(26 / w, b.angularVelocity);
      if (dt > 0) E.world.step(1 / 120, dt, 8);
      // (a corner of it catching the road at speed would fling it as high as a house: it's a light bucket, it skips)
      const up = 1.4 + 2.6 * Math.exp(-E.t * 0.45);
      if (E.hitCd <= 0 && b.velocity.y > up) b.velocity.y = up;
      const p = b.interpolatedPosition;
      const q = b.interpolatedQuaternion;
      E.group.position.set(p.x, p.y, p.z);
      E.group.quaternion.set(q.x, q.y, q.z, q.w);
      if (car && E.hitCd <= 0) {
        const dx = p.x - car.position.x;
        const dz = p.z - car.position.z;
        const along = -dx * Math.sin(car.yaw) - dz * Math.cos(car.yaw);
        const lat = dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw);
        if (Math.abs(along) < 2.25 && Math.abs(lat) < 1.02 && p.y < car.position.y + 0.9) {
          E.hitCd = 0.6;
          hit = true;
          const out = (Math.sign(lat) || 1) * (3 + Math.random() * 3);
          b.position.y = Math.max(b.position.y, car.position.y + 0.5);
          b.velocity.set(car.velocity.x * 1.12 + Math.cos(car.yaw) * out, 3.5 + Math.random() * 2, car.velocity.z * 1.12 - Math.sin(car.yaw) * out);
          b.angularVelocity.set((Math.random() - 0.5) * 24, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 24);
        }
      }
      if (E.t > 25) {
        E.group.removeFromParent();
        this.empties.splice(i, 1);
      }
    }
    return hit;
  }

  /** Is (x, z) on oil? */
  slickAt(x: number, z: number): boolean {
    for (const T of this.trails) {
      for (let i = 1; i < T.pts.length; i++) {
        const a = T.pts[i - 1];
        const b = T.pts[i];
        const ex = b.x - a.x;
        const ez = b.z - a.z;
        const u = THREE.MathUtils.clamp(((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez || 1), 0, 1);
        const half = 0.35 * (a.w + (b.w - a.w) * u) * OilSlicks.spread(b.t) + 0.25;
        if (Math.hypot(x - a.x - ex * u, z - a.z - ez * u) < half) return true;
      }
    }
    return false;
  }

  private dropTrail(T: Trail): void {
    T.mesh.removeFromParent();
    T.mesh.geometry.dispose();
  }

  clear(): void {
    for (const e of this.empties) e.group.removeFromParent();
    for (const t of this.trails) this.dropTrail(t);
    this.empties.length = 0;
    this.trails.length = 0;
  }
}

/**
 * The oil coming down out of the bucket's mouth: a rope of it, thick where
 * it leaves and drawn thinner as it falls and picks up speed, dragged back
 * by the air behind the car. Every length of it is where it would be since
 * it left the lip — so it starts with a head that falls to the road, and
 * ends with a tail that does.
 */
export class OilStream {
  readonly mesh: THREE.Mesh;
  private static readonly RINGS = 26;
  private static readonly SEG = 8;
  /** What's left the lip, newest first: how long ago, from where, how much of it. */
  private readonly past: { t: number; p: THREE.Vector3; q: number }[] = [];
  /** Where it's landing, in its parent's frame, and how much of it is (0: none is). */
  readonly land = new THREE.Vector3();
  landing = 0;
  private time = 0;

  constructor(parent: THREE.Object3D) {
    const { RINGS, SEG } = OilStream;
    const g = new THREE.BufferGeometry();
    const n = RINGS * SEG;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < RINGS - 1; i++)
      for (let j = 0; j < SEG; j++) {
        const a = i * SEG + j;
        const b = i * SEG + ((j + 1) % SEG);
        idx.push(a, b, a + SEG, b, b + SEG, a + SEG);
      }
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x0a0706, roughness: 0.1, metalness: 0.1, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** `lip`: where it's leaving from (parent's frame, z back), `flow` how much (0..1), `ground` the road's height there, `speed` the car's (m/s). */
  update(dt: number, lip: THREE.Vector3, flow: number, ground: number, speed: number): void {
    const { RINGS, SEG } = OilStream;
    this.time += dt;
    for (const s of this.past) s.t += dt;
    if (flow > 0.001 || (this.past[0]?.q ?? 0) > 0) this.past.unshift({ t: 0, p: lip.clone(), q: flow });
    const drop = Math.max(0.05, lip.y - ground);
    const fall = (t: number): number => 0.35 * t + 4.9 * t * t;
    let T = 0.05;
    while (fall(T) < drop && T < 0.8) T += 0.01;
    while (this.past.length > 2 && this.past[this.past.length - 2].t > T) this.past.pop();
    const drag = Math.min(1, speed / 40);
    /** The oil that left `t` ago. */
    const at = (t: number, out: THREE.Vector3): number => {
      let i = 0;
      while (i < this.past.length - 1 && this.past[i + 1].t < t) i++;
      const a = this.past[i];
      const b = this.past[Math.min(this.past.length - 1, i + 1)];
      if (!a || t > this.past[this.past.length - 1].t + 1e-4) return 0;
      const u = b.t > a.t ? THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1) : 0;
      out.lerpVectors(a.p, b.p, u);
      // Down and back, and working about in the air as it goes
      out.y -= fall(t);
      out.z += 0.5 * t + (0.6 + 2.6 * drag) * t * t;
      const w = t * 0.09;
      out.x += w * (Math.sin((this.time - t) * 21) + 0.6 * Math.sin((this.time - t) * 37 + 1));
      out.z += w * 0.7 * Math.sin((this.time - t) * 27 + 2);
      return a.q + (b.q - a.q) * u;
    };
    const P = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const N = this.mesh.geometry.attributes.normal as THREE.BufferAttribute;
    const p = OilStream.a;
    const q = OilStream.b;
    let any = false;
    for (let i = 0; i < RINGS; i++) {
      const t = (i / (RINGS - 1)) * T;
      const k = this.past.length ? at(t, p) : 0;
      if (k <= 0 && i > 0) p.copy(q);
      if (k > 0.002) any = true;
      // As it speeds up it thins; flat where it comes off the lip, round by the time it's fallen a bit
      const r = 0.078 * Math.sqrt(k) * Math.pow(1 + t * 9, -0.42) * (1 + 0.12 * Math.sin((this.time - t) * 43));
      const flat = 1 + 1.3 * Math.exp(-t * 16);
      for (let j = 0; j < SEG; j++) {
        const a = (j / SEG) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        P.setXYZ(i * SEG + j, p.x + c * r * flat, Math.max(ground + 0.01, p.y), p.z + (s * r) / Math.sqrt(flat));
        N.setXYZ(i * SEG + j, c, 0.15, s);
      }
      q.copy(p);
    }
    this.landing = this.past.length ? at(T * 0.999, p) : 0;
    this.land.copy(p).setY(ground);
    P.needsUpdate = N.needsUpdate = true;
    this.mesh.visible = any;
    if (!any && flow <= 0.001) this.past.length = 0;
  }
  private static a = new THREE.Vector3();
  private static b = new THREE.Vector3();

  stop(): void {
    this.past.length = 0;
    this.landing = 0;
    this.mesh.visible = false;
  }
}
