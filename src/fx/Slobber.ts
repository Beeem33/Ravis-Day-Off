import * as THREE from 'three';

/**
 * Slobber — spit, sweat, blood and drool, close enough to look at.
 *
 * The particle pools are points: right for a spray across a room, wrong for a
 * drop hanging in the air a hand's breadth from the lens while the world
 * crawls. These are bodies: glossy beads that stretch along the way they're
 * going, and strings that hang, swing, stretch, neck and part into beads.
 *
 * Everything runs on the world's own (slowed) time, so a string flung off a
 * lip takes as long to break as the punch takes to land.
 */

export type Wet = 'spit' | 'sweat' | 'blood' | 'serum' | 'pink' | 'acid';

interface Look {
  color: THREE.Color;
  /** How much of what's behind it it hides: 0 clear as water, 1 paint. */
  body: number;
}
const LOOK: Record<Wet, Look> = {
  spit: { color: new THREE.Color(0.8, 0.88, 0.86), body: 0.16 },
  sweat: { color: new THREE.Color(0.72, 0.84, 0.95), body: 0.05 },
  blood: { color: new THREE.Color(0.2, 0.0035, 0.006), body: 0.94 },
  serum: { color: new THREE.Color(0.5, 0.12, 0.95), body: 0.62 },
  acid: { color: new THREE.Color(0.2, 0.92, 0.26), body: 0.46 },
  pink: { color: new THREE.Color(0.78, 0.3, 0.3), body: 0.4 }
};

const DROPS = 340;
const ROPES = 26;
const NODES = 12;
const RING = 6;
const G = 9.8;

const VERT_HEAD = /* glsl */ `
  varying vec3 vN;
  varying vec3 vE;
  varying vec3 vC;
  varying float vB;
`;

