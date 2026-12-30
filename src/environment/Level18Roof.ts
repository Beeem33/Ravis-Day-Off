import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './OfficeLevelBuilder';
import type { BreakableGlass } from './BreakableGlass';
import { bossWidebody, airliner, exhaustTrail, type Aircraft } from './Level19Sky';
import { Bake, apronPiece, bakeInto, baggageTug, baggageCart, fuelBowser, followMeSuv, airstairTruck, COL, rod } from './AirsideProps';
import { box } from './VehicleProps';

/**
 * Level 18 part 2 — the roof of Calamity Company's tower at sunrise: its own
 * runway along the top of it, the boss's widebody (the same jet as Level 19)
 * waiting on it, nose west into the sun. The city a few hundred metres below
 * in the dawn haze, cloud scattered under the roof and a broken deck high
 * above, and the morning's traffic in the sky round it.
 *
 * World: x east, z south, y up; the roof's deck at y 0. The runway runs along
 * x down the middle of the roof (z 0); the jet takes off towards −x.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The roof's deck. */
export const ROOF = { x0: -330, x1: 110, z0: -52, z1: 52 };
/** The low sun, just up over the horizon, ahead of the runway. */
export const SUN = V(-0.9, 0.085, 0.37).normalize();
/** The dawn haze the city goes into. */
export const DAWN_HAZE = new THREE.Color(0xc98a6c);
export const DAWN_DENSITY = 0.00055;
/** Where the city's streets are, far below. */
export const GROUND_Y = -390;
/** The high cloud deck the jet climbs through. */
export const HIGH_CLOUD = { y: 250, thick: 80 };
/** Where the jet stands, and how high its body rides on its gear. */
export const JET_AT = V(40, 0, 0);
export const JET_RIDE = 5.15;

// =============================================================== the sky

export const SKY_GLSL = /* glsl */ `
  uniform vec3 uSun;
  varying vec3 vDir;
  vec3 dawn(vec3 d) {
    float h = d.y;
    float sd = max(dot(d, uSun), 0.0);
    // Round the horizon: the low sun's side warm, round to cool rose and lilac away from it
    // (clamped: straight away from the sun it rounds a hair below zero, and pow() of that is NaN — a line of black specks)
    float toward = clamp(dot(normalize(vec3(d.x, 0.0, d.z) + vec3(1e-6, 0.0, 0.0)), normalize(vec3(uSun.x, 0.0, uSun.z))) * 0.5 + 0.5, 0.0, 1.0);
    vec3 horWarm = vec3(1.0, 0.52, 0.24);
    vec3 horCool = vec3(0.62, 0.46, 0.56);
    vec3 hor = mix(horCool, horWarm, pow(toward, 1.6));
    vec3 mid = mix(vec3(0.36, 0.42, 0.62), vec3(0.78, 0.55, 0.48), pow(toward, 3.0) * 0.6);
    vec3 zen = vec3(0.07, 0.13, 0.31);
    vec3 col = mix(hor, mid, smoothstep(0.0, 0.16, h));
    col = mix(col, zen, smoothstep(0.12, 0.75, h));
    // The glow round the sun, and a thin bright band right along the horizon under it
    col += vec3(1.0, 0.55, 0.22) * pow(sd, 7.0) * 0.75 * (1.0 - smoothstep(0.0, 0.45, h));
    col += vec3(1.0, 0.75, 0.45) * pow(sd, 40.0) * 0.9;
    col += vec3(1.0, 0.62, 0.3) * exp(-abs(h) * 38.0) * pow(toward, 2.0) * 0.35;
    // Below the horizon, the haze over the far city
    col = mix(col, vec3(0.62, 0.42, 0.36), 1.0 - smoothstep(-0.08, 0.0, h));
    // The disc itself
    col += vec3(1.0, 0.86, 0.62) * smoothstep(0.9993, 0.99975, sd) * 14.0;
    return col;
  }
`;

