import * as THREE from 'three';
import { noiseTex } from './GalleryBits';

/**
 * What's under a floor that's going, and where it's been: not storey after
 * storey of the building, but the dust of it. A great boiling bank of it a
 * few metres down, that whatever falls goes into and isn't seen again, and
 * that stands up behind the end of what's left, higher the further back,
 * till there's nothing back there but dust.
 *
 * Two draws, and not much of either: one solid, and one over it that's thin
 * at its edges so there's no edge to it. Every billow of it's worked out on
 * the card. (World: he runs along −z; `s` is how far along, −z.)
 */

/** From one corner of it to the next (m): along, and across. */
const ALONG = 0.72;
const ACROSS = 0.8;
const ROWS = 124;
const COLS = 46;
const X0 = -8.6;
/** How far down it lies under what's still standing. */
const LOW = -3.5;

const smooth = (a: number, b: number, x: number): number => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

const SHAPE = /* glsl */ `
  uniform float uT; uniform float uFront; uniform float uGrow; uniform float uAt;
  float h1(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float n3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h1(i), h1(i + vec3(1, 0, 0)), f.x), mix(h1(i + vec3(0, 1, 0)), h1(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h1(i + vec3(0, 0, 1)), h1(i + vec3(1, 0, 1)), f.x), mix(h1(i + vec3(0, 1, 1)), h1(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  // How high it is, before there's a billow on it
  float lies(float x, float s) {
    float d = uFront - s;
    float up = 6.2 * smoothstep(0.5, 17.0, d) + 5.0 * smoothstep(14.0, 34.0, d);
    float out_ = max(0.0, -0.2 - x);
    return mix(-10.0, ${LOW.toFixed(1)} + up, uGrow) - out_ * 0.5 - out_ * out_ * 0.13;
  }
  // Round on top, and creased where one meets the next
  float billow(vec3 p) {
    vec3 q = p + vec3(0.0, -uT * 0.75, uT * 0.3);
    float a = abs(2.0 * n3(q * 0.3) - 1.0);
    float b = abs(2.0 * n3(q * 0.68 + 7.3) - 1.0);
    float c = abs(2.0 * n3(q * 1.15 + vec3(0.0, -uT * 0.3, 3.1)) - 1.0);
    // (the creases drawn up a little, or it's rock)
    a = sqrt(a * a + 0.03); b = sqrt(b * b + 0.05); c = sqrt(c * c + 0.06);
    return a * 0.6 + b * 0.3 + c * 0.1;
  }
  vec3 at(vec2 u, out float b) {
    float s = -u.y;
    float d = uFront - s;
    // (it only comes out of the front of the building where there isn't any)
    float x = u.x < -0.25 ? mix(-0.25, u.x, smoothstep(0.0, 5.0, d)) : u.x;
    vec3 p = vec3(x, lies(x, s), u.y);
    vec3 n = normalize(vec3(lies(x - 0.4, s) - lies(x + 0.4, s), 0.8, lies(x, s + 0.4) - lies(x, s - 0.4)));
    b = billow(p);
    return p + n * b * mix(1.7, 3.3, smoothstep(2.0, 15.0, d));
  }`;

