import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Collider } from './OfficeLevelBuilder';
import type { BreakableGlass } from './BreakableGlass';
import { bossWidebody, airliner, exhaustTrail, type Aircraft } from './Level19Sky';

/**
 * Level 18 part 2 — the roof of the Collective's tower at sunrise: its own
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

const SKY_GLSL = /* glsl */ `
  uniform vec3 uSun;
  varying vec3 vDir;
  vec3 dawn(vec3 d) {
    float h = d.y;
    float sd = max(dot(d, uSun), 0.0);
    // Round the horizon: the low sun's side warm, round to cool rose and lilac away from it
    float toward = dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))) * 0.5 + 0.5;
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
    col = mix(col, vec3(0.62, 0.42, 0.36), smoothstep(0.0, -0.08, h));
    // The disc itself
    col += vec3(1.0, 0.86, 0.62) * smoothstep(0.9993, 0.99975, sd) * 14.0;
    return col;
  }
`;

function skyDome(): THREE.Mesh {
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

function city(): { group: THREE.Group; aviation: THREE.InstancedMesh } {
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
    const h = (40 + Math.pow(rnd(), 2.4) * 330) * near;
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
  for (let v = 0; v < 4; v++) {
    const ox = (v % 2) * S;
    const oy = Math.floor(v / 2) * S;
    for (let i = 0; i < 46; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.pow(rnd(), 0.7) * S * 0.3;
      const x = ox + S / 2 + Math.cos(a) * rr;
      const y = oy + S * 0.52 + Math.sin(a) * rr * 0.6 - rnd() * S * 0.06;
      const r = S * (0.08 + rnd() * 0.13) * (1 - rr / (S * 0.45));
      const grd = g.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, 'rgba(255,255,255,0.55)');
      grd.addColorStop(0.55, 'rgba(255,255,255,0.28)');
      grd.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grd;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  }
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

  constructor(y: number, thick: number, count: number, spread: number, seed: number, hole: { x: number; z: number; r: number } | null, size = 1) {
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
    const nc = Math.max(6, Math.floor(count / 14));
    const centres: [number, number, number][] = [];
    for (let i = 0; i < nc; i++) {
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
          float a = texture2D(uMap, vUv).a;
          if (a < 0.01) discard;
          vec3 lit = vec3(1.0, 0.8, 0.62);
          vec3 shade = vec3(0.52, 0.45, 0.6);
          vec3 col = mix(shade, lit, clamp(vShade, 0.0, 1.0));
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
  /** Where the engines blow, plane-local. */
  exhausts: THREE.Vector3[];
}

/** The ladder's rungs and how far apart. */
const RUNGS = 7;
const RUNG_GAP = 0.3;
/** The hold's hatch, plane-local: aft of the wing, under the galley. */
export const HATCH_Z = 15;

function dressJet(glow: THREE.Texture): DressedJet {
  const craft = bossWidebody();
  const root = craft.group;
  root.name = 'boss jet';
  const R = craft.radius;
  const L = craft.length;
  const S = craft.span;
  const ride = JET_RIDE;
  const groundY = -ride;
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9bec4, roughness: 0.35, metalness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.6, metalness: 0.4 });
  const tyre = new THREE.MeshStandardMaterial({ color: 0x101112, roughness: 0.92 });
  const hub = new THREE.MeshStandardMaterial({ color: 0x8d9298, roughness: 0.4, metalness: 0.7 });
  const bay = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
  const navy = new THREE.MeshStandardMaterial({ color: 0x15264a, roughness: 0.4, metalness: 0.25 });

  // ---- The gear: the nose leg under the flight deck, the two mains under the wing roots
  const gear: Gear[] = [];
  const leg = (x: number, z: number, topY: number, twin: boolean, axis: THREE.Vector3): Gear => {
    const g = new THREE.Group();
    g.position.set(x, topY, z);
    root.add(g);
    const len = topY - groundY - (twin ? 0.62 : 0.5);
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(twin ? 0.2 : 0.14, twin ? 0.22 : 0.16, len, 12), metal);
    strut.position.y = -len / 2;
    g.add(strut);
    const oleo = new THREE.Mesh(new THREE.CylinderGeometry(twin ? 0.15 : 0.11, twin ? 0.15 : 0.11, 0.7, 12), new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.15, metalness: 1 }));
    oleo.position.y = -len + 0.35;
    g.add(oleo);
    // (a drag brace raked forward up into the bay)
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, len * 0.75, 8), dark);
    brace.position.set(0, -len * 0.4, -len * 0.25);
    brace.rotation.x = 0.55;
    g.add(brace);
    const wheels: THREE.Mesh[] = [];
    const r = twin ? 0.62 : 0.5;
    const axles = twin ? [-0.75, 0.75] : [0];
    if (twin) {
      const truck = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 1.9), dark);
      truck.position.y = -len;
      g.add(truck);
    }
    for (const az of axles)
      for (const sx of [-1, 1]) {
        const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.42, 22), tyre);
        w.rotation.z = Math.PI / 2;
        w.position.set(sx * (twin ? 0.42 : 0.3), -len, az);
        g.add(w);
        const h = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.52, r * 0.52, 0.44, 14), hub);
        h.rotation.z = Math.PI / 2;
        h.position.copy(w.position);
        g.add(h);
        wheels.push(w);
      }
    const out: Gear = { leg: g, up: 0, axis, wheels };
    gear.push(out);
    // The bay it goes up into, a dark recess on the belly
    const b = new THREE.Mesh(new THREE.BoxGeometry(twin ? 1.4 : 0.9, 0.05, twin ? 3.0 : 2.2), bay);
    b.position.set(x, topY + 0.05, z);
    root.add(b);
    return out;
  };
  leg(0, -L / 2 + 6.2, -R * 0.86, false, V(1, 0, 0));
  for (const sx of [-1, 1]) leg(sx * 3.1, craft.wingZ + 3.6, -R * 0.62, true, V(0, 0, -sx));

  // ---- The front left door, just aft of the flight deck: the dark of the doorway, the door swung out forward against the skin
  const doorZ = -L / 2 + 9;
  const doorway = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.95, 1.08), new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 1, emissive: 0x2a1c10, emissiveIntensity: 0.4 }));
  doorway.position.set(-R + 0.06, -0.05, doorZ);
  root.add(doorway);
  const hinge = new THREE.Group();
  hinge.position.set(-R - 0.02, -0.05, doorZ - 0.54);
  root.add(hinge);
  const panel = new THREE.Group();
  hinge.add(panel);
  const pm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.95, 1.08), new THREE.MeshStandardMaterial({ color: 0xf4f4f1, roughness: 0.38, metalness: 0.25 }));
  pm.position.set(0, 0, 0.54);
  panel.add(pm);
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.05, 1.08), navy);
  seam.position.set(0, -0.52, 0.54);
  panel.add(seam);
  const win = new THREE.Mesh(new THREE.CircleGeometry(0.13, 16), new THREE.MeshStandardMaterial({ color: 0x0c131b, roughness: 0.06, metalness: 0.85 }));
  win.rotation.y = -Math.PI / 2;
  win.position.set(-0.06, 0.35, 0.54);
  panel.add(win);
  const door = {
    panel,
    set(k: number): void {
      // Out from the skin and round forward against it
      hinge.rotation.y = -k * 1.75;
      panel.position.x = -k * 0.12;
    }
  };
  door.set(1);

  // ---- The hold's hatch aft of the wings, hanging open, and the little ladder out of it
  const hatchY = -R - 0.01;
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.3), new THREE.MeshStandardMaterial({ color: 0x060708, roughness: 1, side: THREE.DoubleSide }));
  hole.rotation.x = Math.PI / 2;
  hole.position.set(0, hatchY, HATCH_Z);
  root.add(hole);
  const flap = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.05, 1.3), navy);
  flap.geometry.translate(0, 0, 0.65);
  flap.position.set(0, hatchY, HATCH_Z + 0.65);
  flap.rotation.x = 1.3;
  root.add(flap);
  const rungMat = new THREE.MeshStandardMaterial({ color: 0xd2d6da, roughness: 0.3, metalness: 0.85 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x2b2a27, roughness: 0.9 });
  const links: THREE.Group[] = [];
  const top = new THREE.Group();
  top.position.set(0, hatchY, HATCH_Z);
  root.add(top);
  let parent: THREE.Object3D = top;
  for (let i = 0; i < RUNGS; i++) {
    const link = new THREE.Group();
    link.position.y = i === 0 ? 0 : -RUNG_GAP;
    parent.add(link);
    for (const sx of [-1, 1]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, RUNG_GAP, 5), ropeMat);
      rope.position.set(sx * 0.24, -RUNG_GAP / 2, 0);
      link.add(rope);
    }
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.52, 8), rungMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.y = -RUNG_GAP;
    link.add(rung);
    links.push(link);
    parent = link;
  }
  const bottom = new THREE.Object3D();
  bottom.position.y = -RUNG_GAP;
  parent.add(bottom);
  // What the grabber's aimed at: the ladder's lower half, a bit fat (it's moving)
  const hit = new THREE.Mesh(new THREE.BoxGeometry(0.9, RUNGS * RUNG_GAP * 0.7, 0.5), new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.y = -RUNGS * RUNG_GAP * 0.6;
  top.add(hit);

  // ---- Lights: red beacons top and bottom, white strobes on the wingtips and tail, nav lights, landing lights
  const sprite = (color: number, size: number, at: THREE.Vector3): THREE.Sprite => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true }));
    s.scale.setScalar(size);
    s.position.copy(at);
    root.add(s);
    return s;
  };
  const bulb = (color: number, at: THREE.Vector3): void => {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color }));
    b.position.copy(at);
    root.add(b);
  };
  const tipY = -R * 0.55 + (S / 2) * 0.09 + 0.15;
  const tipZ = craft.wingZ + S * 0.2 + 0.4;
  const beacons = [sprite(0xff2410, 3.2, V(0, R + 0.12, -2)), sprite(0xff2410, 3.2, V(0, -R - 0.12, 4))];
  bulb(0xff3a20, V(0, R + 0.06, -2));
  bulb(0xff3a20, V(0, -R - 0.06, 4));
  const strobes = [sprite(0xffffff, 5, V(-S / 2 + 0.1, tipY, tipZ)), sprite(0xffffff, 5, V(S / 2 - 0.1, tipY, tipZ)), sprite(0xffffff, 3.5, V(0, R * 0.9, L / 2 + 0.2))];
  // (red to port — his left, −x — and green to starboard, steady)
  sprite(0xff2a1a, 2.4, V(-S / 2 + 0.05, tipY, tipZ - 0.4));
  sprite(0x2aff6a, 2.4, V(S / 2 - 0.05, tipY, tipZ - 0.4));
  bulb(0xff2a1a, V(-S / 2 + 0.05, tipY, tipZ - 0.4));
  bulb(0x2aff6a, V(S / 2 - 0.05, tipY, tipZ - 0.4));
  const landing = [sprite(0xfff6e2, 3.4, V(-R - 0.6, -R * 0.5, craft.wingZ - 2.2)), sprite(0xfff6e2, 3.4, V(R + 0.6, -R * 0.5, craft.wingZ - 2.2)), sprite(0xfff6e2, 2.2, V(0, -R * 0.86 - 1.4, -L / 2 + 6.6))];
  const taxi = new THREE.SpotLight(0xfff1d8, 0, 90, 0.42, 0.6, 1.4);
  taxi.position.set(0, -R * 0.86 - 1.4, -L / 2 + 6.4);
  taxi.target.position.set(0, groundY, -L / 2 - 30);
  root.add(taxi, taxi.target);

  return { craft, root, gear, door, ladder: { links, bottom, hit, top }, beacons, strobes, taxi, landing, exhausts: craft.exhausts };
}