export function skyDome(): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { uSun: { value: SUN.clone() } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }
    `,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      void main() {
        gl_FragColor = vec4(dawn(normalize(vDir)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), m);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  mesh.name = 'sky';
  return mesh;
}

/** A soft round glow (sun flare, lamp halo) for sprites and points. */
export function glowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, 'rgba(255,255,255,0.65)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.15)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

// =============================================================== the city

/**
 * Towers lit by a low sun: the faces turned to it warm and bright, the rest
 * blue in shadow, windows still lit here and there from the night; into the
 * dawn haze with distance. Instanced: one draw for the lot.
 */
function cityMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: false,
    uniforms: {
      uSun: { value: SUN.clone() },
      uHaze: { value: DAWN_HAZE.clone() },
      uDensity: { value: DAWN_DENSITY }
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vLocal;
      varying float vSeed;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
          vSeed = fract(sin(dot(vec2(instanceMatrix[3].x, instanceMatrix[3].z), vec2(12.9898, 78.233))) * 43758.5453);
        #else
          vSeed = 0.37;
        #endif
        vec4 w = m * vec4(position, 1.0);
        vW = w.xyz;
        vN = normalize(mat3(m) * normal);
        vLocal = position;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun, uHaze;
      uniform float uDensity;
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vLocal;
      varying float vSeed;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main() {
        vec3 n = normalize(vN);
        float lit = max(dot(n, uSun), 0.0);
        vec3 base = mix(vec3(0.16, 0.18, 0.24), vec3(0.3, 0.27, 0.26), vSeed);
        vec3 col = base * (0.35 + 0.25 * max(n.y, 0.0));
        col += vec3(1.0, 0.62, 0.36) * lit * 0.9 * (0.6 + 0.4 * vSeed);
        // Windows on the walls: a grid of panes, every floor; a few still lit
        if (abs(n.y) < 0.5) {
          vec2 f = vec2(abs(n.x) > 0.5 ? vW.z : vW.x, vW.y);
          vec2 cell = floor(f / vec2(2.2, 3.6));
          vec2 inC = fract(f / vec2(2.2, 3.6));
          float pane = step(0.14, inC.x) * step(inC.x, 0.86) * step(0.22, inC.y) * step(inC.y, 0.8);
          float on = step(0.86, hash(cell + vSeed * 31.0));
          vec3 glass = mix(vec3(0.06, 0.08, 0.12), vec3(1.0, 0.7, 0.42) * 0.55, lit * 0.8);
          col = mix(col, glass, pane * 0.8);
          col += vec3(1.0, 0.78, 0.45) * pane * on * 0.9;
        }
        float d = length(vW - cameraPosition);
        float k = 1.0 - exp(-pow(d * uDensity, 1.35));
        col = mix(col, uHaze, clamp(k, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
}

export function city(): { group: THREE.Group; aviation: THREE.InstancedMesh } {
  const group = new THREE.Group();
  group.name = 'city';
  const mat = cityMaterial();
  let s = 41;
  const rnd = (): number => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  const N = 620;
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const towers = new THREE.InstancedMesh(box, mat, N);
  const m = new THREE.Matrix4();
  const tops: THREE.Vector3[] = [];
  let i = 0;
  while (i < N) {
    const a = rnd() * Math.PI * 2;
    const r = 260 + Math.pow(rnd(), 0.8) * 3600;
    const x = Math.cos(a) * r - 110;
    const z = Math.sin(a) * r;
    // (none standing in the tower's own footprint)
    if (x > ROOF.x0 - 60 && x < ROOF.x1 + 60 && Math.abs(z) < 120) continue;
    const near = r < 900 ? 1 : 0.65;
    let h = (40 + Math.pow(rnd(), 2.4) * 330) * near;
    // (west of the roof, where she goes, the plain ones stay down under the cloud: the glass towers there are the skyline's)
    if (x < ROOF.x0 - 40 && x > -3400 && Math.abs(z) < 900) h = Math.min(h, 235);
    const w = 24 + rnd() * 42;
    const d = 24 + rnd() * 42;
    m.compose(V(x, GROUND_Y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.floor(rnd() * 4) * 0.05), V(w, h, d));
    towers.setMatrixAt(i, m);
    if (h > 170) tops.push(V(x, GROUND_Y + h + 1.5, z));
    i++;
  }
  towers.frustumCulled = false;
  group.add(towers);
  // The streets: a dark, hazy floor under it all, a grid of orange lamps still on along them
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(16000, 16000), mat.clone());
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = GROUND_Y;
  group.add(ground);
  const lampPos: number[] = [];
  for (let k = 0; k < 2600; k++) {
    const along = (rnd() - 0.5) * 7000;
    const across = Math.round((rnd() - 0.5) * 60) * 110;
    const flip = rnd() < 0.5;
    const x = (flip ? along : across) - 110;
    const z = flip ? across : along;
    if (x > ROOF.x0 - 40 && x < ROOF.x1 + 40 && Math.abs(z) < 90) continue;
    lampPos.push(x, GROUND_Y + 2, z);
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute(lampPos, 3));
  const lamps = new THREE.Points(lg, new THREE.PointsMaterial({ color: 0xffa860, size: 5, sizeAttenuation: true, map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, opacity: 0.55 }));
  lamps.frustumCulled = false;
  group.add(lamps);
  // Red aviation lights on the tall ones, blinking together (the scene pulses their material)
  const avGeo = new THREE.SphereGeometry(1.1, 8, 6);
  const avMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, fog: false });
  const aviation = new THREE.InstancedMesh(avGeo, avMat, Math.max(1, tops.length));
  tops.forEach((p, j) => {
    m.makeTranslation(p.x, p.y, p.z);
    aviation.setMatrixAt(j, m);
  });
  aviation.frustumCulled = false;
  group.add(aviation);
  return { group, aviation };
}

// =============================================================== cloud

function puffTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S * 2;
  const g = cv.getContext('2d')!;
  let seed = 11;
  const rnd = (): number => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  // Value noise, for the billowed edges
  const P = new Float32Array(64 * 64);
  for (let i = 0; i < P.length; i++) P[i] = rnd();
  const at = (x: number, y: number): number => P[(x & 63) + (y & 63) * 64];
  const vn = (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * ux;
    const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * ux;
    return a + (b - a) * uy;
  };
  const fbm = (x: number, y: number): number => {
    let s = 0;
    let a = 0.5;
    for (let o = 0; o < 5; o++) {
      s += a * vn(x, y);
      x = x * 2.03 + 17.1;
      y = y * 2.03 + 3.7;
      a *= 0.5;
    }
    return s;
  };
  const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
  const img = g.createImageData(S * 2, S * 2);
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * S;
    const oy = Math.floor(v / 2) * S;
    // A heap of rounded bulges on a flattish base, the biggest in the middle, a couple more piled on top
    const base = S * 0.66;
    const lobes: { x: number; y: number; r: number }[] = [];
    const n = 6 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n - 0.5;
      const r = S * (0.1 + 0.08 * rnd()) * (1 - Math.abs(t) * 0.8);
      lobes.push({ x: S / 2 + t * S * 0.5 + (rnd() - 0.5) * S * 0.05, y: base - r * 0.6 - rnd() * S * 0.04, r });
    }
    for (let k = 0; k < 2 + Math.floor(rnd() * 2); k++) {
      const r = S * (0.11 + 0.06 * rnd());
      lobes.push({ x: S / 2 + (rnd() - 0.5) * S * 0.28, y: base - S * 0.14 - rnd() * S * 0.08, r });
    }
    for (let py = 0; py < S; py++) {
      for (let px = 0; px < S; px++) {
        let d = 0;
        for (const l of lobes) d = Math.max(d, 1 - Math.hypot(px - l.x, py - l.y) / l.r);
        // (the base flat, softly)
        d *= clamp01((base + S * 0.05 - py) / (S * 0.09));
        const nz = fbm(px / 20 + v * 9.3, py / 20 + v * 4.1);
        d += (nz - 0.5) * 0.6;
        // (nothing near the tile's edge)
        const ex = Math.min(px, S - 1 - px, py, S - 1 - py);
        const a = clamp01((d - 0.04) / 0.34) * clamp01(ex / 10);
        // The light on it: the tops bright, the base in its own shade, thin edges lit through
        const up = clamp01((base - py) / (S * 0.42));
        const L = clamp01(0.22 + 0.55 * up + (1 - clamp01(d / 0.45)) * 0.32 + (nz - 0.5) * 0.35);
        const o = ((oy + py) * S * 2 + ox + px) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = Math.round(L * 255);
        img.data[o + 3] = Math.round(a * 0.85 * 255);
      }
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/**
 * Cloud at dawn: big soft billboards, one draw, lit from underneath and the
 * sun's side in rose and gold, the shaded side lilac-grey; into the haze with
 * distance; fading out as the lens comes into one, so flying through a deck
 * is a white-out that comes and goes.
 */
export class DawnClouds {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  /** `spots`: where its clumps go (x, z, how far round), in place of scattered round the roof. */
  constructor(y: number, thick: number, count: number, spread: number, seed: number, hole: { x: number; z: number; r: number } | null, size = 1, spots?: [number, number, number][]) {
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    const off = new Float32Array(count * 3);
    const info = new Float32Array(count * 3);
    let s = seed * 9301 + 49297;
    const rnd = (): number => {
      s = (s * 9301 + 49297) % 233280;
      return s / 233280;
    };
    const nc = spots ? spots.length : Math.max(6, Math.floor(count / 14));
    const centres: [number, number, number][] = spots ? spots.map((p) => [p[0], p[1], p[2]]) : [];
    for (let i = 0; !spots && i < nc; i++) {
      let x = 0;
      let z = 0;
      let tries = 0;
      do {
        const r = spread * Math.pow(rnd(), 1.4);
        const a = rnd() * Math.PI * 2;
        x = Math.cos(a) * r - 110;
        z = Math.sin(a) * r;
        tries++;
      } while (hole && Math.hypot(x - hole.x, z - hole.z) < hole.r && tries < 20);
      centres.push([x, z, (90 + rnd() * 260) * size]);
    }
    for (let i = 0; i < count; i++) {
      const c = centres[i % nc];
      const a = rnd() * Math.PI * 2;
      const r = Math.pow(rnd(), 0.6) * c[2];
      off[i * 3] = c[0] + Math.cos(a) * r;
      off[i * 3 + 1] = y + (rnd() - 0.4) * thick * (1 - (r / c[2]) * 0.6);
      off[i * 3 + 2] = c[1] + Math.sin(a) * r;
      info[i * 3] = (80 + rnd() * 170) * (0.6 + 0.6 * (1 - r / c[2])) * size;
      info[i * 3 + 1] = Math.floor(rnd() * 4);
      info[i * 3 + 2] = rnd();
    }
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(off, 3));
    g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 3));
    g.instanceCount = count;
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uMap: { value: puffTexture() },
        uSun: { value: SUN.clone() },
        uHaze: { value: DAWN_HAZE.clone() },
        uDensity: { value: DAWN_DENSITY * 0.7 },
        uBase: { value: y },
        uThick: { value: thick },
        uOpacity: { value: 1 }
      },
      vertexShader: /* glsl */ `
        attribute vec3 aOffset;
        attribute vec3 aInfo;
        uniform float uBase, uThick;
        uniform vec3 uSun;
        varying vec2 vUv;
        varying float vShade, vNear, vDist, vSunward, vUnder;
        void main() {
          vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
          float size = aInfo.x;
          vec3 wp = (modelMatrix * vec4(aOffset, 1.0)).xyz;
          vec3 ray = normalize(wp - cameraPosition);
          vec3 upPerp = vec3(0.0, 1.0, 0.0) - ray * ray.y;
          float ang = aInfo.z * 6.2832;
          vec3 own = vec3(cos(ang), 0.0, sin(ang));
          vec3 wUp = upPerp + (own - ray * dot(own, ray)) * 0.18;
          vec2 ax = (viewMatrix * vec4(wUp, 0.0)).xy;
          ax = length(ax) > 1e-5 ? normalize(ax) : vec2(0.0, 1.0);
          vec2 rx = vec2(ax.y, -ax.x);
          mv.xy += (rx * position.x + ax * position.y) * size;
          float side = length(upPerp);
          vec2 tile = vec2(mod(aInfo.y, 2.0), floor(aInfo.y / 2.0)) * 0.5;
          vUv = tile + uv * 0.5;
          vShade = clamp((aOffset.y - uBase) / uThick + 0.55, 0.0, 1.0) * 0.55 + aInfo.z * 0.2 + position.y * 0.35 * side;
          vUnder = clamp(-position.y * side + 0.5, 0.0, 1.0);
          vSunward = pow(max(dot(-ray, -uSun) * 0.5 + 0.5, 0.0), 2.0);
          float d = -mv.z;
          vDist = length(mv.xyz);
          vNear = smoothstep(size * 0.12, size * 0.7, d);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        uniform float uOpacity, uDensity;
        uniform vec3 uHaze;
        varying vec2 vUv;
        varying float vShade, vNear, vDist, vSunward, vUnder;
        void main() {
          vec4 tx = texture2D(uMap, vUv);
          float a = tx.a;
          if (a < 0.01) discard;
          vec3 lit = vec3(1.0, 0.8, 0.62);
          vec3 shade = vec3(0.52, 0.45, 0.6);
          // (its own billows lit and shaded, on top of where it sits in the deck)
          vec3 col = mix(shade, lit, clamp(vShade * 0.7 + (tx.r - 0.45) * 0.85 + 0.12, 0.0, 1.0));
          // Undersides catching the sun coming in under them: rose and gold
          col += vec3(1.0, 0.45, 0.25) * vUnder * 0.35;
          // Towards the sun, rimmed bright
          col += vec3(1.0, 0.7, 0.4) * vSunward * 0.45;
          float k = 1.0 - exp(-pow(vDist * uDensity, 1.3));
          col = mix(col, uHaze, clamp(k, 0.0, 0.85));
          gl_FragColor = vec4(col, min(1.0, a * 1.45) * vNear * uOpacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'clouds';
  }

  set opacity(k: number) {
    this.mat.uniforms.uOpacity.value = k;
  }
}

// =============================================================== air traffic

export interface Traffic {
  group: THREE.Group;
  /** The planes going about their morning, each on its own straight line. */
  planes: { craft: Aircraft; from: THREE.Vector3; dir: THREE.Vector3; speed: number; t: number; strobe: THREE.Sprite; beacon: THREE.Sprite }[];
  /** Landing lights queued on the far approach: points sliding down a line to an airport off on the horizon. */
  approach: { pts: THREE.Points; t: number };
}

function traffic(glow: THREE.Texture): Traffic {
  const group = new THREE.Group();
  group.name = 'traffic';
  const planes: Traffic['planes'] = [];
  const routes: [THREE.Vector3, THREE.Vector3, number][] = [
    [V(-2600, 820, -1800), V(1, 0.0, 0.35), 150],
    [V(2200, 1450, 900), V(-1, 0.02, -0.2), 170],
    [V(-900, 520, 2600), V(0.3, 0.04, -1), 120],
    [V(-4200, 1900, -300), V(0.2, 0, 1), 190]
  ];
  routes.forEach(([from, dir, speed], i) => {
    const craft = airliner(i);
    craft.group.scale.setScalar(1);
    dir.normalize();
    craft.group.position.copy(from);
    craft.group.lookAt(from.clone().sub(dir));
    // A contrail off the high ones
    if (from.y > 1000) {
      const trail = exhaustTrail(900, 7);
      trail.position.set(0, 0, craft.length * 0.45);
      craft.group.add(trail);
    }
    const strobe = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    strobe.scale.setScalar(60);
    strobe.position.set(craft.span / 2, 0, 0);
    const beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xff3020, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    beacon.scale.setScalar(40);
    beacon.position.set(0, craft.radius + 0.5, 0);
    craft.group.add(strobe, beacon);
    group.add(craft.group);
    planes.push({ craft, from: from.clone(), dir, speed, t: i * 11, strobe, beacon });
  });
  // The approach: a string of landing lights coming down towards an airport beyond the river
  const N = 7;
  const pos = new Float32Array(N * 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xfff2d8, size: 26, map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  pts.frustumCulled = false;
  group.add(pts);
  return { group, planes, approach: { pts, t: 0 } };
}

/** Move the morning's traffic on (`dt` world seconds). */
export function updateTraffic(T: Traffic, dt: number, time: number): void {
  for (const p of T.planes) {
    p.t += dt;
    const along = ((p.t * p.speed) % 9000) - 4500;
    p.craft.group.position.copy(p.from).addScaledVector(p.dir, along + 4500);
    const blink = (time * 1.1 + p.t * 0.01) % 1;
    p.strobe.visible = blink < 0.05 || (blink > 0.1 && blink < 0.14);
    (p.beacon.material as THREE.SpriteMaterial).opacity = Math.max(0, Math.sin(time * 6.3 + p.t)) ** 4;
  }
  // The approach line: from far out over the haze down to the airport, each light a few km behind the next
  const a = T.approach;
  a.t += dt;
  const P = a.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
  const start = V(3800, 900, -5200);
  const end = V(5200, GROUND_Y + 20, -1400);
  for (let i = 0; i < P.count; i++) {
    const k = ((a.t * 0.012 + i / P.count) % 1);
    P.setXYZ(i, start.x + (end.x - start.x) * k, start.y + (end.y - start.y) * k, start.z + (end.z - start.z) * k);
  }
  P.needsUpdate = true;
}

// =============================================================== the jet, dressed for the roof

export interface Gear {
  /** The leg, swung up into its bay as it retracts (about its hinge). */
  leg: THREE.Group;
  /** How far up: 0 down and locked, 1 stowed. */
  up: number;
  /** Which way it swings up. */
  axis: THREE.Vector3;
  wheels: THREE.Mesh[];
  /** A main leg's bogie (its beam and wheels), tilted on the leg's foot to stay flat on the deck as she rotates. */
  bogie: THREE.Group | null;
  /** The bay's doors, each on its hinge (turned about z): open while the leg's down, shut once it's up. */
  doors: { hinge: THREE.Object3D; open: number; shut: number }[];
}

export interface DressedJet {
  craft: Aircraft;
  root: THREE.Group;
  gear: Gear[];
  /** The front left door: open (1) while they board, shut (0) after. */
  door: { panel: THREE.Group; set(k: number): void };
  /** The ladder hanging out of the hold's hatch, aft of the wings: a chain of rungs, each swinging off the one above. */
  ladder: { links: THREE.Group[]; bottom: THREE.Object3D; hit: THREE.Mesh; top: THREE.Object3D };
  beacons: THREE.Sprite[];
  strobes: THREE.Sprite[];
  /** The taxi light on the nose gear, and the landing lights in the wing roots. */
  taxi: THREE.SpotLight;
  landing: THREE.Sprite[];
  /** The nose gear's own lamp's glow (it goes up with the leg, and out). */
  noseLamp: THREE.Sprite;
  /** Where the engines blow, plane-local. */
  exhausts: THREE.Vector3[];
}

/** The ladder's rungs and how far apart. */
const RUNGS = 7;
const RUNG_GAP = 0.3;

type Part = [THREE.BufferGeometry, THREE.Material];
/**
 * The ladder's parts, one length of it at a time (every length the same, so
 * they share them): steel-wire ropes, laid in three strands you can see the
 * twist of; round alloy rungs, ribbed rubber where the hands go, a clamp and
 * its bolts gripping the rope at either end; hi-vis bands. At its head two
 * hooks over a bar bolted across the hatch; at its foot a weighted bar in
 * orange with a pair of tag lines.
 */
function ladderParts(): { link: Part[]; head: Part[]; foot: Part[] } {
  const steel = new THREE.MeshStandardMaterial({ color: 0x9da4aa, roughness: 0.5, metalness: 0.25, emissive: 0x9da4aa, emissiveIntensity: 0.05 });
  const alloy = new THREE.MeshStandardMaterial({ color: 0xe4e7ea, roughness: 0.34, metalness: 0.3, emissive: 0xe4e7ea, emissiveIntensity: 0.06 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x191a1c, roughness: 0.92 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xff5a14, roughness: 0.55, emissive: 0xff4a08, emissiveIntensity: 0.22 });
  const X = 0.25;
  const HPI = Math.PI / 2;
  const cylX = (r0: number, r1: number, len: number, x: number, y: number, seg = 14): THREE.BufferGeometry => new THREE.CylinderGeometry(r0, r1, len, seg).rotateZ(HPI).translate(x, y, 0);
  const bx = (w: number, hh: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, hh, d).translate(x, y, z);
  /** Three strands wound round each other, from y0 down to y1. */
  const rope = (x: number, y0: number, y1: number, r = 0.0068): THREE.BufferGeometry[] =>
    [0, 1, 2].map((s) => {
      const n = 18;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= n; i++) {
        const y = y0 + ((y1 - y0) * i) / n;
        const a = (s * Math.PI * 2) / 3 + (y * Math.PI * 2) / 0.075;
        pts.push(new THREE.Vector3(x + Math.cos(a) * r, y, Math.sin(a) * r));
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 26, r * 0.98, 5, false);
    });
  const merge = (gs: THREE.BufferGeometry[]): THREE.BufferGeometry => mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)))!;
  const Y = -RUNG_GAP;
  const st: THREE.BufferGeometry[] = [];
  const al: THREE.BufferGeometry[] = [];
  const ru: THREE.BufferGeometry[] = [];
  const or: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    st.push(...rope(s * X, 0, Y));
    // The clamp: two halves round the rope and the rung's end, a bolt through each corner
    al.push(bx(0.036, 0.052, 0.04, s * X, Y, 0), cylX(0.028, 0.028, 0.012, s * (X - 0.026), Y, 16));
    st.push(cylX(0.012, 0.012, 0.012, s * (X + 0.022), Y, 6));
    for (const dy of [-0.019, 0.019]) for (const z of [-1, 1]) st.push(new THREE.CylinderGeometry(0.0065, 0.0065, 0.008, 6).rotateX(HPI).translate(s * X, Y + dy * 0.8, z * 0.023));
    or.push(new THREE.CylinderGeometry(0.0165, 0.0165, 0.034, 12).translate(s * X, Y * 0.5, 0));
    for (let i = 0; i < 6; i++) ru.push(cylX(0.0262, 0.0262, 0.011, s * (0.115 + i * 0.0165), Y, 14));
  }
  al.push(cylX(0.0225, 0.0225, X * 2, 0, Y, 18));
  const link: Part[] = [[merge(st), steel], [merge(al), alloy], [merge(ru), rubber], [merge(or), orange]];
  // Its head: the bar across, its brackets, a hook over it on each rope
  const h: THREE.BufferGeometry[] = [cylX(0.03, 0.03, 0.78, 0, 0.02, 18)];
  const hooks: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    h.push(bx(0.03, 0.13, 0.12, s * 0.38, 0.03, 0), bx(0.09, 0.014, 0.16, s * 0.42, 0.09, 0));
    for (const z of [-0.045, 0.045]) h.push(cylX(0.011, 0.011, 0.012, s * 0.36, 0.06, 6).translate(0, 0, z));
    hooks.push(new THREE.TorusGeometry(0.043, 0.0115, 8, 18, Math.PI * 1.35).rotateZ(-0.5).rotateY(HPI).translate(s * X, 0.022, 0), new THREE.CylinderGeometry(0.0205, 0.0205, 0.07, 10).translate(s * X, -0.055, 0));
  }
  const head: Part[] = [[merge(h), steel], [merge(hooks), alloy]];
  // Its foot: a heavy bar to keep it hanging, tag lines off it
  const f = [cylX(0.036, 0.036, 0.66, 0, Y - 0.09, 18), cylX(0.042, 0.03, 0.03, 0.335, Y - 0.09), cylX(0.03, 0.042, 0.03, -0.335, Y - 0.09)];
  const tails: THREE.BufferGeometry[] = [];
  const st2: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    st2.push(...rope(s * X, Y, Y - 0.09));
    tails.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.3, Y - 0.1, 0), new THREE.Vector3(s * 0.31, Y - 0.25, 0.05), new THREE.Vector3(s * 0.29, Y - 0.42, 0.12), new THREE.Vector3(s * 0.32, Y - 0.55, 0.22)]), 14, 0.009, 5, false));
  }
  for (let i = -3; i <= 3; i++) tails.push(cylX(0.0372, 0.0372, 0.02, i * 0.09, Y - 0.09, 18));
  return { link, head, foot: [[merge(f), orange], [merge(tails), rubber], [merge(st2), steel]] };
}
/** The hold's hatch, plane-local: aft of the wing, under the galley. */
export const HATCH_Z = 15;