export class CollapseDust {
  readonly group = new THREE.Group();
  /** In front of his eyes, once he's in it: hung on the camera. */
  readonly veil: THREE.Mesh;
  /** Its colour in the shade: what goes down into it goes to that. */
  readonly shade = new THREE.Color(0.3, 0.205, 0.145);
  private readonly u = {
    uT: { value: 0 }, uFront: { value: -1e4 }, uGrow: { value: 0 }, uAt: { value: 0 }, uN: { value: noiseTex() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uShade: { value: this.shade }, uK: { value: 0 }, uWide: { value: 1.6 }
  };

  constructor(sun: THREE.Vector3) {
    this.u.uSun.value.copy(sun).normalize();
    const pos = new Float32Array(ROWS * COLS * 3);
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) pos.set([X0 + i * ACROSS, 0, (j - ROWS / 2) * ALONG], (j * COLS + i) * 3);
    const idx: number[] = [];
    for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) {
      const a = j * COLS + i;
      idx.push(a, a + COLS, a + 1, a + 1, a + COLS, a + COLS + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(idx);
    for (const soft of [false, true]) {
      const m = new THREE.ShaderMaterial({
        uniforms: this.u,
        transparent: soft,
        depthWrite: !soft,
        side: soft ? THREE.FrontSide : THREE.DoubleSide,
        vertexShader: /* glsl */ `
          ${SHAPE}
          varying vec3 vP; varying vec3 vN; varying float vB;
          void main() {
            vec2 u = vec2(position.x, position.z + uAt);
            float b, q;
            vec3 p = at(u, b);
            vec3 px = at(u + vec2(0.35, 0.0), q);
            vec3 pz = at(u + vec2(0.0, 0.35), q);
            vN = normalize(cross(pz - p, px - p));
            vB = b; ${soft ? 'p += vN * 0.75;' : ''}
            vP = p;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uT; uniform float uFront; uniform float uGrow; uniform sampler2D uN; uniform vec3 uSun; uniform vec3 uShade;
          varying vec3 vP; varying vec3 vN; varying float vB;
          void main() {
            vec3 N = normalize(vN);
            vec3 V = normalize(cameraPosition - vP);
            // The fluff on it
            vec2 q = vP.xz + vP.y * vec2(0.63, 0.41);
            float n = texture2D(uN, q * 0.16 + vec2(uT * 0.013, uT * 0.02)).r;
            float m = texture2D(uN, q * 0.47 - vec2(uT * 0.031, -uT * 0.017)).r;
            float f = n * 0.6 + m * 0.4 - 0.45;
            float d = uFront + vP.z;
            // Out from under the roof it has the morning on it; under it, only what comes in along the floor
            float open = max(smoothstep(2.5, 12.0, d), smoothstep(-0.4, -2.5, vP.x));
            float lit = pow(clamp(dot(N, uSun) * 0.5 + 0.5 + f * 0.35, 0.0, 1.0), 1.8);
            float crease = smoothstep(0.02, 0.62, vB + f * 0.35);
            vec3 c = uShade * (0.55 + 0.62 * crease) * (0.8 + 0.3 * N.y + 0.35 * open);
            c += vec3(0.95, 0.47, 0.22) * lit * (0.4 + 0.6 * crease) * mix(0.07, 0.5, open);
            // What's burning in it, seen in the creases
            float glow_ = (1.0 - crease) * smoothstep(9.0, 0.0, abs(d - 1.0)) * (0.7 + 0.3 * sin(uT * 7.0 + vP.x * 1.3) * sin(uT * 4.1 + vP.z));
            c += vec3(1.0, 0.33, 0.07) * glow_ * 0.4;
            c = mix(c, vec3(0.5, 0.3, 0.19), 1.0 - exp(-0.011 * distance(vP, cameraPosition)));
            ${soft
              ? `float a = smoothstep(0.12, 0.8, abs(dot(N, V)) + f * 0.9) * smoothstep(0.7, 2.4, distance(vP, cameraPosition));
            gl_FragColor = vec4(c, a * 0.62 * uGrow);`
              : 'gl_FragColor = vec4(c, 1.0);'}
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.renderOrder = soft ? 4 : 0;
      this.group.add(mesh);
    }
    this.group.visible = false;
    // Falling through it: it goes by him, out of the middle of where he's looking or into it
    const v = new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec2 vU;
        void main() {
          vU = position.xy * 2.0;
          // (just past the ends of his hands)
          vec4 c = projectionMatrix * vec4(0.0, 0.0, -1.35, 1.0);
          gl_Position = vec4(vU, c.z / c.w, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uT; uniform float uK; uniform float uWide; uniform sampler2D uN; uniform vec3 uShade;
        varying vec2 vU;
        void main() {
          vec2 p = vU * vec2(uWide, 1.0);
          float n = 0.0;
          for (int i = 0; i < 3; i++) {
            float ph = fract(uT * 0.85 + float(i) / 3.0);
            n += texture2D(uN, p * mix(0.1, 0.62, ph) + float(i) * 0.37 + uT * 0.02).r * sin(ph * 3.1416) * 0.667;
          }
          // (and the grit in it, drawn out into lines by how fast he's going)
          float r = length(p) + 0.04;
          vec2 q = p / r;
          float g = texture2D(uN, q * 0.83 + 0.21).r * texture2D(uN, vec2(log(r) * 0.42 + uT * 1.3, dot(q, vec2(0.31, 0.57)))).r;
          float a = clamp(uK * 1.5 - (1.0 - uK) * (0.9 - n) * 1.4, 0.0, 1.0);
          float k = smoothstep(0.12, 0.72, n);
          vec3 c = uShade * (0.1 + 1.15 * k * k + 1.5 * g * smoothstep(0.15, 1.1, r));
          c = c * mix(1.25, 0.3, smoothstep(0.15, 1.75, r)) + vec3(0.95, 0.47, 0.22) * 0.55 * exp(-r * r * 2.6) * (0.4 + 0.6 * n);
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), v);
    this.veil.frustumCulled = false;
    this.veil.renderOrder = 40;
    this.veil.visible = false;
  }

  /** How high it lies at `z`, under the billows. */
  top(z: number): number {
    const d = this.u.uFront.value + z;
    const g = this.u.uGrow.value;
    return -10 * (1 - g) + (LOW + 6.2 * smooth(0.5, 17, d) + 5 * smooth(14, 34, d)) * g;
  }
  /** How much of what it'll be there is yet. */
  get thick(): number {
    return this.u.uGrow.value;
  }

  /** `s`: where he is along it; `front`: how far it's gone; `on`: it's going. `quick`: it's been going a while. */
  update(dt: number, s: number, front: number, on: boolean, quick = false): void {
    const { u } = this;
    u.uT.value += dt;
    // (the bank of it comes on after the edge, not with it: whatever jumps, it rolls)
    const f = u.uFront;
    f.value = quick || f.value < -1e3 || front < f.value ? front : f.value + Math.min(front - f.value, Math.max(3, (front - f.value) * 2.6) * dt);
    u.uGrow.value = quick && on ? 1 : Math.min(1, Math.max(0, u.uGrow.value + (on ? dt / 2.4 : -dt)));
    this.group.visible = u.uGrow.value > 0;
    // (its corners stay where they are in the world, a row at a time)
    u.uAt.value = -Math.round((s - 6) / ALONG) * ALONG;
  }

  /** He's this far into it (0 … 1). */
  within(k: number, aspect: number): void {
    this.u.uK.value = k;
    this.u.uWide.value = aspect;
    this.veil.visible = k > 0.004;
  }
}