/** The jet's lights blinking, its ladder swinging (in the wind of `speed` m/s, `sway` 0..1 how hard it's thrown about). */
export function animateJet(J: DressedJet, time: number, dt: number, speed: number, sway: number): void {
  const beat = time % 1.2;
  for (const b of J.beacons) (b.material as THREE.SpriteMaterial).opacity = Math.max(0, 1 - beat / 0.22);
  const sb = time % 1.4;
  for (const s of J.strobes) s.visible = sb < 0.05 || (sb > 0.12 && sb < 0.17);
  // The ladder: streaming back in the slipstream as she picks up speed, and flailing
  const back = Math.min(1.1, speed * speed * 0.0016);
  J.ladder.links.forEach((l, i) => {
    const w = Math.sin(time * (2.2 + i * 0.35) + i * 0.9) * (0.05 + sway * 0.22);
    l.rotation.x = (i === 0 ? back : back * 0.08) + w;
    l.rotation.z = Math.sin(time * 1.7 + i) * (0.03 + sway * 0.12);
  });
  for (const g of J.gear) {
    g.leg.rotation.set(0, 0, 0);
    g.leg.rotateOnAxis(g.axis, g.up * Math.PI * 0.5);
    for (const w of g.wheels) w.rotation.x += speed * dt / 0.6;
  }
  void dt;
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
    const net = new THREE.Mesh(new THREE.PlaneGeometry(ROOF.z1 - ROOF.z0, 4), new THREE.MeshStandardMaterial({ color: 0x2a2a2a, roughness: 1, transparent: true, opacity: 0.5, map: netTex(), side: THREE.DoubleSide, depthWrite: false }));
    net.rotation.set(-1.1, Math.PI / 2, 0);
    net.position.set(ROOF.x0 - 1.5, -0.8, 0);
    G.add(net);
    // The approach lights off the west end, out on struts over the drop, and the end's red bar
    const struts = this.mat(0x2b2d30, 0.6, 0.6);
    for (let i = 1; i <= 5; i++) {
      const x = ROOF.x0 - i * 9;
      this.box(1.2, 0.2, 18, x, -0.3, 0, struts, false, false);
      this.box(0.3, 9, 0.3, x, -5, 0, struts, false, false);
    }

    // ---- Runway lights: white along the edges, green at the east threshold, red across the west end; the rabbit's strobes on the approach struts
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
    const rabbit: THREE.Sprite[] = [];
    for (let i = 1; i <= 5; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      s.scale.setScalar(4);
      s.position.set(ROOF.x0 - i * 9, 0.2, 0);
      G.add(s);
      rabbit.push(s);
    }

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
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.15, 1.1), this.mat(0x5b6168, 0.45, 0.6));
    leaf.position.set(0, 1.075, 0.55);
    leaf.castShadow = true;
    door.add(leaf);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.8), this.mat(0xd6d9dc, 0.3, 0.9));
    bar.position.set(-0.07, 1.05, 0.55);
    door.add(bar);
    // The aircon plant and vents beside it
    for (let i = 0; i < 3; i++) this.box(3.2, 1.8, 2.2, 76 + i * 4, 0.9, 44, this.mat(0x9a9893, 0.6, 0.3), true);
    for (let i = 0; i < 3; i++) {
      const fan = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.08, 20), this.mat(0x1c1d1f, 0.6, 0.5));
      fan.position.set(76 + i * 4, 1.84, 44);
      G.add(fan);
    }

    // ---- The control tower on the north side: a column, the glass cab on top, its beacon
    const twX = -70;
    const twZ = -44;
    this.box(4, 14, 4, twX, 7, twZ, this.mat(0x7c7a78, 0.85), true);
    const cab = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 3.4, 3.2, 8), new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.08, metalness: 0.9, emissive: 0x3a2210, emissiveIntensity: 0.4 }));
    cab.position.set(twX, 15.6, twZ);
    G.add(cab);
    this.box(9, 0.4, 9, twX, 17.4, twZ, this.mat(0x5a5856, 0.8));
    const ambers: THREE.Sprite[] = [];
    const amber = (at: THREE.Vector3, size: number): void => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffa21a, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      s.scale.setScalar(size);
      s.position.copy(at);
      G.add(s);
      ambers.push(s);
    };
    const red = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff2a1a, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    red.scale.setScalar(3);
    red.position.set(twX, 18.6, twZ);
    G.add(red);
    // The radar on a mast beside it
    this.box(0.4, 8, 0.4, twX + 9, 4, twZ + 1, struts);
    this.box(4.5, 0.6, 0.3, twX + 9, 8.3, twZ + 1, this.mat(0xe8e8e4, 0.5));

    // ---- The windsock on its pole by the runway
    const windsock = new THREE.Group();
    windsock.position.set(-30, 0, 28);
    G.add(windsock);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 6, 8), this.mat(0xdedede, 0.5, 0.5));
    pole.position.y = 3;
    windsock.add(pole);
    const sockG = new THREE.Group();
    sockG.position.y = 5.8;
    windsock.add(sockG);
    for (let i = 0; i < 5; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.36 - i * 0.05, 0.31 - i * 0.05, 0.62, 12, 1, true), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xffffff : 0xff5a1a, roughness: 0.8, side: THREE.DoubleSide }));
      seg.rotation.z = Math.PI / 2;
      seg.position.x = -0.32 - i * 0.62;
      sockG.add(seg);
    }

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
    const stairTruck = airstair(stairTop.y, 8.4);
    stairTruck.position.set(stairTop.x, 0, stairTop.z + 0.2);
    G.add(stairTruck);
    const bowser = tanker();
    bowser.position.set(88, 0, -30);
    bowser.rotation.y = 0.4;
    G.add(bowser);
    this.colliders.push({ box: new THREE.Box3(V(82, 0, -34), V(94, 3.2, -26)) });
    const tug = bagTrain();
    tug.position.set(30, 0, 30);
    tug.rotation.y = -0.15;
    G.add(tug);
    this.colliders.push({ box: new THREE.Box3(V(27, 0, 28), V(46, 1.8, 32.5)) });
    const follow = followMe();
    follow.position.set(-6, 0, -34);
    follow.rotation.y = 1.4;
    G.add(follow);
    amber(V(-6, 2.0, -34), 2.6);
    amber(V(stairTruck.position.x - 1.2, 2.8, stairTruck.position.z + 9.4), 2.2);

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