/**
 * A slab of skin on her left side (−x), where the fuselage is a plain
 * cylinder about her axis: between heights y0..y1 and stations z0..z1,
 * radii rIn..rOut — a door, its doorway.
 */
function portSlab(y0: number, y1: number, z0: number, z1: number, rIn: number, rOut: number): THREE.BufferGeometry {
  const th = (y: number, r: number): number => Math.PI - Math.asin(THREE.MathUtils.clamp(y / r, -1, 1));
  const sh = new THREE.Shape();
  const a0 = th(y1, rOut);
  const a1 = th(y0, rOut);
  const b0 = th(y1, rIn);
  const b1 = th(y0, rIn);
  sh.moveTo(Math.cos(a0) * rOut, Math.sin(a0) * rOut);
  sh.absarc(0, 0, rOut, a0, a1, false);
  sh.lineTo(Math.cos(b1) * rIn, Math.sin(b1) * rIn);
  sh.absarc(0, 0, rIn, b1, b0, true);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false, curveSegments: 12 });
  g.translate(0, 0, z0);
  return g;
}

/** Geometries merged into one mesh per material (one draw each), shadows on. */
class Parts {
  private by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  add(g: THREE.BufferGeometry, m: THREE.Material): THREE.BufferGeometry {
    const list = this.by.get(m) ?? [];
    list.push(g.index ? g.toNonIndexed() : g);
    this.by.set(m, list);
    return g;
  }
  into(parent: THREE.Object3D): void {
    for (const [m, list] of this.by) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false)!, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.by.clear();
  }
}

