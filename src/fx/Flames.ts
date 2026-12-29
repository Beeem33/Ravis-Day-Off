import * as THREE from 'three';

/**
 * Flames — what's burning, as cards that turn to face whoever's looking and
 * have the fire itself drawn on them: tongues that climb, split and go out,
 * white-hot at the root and red where they tear. Two or three to a fire, one
 * draw call for the lot; given afresh every frame (begin, add…, end).
 */
export class Flames {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly at: THREE.InstancedBufferAttribute;
  private readonly how: THREE.InstancedBufferAttribute;
  private readonly u = { uTime: { value: 0 } };
  private n = 0;

  constructor(private readonly max = 160) {
    const q = new THREE.PlaneGeometry(1, 1);
    q.translate(0, 0.5, 0);
    this.geo.index = q.index;
    this.geo.setAttribute('position', q.attributes.position);
    this.geo.setAttribute('uv', q.attributes.uv);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    this.how = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    for (const a of [this.at, this.how]) a.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('iAt', this.at);
    this.geo.setAttribute('iHow', this.how);
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        vertexShader: /* glsl */ `
          attribute vec4 iAt; // where, and how wide
          attribute vec3 iHow; // how tall, its own number, how strong
          varying vec2 vUv;
          varying vec2 vHow;
          void main() {
            vUv = uv;
            vHow = iHow.yz;
            vec3 to = cameraPosition - iAt.xyz;
            vec2 r = normalize(vec2(to.z, -to.x) + vec2(1e-4, 0.0));
            vec3 p = iAt.xyz + vec3(r.x, 0.0, r.y) * position.x * iAt.w + vec3(0.0, position.y * iHow.x, 0.0);
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec2 vUv;
          varying vec2 vHow;
          float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n2(vec2 p) {
            vec2 i = floor(p), f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
          }
          float fbm(vec2 p) { return 0.55 * n2(p) + 0.29 * n2(p * 2.1 + 3.7) + 0.16 * n2(p * 4.3 + 9.2); }
          void main() {
            float s = vHow.x * 17.0;
            float y = vUv.y;
            float x = (vUv.x - 0.5) * 2.0;
            float t = uTime * (1.5 + 0.5 * fract(s));
            // Drawn up in tongues: long features, going up, that wander more the higher they get
            float bend = (fbm(vec2(s, y * 1.3 - t * 0.8)) - 0.5) * 1.1 * y;
            float a = fbm(vec2((x + bend) * 1.9 + s, y * 1.25 - t));
            float b = fbm(vec2((x + bend) * 4.6 - s, y * 2.3 - t * 1.7));
            float w = mix(0.86, 0.12, pow(y, 0.8));
            float body = 1.0 - abs(x + bend) / w;
            float f = body * 0.95 + (a - 0.5) * (1.1 + 1.6 * y) + (b - 0.5) * 0.7 - y * 0.42;
            f = smoothstep(0.04, 0.75, f) * smoothstep(0.0, 0.1 + 0.08 * a, y) * smoothstep(1.0, 0.72, y) * smoothstep(1.0, 0.85, abs(x));
            float heat = clamp(f * (1.25 - y * 0.95) + (b - 0.5) * 0.25, 0.0, 1.0);
            vec3 c = mix(vec3(0.42, 0.045, 0.008), vec3(0.8, 0.2, 0.025), smoothstep(0.1, 0.55, heat));
            c = mix(c, vec3(1.0, 0.52, 0.13), smoothstep(0.55, 1.0, heat));
            f *= vHow.y;
            gl_FragColor = vec4(c * f, f * 0.5);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  begin(dt: number): void {
    this.u.uTime.value += dt;
    this.n = 0;
  }

  /** A fire at `p`, about `size` metres across; `seed` its own. `k` how hard it's going. */
  add(p: THREE.Vector3, size: number, seed: number, k = 1): void {
    for (let i = 0; i < 3; i++) {
      if (this.n >= this.max) return;
      const a = seed * 5.3 + i * 2.1;
      const o = i ? 0.34 * size : 0;
      this.at.setXYZW(this.n, p.x + Math.cos(a) * o, p.y - 0.04, p.z + Math.sin(a) * o, size * (i ? 0.95 : 1.35));
      this.how.setXYZ(this.n, size * (i ? 1.15 + 0.35 * Math.sin(a * 3) : 1.75), (seed * 0.137 + i * 0.31) % 1, k);
      this.n++;
    }
  }

  end(): void {
    this.geo.instanceCount = this.n;
    this.at.needsUpdate = this.how.needsUpdate = true;
  }
}
