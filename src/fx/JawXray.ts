import * as THREE from 'three';
import { fistGeometry, HINGE, IMPACT, JAW_PIECES, jawGeometry, NECK_BONES, neckAt, neckGeometry, skullGeometry, teethAt, type JawPiece } from './Bones';

/**
 * The x-ray: an uppercut seen through the skin. The fist's bones come up
 * under the point of the chin, his teeth are slammed together, cracks run
 * out from where it hit — along the jaw, up through his cheeks and into the
 * socket — and then the jawbone goes, in five pieces, with the teeth that
 * were in it. Its own little scene and its own camera, drawn in place of the
 * world while it's on; it runs on the wall's clock, in the model's rest
 * frame (metres, his face to −Z).
 */

/** Knuckles on bone; the bone going; and over. Seconds. */
const TOUCH = 0.5;
const BREAK = 1.28;
const END = 3.3;

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const cl = (x: number): number => Math.min(1, Math.max(0, x));
const sm = (x: number): number => {
  const t = cl(x);
  return t * t * (3 - 2 * t);
};

const NOISE = /* glsl */ `
  float xh(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float xn(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(xh(i), xh(i + vec3(1,0,0)), f.x), mix(xh(i + vec3(0,1,0)), xh(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(xh(i + vec3(0,0,1)), xh(i + vec3(1,0,1)), f.x), mix(xh(i + vec3(0,1,1)), xh(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

const BONE_VERT = /* glsl */ `
  attribute vec4 aCrack;
  varying vec3 vN; varying vec3 vE; varying vec3 vP; varying vec4 vC;
  void main() {
    vP = position; vC = aCrack;
    vec4 at = vec4(position, 1.0); vec3 n = normal;
    #ifdef USE_INSTANCING
      at = instanceMatrix * at; n = mat3(instanceMatrix) * n;
    #endif
    vec4 mv = modelViewMatrix * at;
    vN = normalMatrix * n; vE = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const BONE_FRAG = /* glsl */ `
  uniform float uCrack, uCut, uHeat, uWave, uWaveK, uGhost, uLight; uniform vec3 uAt, uHi;
  varying vec3 vN; varying vec3 vE; varying vec3 vP; varying vec4 vC;
  ${NOISE}
  void main() {
    vec3 n = normalize(vN), e = normalize(vE);
    if (dot(n, e) < 0.0) n = -n;
    float nv = clamp(dot(n, e), 0.0, 1.0);
    float rim = pow(1.0 - nv, 1.8);
    float key = pow(0.5 + 0.5 * dot(n, normalize(vec3(-0.45, 0.75, 0.55))), 2.0);
    // Bone's a honeycomb with a hard skin on it: fine and cloudy in the middle, bright along every edge
    float g = 0.6 * xn(vP * 900.0) + 0.4 * xn(vP * 2100.0);
    float cloud = xn(vP * 130.0);
    float d = 0.025 + 0.3 * key * (0.62 + 0.6 * cloud) + 0.72 * rim;
    d *= 0.8 + 0.4 * g;
    vec3 col = mix(vec3(0.004, 0.022, 0.055), uHi, clamp(d, 0.0, 1.0));
    col += uHi * pow(clamp(d - 0.7, 0.0, 1.0), 2.0) * 1.2;
    float from = distance(vP, uAt);
    // The blow going up through him
    float wave = exp(-pow((from - uWave) / 0.011, 2.0)) * uWaveK;
    col += vec3(0.75, 0.93, 1.0) * wave * (0.25 + 0.75 * rim + 0.3 * g);
    // And what it leaves
    float got = smoothstep(0.0, 0.014, uCrack - from * (0.86 + 0.3 * cloud));
    vec4 w = vC + (g - 0.5) * 0.00035;
    float line = 0.0, halo = 0.0;
    for (int i = 0; i < 4; i++) {
      float x = i == 0 ? w.x : i == 1 ? w.y : i == 2 ? w.z : w.w;
      // (once it's in pieces, the first two are the broken ends themselves)
      float seam = i < 2 ? 1.0 - uCut : 1.0;
      line = max(line, (1.0 - smoothstep(0.00035, 0.00105, x)) * seam);
      halo = max(halo, exp(-x / 0.0019) * seam);
    }
    col += vec3(1.0, 0.36, 0.1) * halo * got * (0.25 + 1.5 * uHeat);
    col = mix(col, vec3(0.0, 0.002, 0.008) + vec3(1.0, 0.75, 0.45) * pow(uHeat, 4.0) * 0.35, line * got * 0.96);
    // Snapped through: the marrow of it, a raw open comb with a hard bright rind
    float face = (1.0 - smoothstep(0.0002, 0.0011, min(vC.x, vC.y))) * uCut;
    float comb = smoothstep(0.34, 0.7, xn(vP * 1500.0) * 0.65 + xn(vP * 3300.0) * 0.35);
    vec3 raw = mix(vec3(0.09, 0.012, 0.01), vec3(0.95, 0.62, 0.42), comb * (0.35 + 0.65 * key)) + vec3(1.0, 0.5, 0.2) * uHeat * 0.35;
    col = mix(col, raw + uHi * rim * 0.4, face * 0.9);
    gl_FragColor = vec4(col * uLight, uGhost);
    #include <colorspace_fragment>
  }`;

const SKIN_VERT = /* glsl */ `
  #include <common>
  #include <morphtarget_pars_vertex>
  varying vec3 vN; varying vec3 vE; varying vec3 vP;
  void main() {
    #include <beginnormal_vertex>
    #include <morphnormal_vertex>
    #include <begin_vertex>
    #include <morphtarget_vertex>
    vP = transformed;
    vec4 mv = modelViewMatrix * vec4(transformed, 1.0);
    vN = normalMatrix * objectNormal; vE = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }`;
const SKIN_FRAG = /* glsl */ `
  uniform vec3 uCol; uniform float uK, uWave, uWaveK; uniform vec3 uAt;
  varying vec3 vN; varying vec3 vE; varying vec3 vP;
  void main() {
    float nv = abs(dot(normalize(vN), normalize(vE)));
    float a = 0.05 + 0.75 * pow(1.0 - nv, 2.6);
    a += exp(-pow((distance(vP, uAt) - uWave) / 0.012, 2.0)) * uWaveK * 0.3;
    // (gone to nothing where his shirt starts)
    a *= smoothstep(1.33, 1.47, vP.y);
    gl_FragColor = vec4(uCol * a * uK, 1.0);
    #include <colorspace_fragment>
  }`;
/** (the fist's skin isn't in his frame) */
const HAND_FRAG = SKIN_FRAG.replace('smoothstep(1.33, 1.47, vP.y)', 'smoothstep(-0.34, -0.16, vP.y)').replace('distance(vP, uAt)', '9.0');

interface Bit {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  s: number;
  /** When it goes. */
  t: number;
}

const CHIPS = 84;
const DUST = 190;

export class JawXray {
  on = false;
  t = 0;
  /** Called on the frame each thing happens. */
  onEvent: ((e: 'touch' | 'crack' | 'break' | 'end') => void) | null = null;
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(27, 1.7, 0.02, 5);
  private uni = {
    uCrack: { value: 0 },
    uCut: { value: 0 },
    uHeat: { value: 0 },
    uWave: { value: 0 },
    uWaveK: { value: 0 },
    uAt: { value: IMPACT.clone() },
    uLight: { value: 1 }
  };
  private head = new THREE.Group();
  private jaw = new THREE.Group();
  private pieces = new Map<JawPiece, { g: THREE.Group; c: THREE.Vector3 }>();
  private neck: THREE.Mesh[] = [];
  private fist = new THREE.Group();
  private face: THREE.Mesh | null = null;
  private loose: { m: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; held: boolean }[] = [];
  private chips: THREE.InstancedMesh;
  private chip: Bit[] = [];
  private dust: THREE.Points;
  private dustV: Float32Array;
  private dustP0: Float32Array;
  private film: THREE.ShaderMaterial;
  private kick = 0;
  private done = new Set<string>();

  /** `face`: the skin of a head with the punch's shape keys on it; `coat`: what he's wearing (both in the rest frame). */
  constructor(face: THREE.Mesh | null, coat: THREE.Mesh | null) {
    const S = this.scene;
    S.background = new THREE.Color(0x01050a);
    const bone = (hi: number, ghost: boolean): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        uniforms: { ...this.uni, uGhost: { value: ghost ? 0.09 : 1 }, uHi: { value: new THREE.Color(hi) } },
        vertexShader: BONE_VERT,
        fragmentShader: BONE_FRAG,
        ...(ghost ? { transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending } : {})
      });
    const his = bone(0xbfe6ff, false);
    const hisThrough = bone(0xbfe6ff, true);
    const enamel = bone(0xf4fbff, false);
    const ravis = bone(0xffe2b8, false);
    const ravisThrough = bone(0xffe2b8, true);
    ravis.uniforms.uCrack = ravisThrough.uniforms.uCrack = enamel.uniforms.uCrack = { value: -1 };
    ravis.uniforms.uCut = ravisThrough.uniforms.uCut = enamel.uniforms.uCut = { value: 0 };
    // (his teeth and Ravi's bones don't crack)
    ravisThrough.uniforms.uGhost.value = 0.05;
    ravis.uniforms.uWaveK = ravisThrough.uniforms.uWaveK = { value: 0 };

    // Drawn as solid as it is, and again through whatever's in front of it
    const put = (to: THREE.Object3D, g: THREE.BufferGeometry, a: THREE.Material, b: THREE.Material): THREE.Mesh => {
      const m = new THREE.Mesh(g, a);
      const t = new THREE.Mesh(g, b);
      t.renderOrder = 3;
      m.add(t);
      to.add(m);
      m.frustumCulled = t.frustumCulled = false;
      return m;
    };
    put(this.head, skullGeometry(), his, hisThrough);
    this.head.add(this.jaw);
    for (const p of JAW_PIECES) {
      const geo = jawGeometry(p);
      geo.computeBoundingBox();
      const c = geo.boundingBox!.getCenter(V(0, 0, 0));
      const g = new THREE.Group();
      const m = put(g, geo, his, hisThrough);
      m.position.copy(c).negate();
      this.jaw.add(g);
      this.pieces.set(p, { g, c });
    }
    for (const t of teethAt()) {
      const m = put(new THREE.Group(), JawXray.crackless(t.geo), enamel, hisThrough);
      m.removeFromParent();
      m.position.copy(t.p);
      m.quaternion.copy(t.q);
      m.scale.copy(t.s);
      m.userData.home = { p: t.p.clone(), q: t.q.clone() };
      const goes = t.upper ? t.n < 2 || (t.n === 2 && t.p.x < 0) : t.piece === 'chin' || (t.n === 3 && t.p.x > 0);
      if (t.upper) this.head.add(m);
      else {
        const pc = this.pieces.get(t.piece)!;
        m.position.sub(pc.c);
        m.userData.home.p.sub(pc.c);
        pc.g.add(m);
      }
      if (goes && !(t.upper && t.n === 1 && t.p.x > 0))
        this.loose.push({
          m,
          v: V(t.p.x * 5 + (Math.random() - 0.5) * 0.06, (t.upper ? -0.02 : 0.05) + Math.random() * 0.07, -0.1 - Math.random() * 0.13),
          w: V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(9),
          held: true
        });
    }
    S.add(this.head);
    for (let i = 0; i < NECK_BONES; i++) {
      const g = new THREE.Group();
      const c = neckAt(i);
      const m = put(g, neckGeometry(i), his, hisThrough);
      m.position.copy(c).negate();
      g.position.copy(c);
      S.add(g);
      this.neck.push(g as unknown as THREE.Mesh);
    }

    // Skin: only its outline, his and Ravi's
    const skin = (col: number, k: number, frag = SKIN_FRAG): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({
        uniforms: { uCol: { value: new THREE.Color(col) }, uK: { value: k }, uWave: this.uni.uWave, uWaveK: this.uni.uWaveK, uAt: this.uni.uAt },
        vertexShader: SKIN_VERT,
        fragmentShader: frag,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      });
    if (face) {
      this.face = new THREE.Mesh(face.geometry, skin(0x2f86c8, 0.7));
      this.face.renderOrder = 4;
      this.face.frustumCulled = false;
      this.face.updateMorphTargets();
      this.head.add(this.face);
    }
    if (coat) {
      const m = new THREE.Mesh(coat.geometry, skin(0x1f5f94, 0.5, SKIN_FRAG.replace('smoothstep(1.33, 1.47, vP.y)', 'smoothstep(1.12, 1.42, vP.y)')));
      m.renderOrder = 4;
      m.frustumCulled = false;
      S.add(m);
    }
    put(this.fist, JawXray.crackless(fistGeometry('bones')), ravis, ravisThrough);
    put(this.fist, JawXray.crackless(fistGeometry('arm')), ravis, ravisThrough);
    for (const k of ['flesh', 'armFlesh'] as const) {
      const m = new THREE.Mesh(fistGeometry(k), skin(0xd08a48, 0.75, HAND_FRAG));
      m.renderOrder = 5;
      m.frustumCulled = false;
      this.fist.add(m);
    }
    S.add(this.fist);

    // What comes off it: splinters, and the dust of it
    const sp = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
    const P = sp.attributes.position;
    const nudge = new Map<string, [number, number, number]>();
    for (let i = 0; i < P.count; i++) {
      const k = [P.getX(i), P.getY(i), P.getZ(i)].map((v) => v.toFixed(2)).join();
      let d = nudge.get(k);
      if (!d) nudge.set(k, (d = [0.5 + Math.random() * 0.7, 0.35 + Math.random() * 1.5, 0.25 + Math.random() * 0.5]));
      P.setXYZ(i, P.getX(i) * d[0], P.getY(i) * d[1], P.getZ(i) * d[2]);
    }
    sp.computeVertexNormals();
    this.chips = new THREE.InstancedMesh(JawXray.crackless(sp), enamel, CHIPS);
    this.chips.frustumCulled = false;
    S.add(this.chips);
    const dg = new THREE.BufferGeometry();
    this.dustV = new Float32Array(DUST * 3);
    this.dustP0 = new Float32Array(DUST * 3);
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
    const ds = new Float32Array(DUST);
    for (let i = 0; i < DUST; i++) ds[i] = 0.3 + Math.random() ** 3 * 1.6;
    dg.setAttribute('aS', new THREE.BufferAttribute(ds, 1));
    this.dust = new THREE.Points(
      dg,
      new THREE.ShaderMaterial({
        uniforms: { uFade: { value: 0 }, uPx: { value: 6 } },
        vertexShader: 'attribute float aS; uniform float uPx; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = uPx * aS * 0.5 / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }',
        fragmentShader: 'uniform float uFade; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.55, 0.82, 1.0) * uFade * pow(max(0.0, 1.0 - r), 1.6), 1.0); }',
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
      })
    );
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 6;
    S.add(this.dust);

    // The film it's on: dark corners, grain, the lamp's flare as it goes
    this.film = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uFlash: { value: 0 }, uAsp: { value: 1.7 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uT, uFlash, uAsp;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)) + uT * 37.0) * 43758.5453); }
        void main(){
          vec2 p = (vUv - 0.5) * vec2(uAsp, 1.0);
          float r = length(p);
          float dark = smoothstep(0.35, 1.05, r) * 0.85;
          float n = h(floor(gl_FragCoord.xy * 0.7));
          float line = 0.03 * step(0.5, fract(gl_FragCoord.y * 0.25));
          float a = clamp(dark + line + n * 0.1, 0.0, 1.0);
          vec3 c = vec3(0.004, 0.016, 0.03) + vec3(0.06, 0.13, 0.19) * n * 0.3;
          gl_FragColor = vec4(mix(c, vec3(0.86, 0.96, 1.0), uFlash), max(a, uFlash));
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.film);
    q.frustumCulled = false;
    q.renderOrder = 20;
    S.add(q);
    this.pose();
  }

  private static crackless(g: THREE.BufferGeometry): THREE.BufferGeometry {
    if (!g.attributes.aCrack) g.setAttribute('aCrack', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(1), 4));
    return g;
  }

  start(): void {
    this.on = true;
    this.t = 0;
    this.kick = 0;
    this.done.clear();
    for (const l of this.loose) {
      l.held = true;
      const h = l.m.userData.home as { p: THREE.Vector3; q: THREE.Quaternion };
      l.m.position.copy(h.p);
      l.m.quaternion.copy(h.q);
    }
    this.chip = [];
    const seams = [V(-0.013, 1.522, -0.058), V(0.012, 1.522, -0.059), V(0.0, 1.546, -0.064), V(-0.042, 1.533, -0.022), V(0.043, 1.533, -0.018)];
    for (let i = 0; i < CHIPS; i++) {
      const early = i < 12;
      const at = early ? seams[2] : seams[i % 5];
      const dir = V(at.x * 9 + (Math.random() - 0.5) * 1.3, (Math.random() - 0.35) * 0.9, -0.75 + (Math.random() - 0.5) * 1.3).normalize();
      this.chip.push({
        p: at.clone().add(V((Math.random() - 0.5) * 0.008, (Math.random() - 0.5) * 0.01, (Math.random() - 0.5) * 0.008)),
        v: dir.multiplyScalar(0.03 + 0.3 * Math.random() ** 1.6),
        q: new THREE.Quaternion().random(),
        w: V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(16),
        s: 0.0004 + 0.0023 * Math.random() ** 2.4,
        t: early ? TOUCH + 0.05 : BREAK
      });
    }
    for (let i = 0; i < DUST; i++) {
      const at = seams[i % 5];
      const a = Math.random() * 6.28;
      const u = Math.random() * 2 - 1;
      const s = 0.02 + 0.22 * Math.random() ** 2;
      const r = Math.sqrt(1 - u * u);
      this.dustP0.set([at.x + (Math.random() - 0.5) * 0.012, at.y + (Math.random() - 0.5) * 0.014, at.z + (Math.random() - 0.5) * 0.01], i * 3);
      this.dustV.set([Math.cos(a) * r * s + at.x, u * s + 0.02, Math.sin(a) * r * s - 0.06], i * 3);
    }
    this.pose();
  }

  private event(e: 'touch' | 'crack' | 'break' | 'end', at: number): void {
    if (this.t < at || this.done.has(e)) return;
    this.done.add(e);
    this.onEvent?.(e);
  }

  /** `dt` real. False once it's over. */
  update(dt: number): boolean {
    if (!this.on) return false;
    this.t += dt;
    const t = this.t;
    this.kick *= Math.exp(-dt * 6);
    if (t >= TOUCH && !this.done.has('touch')) this.kick = 0.55;
    if (t >= BREAK && !this.done.has('break')) this.kick = 1;
    this.event('touch', TOUCH);
    this.event('crack', TOUCH + 0.2);
    this.event('break', BREAK);
    const b = Math.max(0, t - BREAK);
    for (const c of this.chip) {
      if (t < c.t) continue;
      c.v.multiplyScalar(Math.exp(-dt * 0.9));
      c.v.y -= dt * 0.03;
      c.p.addScaledVector(c.v, dt);
      const w = c.w.length();
      c.q.premultiply(JawXray.q.setFromAxisAngle(JawXray.a.copy(c.w).divideScalar(w), w * dt * 0.5));
    }
    if (b > 0)
      for (const l of this.loose) {
        l.held = false;
        l.m.position.addScaledVector(l.v, dt * Math.exp(-b * 0.7));
        const w = l.w.length();
        l.m.quaternion.premultiply(JawXray.q.setFromAxisAngle(JawXray.a.copy(l.w).divideScalar(w), w * dt * 0.35));
      }
    this.pose();
    if (t >= END) {
      this.on = false;
      this.event('end', END);
    }
    return this.on;
  }
  private static q = new THREE.Quaternion();
  private static a = new THREE.Vector3();
  private static m = new THREE.Matrix4();
  private static s = new THREE.Vector3();

  private pose(): void {
    const t = this.t;
    const U = this.uni;
    const hit = Math.max(0, t - TOUCH);
    const b = Math.max(0, t - BREAK);
    // His knuckles: up out of the bottom of the picture, slowing on to the bone; leaning on it; and through
    const come = cl(t / TOUCH);
    const rise = -0.115 * (1 - Math.pow(come, 0.75));
    const press = 0.0045 * (1 - Math.exp(-hit * 7)) + 0.0035 * sm(hit / (BREAK - TOUCH));
    const thru = b > 0 ? 0.019 * (1 - Math.exp(-b * 5)) + 0.006 * b : 0;
    const up = rise + press + thru;
    this.fist.position.set(IMPACT.x, IMPACT.y - 0.0055 + up * 0.93, IMPACT.z + 0.017 + up * 0.36);
    this.fist.rotation.set(0.34, 0.1, 0.03);
    // His mouth was open: shut, on the first of it. Then everything over it's going back
    const shut = Math.exp(-hit * 34);
    const tip = 0.05 * (1 - Math.exp(-hit * 5)) + (b > 0 ? 0.3 * (1 - Math.exp(-b * 1.15)) : 0);
    const piv = neckAt(0);
    this.head.position.copy(piv).add(V(0, 0.002 * (1 - Math.exp(-hit * 9)) + 0.008 * (1 - Math.exp(-b * 2)), 0.004 * tip * 10));
    this.head.rotation.set(tip, 0, 0.05 * (b > 0 ? 1 - Math.exp(-b * 2) : 0));
    for (const c of this.head.children) if (!(c as THREE.Mesh).userData.off) {
      // (everything in it is in his own rest frame: brought back from the pivot)
      c.userData.off = true;
      c.position.sub(piv);
      if (c.userData.home) (c.userData.home as { p: THREE.Vector3 }).p.sub(piv);
    }
    this.neck.forEach((n, i) => {
      const k = 1 - i / NECK_BONES;
      n.position.copy(neckAt(i)).add(V(0, 0.002 * (1 - Math.exp(-hit * 9)) * k - 0.0012 * k * Math.exp(-hit * 4) * (hit > 0 ? 1 : 0), 0.006 * tip * k));
      n.rotation.x = tip * 0.8 * k * k;
    });
    // The jaw, on its hinge
    const open = 0.15 * shut * (hit > 0 ? 1 : 0.8 + 0.2 * (1 - come));
    const q = JawXray.q.setFromAxisAngle(JawXray.a.set(1, 0, 0), open);
    this.jaw.quaternion.copy(q);
    const h = HINGE;
    this.jaw.position.copy(h).sub(piv).sub(JawXray.s.copy(h).applyQuaternion(q));
    const press2 = press * 0.32;
    const k = b > 0 ? 1 - Math.exp(-b * 7) + 0.16 * b : 0;
    const strain = hit > 0 && b <= 0 ? sm(hit / (BREAK - TOUCH)) : 0;
    const shiver = strain * 0.0004 * Math.sin(t * 95);
    const go: Record<JawPiece, [number, number, number, number, number, number]> = {
      // How far, and turned how
      chin: [0.002, 0.0135, 0.0125, -0.5, 0.12, 0.2],
      left: [-0.0105, 0.001, -0.0055, 0.1, 0.24, 0.34],
      right: [0.0125, 0.0035, -0.004, 0.02, -0.3, -0.26],
      hingeL: [-0.0045, 0.0045, 0.0062, 0.26, -0.1, -0.16],
      hingeR: [0.0065, 0.0008, 0.0085, 0.34, 0.16, 0.2]
    };
    for (const [p, o] of this.pieces) {
      const [x, y, z, a, c, d] = go[p];
      o.g.position.copy(o.c).add(V(x * k + shiver, y * k + press2 + (p === 'chin' ? 0.0012 * strain : 0), z * k + shiver));
      o.g.rotation.set(a * k + (p === 'chin' ? -0.03 * strain : 0), c * k, d * k);
    }
    // Skin with it
    if (this.face) {
      const inf = this.face.morphTargetInfluences!;
      const dic = this.face.morphTargetDictionary!;
      const set = (n: string, v: number): void => {
        if (dic[n] !== undefined) inf[dic[n]] = v;
      };
      set('Jaw2', 0.35 * (1 - Math.exp(-hit * 8)) + (b > 0 ? 0.75 * (1 - Math.exp(-b * 6)) : 0));
      set('Mash3', 1.1 * Math.sin(hit * 24) * Math.exp(-hit * 3) + (b > 0 ? 1.3 * Math.sin(b * 22) * Math.exp(-b * 2.2) : 0));
      set('Jaw0', b > 0 ? 0.5 * (1 - Math.exp(-b * 4)) : 0);
      inf[0] = 0.5 * shut * (hit > 0 ? 1 : 1);
    }
    // Light and cracks
    U.uWave.value = b > 0 ? b * 0.42 : hit * 0.36;
    U.uWaveK.value = b > 0 ? 0.8 * Math.exp(-b * 2.6) : hit > 0 ? 0.7 * Math.exp(-hit * 3) : 0;
    const early = 0.088 * Math.pow(cl((hit - 0.1) / (BREAK - TOUCH - 0.1)), 0.8);
    U.uCrack.value = hit <= 0.02 ? -1 : b > 0 ? 0.085 + 0.24 * (1 - Math.exp(-b * 3.4)) : early;
    U.uCut.value = b > 0 ? 1 : 0;
    U.uHeat.value = b > 0 ? Math.exp(-b * 1.7) : cl(hit * 3) * (0.75 + 0.25 * Math.sin(t * 60));
    U.uLight.value = 1 + 0.25 * Math.exp(-b * 5) * (b > 0 ? 1 : 0);
    this.chips.visible = this.dust.visible = t > TOUCH;
    this.chip.forEach((c, i) => {
      this.chips.setMatrixAt(i, JawXray.m.compose(c.p, c.q, JawXray.s.setScalar(t >= c.t ? c.s : 0)));
    });
    this.chips.instanceMatrix.needsUpdate = true;
    const dm = this.dust.material as THREE.ShaderMaterial;
    dm.uniforms.uFade.value = b > 0 ? 0.7 * Math.exp(-b * 1.1) : 0;
    if (b > 0) {
      const far = (1 - Math.exp(-b * 2.2)) / 2.2;
      const P = this.dust.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < DUST * 3; i++) (P.array as Float32Array)[i] = this.dustP0[i] + this.dustV[i] * far;
      P.needsUpdate = true;
    }
    this.film.uniforms.uT.value = (t * 24) | 0;
    this.film.uniforms.uFlash.value = Math.max(0.85 * Math.exp(-t * 9), hit > 0 ? 0.3 * Math.exp(-hit * 14) : 0, b > 0 ? 0.65 * Math.exp(-b * 11) : 0, sm((t - END + 0.16) / 0.16) * 0.9);

    // The camera: down by his chin, coming round him as it goes, in close on it when it breaks
    const az = -1.02 + 0.2 * sm(t / BREAK) + 0.2 * b;
    const el = -0.08 + 0.05 * t;
    const dist = 0.6 - 0.13 * sm(t / BREAK) + (b > 0 ? 0.06 * (1 - Math.exp(-b * 2)) : 0);
    const look = V(-0.006, 1.572, -0.03).lerp(V(-0.004, 1.556, -0.034), sm(t / BREAK));
    const K = this.kick * 0.006;
    this.cam.position.set(look.x + Math.sin(az) * Math.cos(el) * dist + K * Math.sin(t * 91), look.y + Math.sin(el) * dist + K * Math.sin(t * 113 + 1), look.z - Math.cos(az) * Math.cos(el) * dist);
    this.cam.lookAt(look.x + K * Math.sin(t * 83), look.y + K * Math.sin(t * 71), look.z);
    this.cam.rotateZ(0.06 - 0.03 * t);
  }

  render(r: THREE.WebGLRenderer): void {
    const s = r.getSize(new THREE.Vector2());
    this.cam.aspect = s.x / Math.max(1, s.y);
    // (stood on end, it's as wide that has to fit)
    this.cam.fov = this.cam.aspect < 1.2 ? 27 * Math.min(1.9, 1.2 / this.cam.aspect) : 27;
    this.cam.updateProjectionMatrix();
    this.film.uniforms.uAsp.value = this.cam.aspect;
    (this.dust.material as THREE.ShaderMaterial).uniforms.uPx.value = s.y * r.getPixelRatio() * 0.011;
    r.render(this.scene, this.cam);
  }

  /** Everything it needs compiled and sent up, before it's needed. */
  warm(r: THREE.WebGLRenderer): void {
    const target = new THREE.WebGLRenderTarget(16, 16);
    const was = r.getRenderTarget();
    r.setRenderTarget(target);
    this.chips.visible = this.dust.visible = true;
    r.render(this.scene, this.cam);
    r.setRenderTarget(was);
    target.dispose();
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry) return;
      m.geometry.dispose();
      for (const x of ([] as THREE.Material[]).concat(m.material)) x.dispose();
    });
  }
}