function dressJet(glow: THREE.Texture): DressedJet {
  const craft = bossWidebody();
  const root = craft.group;
  root.name = 'boss jet';
  const R = craft.radius;
  const L = craft.length;
  const S = craft.span;
  const ride = JET_RIDE;
  const groundY = -ride;
  // (no environment map in this game: high metalness renders black, so the metals stay at 0.5 and under)
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.35, metalness: 0.5 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.2, metalness: 0.45 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.6, metalness: 0.4 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x101112, roughness: 0.92 });
  const hub = new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.4, metalness: 0.4 });
  const navy = new THREE.MeshStandardMaterial({ color: 0x15264a, roughness: 0.4, metalness: 0.25 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f4f1, roughness: 0.38, metalness: 0.25 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc9a245, roughness: 0.35, metalness: 0.6 });
  const grey = new THREE.MeshStandardMaterial({ color: 0xdfe2e5, roughness: 0.42, metalness: 0.3 });
  const lens = new THREE.MeshBasicMaterial({ color: 0xfff6e2 });
  const parts = new Parts();

  // ---- The gear: the nose leg under the flight deck, the two mains under the wing roots
  const gear: Gear[] = [];
  const leg = (x: number, z: number, topY: number, twin: boolean, axis: THREE.Vector3): Gear => {
    const g = new THREE.Group();
    g.position.set(x, topY, z);
    root.add(g);
    const lp = new Parts();
    const len = topY - groundY - (twin ? 0.62 : 0.5);
    const strut = new THREE.CylinderGeometry(twin ? 0.2 : 0.14, twin ? 0.22 : 0.16, len, 14);
    strut.translate(0, -len / 2, 0);
    lp.add(strut, metal);
    // The oleo's polished slider, the scissor link across it, a hydraulic line down the back
    const oleo = new THREE.CylinderGeometry(twin ? 0.15 : 0.11, twin ? 0.15 : 0.11, 0.7, 14);
    oleo.translate(0, -len + 0.35, 0);
    lp.add(oleo, chrome);
    for (const [y, rx] of [[0.56, 0.55], [0.26, -0.55]] as const) {
      const link = new THREE.BoxGeometry(0.05, 0.34, 0.06);
      link.rotateX(rx);
      link.translate(0, -len + y, -(twin ? 0.24 : 0.19));
      lp.add(link, dark);
    }
    const line = new THREE.CylinderGeometry(0.018, 0.018, len * 0.8, 6);
    line.translate(twin ? 0.17 : 0.13, -len * 0.45, 0.1);
    lp.add(line, dark);
    // (a drag brace raked forward up into the bay)
    const brace = new THREE.CylinderGeometry(0.06, 0.06, len * 0.75, 8);
    brace.rotateX(0.55);
    brace.translate(0, -len * 0.4, -len * 0.25);
    lp.add(brace, dark);
    const wheels: THREE.Mesh[] = [];
    const r = twin ? 0.62 : 0.5;
    const axles = twin ? [-0.75, 0.75] : [0];
    // (the wheels hang off this: the bogie on a main leg, pivoted on its foot; the leg itself on the nose)
    let bogie: THREE.Group | null = null;
    let carrier: THREE.Object3D = g;
    let wy = -len;
    if (twin) {
      bogie = new THREE.Group();
      bogie.position.set(0, -len, 0);
      g.add(bogie);
      carrier = bogie;
      wy = 0;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 1.9), dark);
      beam.castShadow = true;
      bogie.add(beam);
      // (and the pivot it swings on, across the leg's foot)
      const pin = new THREE.CylinderGeometry(0.09, 0.09, 0.34, 10);
      pin.rotateZ(Math.PI / 2);
      pin.translate(0, -len, 0);
      lp.add(pin, metal);
    } else {
      const axle = new THREE.CylinderGeometry(0.06, 0.06, 0.62, 8);
      axle.rotateZ(Math.PI / 2);
      axle.translate(0, -len, 0);
      lp.add(axle, dark);
    }
    // Each wheel its own mesh (they spin): the tyre, its hub and brake disc
    const hubG = new THREE.CylinderGeometry(r * 0.55, r * 0.55, 0.44, 16);
    hubG.rotateZ(Math.PI / 2);
    const capG = new THREE.CylinderGeometry(r * 0.2, r * 0.24, 0.47, 10);
    capG.rotateZ(Math.PI / 2);
    const tyreG = new THREE.TorusGeometry(r * 0.78, r * 0.24, 10, 24);
    tyreG.rotateY(Math.PI / 2);
    tyreG.scale(1.55, 1, 1);
    for (const az of axles)
      for (const sx of [-1, 1]) {
        const w = new THREE.Mesh(tyreG, tyre);
        w.position.set(sx * (twin ? 0.42 : 0.3), wy, az);
        carrier.add(w);
        const h = new THREE.Mesh(hubG, hub);
        w.add(h);
        const c = new THREE.Mesh(capG, metal);
        w.add(c);
        wheels.push(w);
      }
    const doors: Gear['doors'] = [];
    if (x !== 0) {
      // The main leg's own door on its outboard side, above the wheels: it goes up with it and closes the bay
      const d = new THREE.BoxGeometry(0.04, len * 0.62, 1.15);
      d.translate(Math.sign(x) * 0.34, -len * 0.36, 0);
      lp.add(d, white);
    } else {
      // The nose bay's two doors either side of it, hanging open
      for (const sx of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(sx * 0.46, -R * 1.0 + 0.04, z - 0.9);
        root.add(hinge);
        const dm = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.6, 2.4), white);
        dm.position.y = -0.3;
        dm.castShadow = true;
        hinge.add(dm);
        doors.push({ hinge, open: sx * 0.12, shut: -sx * (Math.PI / 2) });
      }
    }
    lp.into(g);
    const out: Gear = { leg: g, up: 0, axis, wheels, bogie, doors };
    gear.push(out);
    return out;
  };
  const nose = leg(0, -L / 2 + 6.2, -R * 0.86, false, V(1, 0, 0));
  for (const sx of [-1, 1]) leg(sx * 3.1, craft.wingZ + 3.6, -R * 0.62, true, V(0, 0, -sx));

  // ---- The front left door, just aft of the flight deck: curved to her skin, in her livery (the gold line and
  // the navy stripe across it); swung out and forward on its hinge while they board. Behind it, the dark of the doorway.
  const doorZ = -L / 2 + 9;
  const DZ0 = doorZ - 0.54;
  const DZ1 = doorZ + 0.54;
  const doorway = new THREE.Mesh(
    portSlab(-1.01, 1.03, DZ0 - 0.03, DZ1 + 0.03, R + 0.002, R + 0.008),
    new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 1, emissive: 0x3a2412, emissiveIntensity: 0.5 })
  );
  root.add(doorway);
  const hinge = new THREE.Group();
  hinge.position.set(-R - 0.02, 0, DZ0);
  root.add(hinge);
  const panel = new THREE.Group();
  hinge.add(panel);
  {
    const dp = new Parts();
    const bands: [number, number, THREE.Material][] = [
      [-0.98, -0.885, white],
      [-0.885, -0.531, navy],
      [-0.531, -0.354, white],
      [-0.354, -0.236, gold],
      [-0.236, 1.0, white]
    ];
    for (const [y0, y1, m] of bands) {
      const g = portSlab(y0, y1, DZ0, DZ1, R + 0.012, R + 0.042);
      g.translate(R + 0.02, 0, -DZ0);
      dp.add(g, m);
    }
    // Its window, up at the cabin's window line; the handle
    const wy = 0.62;
    const win = new THREE.CircleGeometry(0.12, 18);
    win.rotateY(-Math.PI / 2);
    win.translate(-Math.sqrt((R + 0.043) ** 2 - wy * wy) + R + 0.02, wy, doorZ - DZ0);
    dp.add(win, new THREE.MeshStandardMaterial({ color: 0x0c131b, roughness: 0.06, metalness: 0.85 }));
    const handle = new THREE.BoxGeometry(0.04, 0.05, 0.24);
    handle.translate(-0.04, -0.02, doorZ + 0.24 - DZ0);
    dp.add(handle, metal);
    dp.into(panel);
  }
  const door = {
    panel,
    set(k: number): void {
      // Out from the skin and round forward against it
      hinge.rotation.y = -k * 1.75;
      panel.position.x = -k * 0.12;
    }
  };
  door.set(1);

  // ---- The hold's hatch aft of the wings, hanging open, its rim round it, and the little ladder out of it
  const hatchY = -R - 0.01;
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.3), new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 1, emissive: 0x24170c, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
  hole.rotation.x = Math.PI / 2;
  hole.position.set(0, hatchY, HATCH_Z);
  root.add(hole);
  for (const [w, d, x, z] of [[1.07, 0.06, 0, HATCH_Z - 0.68], [1.07, 0.06, 0, HATCH_Z + 0.68], [0.06, 1.42, -0.505, HATCH_Z], [0.06, 1.42, 0.505, HATCH_Z]] as const) {
    const rim = new THREE.BoxGeometry(w, 0.05, d);
    rim.translate(x, hatchY - 0.01, z);
    parts.add(rim, dark);
  }
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.05, 1.3), navy);
  flap.geometry.translate(0, 0, 0.65);
  flap.position.set(0, hatchY, HATCH_Z + 0.65);
  flap.rotation.x = 1.3;
  root.add(flap);
  const links: THREE.Group[] = [];
  const top = new THREE.Group();
  top.position.set(0, hatchY, HATCH_Z);
  root.add(top);
  const LP = ladderParts();
  for (const [g, m] of LP.head) top.add(new THREE.Mesh(g, m));
  let parent: THREE.Object3D = top;
  for (let i = 0; i < RUNGS; i++) {
    const link = new THREE.Group();
    link.position.y = i === 0 ? 0 : -RUNG_GAP;
    parent.add(link);
    for (const [g, m] of LP.link) link.add(new THREE.Mesh(g, m));
    links.push(link);
    parent = link;
  }
  for (const [g, m] of LP.foot) links[RUNGS - 1].add(new THREE.Mesh(g, m));
  const bottom = new THREE.Object3D();
  bottom.position.y = -RUNG_GAP;
  parent.add(bottom);
  // What the grabber's aimed at: the ladder's lower half, a bit fat (it's moving)
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.9, RUNGS * RUNG_GAP * 0.7, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = -RUNGS * RUNG_GAP * 0.6;
  top.add(hit);

  // ---- The belly fairing where the wings go in, in the navy of her belly
  const wy = -R * 0.55;
  const belly = new THREE.SphereGeometry(1, 28, 14);
  belly.scale(2.35, 0.75, 7.4);
  belly.translate(0, -R * 0.8, craft.wingZ + 2.2);
  parts.add(belly, navy);
  // ---- Under each wing's trailing edge, the flap tracks' canoe fairings
  const wingAt = (along: number): { le: number; c: number; y: number } => {
    const f = along / (S / 2 - R * 0.5);
    const c = craft.chord * (1 - f * 0.7);
    return { le: craft.wingZ - c * 0.25 + f * S * 0.2, c, y: wy + along * Math.sin(0.09) };
  };
  for (const sx of [-1, 1])
    for (const x of [6.4, 14.2, 19.8]) {
      const w = wingAt(x - R * 0.5);
      const canoe = new THREE.SphereGeometry(1, 14, 8);
      canoe.scale(0.17, 0.26, w.c * 0.42);
      canoe.translate(sx * x, w.y - 0.42, w.le + w.c * 0.9);
      parts.add(canoe, grey);
    }
  // ---- Antennas: blades on her crown and belly
  for (const [z, up] of [[-12, 1], [6, 1], [-7, -1], [11, -1]] as const) {
    const blade = new THREE.BoxGeometry(0.04, 0.34, 0.26);
    blade.translate(0, 0.17, 0);
    blade.rotateX(up * 0.4);
    if (up < 0) blade.rotateZ(Math.PI);
    blade.translate(0, up * (R - 0.02), z);
    parts.add(blade, dark);
  }

  // ---- Lights: red beacons top and bottom, white strobes on the wingtips and tail, nav lights, landing lights
  const sprite = (color: number, size: number, at: THREE.Vector3, on: THREE.Object3D = root): THREE.Sprite => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    s.scale.setScalar(size);
    s.position.copy(at);
    on.add(s);
    return s;
  };
  const bulbMats = new Map<number, THREE.Material>();
  const bulb = (color: number, at: THREE.Vector3): void => {
    const b = new THREE.SphereGeometry(0.11, 10, 8);
    b.translate(at.x, at.y, at.z);
    if (!bulbMats.has(color)) bulbMats.set(color, new THREE.MeshBasicMaterial({ color }));
    parts.add(b, bulbMats.get(color)!);
  };
  const tipY = -R * 0.55 + (S / 2) * 0.09 + 0.15;
  const tipZ = craft.wingZ + S * 0.2 + 0.4;
  // (the lower beacon on the belly fairing's keel, under it, not inside it)
  const keel = -R * 0.8 - 0.75;
  const beacons = [sprite(0xff2410, 3.2, V(0, R + 0.12, -2)), sprite(0xff2410, 3.2, V(0, keel - 0.12, 4))];
  bulb(0xff3a20, V(0, R + 0.06, -2));
  bulb(0xff3a20, V(0, keel - 0.06, 4));
  const strobes = [sprite(0xffffff, 5, V(-S / 2 + 0.1, tipY, tipZ)), sprite(0xffffff, 5, V(S / 2 - 0.1, tipY, tipZ)), sprite(0xffffff, 3.5, V(0, R * 0.9, L / 2 + 0.2))];
  // (red to port — his left, −x — and green to starboard, steady)
  sprite(0xff2a1a, 2.4, V(-S / 2 + 0.05, tipY, tipZ - 0.4));
  sprite(0x2aff6a, 2.4, V(S / 2 - 0.05, tipY, tipZ - 0.4));
  bulb(0xff2a1a, V(-S / 2 + 0.05, tipY, tipZ - 0.4));
  bulb(0x2aff6a, V(S / 2 - 0.05, tipY, tipZ - 0.4));
  // The landing lights in the wing roots, on the leading edge itself (not out in the air ahead of it)
  const landing: THREE.Sprite[] = [];
  for (const sx of [-1, 1]) {
    const along = R * 0.5 + 0.6;
    const w = wingAt(along);
    // (the wing's bevel carries its leading edge 0.4 × its thickness ahead of the planform's)
    const at = V(sx * (R * 0.5 + along), w.y, w.le - 0.42 * 0.4 - 0.03);
    const l = new THREE.CircleGeometry(0.16, 14);
    l.rotateY(Math.PI);
    l.translate(at.x, at.y, at.z);
    parts.add(l, lens);
    landing.push(sprite(0xfff6e2, 3.4, at.clone().add(V(0, 0, -0.15))));
  }
  // The nose gear's taxi lamp, on the front of the leg: its housing, its glow, its beam (all go up with the leg)
  const lampG = new THREE.CylinderGeometry(0.1, 0.12, 0.14, 12);
  lampG.rotateX(Math.PI / 2);
  const lamp = new THREE.Mesh(lampG, dark);
  lamp.position.set(0, -1.25, -0.24);
  nose.leg.add(lamp);
  const lampLens = new THREE.Mesh(new THREE.CircleGeometry(0.085, 12), lens);
  lampLens.rotation.y = Math.PI;
  lampLens.position.set(0, -1.25, -0.315);
  nose.leg.add(lampLens);
  const noseLamp = sprite(0xfff6e2, 2.2, V(0, -1.25, -0.45), nose.leg);
  landing.push(noseLamp);
  const taxi = new THREE.SpotLight(0xfff1d8, 0, 90, 0.42, 0.6, 1.4);
  taxi.position.set(0, -1.25, -0.35);
  nose.leg.add(taxi);
  taxi.target.position.set(0, groundY, -L / 2 - 30);
  root.add(taxi.target);

  parts.into(root);
  return { craft, root, gear, door, ladder: { links, bottom, hit, top }, beacons, strobes, taxi, landing, noseLamp, exhausts: craft.exhausts };
}