const FRAG = /* glsl */ `
  varying vec3 vN;
  varying vec3 vE;
  varying vec3 vC;
  varying float vB;
  uniform float uLight;
  void main() {
    vec3 e = normalize(vE);
    vec3 n = normalize(vN);
    if (dot(n, e) < 0.0) n = -n;
    float ne = clamp(dot(n, e), 0.0, 1.0);
    float f = pow(1.0 - ne, 2.6);
    // The strip lights over the room, as they'd sit in anything wet: a hot one, a cool one, a thin line under
    vec3 r = reflect(-e, n);
    float a = pow(clamp(dot(r, normalize(vec3(-0.35, 0.8, 0.5))), 0.0, 1.0), 55.0);
    float b = pow(clamp(dot(r, normalize(vec3(0.75, 0.45, 0.3))), 0.0, 1.0), 26.0) * 0.5;
    float under = pow(clamp(dot(r, normalize(vec3(0.1, -0.9, 0.35))), 0.0, 1.0), 9.0) * 0.16;
    float up = 0.5 + 0.5 * n.y;
    // Clear stuff is dark round the edge and lit through from behind on the far side; thick stuff is just shaded
    vec3 col = vC * mix(0.16 + 0.5 * (1.0 - up) * ne + 0.3 * f, 0.28 + 0.75 * up, vB);
    col += (vec3(1.0, 0.98, 0.94) * a * 1.5 + vec3(0.7, 0.86, 1.0) * b + vC * under) * uLight;
    float alpha = clamp(mix(0.13 + 0.6 * f, 0.97, vB) + a + b * 0.7, 0.0, 1.0);
    gl_FragColor = vec4(col * mix(0.55, 1.0, uLight), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface Drop {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: number;
  life: number;
  kind: Wet;
  drag: number;
  /** Fallen: lying on the floor (flattened), for what's left of its life. */
  down: boolean;
  /** Told when it lands or reaches the lens. */
  floor: number;
  /** Heading for the lens: on it, it's gone from here and a splash on the glass. */
  lens: boolean;
}

interface Node {
  p: THREE.Vector3;
  o: THREE.Vector3;
}

export interface RopeOpts {
  kind?: Wet;
  /** How thick, at rest (m, radius). */
  r?: number;
  /** Its own length (m), and how far it stretches before it parts (times that). */
  len?: number;
  give?: number;
  /** A bead at the free end (times the thickness). */
  bead?: number;
  /** Seconds it lasts at most. */
  life?: number;
  /** Flung: every bit of it given this, and `whip` more of it the further from the first end. */
  v?: THREE.Vector3;
  whip?: number;
}

export interface Rope {
  /** Where each end's held, asked every step; null: it's let go of. */
  a: (() => THREE.Vector3) | null;
  b: (() => THREE.Vector3) | null;
  n: Node[];
  /** How long it'd be with nothing pulling it: the drool's let down by growing this. */
  len: number;
  r: number;
  give: number;
  bead: number;
  kind: Wet;
  t: number;
  life: number;
  live: boolean;
  /** Parted: its ends drawing back into beads. */
  gone: number;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Slobber {
  readonly group = new THREE.Group();
  private uni = { uLight: { value: 1 } };
  private drops: Drop[] = [];
  private next = 0;
  private inst: THREE.InstancedMesh;
  private aC: THREE.InstancedBufferAttribute;
  private aB: THREE.InstancedBufferAttribute;
  private ropes: Rope[] = [];
  private tube: THREE.Mesh;
  private tP: THREE.BufferAttribute;
  private tN: THREE.BufferAttribute;
  private tC: THREE.BufferAttribute;
  private tB: THREE.BufferAttribute;
  /** What reaches the lens is told here: where on the glass (0..1 across, 0..1 down), how big, what it is. */
  onLens: ((x: number, y: number, size: number, kind: Wet) => void) | null = null;
  onFloor: ((at: THREE.Vector3, r: number, kind: Wet, v: THREE.Vector3) => void) | null = null;
  /** The ground, where it isn't flat; and whether it drinks what lands on it, rather than being left with it lying there. */
  floorAt: ((x: number, z: number) => number) | null = null;
  soaks = false;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private floorY = 0
  ) {
    const geo = new THREE.IcosahedronGeometry(1, 3) as THREE.BufferGeometry;
    this.aC = new THREE.InstancedBufferAttribute(new Float32Array(DROPS * 3), 3);
    this.aB = new THREE.InstancedBufferAttribute(new Float32Array(DROPS), 1);
    geo.setAttribute('aC', this.aC);
    geo.setAttribute('aB', this.aB);
    const mk = (vertexShader: string): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ uniforms: this.uni, vertexShader, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.inst = new THREE.InstancedMesh(
      geo,
      mk(/* glsl */ `
        attribute vec3 aC;
        attribute float aB;
        ${VERT_HEAD}
        void main() {
          vec3 at = position;
          if (aB > 0.9) {
            // Blood in the air's no ball: a rag of it, thick at the front, drawn out behind into a tail that
            // necks and bends, each one its own way
            float id = float(gl_InstanceID);
            float a = fract(id * 0.618) * 6.28;
            float b = fract(id * 0.377);
            float r = mix(1.0, 0.16 + 0.84 * smoothstep(-1.0, 0.55, at.y), 0.55 + 0.45 * b);
            r *= 1.0 + 0.3 * sin(at.y * (3.2 + 3.0 * b) + a);
            at.xz *= r;
            at.xz += vec2(cos(a), sin(a)) * (0.42 * sin(at.y * 1.9 + a) + 0.12 * sin(at.y * 5.0 + a * 2.0)) * (0.35 + b);
            at.y *= 1.35 + 0.9 * b;
          }
          vec4 w = instanceMatrix * vec4(at, 1.0);
          // (a squashed ball's normals: through the inverse of its own scale)
          mat3 m = mat3(instanceMatrix);
          vec3 s = vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2]));
          vec3 n = m * (normal / max(s, vec3(1e-12)));
          vec4 mv = modelViewMatrix * w;
          vN = normalize((modelViewMatrix * vec4(normalize(n), 0.0)).xyz);
          vE = -mv.xyz;
          vC = aC;
          vB = aB;
          gl_Position = projectionMatrix * mv;
        }
      `),
      DROPS
    );
    this.inst.frustumCulled = false;
    this.inst.renderOrder = 8;
    for (let i = 0; i < DROPS; i++) {
      this.drops.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: 0, life: 0, kind: 'spit', drag: 0, down: false, floor: 0, lens: false });
      this.inst.setMatrixAt(i, _m.makeScale(0, 0, 0));
    }

    // The strings: one mesh, each a run of rings
    const V = ROPES * NODES * RING;
    const g = new THREE.BufferGeometry();
    const attr = (n: number): THREE.BufferAttribute => {
      const a = new THREE.BufferAttribute(new Float32Array(V * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    g.setAttribute('position', (this.tP = attr(3)));
    g.setAttribute('normal', (this.tN = attr(3)));
    g.setAttribute('aC', (this.tC = attr(3)));
    g.setAttribute('aB', (this.tB = attr(1)));
    const idx: number[] = [];
    for (let r = 0; r < ROPES; r++)
      for (let i = 0; i < NODES - 1; i++)
        for (let k = 0; k < RING; k++) {
          const o = r * NODES * RING;
          const a = o + i * RING + k;
          const b = o + i * RING + ((k + 1) % RING);
          idx.push(a, b, a + RING, b, b + RING, a + RING);
        }
    g.setIndex(idx);
    this.tube = new THREE.Mesh(
      g,
      mk(/* glsl */ `
        attribute vec3 aC;
        attribute float aB;
        ${VERT_HEAD}
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vN = (modelViewMatrix * vec4(normal, 0.0)).xyz;
          vE = -mv.xyz;
          vC = aC;
          vB = aB;
          gl_Position = projectionMatrix * mv;
        }
      `)
    );
    this.tube.frustumCulled = false;
    this.tube.renderOrder = 8;
    this.group.add(this.inst, this.tube);
  }

  /** How bright it is where they are, 0..1. */
  set light(k: number) {
    this.uni.uLight.value = k;
  }

  // -------------------------------------------------------------- let go

  drop(p: THREE.Vector3, v: THREE.Vector3, r: number, kind: Wet = 'spit', o: { life?: number; drag?: number; lens?: boolean } = {}): void {
    const i = this.next++ % DROPS;
    const d = this.drops[i];
    d.p.copy(p);
    d.v.copy(v);
    d.r = r;
    d.kind = kind;
    d.life = o.life ?? 3.2;
    d.drag = o.drag ?? 0.35;
    d.down = false;
    d.lens = o.lens ?? false;
    const L = LOOK[kind];
    this.aC.setXYZ(i, L.color.r, L.color.g, L.color.b);
    this.aB.setX(i, L.body);
    this.aC.needsUpdate = this.aB.needsUpdate = true;
  }

  /** A burst of beads out of `at`, along `dir`, `spread` wide (0 a jet .. 2 every way), most small, a few fat. */
  burst(at: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number, spread: number, kind: Wet = 'spit', size = 1, o: { lens?: number; jitter?: number } = {}): void {
    const j = o.jitter ?? 0.012;
    for (let i = 0; i < n; i++) {
      const v = _a.copy(dir).multiplyScalar(speed * (0.35 + Math.random() * 0.9));
      v.x += (Math.random() - 0.5) * spread * speed;
      v.y += (Math.random() - 0.5) * spread * speed;
      v.z += (Math.random() - 0.5) * spread * speed;
      const p = _b.copy(at);
      p.x += (Math.random() - 0.5) * j;
      p.y += (Math.random() - 0.5) * j;
      p.z += (Math.random() - 0.5) * j;
      const r = (0.0009 + 0.0042 * Math.pow(Math.random(), 3.2)) * size;
      this.drop(p, v, r, kind, { lens: Math.random() < (o.lens ?? 0) });
    }
  }

  /** A string, held at either end, both, or neither (flung). */
  rope(a: Rope['a'], b: Rope['b'], start: THREE.Vector3, end: THREE.Vector3, o: RopeOpts = {}): Rope {
    let r = this.ropes.find((x) => !x.live);
    if (!r) {
      if (this.ropes.length >= ROPES) {
        // (none to spare: the oldest that's only flying about)
        r = this.ropes.filter((x) => !x.a && !x.b).sort((p, q) => q.t - p.t)[0] ?? this.ropes[0];
      } else {
        r = { a: null, b: null, n: Array.from({ length: NODES }, () => ({ p: new THREE.Vector3(), o: new THREE.Vector3() })), len: 0, r: 0, give: 1, bead: 1, kind: 'spit', t: 0, life: 1, live: false, gone: 0 };
        this.ropes.push(r);
      }
    }
    r.a = a;
    r.b = b;
    r.len = o.len ?? Math.max(0.01, start.distanceTo(end));
    r.r = o.r ?? 0.0014;
    r.give = o.give ?? 3.2;
    r.bead = o.bead ?? 1.6;
    r.kind = o.kind ?? 'spit';
    r.life = o.life ?? 6;
    r.t = 0;
    r.gone = 0;
    r.live = true;
    const v = o.v ?? _c.set(0, 0, 0);
    r.n.forEach((n, i) => {
      const k = i / (NODES - 1);
      n.p.lerpVectors(start, end, k);
      // (velocity kept as where it was a 240th of a second ago)
      n.o.copy(n.p).addScaledVector(v, -(1 + (o.whip ?? 0) * k) * Slobber.STEP);
    });
    return r;
  }

  /** A string of it thrown off `from` along `v`: it whips out, thins, and goes to beads. */
  fling(from: THREE.Vector3, v: THREE.Vector3, len: number, o: RopeOpts = {}): Rope {
    const end = from.clone().addScaledVector(_a.copy(v).normalize(), len * 0.35);
    return this.rope(null, null, from, end, { len: len * 0.45, v, whip: 0.7, give: 2.6, life: 1.6, bead: 2, ...o });
  }

  private static readonly STEP = 1 / 240;
  private acc = 0;

  /** The world's time that's passed (slowed as it's slowed). */
  update(dt: number): void {
    if (dt > 0) {
      this.acc = Math.min(this.acc + dt, 0.1);
      while (this.acc >= Slobber.STEP) {
        this.acc -= Slobber.STEP;
        this.stepRopes(Slobber.STEP);
      }
      this.stepDrops(dt);
    }
    this.draw();
  }

  /** All of it gone. */
  clear(): void {
    for (const d of this.drops) d.life = 0;
    for (const r of this.ropes) r.live = false;
  }

  // -------------------------------------------------------------- moving

  private stepDrops(dt: number): void {
    const cam = this.camera;
    for (const d of this.drops) {
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.down) continue;
      d.v.y -= G * dt;
      d.v.multiplyScalar(Math.max(0, 1 - d.drag * dt));
      d.p.addScaledVector(d.v, dt);
      if (d.lens) {
        // On to the glass: in front of the lens and nearly at it
        const l = cam.worldToLocal(_a.copy(d.p));
        if (l.z > -0.07 && l.z < 0.12 && Math.hypot(l.x, l.y) < 0.14) {
          const k = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * 0.07;
          this.onLens?.(THREE.MathUtils.clamp(0.5 + l.x / (2 * k * cam.aspect), 0.04, 0.96), THREE.MathUtils.clamp(0.5 - l.y / (2 * k), 0.04, 0.96), d.r / 0.003, d.kind);
          d.life = 0;
          continue;
        }
      }
      const floor = this.floorAt ? this.floorAt(d.p.x, d.p.z) : this.floorY;
      if (d.p.y < floor + d.r * 0.4) {
        d.p.y = floor + 0.002;
        if (this.soaks) {
          d.life = 0;
          this.onFloor?.(d.p, d.r, d.kind, d.v);
          continue;
        }
        d.down = true;
        d.life = Math.min(d.life, 2.4);
        d.life = Math.max(d.life, 1.6);
        this.onFloor?.(d.p, d.r, d.kind, d.v);
      }
    }
  }

  private stepRopes(dt: number): void {
    const g = G * dt * dt;
    for (const r of this.ropes) {
      if (!r.live) continue;
      r.t += dt;
      if (r.gone > 0) {
        r.gone += dt;
        if (r.gone > 0.09) {
          this.part(r);
          continue;
        }
      }
      const held = (r.a ? 1 : 0) + (r.b ? 1 : 0);
      const air = held === 0 ? 0.9985 : 0.992;
      const A = r.a?.();
      const B = r.b?.();
      for (let i = 0; i < NODES; i++) {
        const n = r.n[i];
        _a.copy(n.p).sub(n.o).multiplyScalar(air);
        n.o.copy(n.p);
        n.p.add(_a);
        n.p.y -= g;
      }
      const seg = r.len / (NODES - 1);
      for (let it = 0; it < 7; it++) {
        if (A) r.n[0].p.copy(A);
        if (B) r.n[NODES - 1].p.copy(B);
        for (let i = 0; i < NODES - 1; i++) {
          const p = r.n[i].p;
          const q = r.n[i + 1].p;
          _a.copy(q).sub(p);
          const d = _a.length();
          if (d <= seg || d < 1e-6) continue;
          // (it stretches: it only pulls back so hard)
          _a.multiplyScalar(((d - seg) / d) * (held ? 0.32 : 0.06));
          const fa = i === 0 && A ? 0 : i === NODES - 2 && B ? 1 : 0.5;
          p.addScaledVector(_a, fa === 0 ? 0 : fa);
          q.addScaledVector(_a, -(fa === 0 ? 1 : 1 - fa));
        }
      }
      const under = this.floorAt ? this.floorAt(r.n[0].p.x, r.n[0].p.z) : this.floorY;
      for (const n of r.n) if (n.p.y < under + 0.002) n.p.y = under + 0.002;
      if (r.gone > 0) continue;
      const long = this.length(r);
      if (long > r.len * r.give || r.t > r.life) r.gone = 1e-5;
    }
  }

  private length(r: Rope): number {
    let l = 0;
    for (let i = 0; i < NODES - 1; i++) l += r.n[i].p.distanceTo(r.n[i + 1].p);
    return l;
  }

  /** Parted: what was the string is a row of beads, each going the way that bit of it was. */
  private part(r: Rope): void {
    r.live = false;
    for (let i = 0; i < NODES; i++) {
      if (Math.random() < 0.3) continue;
      const n = r.n[i];
      _c.copy(n.p).sub(n.o).divideScalar(Slobber.STEP);
      if (_c.length() > 9) _c.setLength(9);
      this.drop(n.p, _c, r.r * (0.7 + Math.random() * 1.5), r.kind, { life: 2.2 });
    }
  }

  /** Let go of at one end or the other (what's holding the rest of it still does). */
  static release(r: Rope, end: 'a' | 'b' | 'both'): void {
    if (end !== 'b') r.a = null;
    if (end !== 'a') r.b = null;
  }

  // -------------------------------------------------------------- drawing

  private draw(): void {
    let any = false;
    for (let i = 0; i < DROPS; i++) {
      const d = this.drops[i];
      if (d.life <= 0) {
        if (d.r > 0) {
          d.r = 0;
          this.inst.setMatrixAt(i, _m.makeScale(0, 0, 0));
        }
        continue;
      }
      any = true;
      if (d.down) {
        const k = Math.min(1, d.life / 0.6);
        _m.makeScale(d.r * 2.6 * k, d.r * 0.32, d.r * 2.6 * k).setPosition(d.p);
      } else {
        const s = d.v.length();
        // Pulled out along the way it's going, thinner for it, and shivering as it goes
        const st = 1 + Math.min(1.7, s * 0.2);
        const w = 1 / Math.sqrt(st);
        const sh = 1 + 0.12 * Math.sin(d.life * 90 + i);
        _q.setFromUnitVectors(UP, s > 0.05 ? _a.copy(d.v).divideScalar(s) : UP);
        _m.compose(d.p, _q, _s.set(d.r * w * sh, d.r * st, d.r * w * (2 - sh)));
      }
      this.inst.setMatrixAt(i, _m);
    }
    this.inst.visible = any;
    this.inst.instanceMatrix.needsUpdate = true;

    const cam = this.camera.getWorldPosition(_c);
    let live = false;
    for (let k = 0; k < ROPES; k++) {
      const r = this.ropes[k];
      const o = k * NODES * RING;
      if (!r?.live) {
        for (let i = 0; i < NODES * RING; i++) this.tP.setXYZ(o + i, 0, -99, 0);
        continue;
      }
      live = true;
      const L = LOOK[r.kind];
      const long = Math.max(1e-4, this.length(r));
      // The longer it's pulled the thinner it is, the same stuff being more string
      const thin = THREE.MathUtils.clamp(Math.sqrt(r.len / long), 0.34, 1.15);
      const going = r.gone > 0 ? Math.max(0.15, 1 - r.gone / 0.09) : 1;
      for (let i = 0; i < NODES; i++) {
        const u = i / (NODES - 1);
        const p = r.n[i].p;
        const t = _a.copy(r.n[Math.min(NODES - 1, i + 1)].p).sub(r.n[Math.max(0, i - 1)].p);
        if (t.lengthSq() < 1e-10) t.copy(UP);
        t.normalize();
        const side = _b.copy(cam).sub(p).cross(t);
        if (side.lengthSq() < 1e-10) side.set(1, 0, 0);
        side.normalize();
        const nor = _s.crossVectors(t, side);
        // Thick where it's stuck on, a bead at a free end, and lumps along it
        let w = r.r * thin * (0.75 + 0.35 * Math.sin(u * 17 + k * 2.1 + r.t * 3));
        if (r.a) w *= 1 + 1.3 * Math.exp(-u * 9);
        if (r.b) w *= 1 + 1.3 * Math.exp(-(1 - u) * 9);
        else w *= 1 + r.bead * Math.exp(-(((1 - u) / 0.1) ** 2));
        if (!r.a) w *= 1 + r.bead * 0.6 * Math.exp(-((u / 0.1) ** 2));
        w *= r.gone > 0 ? going + (1 - going) * (0.5 + 0.9 * Math.abs(Math.sin(u * 14 + k))) : 1;
        if ((i === 0 && !r.a) || (i === NODES - 1 && !r.b)) w *= 0.3;
        for (let c = 0; c < RING; c++) {
          const a = (c / RING) * Math.PI * 2;
          const nx = side.x * Math.cos(a) + nor.x * Math.sin(a);
          const ny = side.y * Math.cos(a) + nor.y * Math.sin(a);
          const nz = side.z * Math.cos(a) + nor.z * Math.sin(a);
          const v = o + i * RING + c;
          this.tP.setXYZ(v, p.x + nx * w, p.y + ny * w, p.z + nz * w);
          this.tN.setXYZ(v, nx, ny, nz);
          this.tC.setXYZ(v, L.color.r, L.color.g, L.color.b);
          this.tB.setX(v, L.body);
        }
      }
    }
    this.tube.visible = live;
    if (live) this.tP.needsUpdate = this.tN.needsUpdate = this.tC.needsUpdate = this.tB.needsUpdate = true;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.inst.geometry.dispose();
    this.tube.geometry.dispose();
    (this.inst.material as THREE.Material).dispose();
    (this.tube.material as THREE.Material).dispose();
  }
}

// ------------------------------------------------------------------ on the lens

const LW = 512;
const LH = 320;

interface Run {
  x: number;
  y: number;
  r: number;
  left: number;
  wait: number;
  blood: boolean;
  seed: number;
}

/**
 * LensWet — what lands on the eyes that are the camera: clear spit that bends
 * the light at its edges, blood that hides what's behind it. It lands, sits,
 * runs, and is blinked away after a while. How deep it is is kept in a small
 * canvas (red for blood, green for the clear), drawn over the view last.
 */
export class LensWet {
  readonly mesh: THREE.Mesh;
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private mat: THREE.ShaderMaterial;
  private runs: Run[] = [];
  private fade = 0;
  private quiet = 0;
  private stamps: Record<'r' | 'g', HTMLCanvasElement>;

  constructor() {
    const c = document.createElement('canvas');
    c.width = LW;
    c.height = LH;
    this.g = c.getContext('2d')!;
    const stamp = (rgb: string): HTMLCanvasElement => {
      const b = document.createElement('canvas');
      b.width = b.height = 64;
      const x = b.getContext('2d')!;
      const l = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      for (const [k, a] of [[0, 1], [0.35, 0.85], [0.6, 0.48], [0.82, 0.13], [1, 0]]) l.addColorStop(k, `rgba(${rgb},${a})`);
      x.fillStyle = l;
      x.fillRect(0, 0, 64, 64);
      return b;
    };
    this.stamps = { r: stamp('255,0,0'), g: stamp('0,255,0') };
    this.tex = new THREE.CanvasTexture(c);
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.wipe();
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: { uD: { value: this.tex }, uPx: { value: new THREE.Vector2(1 / LW, 1 / LH) }, uK: { value: 1 }, uHurt: { value: 0 }, uShut: { value: 0 }, uAspect: { value: 1.7 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uD;
        uniform vec2 uPx;
        uniform float uK;
        uniform float uHurt;
        uniform float uShut;
        uniform float uAspect;
        varying vec2 vUv;
        float h2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
        float n2(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }
        vec2 deep(vec2 uv) {
          vec2 q = uv / uPx;
          uv += (vec2(n2(q * 0.06), n2(q * 0.06 + 31.0)) - 0.5) * uPx * 9.0;
          return texture2D(uD, uv).rg;
        }
        vec4 over(vec4 a, vec4 b) { float o = a.a + b.a * (1.0 - a.a); return vec4((a.rgb * a.a + b.rgb * b.a * (1.0 - a.a)) / max(o, 1e-4), o); }
        void main() {
          vec2 d = deep(vUv);
          vec2 e = uPx * 1.6;
          vec2 dx = deep(vUv + vec2(e.x, 0.0)) - deep(vUv - vec2(e.x, 0.0));
          vec2 dy = deep(vUv + vec2(0.0, e.y)) - deep(vUv - vec2(0.0, e.y));
          vec4 col = vec4(0.0);
          if (d.y > 0.16) {
            vec3 n = normalize(vec3(-dx.y * 3.0, -dy.y * 3.0, 1.0));
            float rim = 1.0 - smoothstep(0.17, 0.42, d.y);
            float s = pow(clamp(dot(n, normalize(vec3(-0.45, 0.66, 0.6))), 0.0, 1.0), 40.0);
            float t = pow(clamp(dot(n, normalize(vec3(0.5, -0.5, 0.7))), 0.0, 1.0), 12.0) * 0.35;
            float in1 = smoothstep(0.16, 0.24, d.y);
            // Dark on the side it bends the dark in from, bright where it catches a light
            float shade = clamp(0.5 - n.y * 1.4, 0.0, 1.0);
            vec3 c = mix(vec3(0.62, 0.72, 0.7), vec3(0.03, 0.045, 0.045), shade);
            c += vec3(1.0) * s * 1.3 + vec3(0.6, 0.75, 0.75) * t;
            col = vec4(c, in1 * clamp(0.13 + rim * 0.42 + s + t * 0.6, 0.0, 0.95) * uK);
          }
          if (d.x > 0.16) {
            vec3 n = normalize(vec3(-dx.x * 2.8, -dy.x * 2.8, 1.0));
            float thick = smoothstep(0.2, 0.9, d.x);
            vec3 c = mix(vec3(0.24, 0.007, 0.006), vec3(0.045, 0.0015, 0.002), pow(thick, 0.6)) * (0.8 + 0.5 * clamp(dot(n, normalize(vec3(-0.35, 0.6, 0.72))), 0.0, 1.0));
            c += vec3(0.7, 0.55, 0.52) * pow(clamp(dot(n, normalize(vec3(-0.42, 0.7, 0.6))), 0.0, 1.0), 44.0) * 0.45;
            col = over(vec4(c, smoothstep(0.16, 0.3, d.x) * mix(0.82, 0.97, thick) * uK), col);
          }
          // His sight: red at the edges when he's hurt, black when he's going
          vec2 o = (vUv - 0.5) * vec2(1.0, 0.92);
          float edge = smoothstep(0.26, 0.72, length(o));
          col = over(vec4(0.0, 0.0, 0.0, clamp(edge * uShut * 1.5 + max(0.0, uShut - 0.72) * 3.6, 0.0, 1.0)), over(col, vec4(0.36, 0.0, 0.01, edge * uHurt * 0.72)));
          if (col.a < 0.002) discard;
          gl_FragColor = col;
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9998;
    this.mesh.visible = false;
  }

  /** All of it gone at once. */
  clear(): void {
    this.runs = [];
    this.fade = 0;
    this.quiet = -1e9;
    this.wipe();
  }

  private wipe(): void {
    this.g.globalCompositeOperation = 'source-over';
    this.g.globalAlpha = 1;
    this.g.fillStyle = '#000';
    this.g.fillRect(0, 0, LW, LH);
    this.g.globalCompositeOperation = 'lighter';
    this.tex.needsUpdate = true;
  }

  /** Red round the edges (0..1). */
  hurt = 0;
  /** The sight going (0..1: dark). */
  shut = 0;

  private stamp(blood: boolean, x: number, y: number, rx: number, ry: number, a: number): void {
    this.g.globalAlpha = a;
    this.g.drawImage(this.stamps[blood ? 'r' : 'g'], x - rx, y - ry, rx * 2, ry * 2);
  }

  /** One lands at (x, y), 0..1 across and down; `size` about 1. */
  hit(x: number, y: number, size: number, kind: Wet = 'spit'): void {
    const blood = kind === 'blood' || kind === 'pink';
    const px = x * LW;
    const py = y * LH;
    const R = 13 * THREE.MathUtils.clamp(size, 0.35, 3.4);
    this.fade = 0;
    this.quiet = 0;
    this.stamp(blood, px, py, R, R * 0.94, 0.95);
    const n = 3 + Math.floor(Math.random() * 4);
    const a0 = Math.random() * 7;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / n) * 6.28 + (Math.random() - 0.5) * 0.8;
      const far = R * (0.5 + Math.random() * 0.45);
      const s = R * (0.25 + Math.random() * 0.3);
      this.stamp(blood, px + Math.cos(a) * far, py + Math.sin(a) * far, s, s, 0.7);
      if (Math.random() < 0.55) {
        const q = R * (1.35 + Math.random() * 1.4);
        const t = 1.8 + Math.random() * 3.4 * size;
        this.stamp(blood, px + Math.cos(a) * q, py + Math.sin(a) * q, t, t, 0.9);
      }
    }
    if (size > 0.8) this.runs.push({ x: px, y: py + R * 0.4, r: 4 + Math.random() * 3 * Math.sqrt(size), left: 30 + Math.random() * 120 * size, wait: 0.2 + Math.random() * 0.8, blood, seed: Math.random() * 100 });
    this.tex.needsUpdate = true;
  }

  /** Real seconds. */
  update(dt: number): void {
    let moved = false;
    for (const q of this.runs) {
      if (q.left <= 0) continue;
      if ((q.wait -= dt) > 0) continue;
      let go = Math.min(q.left, 42 * dt * Math.min(1, q.left / 25 + 0.2));
      q.left -= go + 0.02;
      while (go > 0) {
        const s = Math.min(go, 1.4);
        go -= s;
        q.y += s;
        q.x += (Math.sin(q.y * 0.06 + q.seed) * 0.35 + Math.sin(q.y * 0.021 + q.seed * 3) * 0.3) * s;
        this.stamp(q.blood, q.x, q.y, q.r, q.r * 1.15, 0.22);
        moved = true;
      }
    }
    this.runs = this.runs.filter((q) => q.left > 0);
    if (moved) this.tex.needsUpdate = true;
    // Blinked clear, once nothing new's landed for a while
    this.quiet += dt;
    if (this.quiet > 5) {
      this.fade += dt / 1.6;
      if (this.fade >= 1) {
        this.fade = 0;
        this.quiet = -1e9;
        this.wipe();
      }
    }
    const u = this.mat.uniforms;
    u.uK.value = 1 - this.fade;
    u.uHurt.value = this.hurt;
    u.uShut.value = this.shut;
    this.mesh.visible = this.quiet > -1e8 || this.hurt > 0.004 || this.shut > 0.004;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.tex.dispose();
    this.mat.dispose();
    this.mesh.geometry.dispose();
  }
}