const sm = (color: number, rough = 0.6, metal = 0.2): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function wheelsUnder(g: THREE.Group, xs: number[], zs: number[], r = 0.42): void {
  const tyre = sm(0x111214, 0.95, 0);
  for (const x of xs)
    for (const z of zs) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.3, 16), tyre);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, r, z);
      g.add(w);
    }
}

function shade(g: THREE.Group): THREE.Group {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });
  return g;
}

/** The airstair truck: a cab and a flatbed, the stairs up off it to `top` metres, `run` metres long, rails each side; along −z up to the door. */
function airstair(top: number, run: number): THREE.Group {
  const g = new THREE.Group();
  const white = sm(0xeceae4, 0.5, 0.2);
  const steel = sm(0x9aa0a6, 0.4, 0.8);
  // The truck under it
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, run + 3), sm(0x2a2c30, 0.7, 0.4));
  chassis.position.set(0, 0.85, run / 2 + 1.2);
  g.add(chassis);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.7, 1.9), white);
  cabin.position.set(0, 1.9, run + 2.0);
  g.add(cabin);
  const glass = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.7, 0.05), sm(0x1a2632, 0.1, 0.9));
  glass.position.set(0, 2.25, run + 1.04);
  g.add(glass);
  wheelsUnder(g, [-1.15, 1.15], [1.5, run + 1.6]);
  // The stairs: treads up a sloping stringer from the back of the truck to the door
  const steps = Math.ceil(top / 0.22);
  for (let i = 0; i < steps; i++) {
    const k = (i + 1) / steps;
    const tread = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.05, run / steps + 0.04), steel);
    tread.position.set(0, k * top, run * (1 - k) + 0.2);
    g.add(tread);
  }
  const len = Math.hypot(top, run);
  for (const sx of [-0.8, 0.8]) {
    const str = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.35, len), white);
    str.position.set(sx, top / 2, run / 2 + 0.2);
    str.rotation.x = Math.atan2(top, run);
    g.add(str);
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, len, 6), steel);
    rail.rotation.x = -(Math.PI / 2 - Math.atan2(top, run));
    rail.position.set(sx, top / 2 + 1.0, run / 2 + 0.2);
    g.add(rail);
    for (let k = 0.1; k <= 1.0; k += 0.3) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.0, 6), steel);
      post.position.set(sx, k * top + 0.5, run * (1 - k) + 0.2);
      g.add(post);
    }
  }
  // The platform at the top, its little canopy
  const plat = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.08, 1.2), steel);
  plat.position.set(0, top, -0.2);
  g.add(plat);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 1.6), white);
  canopy.position.set(0, top + 2.3, 0);
  g.add(canopy);
  return shade(g);
}