/**
 * The jet's lights blinking, its ladder swinging (in the wind of `speed` m/s, `sway` 0..1 how hard it's thrown about);
 * `deck` the height it mustn't hang down through (the roof's, while she's over it), or null once she's away off it.
 */
export function animateJet(J: DressedJet, time: number, dt: number, speed: number, sway: number, deck: number | null = 0): void {
  const beat = time % 1.2;
  for (const b of J.beacons) (b.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - beat / 0.22);
  const sb = time % 1.4;
  for (const s of J.strobes) s.visible = sb < 0.05 || (sb > 0.12 && sb < 0.17);
  // The ladder: streaming back towards her tail in the slipstream as she picks up speed (a turn −x about each
  // link's own axis takes it aft), and flailing
  const back = Math.min(1.1, speed * speed * 0.0016);
  J.ladder.links.forEach((l, i) => {
    const w = Math.sin(time * (2.2 + i * 0.35) + i * 0.9) * (0.05 + sway * 0.22);
    l.rotation.x = -((i === 0 ? back : back * 0.08) + w);
    l.rotation.z = Math.sin(time * 1.7 + i) * (0.03 + sway * 0.12);
  });
  // Never down through the deck: a rung that would be under it is swung on aft till it's on it, dragging behind her
  const p = new THREE.Vector3();
  for (const l of deck === null ? [] : J.ladder.links) {
    for (let k = 0; k < 18; k++) {
      l.updateMatrixWorld(true);
      p.set(0, -RUNG_GAP, 0);
      l.localToWorld(p);
      if (p.y > deck! + 0.05 || l.rotation.x < -1.5) break;
      l.rotation.x -= 0.1;
    }
  }
  // Her pitch: the bogies held level with the deck against it while they're down, folding back square to the leg
  // as it goes up into the bay
  const pitch = new THREE.Euler().setFromQuaternion(J.root.quaternion, 'YXZ').x;
  for (const g of J.gear) {
    if (g.bogie) g.bogie.rotation.x = -pitch * (1 - THREE.MathUtils.smoothstep(g.up, 0, 0.35));
    g.leg.rotation.set(0, 0, 0);
    g.leg.rotateOnAxis(g.axis, g.up * Math.PI * 0.5);
    for (const w of g.wheels) w.rotation.x += (speed * dt) / 0.6;
    // (the doors close up after it, once it's in)
    const shut = THREE.MathUtils.smoothstep(g.up, 0.7, 1);
    for (const d of g.doors) d.hinge.rotation.z = THREE.MathUtils.lerp(d.open, d.shut, shut);
  }
  J.noseLamp.visible = J.gear[0].up < 0.35;
}

// =============================================================== the roof itself

export interface RoofData {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  glassPanes: BreakableGlass[];
  start: { pos: THREE.Vector3; yaw: number };
  /** The stairhouse's door he comes out of, swung on its hinge. */
  door: THREE.Group;
  jet: DressedJet;
  stairTruck: THREE.Group;
  city: THREE.Group;
  aviation: THREE.InstancedMesh;
  lowClouds: DawnClouds;
  highClouds: DawnClouds;
  traffic: Traffic;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sunFlare: THREE.Sprite;
  /** The runway's lights' glows (blinking ones pulsed by the scene). */
  rabbit: THREE.Sprite[];
  /** The follow-me car's and the tower's amber beacons. */
  ambers: THREE.Sprite[];
  windsock: THREE.Group;
  /** The radar's antenna, on its mast by the tower (turned by the scene). */
  radar: THREE.Group;
  /** The airstair's top, at the jet's door, and its foot. */
  stairTop: THREE.Vector3;
  stairFoot: THREE.Vector3;
}

