import * as THREE from 'three';

/**
 * A sandstorm going down the street outside the lobby's glass: curtains of
 * it one behind another, grains streaking by in front of them, sand snaking
 * along the tarmac, and whatever wasn't tied down tumbling after it. It blows
 * along +z, and all of it's kept to the street's side of the glass.
 */

const TAU = Math.PI * 2;
/** Half the length of street it fills. */
const REACH = 150;

/** Soft noise that tiles, for the curtains: a few octaves of it, light on dark. */
function noiseTexture(size: number, cells: number, octaves: number): THREE.DataTexture {
  const out = new Float32Array(size * size);
  let amp = 1;
  let sum = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const g = Array.from({ length: n * n }, () => Math.random());
    const at = (x: number, y: number): number => g[(((y % n) + n) % n) * n + (((x % n) + n) % n)];
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * n;
        const fy = (y / size) * n;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const u = (fx - ix) ** 2 * (3 - 2 * (fx - ix));
        const v = (fy - iy) ** 2 * (3 - 2 * (fy - iy));
        const a = at(ix, iy) * (1 - u) + at(ix + 1, iy) * u;
        const b = at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u;
        out[y * size + x] += amp * (a * (1 - v) + b * v);
      }
    sum += amp;
    amp *= 0.55;
  }
  const px = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const v = Math.max(0, Math.min(255, (out[i] / sum) * 255));
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
    px[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

const VERT = /* glsl */ `
  varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

/** A curtain of it, stood across the view: billows on the wind, thickest at the ground. */
const CURTAIN = /* glsl */ `
  uniform sampler2D map;
  uniform float t, amount, scale, speed, seed;
  uniform vec3 color, dark;
  varying vec3 vW;
  void main() {
    vec2 p = vec2(vW.z, vW.y) * scale;
    float roll = texture2D(map, vec2(p.x * 0.32 - t * speed * scale * 0.32 + seed, p.y * 0.55 + seed * 1.7)).r;
    float body = texture2D(map, vec2(p.x * 0.85 - t * speed * scale * 1.1 + seed * 2.1, p.y * 1.5 - t * 0.012 + roll * 0.35)).r;
    float wisps = texture2D(map, vec2(p.x * 1.5 - t * speed * scale * 2.4, p.y * 6.0 + roll * 0.8 + seed)).r;
    float d = smoothstep(0.43, 0.66, roll * 0.46 + body * 0.36 + wisps * 0.2);
    float low = 1.0 - smoothstep(0.0, 26.0, vW.y);
    float a = amount * (0.16 + 1.35 * d) * (0.45 + 0.55 * low);
    a *= 1.0 - smoothstep(24.0, 40.0, vW.y);
    vec3 c = mix(dark, color, smoothstep(0.36, 0.64, body * 0.7 + wisps * 0.3));
    gl_FragColor = vec4(c, clamp(a, 0.0, 0.92));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** What's running along the ground: long thin snakes of it, never still. */
const SNAKES = /* glsl */ `
  uniform sampler2D map;
  uniform float t, amount, x0;
  uniform vec3 color;
  varying vec3 vW;
  void main() {
    float wob = texture2D(map, vec2(vW.z * 0.02 - t * 0.1, vW.x * 0.03)).r - 0.5;
    float a = texture2D(map, vec2(vW.z * 0.035 - t * 0.5, vW.x * 0.42 + wob * 0.9)).r;
    float b = texture2D(map, vec2(vW.z * 0.06 - t * 0.78, vW.x * 0.75 - wob * 1.3 + 0.4)).r;
    float s = smoothstep(0.5, 0.66, a * 0.62 + b * 0.46);
    // Banked up against the front of the building and along the kerbs
    float drift = texture2D(map, vec2(vW.z * 0.09, vW.x * 0.2)).r;
    float k = 1.0 - smoothstep(0.1 + drift * 0.6, 0.5 + drift * 1.7, vW.x - x0);
    float kerb = (1.0 - smoothstep(0.05, 0.35 + drift * 0.7, abs(vW.x - x0 - 14.4))) + (1.0 - smoothstep(0.05, 0.3 + drift * 0.6, abs(vW.x - x0 - 27.5)));
    float all = clamp(amount * (0.16 + 0.75 * s) + 0.85 * k + 0.6 * kerb, 0.0, 0.93);
    gl_FragColor = vec4(color * (0.86 + 0.22 * drift + 0.1 * s), all);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const GRAINS_V = /* glsl */ `
  attribute vec4 seed;
  attribute float end;
  uniform float t, gust, x0;
  varying float vA;
  void main() {
    float sp = 15.0 + 11.0 * seed.w;
    float z = mod(seed.z * 60.0 + t * sp + 1000.0, 60.0) - 30.0;
    float x = x0 + 0.5 + seed.x * 15.0;
    float y = 0.05 + pow(seed.y, 1.7) * 7.0;
    // Up and down on the gusts, a line of it bending with its own path
    float w = t * (1.7 + seed.w) + seed.x * 31.0;
    y += 0.25 * sin(w + z * 0.3) * (0.3 + seed.y);
    vec3 p = vec3(x + 0.2 * sin(w * 0.8 + z * 0.2), y, z);
    vec3 d = vec3(0.04 * cos(w), 0.075 * cos(w + z * 0.3), 1.0);
    p -= d * end * sp * (0.012 + 0.018 * seed.w);
    vA = (1.0 - end) * (0.45 + 0.55 * seed.w) * gust * smoothstep(30.0, 24.0, abs(z));
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }`;
const GRAINS_F = /* glsl */ `
  uniform vec3 color;
  varying float vA;
  void main() {
    gl_FragColor = vec4(color, vA);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

interface Loose {
  o: THREE.Mesh;
  v: number;
  /** How high it's going, and how much it hops. */
  y: number;
  hop: number;
  ph: number;
  spin: THREE.Vector3;
}

export class Sandstorm {
  readonly group = new THREE.Group();
  /** 0..1: how hard it's blowing this moment. */
  gust = 0.6;
  /** 0..1: a lull on this side of the street, the air clearing as far as the road. */
  lull = 0;
  private clear = 0;
  private t = Math.random() * 60;
  private uT = { value: 0 };
  private uGust = { value: 1 };
  private curtains: { m: THREE.ShaderMaterial; base: number; ph: number }[] = [];
  private loose: Loose[] = [];
  private noise = noiseTexture(256, 5, 5);

  /** `x0`: the glass; `w`: across to the front of the building opposite. */
  constructor(private x0: number, w: number) {
    const sand = new THREE.Color(0xdca765);
    const dark = new THREE.Color(0x8a5b30);
    // ---- The curtains, the far ones first (they're drawn in this order, all before the glass)
    const at: [number, number, number, number][] = [
      // [how far out, how thick, how big its billows, how fast]
      [w - 0.6, 0.62, 0.014, 7],
      [w * 0.68, 0.46, 0.019, 9],
      [w * 0.42, 0.36, 0.027, 11.5],
      [w * 0.2, 0.26, 0.04, 14],
      [2.4, 0.17, 0.07, 17]
    ];
    at.forEach(([d, a, scale, speed], i) => {
      const m = new THREE.ShaderMaterial({
        uniforms: {
          map: { value: this.noise }, t: this.uT, amount: { value: a }, scale: { value: scale }, speed: { value: speed }, seed: { value: i * 0.37 + 0.11 },
          color: { value: sand }, dark: { value: dark }
        },
        vertexShader: VERT, fragmentShader: CURTAIN, transparent: true, depthWrite: false, side: THREE.DoubleSide
      });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(REACH * 2 + 20, 44), m);
      p.rotation.y = -Math.PI / 2;
      p.position.set(x0 + d, 21.8, 0);
      p.renderOrder = -20 + i;
      this.group.add(p);
      this.curtains.push({ m, base: a, ph: i * 1.3 });
    });
    // ---- Along the ground
    const g = new THREE.Mesh(
      new THREE.PlaneGeometry(w, REACH * 2),
      new THREE.ShaderMaterial({
        uniforms: { map: { value: this.noise }, t: this.uT, amount: this.uGust, x0: { value: x0 }, color: { value: new THREE.Color(0xcf9f63) } },
        vertexShader: VERT, fragmentShader: SNAKES, transparent: true, depthWrite: false
      })
    );
    g.rotation.x = -Math.PI / 2;
    g.position.set(x0 + w / 2, 0.02, 0);
    g.renderOrder = -21;
    this.group.add(g);
    // ---- The grains
    const N = 2600;
    const seed = new Float32Array(N * 8);
    const end = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const s = [Math.random(), Math.random(), Math.random(), Math.random()];
      for (let k = 0; k < 2; k++) {
        seed.set(s, (i * 2 + k) * 4);
        end[i * 2 + k] = k;
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 6), 3));
    lg.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    lg.setAttribute('end', new THREE.BufferAttribute(end, 1));
    const grains = new THREE.LineSegments(
      lg,
      new THREE.ShaderMaterial({
        uniforms: { t: this.uT, gust: this.uGust, x0: { value: x0 }, color: { value: new THREE.Color(0xffe3b4) } },
        vertexShader: GRAINS_V, fragmentShader: GRAINS_F, transparent: true, depthWrite: false
      })
    );
    grains.frustumCulled = false;
    grains.renderOrder = -10;
    this.group.add(grains);
    // ---- What it's picked up: sheets, wrappers, leaves, a carrier bag or two, a box
    const bit = (c: number): THREE.MeshLambertMaterial => new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide });
    const paper = new THREE.PlaneGeometry(0.21, 0.29, 2, 3);
    const leaf = new THREE.PlaneGeometry(0.09, 0.05, 2, 1);
    for (const q of [paper, leaf]) {
      const p = q.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, 0.05 * Math.sin(p.getY(i) * 12 + p.getX(i) * 5));
      q.computeVertexNormals();
    }
    const bag = new THREE.SphereGeometry(0.17, 10, 8, 0, TAU, 0.35, 2.4);
    {
      const p = bag.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const k = 1 + 0.2 * Math.sin(p.getX(i) * 40) * Math.cos(p.getY(i) * 34 + p.getZ(i) * 27);
        p.setXYZ(i, p.getX(i) * k * 0.8, p.getY(i) * k * 1.15, p.getZ(i) * k);
      }
      bag.computeVertexNormals();
    }
    const kinds: [THREE.BufferGeometry, number, number, number, number][] = [
      [paper, 0xf0ece0, 9, 1.6, 0.8], [paper, 0xd9e2ea, 8, 2.8, 1.0], [paper, 0xf0ece0, 10, 0.5, 0.5], [paper, 0xe6c46a, 8.5, 1.1, 0.7],
      [bag, 0xf4f4f4, 6.5, 1.9, 1.1], [bag, 0xd8503c, 7.2, 0.8, 0.7],
      ...Array.from({ length: 16 }, (_, i): [THREE.BufferGeometry, number, number, number, number] => [leaf, [0x6d6a2e, 0x8a5a2a, 0x5c6b34][i % 3], 8 + (i % 5), 0.1 + (i % 7) * 0.42, 0.35]),
      [new THREE.BoxGeometry(0.42, 0.3, 0.34), 0xa8865a, 3.4, 0.17, 0.12]
    ];
    kinds.forEach(([geo, c, v, y, hop], i) => {
      const o = new THREE.Mesh(geo, bit(c));
      o.position.set(x0 + 1.2 + ((i * 7.3) % 12), y, -30 + ((i * 17.7) % 60));
      this.group.add(o);
      this.loose.push({ o, v, y, hop, ph: i * 2.1, spin: new THREE.Vector3(2.4 + (i % 3), 1.1, 1.7 + (i % 4) * 0.6) });
    });
  }

  update(dt: number): void {
    this.t += dt;
    const t = this.t;
    // Gusts coming on and going off over ten or fifteen seconds, never the same twice
    this.gust = 0.62 + 0.2 * Math.sin(t * 0.43) + 0.14 * Math.sin(t * 0.71 + 1.3) + 0.08 * Math.sin(t * 1.27);
    this.uT.value = t;
    this.uGust.value = 0.55 + 0.55 * this.gust;
    this.clear += (this.lull - this.clear) * Math.min(1, dt * 0.7);
    this.curtains.forEach((c, i) => {
      c.m.uniforms.amount.value = c.base * (0.72 + 0.5 * this.gust + 0.12 * Math.sin(t * 0.31 + c.ph)) * (i > 1 ? 1 - 0.75 * this.clear : 1);
    });
    for (const l of this.loose) {
      const p = l.o.position;
      const v = l.v * (0.55 + 0.6 * this.gust);
      p.z += v * dt;
      p.y = Math.max(0.05, l.y + l.hop * (Math.sin(t * 1.9 + l.ph) * 0.6 + Math.sin(t * 3.7 + l.ph * 2) * 0.4));
      p.x += 0.5 * Math.sin(t * 0.9 + l.ph) * dt;
      l.o.rotation.x += l.spin.x * dt * (0.5 + this.gust);
      l.o.rotation.y += l.spin.y * dt;
      l.o.rotation.z += l.spin.z * dt * (0.5 + this.gust);
      if (p.z > 32) {
        p.z = -32;
        p.x = this.x0 + 1.2 + Math.random() * 12;
      }
    }
  }

  dispose(): void {
    this.noise.dispose();
  }
}