function tanker(): THREE.Group {
  const g = new THREE.Group();
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.2, 2.4), sm(0xe9e6df, 0.5, 0.2));
  cab.position.set(0, 1.6, -4.5);
  g.add(cab);
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 7.5, 20), sm(0xd8dadc, 0.35, 0.7));
  tank.rotation.x = Math.PI / 2;
  tank.position.set(0, 1.95, 0.6);
  g.add(tank);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1.27, 1.27, 0.5, 20), sm(0xc23a2a, 0.5, 0.2));
  band.rotation.x = Math.PI / 2;
  band.position.set(0, 1.95, 0.6);
  g.add(band);
  wheelsUnder(g, [-1.2, 1.2], [-4.3, 2.2, 3.4], 0.5);
  return shade(g);
}

function bagTrain(): THREE.Group {
  const g = new THREE.Group();
  const tug = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.2, 1.6), sm(0xe0b220, 0.6, 0.2));
  tug.position.set(0, 0.9, 0);
  g.add(tug);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 1.4), sm(0x222326, 0.8));
  seat.position.set(0.6, 1.9, 0);
  g.add(seat);
  wheelsUnder(g, [-1.0, 1.0], [-0.7, 0.7], 0.35);
  for (let i = 0; i < 3; i++) {
    const cart = new THREE.Group();
    cart.position.set(4 + i * 4.2, 0, 0);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 1.9), sm(0x4a4c50, 0.7, 0.5));
    bed.position.y = 0.6;
    cart.add(bed);
    for (let b = 0; b < 4; b++) {
      const bag = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.5), sm([0x2a2f3a, 0x5a3d2a, 0x1d1e22, 0x6b6e72][b], 0.85));
      bag.position.set(-1.1 + b * 0.75, 0.95, (b % 2 ? 0.3 : -0.3));
      bag.rotation.y = b * 0.4;
      cart.add(bag);
    }
    // (and the golf bag, of course)
    if (i === 1) {
      const golf = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.2, 1.2, 12), sm(0x0e2a5a, 0.5));
      golf.rotation.z = 1.2;
      golf.position.set(0.6, 1.3, 0.4);
      cart.add(golf);
    }
    wheelsUnder(cart, [-1.3, 1.3], [-0.8, 0.8], 0.26);
    g.add(cart);
  }
  return shade(g);
}

function followMe(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.0, 1.9), sm(0xf2c21b, 0.45, 0.3));
  body.position.y = 0.75;
  g.add(body);
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.7, 1.7), sm(0x1b1d22, 0.15, 0.8));
  top.position.set(-0.2, 1.55, 0);
  g.add(top);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.45, 1.6), new THREE.MeshStandardMaterial({ map: textTex(['FOLLOW ME'], '#111', '#f2c21b', 512, 128), roughness: 0.5 }));
  board.position.set(-0.4, 2.15, 0);
  g.add(board);
  wheelsUnder(g, [-1.4, 1.4], [-0.85, 0.85], 0.36);
  return shade(g);
}