export class Level18RoofBuilder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  private shootables: THREE.Object3D[] = [];
  private glow = glowTexture();

  private mat(color: number, rough = 0.8, metal = 0): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
  }

  private box(w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, solid = false, shadow = true): THREE.Mesh {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.castShadow = shadow;
    b.receiveShadow = true;
    this.group.add(b);
    if (solid) {
      this.colliders.push({ box: new THREE.Box3(V(x - w / 2, y - h / 2, z - d / 2), V(x + w / 2, y + h / 2, z + d / 2)) });
      this.shootables.push(b);
    }
    return b;
  }

  private wall(x0: number, z0: number, x1: number, z1: number, h: number): void {
    this.colliders.push({ box: new THREE.Box3(V(Math.min(x0, x1), 0, Math.min(z0, z1)), V(Math.max(x0, x1), h, Math.max(z0, z1))) });
  }

  build(): RoofData {
    const G = this.group;
    G.add(skyDome());
    const C = city();
    G.add(C.group);

    // ---- The deck: concrete, the runway's asphalt down the middle, the tower's flanks falling away under it
    const conc = new THREE.MeshStandardMaterial({ color: 0x8d8a86, roughness: 0.92, map: concreteTex() });
    conc.map!.repeat.set(ROOF.x1 - ROOF.x0, ROOF.z1 - ROOF.z0).multiplyScalar(1 / 8);
    const deck = this.box(ROOF.x1 - ROOF.x0, 1, ROOF.z1 - ROOF.z0, (ROOF.x0 + ROOF.x1) / 2, -0.5, 0, conc, false, false);
    this.shootables.push(deck);
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x3a3b3e, roughness: 0.86, map: asphaltTex(), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    asphalt.map!.repeat.set((ROOF.x1 - ROOF.x0 - 20) / 12, 34 / 12);
    const rw = new THREE.Mesh(new THREE.PlaneGeometry(ROOF.x1 - ROOF.x0 - 20, 34), asphalt);
    rw.rotation.x = -Math.PI / 2;
    rw.position.set((ROOF.x0 + ROOF.x1) / 2, 0.005, 0);
    rw.receiveShadow = true;
    G.add(rw);
    this.runwayPaint();
    // The tower under it: its facade, glass and steel, a few hundred metres of it down to the street
    const tower = new THREE.Mesh(new THREE.BoxGeometry(ROOF.x1 - ROOF.x0 - 2, -GROUND_Y, ROOF.z1 - ROOF.z0 - 2), cityMaterial());
    tower.position.set((ROOF.x0 + ROOF.x1) / 2, GROUND_Y / 2 - 1.01, 0);
    G.add(tower);
    // The parapet round it: a low wall with a rail, along both long sides and the east end; the west end open for the runway
    const parapet = this.mat(0x6e6c6a, 0.9);
    const rail = this.mat(0xc7a23a, 0.5, 0.4);
    for (const z of [ROOF.z0 + 0.3, ROOF.z1 - 0.3]) {
      this.box(ROOF.x1 - ROOF.x0, 1.0, 0.6, (ROOF.x0 + ROOF.x1) / 2, 0.5, z, parapet);
      this.box(ROOF.x1 - ROOF.x0, 0.06, 0.08, (ROOF.x0 + ROOF.x1) / 2, 1.25, z, rail, false, false);
      this.wall(ROOF.x0, z - 0.4, ROOF.x1, z + 0.4, 3);
    }
    this.box(0.6, 1.0, ROOF.z1 - ROOF.z0, ROOF.x1 - 0.3, 0.5, 0, parapet);
    this.wall(ROOF.x1 - 0.7, ROOF.z0, ROOF.x1 + 1, ROOF.z1, 3);
    // (the open end: a net past the lip, and a wall nobody can see, so he can't run off it)
    this.wall(ROOF.x0 - 2, ROOF.z0, ROOF.x0 + 0.5, ROOF.z1, 3);
    // Everything from here that isn't a light, the jet or a moving part is baked: one mesh per material
    const kit = new Bake();
    const p = apronPiece();
    const I = new THREE.Matrix4();
    const STEEL = 0x34373b;
    const GALV = COL.galv;
    // The safety net: out from just under the lip, sloping down and away over the drop on a rail, brackets back
    // to the tower's face under it; in two halves either side of the approach lights' truss
    {
      const len = 4.2;
      const fall = 0.45;
      const inner = V(ROOF.x0 + 0.3, -1.05, 0);
      const d = V(-Math.cos(fall), -Math.sin(fall), 0);
      const outer = inner.clone().addScaledVector(d, len);
      const netMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 1, transparent: true, opacity: 0.6, map: netTex(), side: THREE.DoubleSide, depthWrite: false });
      for (const [za, zb] of [[ROOF.z0 + 0.6, -2.3], [2.3, ROOF.z1 - 0.6]] as const) {
        const width = zb - za;
        const ng = new THREE.PlaneGeometry(width, len);
        ng.applyMatrix4(new THREE.Matrix4().makeBasis(V(0, 0, 1), d, V(0, 0, 1).cross(d)).setPosition(inner.clone().addScaledVector(d, len / 2).setZ((za + zb) / 2)));
        G.add(new THREE.Mesh(ng, netMat));
        p.add(rod(V(outer.x, outer.y, za), V(outer.x, outer.y, zb), 0.08), GALV);
        p.add(rod(V(inner.x, inner.y, za), V(inner.x, inner.y, zb), 0.08), GALV);
        const n = Math.max(1, Math.round(width / 8));
        for (let i = 0; i <= n; i++) {
          const z = za + (width * i) / n;
          p.add(rod(V(ROOF.x0 + 1, -2.6, z), V(outer.x, outer.y, z), 0.07), GALV);
          p.add(rod(V(inner.x, inner.y, z), V(outer.x, outer.y, z), 0.05), GALV);
        }
      }
      p.into(kit, I);
    }
    // The approach lights off the west end: a truss cantilevered out of the tower's face under the deck, tapering
    // to its tip, stays up to it from lower down the face; across it every 9 m a bar of lamps
    const rabbit: THREE.Sprite[] = [];
    {
      const x0 = ROOF.x0 + 1;
      const x1 = ROOF.x0 - 46;
      const yt = -0.55;
      const yb = -2.6;
      const low = (x: number): number => yb + (yt - 0.3 - yb) * ((x0 - x) / (x0 - x1));
      for (const z of [-1.6, 1.6]) {
        p.add(rod(V(x0, yt, z), V(x1, yt, z), 0.3), STEEL);
        p.add(rod(V(x0, yb, z), V(x1, low(x1), z), 0.22), STEEL);
      }
      for (let i = 0; i <= 10; i++) {
        const x = x0 + (x1 - x0) * (i / 10);
        const xn = x0 + (x1 - x0) * ((i + 1) / 10);
        for (const z of [-1.6, 1.6]) {
          p.add(rod(V(x, yt, z), V(x, low(x), z), 0.12), STEEL);
          if (i < 10) p.add(rod(V(x, low(x), z), V(xn, yt, z), 0.1), STEEL);
        }
        p.add(rod(V(x, yt, -1.6), V(x, yt, 1.6), 0.12), STEEL);
        p.add(rod(V(x, low(x), -1.6), V(x, low(x), 1.6), 0.1), STEEL);
        if (i < 10) p.add(rod(V(x, yt, -1.6), V(xn, yt, 1.6), 0.08), STEEL);
      }
      for (const z of [-1.6, 1.6]) p.add(rod(V(x0, -16, z), V(x0 - 26, low(x0 - 26), z), 0.2), STEEL);
      // The bars, their lamps on them: a row of housings, the middle one the rabbit's strobe
      for (let i = 1; i <= 5; i++) {
        const x = ROOF.x0 - i * 9;
        p.add(box(0.3, 0.16, 18, x, -0.33, 0), STEEL);
        for (let k = -4; k <= 4; k++) {
          p.up(0.2, 0.22, 0.2, x, -0.25, k * 2, 0x5a5e64);
          p.up(0.16, 0.03, 0.16, x, -0.03, k * 2, k === 0 ? 0xffffff : 0xfff1d2, 'glow');
        }
        const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
        s.scale.setScalar(4);
        s.position.set(x, 0.12, 0);
        G.add(s);
        rabbit.push(s);
      }
      p.into(kit, I);
    }

    // ---- Runway lights: white along the edges, green at the east threshold, red across the west end
    const lightBody = new THREE.CylinderGeometry(0.16, 0.2, 0.28, 10);
    lightBody.translate(0, 0.14, 0);
    const edges: THREE.Vector3[] = [];
    for (let x = ROOF.x0 + 10; x <= ROOF.x1 - 10; x += 20) for (const z of [-18, 18]) edges.push(V(x, 0, z));
    this.lightRow(lightBody, edges, 0xfff4dc, 2.2);
    const greens: THREE.Vector3[] = [];
    const reds: THREE.Vector3[] = [];
    for (let z = -16; z <= 16; z += 4) {
      greens.push(V(ROOF.x1 - 9, 0, z));
      reds.push(V(ROOF.x0 + 4, 0, z));
    }
    this.lightRow(lightBody, greens, 0x3cff6e, 2.2);
    this.lightRow(lightBody, reds, 0xff2a1a, 2.2);

    // ---- The stairhouse he comes up through: a concrete box, the door in its west face
    const shX = 66;
    const shZ = 36;
    const shell = this.mat(0x7a7774, 0.9);
    // (walls, not a block: he starts inside it, at the top of the stairs, and sees out through the doorway)
    const doorZ0 = shZ - 0.55;
    const doorZ1 = shZ + 0.55;
    const wallT = 0.2;
    this.box(wallT, 3.4, doorZ0 - (shZ - 2.2), shX + wallT / 2, 1.7, (shZ - 2.2 + doorZ0) / 2, shell, true);
    this.box(wallT, 3.4, shZ + 2.2 - doorZ1, shX + wallT / 2, 1.7, (doorZ1 + shZ + 2.2) / 2, shell, true);
    this.box(wallT, 3.4 - 2.15, doorZ1 - doorZ0, shX + wallT / 2, (3.4 + 2.15) / 2, shZ, shell, true);
    this.box(wallT, 3.4, 4.4, shX + 5 - wallT / 2, 1.7, shZ, shell, true);
    for (const s of [-1, 1]) this.box(5, 3.4, wallT, shX + 2.5, 1.7, shZ + s * (2.2 - wallT / 2), shell, true);
    // Inside: bare concrete, and the stairwell he came up dropping away into the dark at the back
    this.box(4.6, 0.05, 4.0, shX + 2.5, 0.02, shZ, this.mat(0x3c3a38, 0.95), false, false);
    this.box(2.2, 0.06, 3.0, shX + 3.6, 0.04, shZ, this.mat(0x060708, 1), false, false);
    this.box(5.3, 0.25, 4.7, shX + 2.5, 3.5, shZ, this.mat(0x4a4846, 0.8));
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshStandardMaterial({ map: textTex(['ROOF · HELIPAD · RWY 27'], '#16181c', '#e8e8e0', 512, 128), roughness: 0.6 }));
    sign.rotation.y = -Math.PI / 2;
    sign.position.set(shX - 0.02, 2.75, shZ);
    G.add(sign);
    const door = new THREE.Group();
    door.position.set(shX - 0.05, 0, shZ - 0.55);
    G.add(door);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.15, 1.1), this.mat(0x5b6168, 0.45, 0.45));
    leaf.position.set(0, 1.075, 0.55);
    leaf.castShadow = true;
    door.add(leaf);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.8), this.mat(0xd6d9dc, 0.3, 0.45));
    bar.position.set(-0.07, 1.05, 0.55);
    door.add(bar);
    // Its fittings: the steel frame round the doorway, a lamp beside it, a louvred vent and a drainpipe on the
    // south wall, the coping round the roof, an extract fan and a vent stack up there
    {
      const FR = 0x3a3d42;
      for (const z of [doorZ0 - 0.04, doorZ1 + 0.04]) p.up(0.08, 2.2, 0.08, shX - 0.04, 0, z, FR);
      p.up(0.08, 0.08, 1.26, shX - 0.04, 2.15, shZ, FR);
      p.up(0.16, 0.2, 0.22, shX - 0.08, 2.05, doorZ1 + 0.5, FR);
      p.up(0.02, 0.12, 0.16, shX - 0.165, 2.09, doorZ1 + 0.5, 0xfff0c8, 'glow');
      const sz = shZ + 2.22;
      p.up(0.9, 0.7, 0.04, shX + 3.3, 1.9, sz, FR);
      for (let k = 0; k < 6; k++) p.up(0.84, 0.035, 0.07, shX + 3.3, 1.95 + k * 0.11, sz + 0.03, 0x6a6d72, 'paint', -0.5);
      p.cyl(0.05, 0.05, 3.55, 8, shX + 4.85, 0, sz + 0.03, 0x5d6066);
      for (const y of [0.8, 2.4]) p.up(0.14, 0.04, 0.08, shX + 4.85, y, sz + 0.01, 0x3a3d42);
      for (const [w, dd, x, z] of [[5.3, 0.16, shX + 2.5, shZ - 2.27], [5.3, 0.16, shX + 2.5, shZ + 2.27], [0.16, 4.7, shX - 0.07, shZ], [0.16, 4.7, shX + 5.07, shZ]] as const) p.up(w, 0.14, dd, x, 3.62, z, 0x5f5d5a);
      p.up(0.55, 0.45, 0.55, shX + 3.8, 3.625, shZ - 1.1, 0x8d8f93);
      p.up(0.65, 0.06, 0.65, shX + 3.8, 4.075, shZ - 1.1, 0x6a6d72);
      p.cyl(0.08, 0.08, 1.1, 10, shX + 1.2, 3.625, shZ + 1.4, 0x8d8f93);
      p.cyl(0.13, 0.11, 0.12, 10, shX + 1.2, 4.72, shZ + 1.4, 0x5d6066);
      p.into(kit, I);
    }
    // The aircon plant beside it: three condensers on their rails, louvred sides, a fan in its shroud up top under
    // a guard, the pipework down into the deck
    for (let i = 0; i < 3; i++) {
      const cx = 76 + i * 4;
      const cz = 44;
      this.colliders.push({ box: new THREE.Box3(V(cx - 1.6, 0, cz - 1.1), V(cx + 1.6, 1.9, cz + 1.1)) });
      for (const s of [-1, 1]) p.up(3.2, 0.12, 0.2, cx, 0, cz + s * 0.85, 0x2f3236);
      p.up(3.1, 1.58, 2.1, cx, 0.12, cz, 0xa9a7a2);
      for (const s of [-1, 1]) {
        for (let k = 0; k < 10; k++) p.up(2.7, 0.04, 0.05, cx, 0.3 + k * 0.12, cz + s * 1.06, 0x5d5f62);
        p.up(0.04, 1.3, 1.7, cx + s * 1.56, 0.25, cz, 0x9b9994);
      }
      p.up(0.4, 0.5, 0.18, cx + 1.2, 0.4, cz - 1.14, 0x8d8f93);
      // The fan: the well dark under it, five pitched blades round the hub, the shroud round it, the guard over it
      p.add(new THREE.CylinderGeometry(0.86, 0.86, 0.012, 24).translate(cx, 1.706, cz), 0x111214);
      for (let b = 0; b < 5; b++) {
        p.add(new THREE.BoxGeometry(0.6, 0.02, 0.26).translate(0.42, 0, 0).rotateX(0.3).rotateY((b * Math.PI * 2) / 5 + 0.3).translate(cx, 1.78, cz), 0x2b2d30);
      }
      p.cyl(0.13, 0.13, 0.12, 12, cx, 1.72, cz, 0x2b2d30);
      p.add(arcSlab(0.89, 0.95, 1.7, 1.88, Math.PI, 24).translate(cx, 0, cz), 0x45484c);
      for (let k = -3; k <= 3; k++) {
        const o = k * 0.24;
        const h = Math.sqrt(Math.max(0, 0.92 * 0.92 - o * o));
        p.add(rod(V(cx + o, 1.89, cz - h), V(cx + o, 1.89, cz + h), 0.016), 0x7a7d82);
        p.add(rod(V(cx - h, 1.89, cz + o), V(cx + h, 1.89, cz + o), 0.016), 0x7a7d82);
      }
      for (const dz of [-0.35, -0.15]) {
        p.add(rod(V(cx - 1.55, 0.6, cz + dz), V(cx - 1.95, 0.6, cz + dz), 0.09), 0x2a2b2d);
        p.add(rod(V(cx - 1.95, 0.645, cz + dz), V(cx - 1.95, 0, cz + dz), 0.09), 0x2a2b2d);
      }
      p.into(kit, I);
    }

    // ---- The control tower on the north side: the shaft (its stair windows up the south face, its door), the cab
    // on its floor slab with the walkway round it, glass leaning out between mullions, the roof over, a beacon and
    // the antennas on top; the radar on a lattice mast beside it, turning
    const twX = -70;
    const twZ = -44;
    this.box(4, 14, 4, twX, 7, twZ, this.mat(0x7c7a78, 0.85), true);
    const ambers: THREE.Sprite[] = [];
    const amber = (at: THREE.Vector3, size: number, on: THREE.Object3D = G): void => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffa21a, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      s.scale.setScalar(size);
      s.position.copy(at);
      on.add(s);
      ambers.push(s);
    };
    const radar = new THREE.Group();
    {
      const CON = 0x7c7a78;
      p.up(5.0, 0.4, 5.0, twX, 0, twZ, 0x6a6866);
      for (let k = 1; k <= 3; k++) p.up(4.04, 0.08, 4.04, twX, k * 3.5, twZ, 0x6c6a68);
      // The stair windows up the south face, the door at its foot
      const fz = twZ + 2.02;
      p.up(0.7, 10.6, 0.03, twX, 2.8, fz, COL.glass);
      for (let k = 0; k <= 9; k++) p.up(0.78, 0.08, 0.05, twX, 2.76 + k * 1.18, fz + 0.01, CON);
      for (const s of [-1, 1]) p.up(0.06, 10.6, 0.05, twX + s * 0.37, 2.8, fz + 0.01, CON);
      p.up(1.0, 2.1, 0.04, twX, 0.4, fz, 0x5b6168);
      p.up(1.16, 0.08, 0.06, twX, 2.5, fz + 0.01, 0x3a3d42);
      // The cab: its floor slab (the walkway's floor too), a solid band, the glass, the mullions, the roof
      const oct = (r: number, h: number, y: number, c: number, rb = r): void => {
        p.add(new THREE.CylinderGeometry(r, rb, h, 8).translate(twX, y + h / 2, twZ), c);
      };
      oct(4.1, 0.35, 14, 0x6a6866);
      oct(3.62, 0.62, 14.35, CON, 3.5);
      const glass = new THREE.Mesh(
        new THREE.CylinderGeometry(4.15, 3.62, 2.45, 8, 1, true),
        new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.1, metalness: 0.35, emissive: 0x4a2c14, emissiveIntensity: 0.45 })
      );
      glass.position.set(twX, 14.97 + 1.225, twZ);
      G.add(glass);
      // (a ceiling inside, so nothing shows through the top)
      oct(4.12, 0.05, 17.36, 0x3b3330);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        p.add(rod(V(twX + Math.sin(a) * 3.62, 14.97, twZ + Math.cos(a) * 3.62), V(twX + Math.sin(a) * 4.15, 17.42, twZ + Math.cos(a) * 4.15), 0.12), 0x2d3034);
      }
      oct(4.9, 0.32, 17.42, 0x5a5856, 4.6);
      oct(3.2, 0.5, 17.74, 0x6a6866);
      // The walkway's rail, on posts at the corners
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        p.up(0.05, 1.0, 0.05, twX + Math.sin(a) * 3.98, 14.35, twZ + Math.cos(a) * 3.98, GALV);
      }
      for (const y of [15.35, 14.85]) p.add(new THREE.TorusGeometry(3.98, 0.03, 4, 8).rotateX(Math.PI / 2).translate(twX, y, twZ), GALV);
      // On the roof: the beacon on its short mast, two whip antennas
      p.cyl(0.05, 0.06, 1.0, 8, twX, 18.24, twZ, GALV);
      p.add(new THREE.SphereGeometry(0.16, 12, 8).translate(twX, 19.32, twZ), 0xff3a20, 'glow');
      for (const [dx, dz, h] of [[1.6, 0.8, 3.2], [-1.4, -1.2, 2.4]] as const) p.cyl(0.025, 0.04, h, 6, twX + dx, 18.24, twZ + dz, 0x2b2d30);
      // The radar: a tapering lattice mast, its platform, the turntable; the antenna turns on top (its own meshes)
      const rx = twX + 9;
      const rz = twZ + 1;
      const H = 7.6;
      this.colliders.push({ box: new THREE.Box3(V(rx - 0.8, 0, rz - 0.8), V(rx + 0.8, H, rz + 0.8)) });
      const leg = (k: number, sx: number, sz: number): THREE.Vector3 => V(rx + sx * (0.75 - 0.5 * k), H * k, rz + sz * (0.75 - 0.5 * k));
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
      for (const [sx, sz] of corners) p.add(rod(leg(0, sx, sz), leg(1, sx, sz), 0.1), GALV);
      for (let s = 0; s < 4; s++) {
        const k0 = s / 4;
        const k1 = (s + 1) / 4;
        for (let c = 0; c < 4; c++) {
          const a = corners[c];
          const b = corners[(c + 1) % 4];
          p.add(rod(leg(k0, a[0], a[1]), leg(k1, b[0], b[1]), 0.05), GALV);
          p.add(rod(leg(k0, b[0], b[1]), leg(k1, a[0], a[1]), 0.05), GALV);
          p.add(rod(leg(k1, a[0], a[1]), leg(k1, b[0], b[1]), 0.06), GALV);
        }
      }
      p.up(1.1, 0.1, 1.1, rx, H, rz, 0x5d6066);
      p.cyl(0.32, 0.36, 0.4, 14, rx, H + 0.1, rz, 0x3a3d42);
      p.into(kit, I);
      // The antenna: a wide curved reflector off its pedestal, braced, the feed horn out in front on its arm
      const head = new Bake();
      p.cyl(0.18, 0.22, 0.5, 10, 0, 0, 0, 0x3a3d42);
      p.add(arcSlab(2.4, 2.47, 0, 1.1, 0.8, 14).translate(0, 0.05, -2.2), 0xe8e8e4);
      for (const s of [-1, 1]) p.add(rod(V(0, 0.42, 0), V(s * 1.0, 0.55, -2.2 + Math.sqrt(2.4 * 2.4 - 1)), 0.06), 0x8d8f93);
      p.add(rod(V(0, 0.45, 0), V(0, 0.75, -1.15), 0.07), 0x8d8f93);
      p.up(0.22, 0.3, 0.3, 0, 0.62, -1.15, 0x5d6066);
      p.into(head, I);
      radar.position.set(rx, H + 0.5, rz);
      bakeInto(head, radar, true);
      G.add(radar);
      const red = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      red.scale.setScalar(3);
      red.position.set(twX, 19.32, twZ);
      G.add(red);
    }

    // ---- The windsock on its pole by the runway: the sock's mouth on a hoop, the hoop on a swivel arm off the
    // pole's head (so the pole doesn't run up through the sock), a red lamp on top
    const windsock = new THREE.Group();
    // (out past where her wingtip sweeps, z ±28.6, as she rolls by)
    windsock.position.set(-30, 0, 38);
    G.add(windsock);
    const poleMat = this.mat(0xdedede, 0.5, 0.35);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6.3, 8), poleMat);
    pole.position.y = 3.15;
    pole.castShadow = true;
    windsock.add(pole);
    const sockG = new THREE.Group();
    sockG.position.y = 5.8;
    windsock.add(sockG);
    const hoopX = -0.5;
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.022, 6, 20), poleMat);
    hoop.rotation.y = Math.PI / 2;
    hoop.position.x = hoopX;
    sockG.add(hoop);
    for (const y of [-0.37, 0.37]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, -hoopX, 6), poleMat);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(hoopX / 2, y, 0);
      sockG.add(arm);
    }
    for (let i = 0; i < 5; i++) {
      // (rotated onto −X its top end is the far one, so that's the narrower)
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.31 - i * 0.05, 0.36 - i * 0.05, 0.62, 14, 1, true), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xffffff : 0xff5a1a, roughness: 0.8, side: THREE.DoubleSide }));
      seg.rotation.z = Math.PI / 2;
      seg.position.x = hoopX - 0.31 - i * 0.62;
      seg.castShadow = true;
      sockG.add(seg);
    }
    p.up(0.5, 0.06, 0.5, -30, 0, 38, 0x5d6066);
    p.add(new THREE.SphereGeometry(0.09, 10, 8).translate(-30, 6.38, 38), 0xff3a20, 'glow');
    p.into(kit, I);

    // ---- Ground kit: the airstair truck at the jet's door, a fuel bowser, a tug and its carts, the follow-me car
    const jet = dressJet(this.glow);
    jet.root.position.set(JET_AT.x, JET_RIDE, JET_AT.z);
    jet.root.rotation.y = Math.PI / 2;
    jet.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
    });
    G.add(jet.root);
    // (the door's sill, in the world)
    jet.root.updateMatrixWorld(true);
    const doorLocal = V(-jet.craft.radius - 0.1, -0.95, -jet.craft.length / 2 + 9.0);
    const stairTop = doorLocal.clone().applyMatrix4(jet.root.matrixWorld);
    const stairFoot = V(stairTop.x, 0, stairTop.z + 8.4);
    // The airstair: its own meshes (it drives off), its beacon's glow riding on it
    const stairTruck = new THREE.Group();
    {
      const own = new Bake();
      const beacon = airstairTruck(p, stairTop.y, 8.4);
      p.into(own, I);
      bakeInto(own, stairTruck, true);
      amber(beacon, 1.8, stairTruck);
    }
    stairTruck.position.set(stairTop.x, 0, stairTop.z + 0.2);
    G.add(stairTruck);
    const at = (x: number, z: number, yaw: number): THREE.Matrix4 => new THREE.Matrix4().compose(V(x, 0, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(1, 1, 1));
    /** A prop's footprint (−w..w across, z0..z1 along, in its own frame) made solid as a few boxes down its length. */
    const solid = (m: THREE.Matrix4, w: number, z0: number, z1: number, h: number): void => {
      const n = Math.max(1, Math.ceil((z1 - z0) / (w * 2)));
      for (let i = 0; i < n; i++) {
        const c = V(0, 0, z0 + ((i + 0.5) / n) * (z1 - z0)).applyMatrix4(m);
        const r = Math.max(w, (z1 - z0) / n / 2) * 0.9;
        this.colliders.push({ box: new THREE.Box3(V(c.x - r, 0, c.z - r), V(c.x + r, h, c.z + r)) });
      }
    };
    // The bowser on the apron's north-east corner
    const mb = at(88, -30, 0.4);
    fuelBowser(p);
    p.into(kit, mb);
    amber(V(0, 2.67, -3.35).applyMatrix4(mb), 2.2);
    solid(mb, 1.3, -4.3, 4.5, 3.3);
    // The tug and its train of carts, nose west, parked well south of the runway (clear of his view down it)
    const mt = at(22, 42, Math.PI / 2 - 0.1);
    baggageTug(p);
    p.into(kit, mt);
    amber(V(0, 2.15, 0.34).applyMatrix4(mt), 1.8);
    [11, 23, 37].forEach((seed, i) => {
      baggageCart(p, seed);
      p.into(kit, mt.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, 4.1 + i * 4.5)));
    });
    solid(mt, 0.85, -1.4, 4.1 + 2 * 4.5 + 1.6, 2.1);
    // The follow-me car, out by the tower
    const mf = at(-6, -34, 1.4 - Math.PI / 2);
    amber(followMeSuv(kit, p, mf).applyMatrix4(mf), 2.0);
    solid(mf, 1.0, -2.4, 2.4, 1.9);
    bakeInto(kit, G, true);

    // ---- Lights: the low sun, a cool sky fill, a warm flare where the sun sits
    const sun = new THREE.DirectionalLight(0xffb27a, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -70;
    sc.right = 70;
    sc.top = 70;
    sc.bottom = -70;
    sc.near = 10;
    sc.far = 900;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.06;
    G.add(sun, sun.target);
    const hemi = new THREE.HemisphereLight(0x8ea4d6, 0x6a4a3c, 0.75);
    G.add(hemi);
    const sunFlare = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffb070, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, fog: false, transparent: true, opacity: 0.85 }));
    sunFlare.scale.setScalar(1400);
    sunFlare.position.copy(SUN).multiplyScalar(8000);
    G.add(sunFlare);

    // ---- Cloud: scattered under the roof (lit pink from below), a broken deck high above, banks on the horizon
    const lowClouds = new DawnClouds(-150, 60, 520, 2600, 3, { x: -110, z: 0, r: 420 }, 0.9);
    const highClouds = new DawnClouds(HIGH_CLOUD.y, HIGH_CLOUD.thick, 900, 2400, 7, null, 1.0);
    G.add(lowClouds.mesh, highClouds.mesh);
    const tr = traffic(this.glow);
    G.add(tr.group);

    return {
      group: G,
      colliders: this.colliders,
      shootables: this.shootables,
      glassPanes: [],
      start: { pos: V(shX + 1.4, 0, shZ - 0.0), yaw: Math.PI / 2 },
      door,
      jet,
      stairTruck,
      city: C.group,
      aviation: C.aviation,
      lowClouds,
      highClouds,
      traffic: tr,
      sun,
      hemi,
      sunFlare,
      rabbit,
      ambers,
      windsock,
      radar,
      stairTop,
      stairFoot
    };
  }

  private lightRow(body: THREE.BufferGeometry, at: THREE.Vector3[], color: number, size: number): void {
    const im = new THREE.InstancedMesh(body, new THREE.MeshBasicMaterial({ color }), at.length);
    const m = new THREE.Matrix4();
    at.forEach((p, i) => im.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
    this.group.add(im);
    const pos: number[] = [];
    for (const p of at) pos.push(p.x, 0.32, p.z);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ color, size, map: this.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    pts.frustumCulled = false;
    this.group.add(pts);
  }

  /** The runway's paint: edge lines, the centreline's dashes, the piano keys at each end, its numbers. */
  private runwayPaint(): void {
    const parts: THREE.BufferGeometry[] = [];
    const strip = (x0: number, x1: number, z0: number, z1: number): void => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      g.rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, 0.012, (z0 + z1) / 2);
      parts.push(g);
    };
    const a = ROOF.x0 + 12;
    const b = ROOF.x1 - 12;
    strip(a, b, -16.4, -15.6);
    strip(a, b, 15.6, 16.4);
    for (let x = a + 40; x < b - 40; x += 36) strip(x, x + 20, -0.45, 0.45);
    for (const end of [a + 2, b - 16]) for (let z = -14; z <= 14; z += 3.6) strip(end, end + 14, z - 0.9, z + 0.9);
    // Touchdown zone bars
    for (const x of [a + 80, b - 95]) for (const z of [-9, -6, 6, 9]) strip(x, x + 16, z - 0.6, z + 0.6);
    const paint = new THREE.Mesh(mergeGeometries(parts, false)!, new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    paint.receiveShadow = true;
    this.group.add(paint);
    // The numbers: 27 for the way she goes, 09 the other way
    for (const [txt, x, rot] of [['27', b - 30, Math.PI / 2], ['09', a + 30, -Math.PI / 2]] as const) {
      const t = textTex([txt], 'rgba(0,0,0,0)', '#e9e6dc', 256, 256, 210);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
      m.rotation.set(-Math.PI / 2, 0, rot);
      m.position.set(x, 0.014, 0);
      this.group.add(m);
    }
    // A big yellow H on the apron by the tower: the helipad
    const h = textTex(['H'], 'rgba(0,0,0,0)', '#f0c43a', 256, 256, 220);
    const hp = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ map: h, transparent: true, roughness: 0.7, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }));
    hp.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
    hp.position.set(-40, 0.014, -36);
    this.group.add(hp);
    const ring = new THREE.Mesh(new THREE.RingGeometry(9, 9.6, 48), new THREE.MeshStandardMaterial({ color: 0xf0c43a, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(-40, 0.013, -36);
    this.group.add(ring);
  }
}

// =============================================================== textures and props

function noiseCanvas(w: number, h: number, base: string, spots: number, a: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < spots; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * a})`;
    const s = 1 + Math.random() * 3;
    g.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
  return c;
}

function concreteTex(): THREE.CanvasTexture {
  const c = noiseCanvas(256, 256, '#8f8c88', 5000, 0.12);
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(40,38,36,0.35)';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function asphaltTex(): THREE.CanvasTexture {
  const c = noiseCanvas(256, 256, '#3c3d40', 9000, 0.18);
  const g = c.getContext('2d')!;
  // Rubber laid down by the wheels, darker along the middle
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0.3, 'rgba(0,0,0,0)');
  grd.addColorStop(0.5, 'rgba(0,0,0,0.18)');
  grd.addColorStop(0.7, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function netTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 3;
  for (let i = 0; i <= 64; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i, 64);
    g.moveTo(0, i);
    g.lineTo(64, i);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(40, 2);
  return t;
}

function textTex(lines: string[], bg: string, fg: string, w: number, h: number, size = 0): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fs = size || Math.floor(h * 0.5);
  g.font = `bold ${fs}px Arial`;
  lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * fs * 1.1));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * A curved slab: the part of a thick ring (radii rIn..rOut, y0..y1 high) within `half` either side of +Z, round
 * the origin; built of n closed boxes, so it reads solid from any side.
 */
function arcSlab(rIn: number, rOut: number, y0: number, y1: number, half: number, n = 12): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const r = (rIn + rOut) / 2;
  const step = (2 * half) / n;
  const w = 2 * rOut * Math.sin(step / 2) + 0.004;
  for (let i = 0; i < n; i++) {
    const a = -half + (i + 0.5) * step;
    parts.push(box(w, y1 - y0, rOut - rIn, r * Math.sin(a), (y0 + y1) / 2, r * Math.cos(a), 0, a, 0));
  }
  return mergeGeometries(parts, false)!;
}
