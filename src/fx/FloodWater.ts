import * as THREE from 'three';

/**
 * FloodWater — a washroom with its plumbing gone: one sheet of standing water
 * across the tiles, a split pipe jetting into it, a basin running over, drips
 * off a stained ceiling, and the water crept out under the door into the
 * carpet.
 *
 * The sheet is a single quad. How deep the water is anywhere on it is worked
 * out once, up front, from the pools it is given (run together, ragged where
 * they end, running on along the grout), and its shader does the rest: the
 * tiles darkened under it, a bead of light round its edge, rings going out
 * from wherever something lands in it, and the room itself in it upside down —
 * photographed once at the start and put back where the walls really are.
 *
 * Everything is made up front and only moved, so nothing compiles or
 * allocates once the level is running, and none of it moves unless it could
 * be seen.
 */

export interface FloodSpec {
  /** The floor the sheet covers. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Pools of it: the middle, and how far out it has spread. */
  pools: [x: number, z: number, r: number][];
  /** The room it's in, for what's reflected; past its `max.z` is carpet, which only soaks. */
  room: THREE.Box3;
  /** Where the room is photographed from. */
  eye: THREE.Vector3;
  /** The lights that glint in it. */
  lamps: { at: THREE.Vector3; color: number }[];
  /** The tiles, for the water to run on along the joints: a corner, and a tile's size. */
  grout: { x: number; z: number; w: number; d: number };
  /** The split pipe: where the water leaves it, and how fast. */
  jet: { at: THREE.Vector3; v: THREE.Vector3 };
  /** The basin running over: the edge of the counter it goes over (its middle), how wide a sheet of it, and its tap. */
  basin: { edge: THREE.Vector3; w: number; bowl: THREE.Vector3; r: number; tap: THREE.Vector3 };
  /** Where it's coming through the ceiling. */
  drips: THREE.Vector3[];
}

const G = 9.8;
const RINGS = 14;
const DROPS = 96;
/** Texels a metre in the depth map. */
const RES = 40;

/** Value noise, 0..1. */
function noise(x: number, y: number): number {
  const h = (i: number, j: number): number => {
    const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const a = u * u * (3 - 2 * u);
  const b = v * v * (3 - 2 * v);
  return (h(i, j) * (1 - a) + h(i + 1, j) * a) * (1 - b) + (h(i, j + 1) * (1 - a) + h(i + 1, j + 1) * a) * b;
}

const SHEET_VERT = /* glsl */ `
  varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const SHEET_FRAG = /* glsl */ `
  uniform sampler2D uDepth;
  uniform samplerCube uRoom;
  uniform vec4 uArea;   // a corner, and one over its size
  uniform vec4 uTexel;  // a texel of the depth map in uv, and in metres
  uniform vec3 uBoxA;
  uniform vec3 uBoxB;
  uniform vec3 uEye;
  uniform vec4 uGrout;
  uniform vec3 uLampP[2];
  uniform vec3 uLampC[2];
  uniform vec4 uRing[${RINGS}]; // where, how long ago, how hard
  uniform vec2 uJet;
  uniform float uT;
  varying vec3 vW;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  /** (a smooth curve through its texels, not straight lines between them: those leave corners all along the water's edge) */
  float depthAt(vec2 p) {
    vec2 q = (p - uArea.xy) * uArea.zw / uTexel.xy - 0.5;
    vec2 i = floor(q), f = q - i, g = 1.0 - f;
    vec2 w0 = g * g * g / 6.0, w3 = f * f * f / 6.0;
    vec2 w1 = 2.0 / 3.0 - 0.5 * f * f * (2.0 - f);
    vec2 s0 = w0 + w1, s1 = 1.0 - s0;
    vec2 a = (i - 0.5 + w1 / s0) * uTexel.xy, b = (i + 1.5 + w3 / s1) * uTexel.xy;
    return s0.y * (s0.x * texture2D(uDepth, a).r + s1.x * texture2D(uDepth, vec2(b.x, a.y)).r)
      + s1.y * (s0.x * texture2D(uDepth, vec2(a.x, b.y)).r + s1.x * texture2D(uDepth, b).r);
  }

  /** The slope of the surface: rings, the jet's churn, and the drift of it towards the door. */
  vec2 slope(vec2 p) {
    vec2 g = vec2(0.0);
    for (int i = 0; i < ${RINGS}; i++) {
      vec4 r = uRing[i];
      if (r.w <= 0.0) continue;
      vec2 d = p - r.xy;
      float l = length(d) + 1e-4;
      float x = l - r.z * 0.52;
      g += d / l * cos(x * 62.0) * exp(-x * x * 95.0) * r.w * exp(-r.z * 2.1);
    }
    vec2 d = p - uJet;
    float l = length(d) + 1e-4;
    g += d / l * (sin(l * 38.0 - uT * 19.0) * 0.6 + sin(l * 61.0 - uT * 27.0 + d.x * 9.0) * 0.4) * exp(-l * 2.3) * 0.62;
    g += 0.045 * vec2(
      sin(p.x * 8.0 + uT * 1.5 + sin(p.y * 6.0)) + 0.6 * sin(p.y * 17.0 - uT * 2.1),
      cos(p.y * 9.0 - uT * 1.7 + sin(p.x * 7.0)) + 0.6 * sin(p.x * 15.0 + uT * 1.9));
    return g;
  }

  void main() {
    vec2 p = vW.xz;
    // It creeps on along the joints between the tiles
    vec2 q = abs(fract((p - uGrout.xy) / uGrout.zw + 0.5) - 0.5) * uGrout.zw;
    float joint = 1.0 - smoothstep(0.002, 0.012, min(q.x, q.y));
    float carpet = step(uBoxB.z, p.y);
    float raw = depthAt(p);
    float f = raw + 0.02 * joint * (1.0 - carpet);

    if (carpet > 0.5) {
      // Soaked in: dark, ragged, and only a dull shine off the wettest of it
      float soak = smoothstep(-0.06, 0.16, f + (vnoise(p * 34.0) - 0.5) * 0.07);
      if (soak < 0.01) discard;
      vec3 V = normalize(cameraPosition - vW);
      float sheen = 0.0;
      for (int i = 0; i < 2; i++) {
        vec3 H = normalize(normalize(uLampP[i] - vW) + V);
        sheen += pow(max(H.y, 0.0), 26.0) * (0.35 + 0.65 * vnoise(p * 90.0));
      }
      gl_FragColor = vec4(vec3(0.75, 0.86, 1.0) * sheen * 0.055 * smoothstep(0.1, 0.6, f), soak * 0.62);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      return;
    }

    // Damp a little way past where the water stops
    float damp = smoothstep(-0.13, -0.01, f) * 0.24;
    float cover = smoothstep(0.0, 0.028, f);
    if (damp < 0.004) discard;

    // The bead round its edge, where it curls over
    float lip = smoothstep(0.0, 0.03, raw) * (1.0 - smoothstep(0.03, 0.12, raw));
    vec2 grad = vec2(0.0);
    if (lip > 0.0) {
      vec2 e = uTexel.zw;
      grad = vec2(depthAt(p + vec2(e.x, 0.0)) - depthAt(p - vec2(e.x, 0.0)), depthAt(p + vec2(0.0, e.y)) - depthAt(p - vec2(0.0, e.y)));
      grad /= length(grad) + 0.004;
    }
    float deep = smoothstep(0.02, 0.75, f);
    vec2 s = slope(p) * mix(0.25, 1.0, deep);
    vec3 n = normalize(vec3(-s.x * 0.16 - grad.x * lip * 0.5, 1.0, -s.y * 0.16 - grad.y * lip * 0.5));
    vec3 V = normalize(cameraPosition - vW);
    float c = clamp(dot(n, V), 0.0, 1.0);
    float fres = mix(0.09, 1.0, pow(1.0 - c, 3.4));

    // The room in it: out along the reflection to the wall it meets, and that seen from where the photograph was taken
    vec3 R = reflect(-V, n);
    R.y = abs(R.y) + 1e-3;
    vec3 wa = (uBoxA - vW) / R;
    vec3 wb = (uBoxB - vW) / R;
    vec3 wm = max(wa, wb);
    vec3 hit = vW + R * min(min(wm.x, wm.y), wm.z) - uEye;
    vec3 room = min(textureCube(uRoom, hit, 0.8 + 1.6 * (1.0 - deep)).rgb, vec3(4.0));

    vec3 col = room * fres;
    for (int i = 0; i < 2; i++) {
      vec3 H = normalize(normalize(uLampP[i] - vW) + V);
      float h = max(dot(n, H), 0.0);
      col += uLampC[i] * (pow(h, 2200.0) * 1.2 + pow(h, 110.0) * 0.05);
    }
    // Light gathered by the ripples onto the tiles under them
    float bend = dot(s, s);
    col += vec3(0.55, 0.7, 0.74) * smoothstep(0.02, 0.35, bend) * 0.045 * deep;

    // Froth where the jet goes in
    float l = length(p - uJet);
    vec2 way = (p - uJet) / (l + 1e-4);
    float froth = vnoise(way * 3.2 + vec2(l * 17.0 - uT * 4.2, 3.0)) * 0.5 + vnoise(p * 44.0 + uT * vec2(1.7, -1.3)) * 0.3 + vnoise(p * 95.0 - uT * vec2(2.2, 1.1)) * 0.2;
    froth = smoothstep(0.42, 1.12, froth + exp(-l * 6.5) * 0.85 - l * 0.62);

    col = mix(col, vec3(0.44, 0.51, 0.54), froth * 0.7);
    float dark = mix(damp, mix(0.34, 0.6, deep), cover);
    float alpha = max(mix(dark, 1.0, fres * cover * 0.8), froth * 0.7);
    gl_FragColor = vec4(col * cover, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Water falling free: a rope of it, breaking up the further it goes. */
const ROPE_VERT = /* glsl */ `
  attribute vec3 aO;
  attribute vec3 aV;
  attribute vec4 aP; // how long it falls, how thick, how ragged, seed
  uniform float uT;
  varying vec3 vN;
  varying vec3 vE;
  varying float vS;
  varying float vPar;
  void main() {
    float s = uv.y;
    float t = s * aP.x;
    float par = uT - t;
    // (it comes in surges)
    vec3 v0 = aV * (1.0 + 0.05 * sin(par * 5.3 + aP.w) + 0.03 * sin(par * 11.0));
    vec3 vel = v0 + vec3(0.0, -${G.toFixed(1)} * t, 0.0);
    vec3 c = aO + v0 * t + vec3(0.0, -${(G / 2).toFixed(1)} * t * t, 0.0);
    vec3 tan1 = normalize(vel);
    vec3 side = normalize(cross(tan1, vec3(0.31, 0.2, 0.93)));
    vec3 nor = cross(side, tan1);
    float loose = smoothstep(0.1, 1.0, s) * aP.z;
    c += (side * sin(par * 17.0 + aP.w) + nor * sin(par * 23.0 + aP.w * 2.0)) * 0.018 * loose;
    float bead = sin(par * 74.0 + aP.w) * 0.5 + sin(par * 118.0 + aP.w * 3.0) * 0.5;
    float r = aP.y * (1.0 + 0.9 * loose) * (1.0 + bead * (0.08 + 0.5 * loose));
    vec2 d = normalize(position.xz);
    vec3 n = side * d.x + nor * d.y;
    vec4 mv = viewMatrix * vec4(c + n * r, 1.0);
    vN = (viewMatrix * vec4(n, 0.0)).xyz;
    vE = -mv.xyz;
    vS = s;
    vPar = par;
    gl_Position = projectionMatrix * mv;
  }
`;

const ROPE_FRAG = /* glsl */ `
  varying vec3 vN;
  varying vec3 vE;
  varying float vS;
  varying float vPar;
  void main() {
    vec3 e = normalize(vE);
    vec3 n = normalize(vN);
    if (dot(n, e) < 0.0) n = -n;
    float f = pow(1.0 - clamp(dot(n, e), 0.0, 1.0), 2.0);
    vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
    float s = pow(clamp(dot(reflect(-e, n), up), 0.0, 1.0), 9.0);
    float streak = 0.7 + 0.3 * sin(vPar * 150.0 + vN.x * 6.0) * sin(vPar * 61.0);
    vec3 col = vec3(0.34, 0.42, 0.45) * (0.35 + 0.65 * f) * streak + vec3(0.9, 0.97, 1.0) * s * 0.6;
    gl_FragColor = vec4(col, mix(0.28, 0.8, f) + s * 0.3 - 0.12 * vS);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** A thin sheet of it over an edge: whole at the top, gone to strings by the floor. */
const CURTAIN_FRAG = /* glsl */ `
  uniform float uT;
  varying vec2 vU;
  float hash(float n) { return fract(sin(n * 91.7) * 43758.5453); }
  float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(hash(i), hash(i + 1.0), f); }
  void main() {
    float fall = 1.0 - vU.y;
    // (it speeds up as it drops, so what's in it stretches)
    float run = sqrt(fall + 0.02) * 5.0 - uT * 4.4;
    float x = vU.x * 12.0 + sin(uT * 1.3 + fall * 5.0) * 0.18 * fall;
    float strand = n1(x * 1.7 + 3.0) * 0.6 + n1(x * 4.3 + run * 0.35) * 0.4;
    float body = mix(0.85, smoothstep(0.42, 0.62, strand), smoothstep(0.05, 0.75, fall));
    float glint = smoothstep(0.38, 0.95, n1(x * 2.3 + 7.0) * 0.62 + n1(run * 2.6 + x * 0.9) * 0.45);
    float ends = smoothstep(0.0, 0.09, vU.x) * smoothstep(1.0, 0.91, vU.x);
    vec3 col = vec3(0.20, 0.25, 0.27) + vec3(0.42, 0.49, 0.52) * glint;
    gl_FragColor = vec4(col, body * ends * (0.26 + 0.42 * glint));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const UV_VERT = /* glsl */ `
  varying vec2 vU;
  void main() {
    vU = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/** Brown rings where it has soaked into the ceiling. */
function stainTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const img = g.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const u = (x - 128) / 128;
      const v = (y - 128) / 128;
      const r = Math.hypot(u, v) + (noise(x / 26, y / 26) - 0.5) * 0.42 + (noise(x / 9, y / 9) - 0.5) * 0.1;
      const ring = Math.exp(-Math.pow((r - 0.62) * 17, 2)) * 0.8 + Math.exp(-Math.pow((r - 0.4) * 21, 2)) * 0.45;
      const wash = r < 0.62 ? 0.3 + 0.2 * (0.62 - r) : 0;
      const i = (y * 256 + x) * 4;
      img.data[i] = 92;
      img.data[i + 1] = 68;
      img.data[i + 2] = 36;
      img.data[i + 3] = Math.min(255, (ring + wash) * 200);
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Wet run down a wall: darkest where it starts, in trails by the skirting. */
function wallRunTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d')!;
  for (let x = 0; x < 128; x++) {
    const u = (x - 64) / 64;
    const k = Math.exp(-u * u * 3.2) * (0.45 + 0.75 * noise(x / 7, 3));
    const len = 128 * Math.min(1, 0.35 + k);
    const gr = g.createLinearGradient(0, 0, 0, len);
    gr.addColorStop(0, `rgba(18,26,30,${0.62 * k})`);
    gr.addColorStop(0.8, `rgba(18,26,30,${0.4 * k})`);
    gr.addColorStop(1, 'rgba(18,26,30,0)');
    g.fillStyle = gr;
    g.fillRect(x, 0, 1, len);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round puff, for the spray hanging over where it lands. */
function puffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  gr.addColorStop(0, 'rgba(255,255,255,0.8)');
  gr.addColorStop(0.5, 'rgba(255,255,255,0.28)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class FloodWater {
  readonly group = new THREE.Group();
  private sheet: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private rope: THREE.ShaderMaterial;
  private curtain: THREE.ShaderMaterial;
  private mist: THREE.Sprite[] = [];
  private drops: THREE.InstancedMesh;
  private drop: { p: THREE.Vector3; v: THREE.Vector3; r: number; live: boolean }[] = [];
  private nextDrop = 0;
  private rings: THREE.Vector4[] = [];
  private nextRing = 0;
  private depth: Float32Array;
  private nx: number;
  private nz: number;
  /** Where the jet lands, and how long it takes to get there. */
  private readonly lands = new THREE.Vector3();
  private readonly flight: number;
  /** The beads on the ceiling: how long till each lets go, and its fall once it has. */
  private beads: { m: THREE.Mesh; at: THREE.Vector3; wait: number; every: number; v: number }[] = [];
  private t = 0;
  private ringT = 0;
  private crownT = 0;
  private edgeT = 0;
  private stepT = 0;
  private photographed = false;

  private static m = new THREE.Matrix4();
  private static q = new THREE.Quaternion();
  private static s = new THREE.Vector3();
  private static d = new THREE.Vector3();
  private static UP = new THREE.Vector3(0, 1, 0);

  constructor(
    parent: THREE.Object3D,
    private spec: FloodSpec
  ) {
    const S = spec;
    parent.add(this.group);
    const w = S.x1 - S.x0;
    const d = S.z1 - S.z0;
    this.nx = Math.round(w * RES);
    this.nz = Math.round(d * RES);
    this.depth = this.fill();

    // Where the pipe's water comes down: y0 + vy t - g t²/2 = 0
    const vy = S.jet.v.y;
    this.flight = (vy + Math.sqrt(vy * vy + 2 * G * S.jet.at.y)) / G;
    this.lands.set(S.jet.at.x + S.jet.v.x * this.flight, 0, S.jet.at.z + S.jet.v.z * this.flight);

    // ---- The sheet
    const half = new Uint16Array(this.depth.length);
    for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(this.depth[i]);
    const map = new THREE.DataTexture(half, this.nx, this.nz, THREE.RedFormat, THREE.HalfFloatType);
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    for (let i = 0; i < RINGS; i++) this.rings.push(new THREE.Vector4());
    const lamp = (i: number): { at: THREE.Vector3; color: number } => S.lamps[Math.min(i, S.lamps.length - 1)];
    const blank = new THREE.CubeTexture();
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      uniforms: {
        uDepth: { value: map },
        uRoom: { value: blank },
        uArea: { value: new THREE.Vector4(S.x0, S.z0, 1 / w, 1 / d) },
        uTexel: { value: new THREE.Vector4(1 / this.nx, 1 / this.nz, w / this.nx, d / this.nz) },
        uBoxA: { value: S.room.min },
        uBoxB: { value: S.room.max },
        uEye: { value: S.eye },
        uGrout: { value: new THREE.Vector4(S.grout.x, S.grout.z, S.grout.w, S.grout.d) },
        uLampP: { value: [lamp(0).at, lamp(1).at] },
        uLampC: { value: [new THREE.Color(lamp(0).color), new THREE.Color(lamp(1).color)] },
        uRing: { value: this.rings },
        uJet: { value: new THREE.Vector2(this.lands.x, this.lands.z) },
        uT: { value: 0 }
      },
      vertexShader: SHEET_VERT,
      fragmentShader: SHEET_FRAG
    });
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    this.sheet = new THREE.Mesh(geo, mat);
    this.sheet.position.set((S.x0 + S.x1) / 2, 0.006, (S.z0 + S.z1) / 2);
    this.sheet.renderOrder = 1;
    this.group.add(this.sheet);

    // ---- The jet: the main of it, a thinner one split off by the torn lip, a dribble under, and the tap left on
    const tube = new THREE.CylinderGeometry(1, 1, 1, 9, 34, true);
    const ig = new THREE.InstancedBufferGeometry();
    ig.index = tube.index;
    ig.setAttribute('position', tube.attributes.position);
    ig.setAttribute('uv', tube.attributes.uv);
    const ropes: [o: THREE.Vector3, v: THREE.Vector3, r: number, loose: number][] = [
      [S.jet.at, S.jet.v, 0.017, 1],
      [S.jet.at, S.jet.v.clone().multiply(new THREE.Vector3(0.84, 1.5, 0.45)), 0.0065, 1.5],
      [S.jet.at.clone().add(new THREE.Vector3(0, -0.015, 0)), new THREE.Vector3(S.jet.v.x * 0.11, 0, S.jet.v.z * 0.1), 0.007, 0.5]
    ];
    const n = ropes.length + 1;
    const at = (k: number): Float32Array => new Float32Array(n * k);
    const [aO, aV, aP] = [at(3), at(3), at(4)];
    ropes.forEach(([o, v, r, loose], i) => {
      aO.set([o.x, o.y, o.z], i * 3);
      aV.set([v.x, v.y, v.z], i * 3);
      aP.set([(v.y + Math.sqrt(v.y * v.y + 2 * G * o.y)) / G, r, loose, i * 2.7], i * 4);
    });
    // (pushed out of the tap a little: water with no way on it has no way to face)
    const T = S.basin.tap;
    const push = 0.35;
    aO.set([T.x, T.y, T.z], (n - 1) * 3);
    aV.set([0, -push, 0], (n - 1) * 3);
    aP.set([(Math.sqrt(push * push + 2 * G * (T.y - S.basin.bowl.y)) - push) / G, 0.0065, 0.25, 9], (n - 1) * 4);
    ig.setAttribute('aO', new THREE.InstancedBufferAttribute(aO, 3));
    ig.setAttribute('aV', new THREE.InstancedBufferAttribute(aV, 3));
    ig.setAttribute('aP', new THREE.InstancedBufferAttribute(aP, 4));
    ig.instanceCount = n;
    this.rope = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 } },
      vertexShader: ROPE_VERT,
      fragmentShader: ROPE_FRAG
    });
    const jets = new THREE.Mesh(ig, this.rope);
    jets.frustumCulled = false;
    jets.renderOrder = 4;
    this.group.add(jets);

    // ---- The basin: brim full, and over the front of the counter
    const B = S.basin;
    const brim = new THREE.Mesh(
      new THREE.CircleGeometry(B.r, 28),
      new THREE.MeshStandardMaterial({ color: 0x8fa6ac, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false })
    );
    brim.rotation.x = -Math.PI / 2;
    brim.position.copy(B.bowl);
    brim.renderOrder = 2;
    this.group.add(brim);
    // (a film of it across the counter, from the bowl to the edge)
    const reach = B.bowl.x - B.edge.x;
    const film = new THREE.Mesh(
      new THREE.PlaneGeometry(reach, B.w),
      new THREE.MeshStandardMaterial({ color: 0x20282c, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.55, depthWrite: false })
    );
    film.rotation.x = -Math.PI / 2;
    film.position.set(B.edge.x + reach / 2, B.edge.y + 0.002, B.edge.z);
    film.renderOrder = 1;
    this.group.add(film);
    this.curtain = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 } },
      vertexShader: UV_VERT,
      fragmentShader: CURTAIN_FRAG
    });
    // Curling out over the edge and then straight down
    const fall = new THREE.PlaneGeometry(B.w, B.edge.y, 10, 14);
    const pos = fall.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) + B.edge.y / 2;
      const k = 1 - y / B.edge.y;
      pos.setY(i, y);
      pos.setZ(i, 0.012 + 0.05 * Math.sqrt(k) + 0.006 * Math.sin(pos.getX(i) * 40 + k * 3));
      pos.setX(i, pos.getX(i) * (1 - 0.18 * k));
    }
    const sheetFall = new THREE.Mesh(fall, this.curtain);
    sheetFall.position.set(B.edge.x, 0, B.edge.z);
    sheetFall.rotation.y = -Math.PI / 2;
    sheetFall.renderOrder = 3;
    this.group.add(sheetFall);

    // ---- Down the wall under the pipe, and through the ceiling
    const run = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, S.jet.at.y),
      new THREE.MeshStandardMaterial({ map: wallRunTexture(), roughness: 0.12, metalness: 0.1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    );
    run.position.set(S.room.max.x - 0.004, S.jet.at.y / 2, S.jet.at.z);
    run.rotation.y = -Math.PI / 2;
    run.renderOrder = 1;
    this.group.add(run);
    const stain = new THREE.MeshLambertMaterial({ map: stainTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const wet = new THREE.MeshStandardMaterial({ color: 0xc4dae4, roughness: 0.08, transparent: true, opacity: 0.8 });
    S.drips.forEach((p, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1.3 - i * 0.25, 1.1 - i * 0.2), stain);
      m.rotation.x = Math.PI / 2;
      m.rotation.z = i * 1.9;
      m.position.set(p.x, p.y - 0.004, p.z);
      m.renderOrder = 1;
      this.group.add(m);
      const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0105, 8, 6), wet);
      bead.position.copy(p);
      this.group.add(bead);
      const every = 0.75 + i * 0.4;
      this.beads.push({ m: bead, at: p, wait: every * (0.3 + i * 0.3), every, v: 0 });
    });

    // ---- What it throws up, and the wet hanging in the air over it
    this.drops = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xb9cdd6, transparent: true, opacity: 0.62, depthWrite: false }),
      DROPS
    );
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 4;
    for (let i = 0; i < DROPS; i++) {
      this.drop.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: 0.004, live: false });
      this.drops.setMatrixAt(i, FloodWater.m.makeScale(0, 0, 0));
    }
    this.group.add(this.drops);
    const puff = puffTexture();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xaebfc6, transparent: true, opacity: 0.07, depthWrite: false }));
      m.position.set(this.lands.x + (i - 1) * 0.17, 0.12 + i * 0.05, this.lands.z + (i % 2) * 0.14);
      m.scale.setScalar(0.5 + i * 0.16);
      m.renderOrder = 5;
      this.group.add(m);
      this.mist.push(m);
    }
  }

  /** How deep it is all over: the pools run together, ragged with noise. Nought is the water's edge. */
  private fill(): Float32Array {
    const S = this.spec;
    const out = new Float32Array(this.nx * this.nz);
    for (let j = 0; j < this.nz; j++) {
      const z = S.z0 + ((j + 0.5) / this.nz) * (S.z1 - S.z0);
      for (let i = 0; i < this.nx; i++) {
        const x = S.x0 + ((i + 0.5) / this.nx) * (S.x1 - S.x0);
        // (its outline pushed about, so no pool is a circle)
        const wx = x + (noise(x * 1.9 + 4, z * 1.9) - 0.5) * 0.62 + (noise(x * 5.3, z * 5.3 + 9) - 0.5) * 0.16;
        const wz = z + (noise(x * 1.9, z * 1.9 + 17) - 0.5) * 0.62 + (noise(x * 5.3 + 31, z * 5.3) - 0.5) * 0.16;
        let f = 0;
        for (const [px, pz, r] of S.pools) {
          const k = 1 - ((wx - px) * (wx - px) + (wz - pz) * (wz - pz)) / (r * r);
          if (k > 0) f += k * k;
        }
        out[j * this.nx + i] = Math.min(1.4, f) - 0.17;
      }
    }
    return out;
  }

  /** How deep it is at a point on the floor: over nought, he's stood in it. */
  at(x: number, z: number): number {
    const S = this.spec;
    const i = Math.floor(((x - S.x0) / (S.x1 - S.x0)) * this.nx);
    const j = Math.floor(((z - S.z0) / (S.z1 - S.z0)) * this.nz);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return -1;
    return this.depth[j * this.nx + i];
  }

  /**
   * The room, photographed for the water to show upside down: once, before
   * anything is on screen. `leave`: what won't be there later (people).
   */
  photograph(renderer: THREE.WebGLRenderer, scene: THREE.Scene, leave: THREE.Object3D[]): void {
    if (this.photographed) return;
    this.photographed = true;
    const target = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const cam = new THREE.CubeCamera(0.05, 40, target);
    cam.position.copy(this.spec.eye);
    scene.add(cam);
    const were = leave.map((o) => o.visible);
    for (const o of leave) o.visible = false;
    this.group.visible = false;
    cam.update(renderer, scene);
    this.group.visible = true;
    leave.forEach((o, i) => (o.visible = were[i]));
    scene.remove(cam);
    this.sheet.material.uniforms.uRoom.value = target.texture;
  }

  /** Something has gone in at a point: a ring out from it. */
  ring(x: number, z: number, hard: number): void {
    this.rings[this.nextRing++ % RINGS].set(x, z, 0, hard);
  }

  private throwUp(x: number, z: number, n: number, up: number, out: number, y = 0.02): void {
    for (let i = 0; i < n; i++) {
      const d = this.drop[this.nextDrop++ % DROPS];
      const a = Math.random() * Math.PI * 2;
      const s = out * (0.25 + Math.random() * 0.75);
      d.p.set(x, y, z);
      d.v.set(Math.cos(a) * s, up * (0.35 + Math.random() * 0.65), Math.sin(a) * s);
      d.r = 0.0025 + Math.random() * 0.0035;
      d.live = true;
    }
  }

  /** Somebody walking about in it: `speed` over the ground. Rings off his feet, and a splash if he's running. */
  wade(at: THREE.Vector3, speed: number, dt: number): void {
    if (speed < 0.4 || at.y > 0.3) return;
    this.stepT -= dt * (0.6 + speed * 0.35);
    if (this.stepT > 0) return;
    this.stepT = 0.42;
    if (this.at(at.x, at.z) < 0.02 || at.z > this.spec.room.max.z) return;
    const a = Math.random() * Math.PI * 2;
    const x = at.x + Math.cos(a) * 0.12;
    const z = at.z + Math.sin(a) * 0.12;
    this.ring(x, z, Math.min(1.1, 0.45 + speed * 0.12));
    this.throwUp(x, z, 3 + Math.round(speed), 0.7 + speed * 0.16, 0.5 + speed * 0.12);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.t += dt;
    const S = this.spec;
    this.sheet.material.uniforms.uT.value = this.t;
    this.rope.uniforms.uT.value = this.t;
    this.curtain.uniforms.uT.value = this.t;
    for (const r of this.rings) {
      if (r.w <= 0) continue;
      r.z += dt;
      if (r.z > 1.9) r.w = 0;
    }

    // The jet going in: spray up off it, and rings where the spray lands
    this.crownT -= dt;
    if (this.crownT <= 0) {
      this.crownT = 0.045;
      const j = (): number => (Math.random() - 0.5) * 0.09;
      this.throwUp(this.lands.x + j(), this.lands.z + j(), 2, 1.9, 1.15);
      // And off the rope itself, on its way down
      if (Math.random() < 0.5) {
        const u = 0.25 + Math.random() * 0.6;
        const t = this.flight * u;
        const d = this.drop[this.nextDrop++ % DROPS];
        d.p.copy(S.jet.at).addScaledVector(S.jet.v, t);
        d.p.y -= (G / 2) * t * t;
        d.v.copy(S.jet.v);
        d.v.y -= G * t;
        d.v.x += (Math.random() - 0.5) * 0.7;
        d.v.y += Math.random() * 0.6;
        d.v.z += (Math.random() - 0.5) * 0.7;
        d.r = 0.002 + Math.random() * 0.003;
        d.live = true;
      }
    }
    this.ringT -= dt;
    if (this.ringT <= 0) {
      this.ringT = 0.2 + Math.random() * 0.14;
      const a = Math.random() * Math.PI * 2;
      const r = 0.25 + Math.random() * 0.55;
      this.ring(this.lands.x + Math.cos(a) * r, this.lands.z + Math.sin(a) * r, 0.55);
    }
    // The basin's, along the foot of the counter
    this.edgeT -= dt;
    if (this.edgeT <= 0) {
      this.edgeT = 0.24;
      const z = S.basin.edge.z + (Math.random() - 0.5) * S.basin.w * 0.8;
      const x = S.basin.edge.x - 0.07;
      this.ring(x, z, 0.5);
      this.throwUp(x, z, 2, 1.0, 0.5);
    }

    // The ceiling: a bead swelling till it's heavy enough to go
    for (const b of this.beads) {
      if (b.wait > 0) {
        b.wait -= dt;
        const k = 1 - Math.max(0, b.wait) / b.every;
        const s = 0.35 + k * 0.65;
        b.m.scale.set(s, s * (1 + k * 0.9), s);
        b.m.position.y = b.at.y - 0.013 * k;
        b.v = 0;
        continue;
      }
      b.v += G * dt;
      b.m.position.y -= b.v * dt;
      if (b.m.position.y < 0.012) {
        b.wait = b.every * (0.75 + Math.random() * 0.5);
        b.m.position.y = b.at.y;
        this.ring(b.at.x, b.at.z, 1);
        this.throwUp(b.at.x, b.at.z, 5, 1.4, 0.55);
      }
    }

    for (let i = 0; i < this.mist.length; i++) {
      const m = this.mist[i];
      (m.material as THREE.SpriteMaterial).opacity = 0.055 + 0.03 * Math.sin(this.t * (2.1 + i * 0.7) + i * 2);
      m.scale.setScalar(0.5 + i * 0.16 + 0.05 * Math.sin(this.t * 1.7 + i));
    }

    for (let i = 0; i < DROPS; i++) {
      const d = this.drop[i];
      if (!d.live) continue;
      d.v.y -= G * dt;
      d.p.addScaledVector(d.v, dt);
      if (d.p.y <= 0.006) {
        d.live = false;
        this.drops.setMatrixAt(i, FloodWater.m.makeScale(0, 0, 0));
        continue;
      }
      // Drawn out along the way it's going
      const speed = d.v.length();
      FloodWater.q.setFromUnitVectors(FloodWater.UP, FloodWater.d.copy(d.v).divideScalar(Math.max(1e-4, speed)));
      FloodWater.s.set(d.r, d.r * (1.2 + Math.min(4, speed * 1.3)), d.r);
      this.drops.setMatrixAt(i, FloodWater.m.compose(d.p, FloodWater.q, FloodWater.s));
    }
    this.drops.instanceMatrix.needsUpdate = true;
  }
}
