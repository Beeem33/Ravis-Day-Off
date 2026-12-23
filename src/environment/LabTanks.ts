import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import type { Collider } from './OfficeLevelBuilder';

/**
 * The laboratory's glass tanks, and what happens when somebody shoots one.
 *
 * A round through the glass below the fluid leaves a hole with cracks round
 * it, and the fluid comes out of that hole in a jet: as hard as the depth of
 * fluid over it pushes (Torricelli), so it reaches furthest at first, falls
 * short as the level drops, and dribbles and stops when the level is down to
 * the hole — and no further. Every hole runs on its own; the lowest one says
 * where the fluid ends up. What was hanging in the tank comes up to the
 * surface, rides down on it, and is set down on the bottom if it gets there.
 */

/** One tank, as the level builds it. */
export interface TankSpec {
  /** Its axis. */
  x: number;
  z: number;
  /** The glass (what a round hits), the fluid (a cylinder standing on its own origin, one unit tall). */
  glass: THREE.Mesh;
  fluid: THREE.Mesh;
  /** The glass's radius and the fluid's; the fluid's bottom and top; the cap's underside. */
  r: number;
  rf: number;
  y0: number;
  y1: number;
  cap: number;
  /** The plinth's top: how far out it goes, how high. */
  rim: { r: number; y: number };
  /** What's in it, where it hangs, how deep its middle sits when it floats, how far over it goes when it's set down. */
  body: THREE.Group;
  home: number;
  draft: number;
  lie: number;
  /** The tubes to it: from a point on it to a point on the cap (unit cylinders). */
  tubes: { mesh: THREE.Mesh; on: THREE.Vector3; top: THREE.Vector3 }[];
  color: THREE.Color;
}

interface Hole {
  y: number;
  /** Out through the glass, level. */
  out: THREE.Vector3;
  /** Its size against a rifle round's. */
  size: number;
  seed: number;
  /** Where its jet comes down, how long that takes; looked for again every so often. */
  land: THREE.Vector3;
  T: number;
  onRim: boolean;
  look: number;
  drops: number;
}

interface Tank {
  s: TankSpec;
  level: number;
  holes: Hole[];
  marks: THREE.InstancedMesh;
  surface: THREE.Mesh;
  line: THREE.Mesh;
  puddle: Puddle | null;
  near: Collider[];
  /** How fast it's going down, metres a second. */
  rate: number;
  vy: number;
  spin: number;
  /** Set down on the bottom, 0..1. */
  down: number;
  low: [number, number];
  high: number;
  phase: number;
  /** Gone through by a man: seconds since; which way it all went. */
  gone: number;
  out: THREE.Vector3;
}

/** A piece of a tank's glass, loose. */
interface Shard {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  w: THREE.Vector3;
  s: number;
  live: boolean;
}

const G = 9.8;
/** Metres a second the level falls for one rifle hole a metre under it. */
const LEAK = 0.125;
const MAX_HOLES = 64;
const MAX_JETS = 160;
const DROPS = 420;
const SHARDS = 130;
const PUDDLE = 4.6;

const smooth = (k: number): number => {
  const t = Math.min(1, Math.max(0, k));
  return t * t * (3 - 2 * t);
};

/** How loud it is running out over the floor, this long after. */
const go2 = (t: number): number => (t > 5 ? 0 : 1.2 * Math.max(0, 1 - t / 5));

// ------------------------------------------------------------------ the holes

/** A hole punched in thick glass: the black of it, the crushed white round it, cracks running off. */
function holeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  let s = 77;
  const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  g.translate(128, 128);
  g.lineCap = 'round';
  const n = 11;
  for (let i = 0; i < n; i++) {
    let a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.4;
    const len = 42 + r() * 74;
    let x = Math.cos(a) * 11;
    let y = Math.sin(a) * 11;
    for (let d = 11; d < len; d += 9) {
      a += (r() - 0.5) * 0.34;
      const nx = x + Math.cos(a) * 9;
      const ny = y + Math.sin(a) * 9;
      const k = 1 - d / len;
      g.strokeStyle = `rgba(236,250,248,${0.25 + 0.65 * k})`;
      g.lineWidth = 0.7 + 1.9 * k;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(nx, ny);
      g.stroke();
      // (one crack forking off another)
      if (r() < 0.22) {
        const b = a + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5);
        const l = 8 + r() * 16;
        g.lineWidth = 0.8;
        g.beginPath();
        g.moveTo(nx, ny);
        g.lineTo(nx + Math.cos(b) * l, ny + Math.sin(b) * l);
        g.stroke();
      }
      x = nx;
      y = ny;
    }
  }
  // Short arcs between them, where the glass flaked
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.28;
    g.strokeStyle = `rgba(230,246,244,${0.2 + r() * 0.3})`;
    g.lineWidth = 0.8 + r();
    g.beginPath();
    g.arc(0, 0, 18 + r() * 26, a, a + 0.25 + r() * 0.5);
    g.stroke();
  }
  // Crushed white round the lip of it, ragged
  for (let i = 0; i < 90; i++) {
    const a = r() * 6.28;
    const d = 8 + Math.pow(r(), 2) * 13;
    g.fillStyle = `rgba(244,252,250,${0.25 + r() * 0.5})`;
    g.beginPath();
    g.ellipse(Math.cos(a) * d, Math.sin(a) * d, 1.5 + r() * 3.4, 1 + r() * 2, a, 0, 6.28);
    g.fill();
  }
  g.fillStyle = 'rgba(4,10,9,0.96)';
  g.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * 6.283;
    const d = 7 + r() * 2.6;
    g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
  }
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ------------------------------------------------------------------ the puddle

let blot: HTMLCanvasElement | null = null;
function blotStamp(): HTMLCanvasElement {
  if (!blot) {
    blot = document.createElement('canvas');
    blot.width = blot.height = 64;
    const g = blot.getContext('2d')!;
    const l = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    l.addColorStop(0, 'rgba(255,255,255,1)');
    l.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    l.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = l;
    g.fillRect(0, 0, 64, 64);
  }
  return blot;
}

/** What's run out of one tank, on the floor round it: how deep it is kept in a small canvas. */
class Puddle {
  readonly mesh: THREE.Mesh;
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private uni = { uFlow: { value: 0 }, uTime: { value: 0 }, uTank: { value: new THREE.Vector4(0.45, 0.4, 2.3, 1) }, uGlow: { value: new THREE.Color() } };
  private dirty = false;
  private since = 0;
  /** What's gone into it. */
  got = 0;

  constructor(private x: number, private z: number, color: THREE.Color) {
    const c = document.createElement('canvas');
    c.width = c.height = 192;
    this.g = c.getContext('2d')!;
    this.g.fillStyle = '#000';
    this.g.fillRect(0, 0, 192, 192);
    this.g.globalCompositeOperation = 'lighter';
    this.tex = new THREE.CanvasTexture(c);
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.MeshStandardMaterial({
      color: color.clone().multiplyScalar(0.1),
      emissive: color.clone().multiplyScalar(0.018),
      roughness: 0.06,
      metalness: 0.1,
      alphaMap: this.tex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    this.uni.uGlow.value.copy(color);
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFloor;\nvarying vec3 vSee;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xy;\nvSee = (modelMatrix * vec4(position, 1.0)).xyz - cameraPosition;');
      sh.fragmentShader = sh.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec2 vFloor;
varying vec3 vSee;
uniform vec4 uTank;
uniform vec3 uGlow;
vec2 ripP = vec2(0.0);
float rimP = 0.0;
uniform float uFlow;
uniform float uTime;
float pH(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float pN(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pH(i), pH(i + vec2(1.0, 0.0)), f.x), mix(pH(i + vec2(0.0, 1.0)), pH(i + vec2(1.0, 1.0)), f.x), f.y); }`
        )
        .replace(
          '#include <alphamap_fragment>',
          `vec2 warpP = (vec2(pN(vFloor * 5.0 + 3.0), pN(vFloor * 5.0 + 71.0)) - 0.5) * 0.05 + (vec2(pN(vFloor * 17.0 + 13.0), pN(vFloor * 17.0 + 47.0)) - 0.5) * 0.016;
float deepP = texture2D(alphaMap, vAlphaMapUv + warpP).g + (pN(vFloor * 7.0 + 40.0) - 0.5) * 0.2 + (pN(vFloor * 23.0 + 9.0) - 0.5) * 0.07;
vec2 edgeP = abs(vFloor) / ${(PUDDLE / 2).toFixed(2)};
deepP *= 1.0 - smoothstep(0.86, 0.99, max(edgeP.x, edgeP.y));
rimP = 1.0 - smoothstep(0.27, 0.42, deepP);
diffuseColor.a *= smoothstep(0.26, 0.29, deepP) * mix(0.62, 1.0, smoothstep(0.3, 0.8, deepP));`
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
{
  // Its rounded edge, and the shiver over it while it's being fed
  vec2 wp = vFloor * 16.0;
  float a0 = pN(wp + uTime * 1.9);
  vec2 rp = vec2(pN(wp + vec2(0.35, 0.0) + uTime * 1.9) - a0, pN(wp + vec2(0.0, 0.35) + uTime * 1.9) - a0) * (0.06 + 0.55 * uFlow);
  ripP = rp;
  normal = normalize(normal + (viewMatrix * vec4(rp.x, 0.0, -rp.y, 0.0)).xyz);
}`
        )
        .replace(
          '#include <opaque_fragment>',
          `{
  // The tank stood in it, upside down: the lit fluid as high as it is now, over the dark of the plinth
  vec3 see = normalize(vSee);
  vec3 r = normalize(vec3(see.x + ripP.x * 0.5, abs(see.y) + 0.01, see.z - ripP.y * 0.5));
  vec2 f = vec2(vFloor.x, -vFloor.y);
  float qa = dot(r.xz, r.xz);
  float qb = dot(f, r.xz);
  float qc = dot(f, f) - uTank.x * uTank.x;
  float disc = qb * qb - qa * qc;
  float lit = 0.0;
  if (disc > 0.0 && qb < 0.0) {
    float y = r.y * (-qb - sqrt(disc)) / qa;
    lit = smoothstep(uTank.y - 0.02, uTank.y + 0.02, y) * (1.0 - smoothstep(uTank.z - 0.02, uTank.z + 0.02, y)) * smoothstep(0.0, 0.03, disc);
  }
  // and its light lying along the wet round it
  float haze = max(0.0, uTank.z - uTank.y) * 0.05 / (0.25 + dot(f, f));
  float fr = 0.1 + 0.9 * pow(1.0 - clamp(abs(see.y), 0.0, 1.0), 3.0);
  outgoingLight += uGlow * (lit * fr * 0.85 + haze * (0.35 + 0.65 * fr)) * uTank.w;
  outgoingLight += (uGlow * 0.5 + 0.5) * rimP * (0.012 + 0.09 * fr);
  diffuseColor.a = min(1.0, diffuseColor.a + lit * fr * 0.3);
}
#include <opaque_fragment>`
        );
    };
    mat.customProgramCacheKey = () => 'lab-puddle';
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(PUDDLE, PUDDLE), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(x, 0.008, z);
    this.mesh.renderOrder = 1;
  }

  /** Some of it landing at (x, z), `much` of it; it runs out further the more there is. */
  pour(x: number, z: number, much: number): void {
    this.got += much;
    const spread = 0.07 + 0.46 * Math.sqrt(Math.min(1, this.got));
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random()) * spread;
    const px = ((x + Math.cos(a) * d - this.x) / PUDDLE + 0.5) * 192;
    const py = ((z + Math.sin(a) * d - this.z) / PUDDLE + 0.5) * 192;
    const r = (0.1 + Math.random() * 0.16) * (192 / PUDDLE) * 1.5;
    this.g.globalAlpha = 0.24;
    this.g.drawImage(blotStamp(), px - r, py - r, r * 2, r * 2);
    this.dirty = true;
  }

  update(dt: number, flow: number, s: TankSpec, level: number): void {
    this.uni.uTank.value.set(s.rf, s.y0, level, 1);
    this.uni.uTime.value += dt;
    this.uni.uFlow.value += (Math.min(1, flow) - this.uni.uFlow.value) * Math.min(1, dt * 1.5);
    this.since += dt;
    if (this.dirty && this.since > 0.06) {
      this.tex.needsUpdate = true;
      this.dirty = false;
      this.since = 0;
    }
  }
}

// ------------------------------------------------------------------ all of them

export class LabTanks {
  readonly group = new THREE.Group();
  private tanks = new Map<TankSpec, Tank>();
  private t = 0;
  private jets: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private jetA: Record<'aO' | 'aV' | 'aP' | 'aC', THREE.InstancedBufferAttribute>;
  private jetN = 0;
  private drops: THREE.InstancedMesh;
  private drop = Array.from({ length: DROPS }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), s: 0, life: 0 }));
  private nextDrop = 0;
  private gout: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private shards: THREE.InstancedMesh;
  private shard: Shard[] = [];
  private shardsLive = false;
  private dropsLive = false;
  private sound: { set(k: number, near: number): void; stop(): void } | null = null;
  private static a = new THREE.Vector3();
  private static b = new THREE.Vector3();
  private static q = new THREE.Quaternion();
  private static m = new THREE.Matrix4();
  private static up = new THREE.Vector3(0, 1, 0);

  constructor(specs: TankSpec[], colliders: Collider[], private audio: AudioManager) {
    const hole = new THREE.MeshStandardMaterial({
      map: holeTexture(), emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0.05, transparent: true, roughness: 0.35, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1
    });
    const patches = new Map<number, THREE.BufferGeometry>();
    const v = new THREE.Vector3();
    specs.forEach((s, i) => {
      let patch = patches.get(s.r);
      if (!patch) {
        const a = 0.2 / s.r;
        patch = new THREE.CylinderGeometry(s.r + 0.004, s.r + 0.004, 0.2, 10, 1, true, -a / 2, a);
        patches.set(s.r, patch);
      }
      const marks = new THREE.InstancedMesh(patch, hole, MAX_HOLES);
      marks.count = 0;
      marks.visible = false;
      marks.frustumCulled = false;
      marks.position.set(s.x, 0, s.z);
      marks.renderOrder = 4;
      // The top of the fluid, once it's off the cap: the sheet of it, and the bright line where it meets the glass
      const surface = new THREE.Mesh(
        new THREE.CircleGeometry(s.rf - 0.002, 40),
        new THREE.MeshStandardMaterial({ color: s.color.clone().lerp(new THREE.Color(0xffffff), 0.25), emissive: s.color, emissiveIntensity: 0.4, transparent: true, opacity: 0.5, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false })
      );
      surface.rotation.x = -Math.PI / 2;
      surface.position.set(s.x, s.y1, s.z);
      surface.renderOrder = 3;
      surface.visible = false;
      const line = new THREE.Mesh(
        new THREE.TorusGeometry(s.rf, 0.006, 6, 48),
        new THREE.MeshBasicMaterial({ color: s.color.clone().lerp(new THREE.Color(0xffffff), 0.55), transparent: true, opacity: 0.55, depthWrite: false })
      );
      line.rotation.x = Math.PI / 2;
      line.position.copy(surface.position);
      line.renderOrder = 3;
      line.visible = false;
      this.group.add(marks, surface, line);
      // How far what's in it goes down and up from its middle: as it hangs, and as it lies
      // (it leans the way it's turned, so however it's turned it comes down on the same part of it)
      s.body.rotation.order = 'YXZ';
      const reach = (tilt: number): [number, number] => {
        let lo = 0;
        let hi = 0;
        const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tilt, 0, tilt * 0.3, 'YXZ'));
        s.body.updateMatrixWorld(true);
        const inv = s.body.matrixWorld.clone().invert();
        s.body.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          const p = m.geometry.attributes.position;
          const mm = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld).premultiply(e);
          for (let k = 0; k < p.count; k++) {
            v.fromBufferAttribute(p, k).applyMatrix4(mm);
            lo = Math.min(lo, v.y);
            hi = Math.max(hi, v.y);
          }
        });
        return [-lo, hi];
      };
      const hang = reach(0);
      const lying = reach(s.lie);
      const t: Tank = {
        s, level: s.y1, holes: [], marks, surface, line, puddle: null, rate: 0, vy: 0, spin: 0, down: 0,
        near: colliders.filter((c) => {
          const b = c.box;
          const own = b.min.x < s.x && b.max.x > s.x && b.min.z < s.z && b.max.z > s.z && b.max.y > 1;
          return !own && b.min.x < s.x + 3.5 && b.max.x > s.x - 3.5 && b.min.z < s.z + 3.5 && b.max.z > s.z - 3.5;
        }),
        low: [hang[0], lying[0]], high: hang[1], phase: i * 1.7, gone: -1, out: new THREE.Vector3(0, 0, -1)
      };
      this.tanks.set(s, t);
      this.fill(t);
    });

    // The jets: one tube, bent along each one's own fall in the shader
    const tube = new THREE.CylinderGeometry(1, 1, 1, 8, 26, true);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = tube.index;
    geo.setAttribute('position', tube.attributes.position);
    geo.setAttribute('uv', tube.attributes.uv);
    const at = (n: number): THREE.InstancedBufferAttribute => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX_JETS * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.jetA = { aO: at(3), aV: at(3), aP: at(4), aC: at(3) };
    for (const [k, a] of Object.entries(this.jetA)) geo.setAttribute(k, a);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uT: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 aO;
        attribute vec3 aV;
        attribute vec4 aP; // how long it falls, how thick, how hard it's running, seed
        attribute vec3 aC;
        uniform float uT;
        varying vec3 vN;
        varying vec3 vE;
        varying vec3 vC;
        varying float vS;
        varying float vPar;
        void main() {
          float s = uv.y;
          float t = s * aP.x;
          // (this much of the water left the hole then: what it's doing goes along with it)
          float par = uT - t;
          vec3 vel = aV + vec3(0.0, -9.8 * t, 0.0);
          vec3 c = aO + aV * t + vec3(0.0, -4.9 * t * t, 0.0);
          vec3 tan1 = normalize(vel);
          vec3 side = normalize(cross(tan1, vec3(0.31, 0.2, 0.93)));
          vec3 nor = cross(side, tan1);
          float loose = smoothstep(0.12, 1.0, s);
          c += (side * sin(par * 19.0 + aP.w) + nor * sin(par * 26.0 + aP.w * 2.0)) * 0.016 * loose * min(1.0, length(aV));
          float bead = sin(par * 71.0 + aP.w) * 0.5 + sin(par * 113.0 + aP.w * 3.0) * 0.5;
          float r = aP.y * clamp(sqrt((length(aV) + 0.7) / (length(vel) + 0.7)), 0.45, 1.0);
          r *= 1.0 + bead * (0.12 + 0.62 * loose);
          // Nearly done: it comes in drops
          r *= mix(smoothstep(0.1, 0.7, sin(par * 31.0 + aP.w)) , 1.0, smoothstep(0.05, 0.3, aP.z));
          vec2 d = normalize(position.xz);
          vec3 n = side * d.x + nor * d.y;
          vec4 mv = viewMatrix * vec4(c + n * r, 1.0);
          vN = (viewMatrix * vec4(n, 0.0)).xyz;
          vE = -mv.xyz;
          vC = aC;
          vS = s;
          vPar = par;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vE;
        varying vec3 vC;
        varying float vS;
        varying float vPar;
        void main() {
          vec3 e = normalize(vE);
          vec3 n = normalize(vN);
          if (dot(n, e) < 0.0) n = -n;
          float f = pow(1.0 - clamp(dot(n, e), 0.0, 1.0), 2.0);
          vec3 up = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
          float s = pow(clamp(dot(reflect(-e, n), up), 0.0, 1.0), 14.0);
          float streak = 0.75 + 0.25 * sin(vPar * 140.0 + vN.x * 5.0);
          vec3 col = vC * (0.2 + 0.4 * f) * streak + vec3(0.75, 0.9, 0.88) * (s * 0.55 + f * 0.1);
          gl_FragColor = vec4(col, mix(0.62, 0.92, f) * (1.0 - 0.25 * vS));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    this.jets = new THREE.Mesh(geo, mat);
    this.jets.frustumCulled = false;
    this.jets.renderOrder = 5;
    this.jets.visible = false;
    this.drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 7, 5), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, transparent: true, opacity: 0.8 }), DROPS);
    for (let i = 0; i < DROPS; i++) this.drops.setColorAt(i, new THREE.Color(1, 1, 1));
    this.drops.frustumCulled = false;
    this.drops.renderOrder = 5;
    this.drops.visible = false;
    this.group.add(this.jets, this.drops);
    // The whole tankful let go at once: a lump of it, coming down and out, tearing into sheets and strings as it goes
    this.gout = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 1, 72, 56, true).translate(0, 0.5, 0),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { uK: { value: 0 }, uR: { value: 0.45 }, uH: { value: 2 }, uC: { value: new THREE.Color(0x3fdc62) }, uOut: { value: new THREE.Vector2(0, 1) } },
        vertexShader: /* glsl */ `
          uniform float uK, uR, uH;
          uniform vec2 uOut;
          varying vec3 vP;
          varying vec3 vV;
          varying float vThin;
          float gh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float gn(vec3 p) {
            vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(gh(i), gh(i + vec3(1,0,0)), f.x), mix(gh(i + vec3(0,1,0)), gh(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(gh(i + vec3(0,0,1)), gh(i + vec3(1,0,1)), f.x), mix(gh(i + vec3(0,1,1)), gh(i + vec3(1,1,1)), f.x), f.y), f.z);
          }
          void main() {
            vec2 d = normalize(position.xz);
            float h = position.y;
            vP = vec3(d * 1.6, h * 3.0);
            float lump = gn(vec3(d * 2.6, h * 4.0)) - 0.5;
            float fine = gn(vec3(d * 7.0, h * 9.0 - uK * 2.0)) - 0.5;
            float y = h * uH - 4.9 * uK * uK * (0.85 + 0.5 * gn(vec3(d * 3.0, 4.0)));
            // (what's down already's going out over the edge)
            float under = max(0.0, -y);
            float over = min(under, 1.35);
            float r = uR * (1.0 + 0.5 * uK) + (lump * 0.34 + fine * 0.13) * smoothstep(0.0, 0.3, uK) + over * 0.62;
            float way = 0.55 + 0.45 * dot(d, uOut);
            r = mix(r, uR + (r - uR) * way, 0.7);
            y = y > 0.0 ? y : 0.1 * smoothstep(0.0, 0.2, under) + 0.12 * fine - 0.42 * smoothstep(0.15, 0.7, over);
            vec4 mv = viewMatrix * modelMatrix * vec4(d.x * r, y, d.y * r, 1.0);
            vV = mv.xyz;
            vThin = smoothstep(0.03, 0.55, uK) + 0.35 * over;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uC;
          uniform float uK;
          varying vec3 vP;
          varying vec3 vV;
          varying float vThin;
          float gh(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
          float gn(vec3 p) {
            vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(mix(gh(i), gh(i + vec3(1,0,0)), f.x), mix(gh(i + vec3(0,1,0)), gh(i + vec3(1,1,0)), f.x), f.y),
                       mix(mix(gh(i + vec3(0,0,1)), gh(i + vec3(1,0,1)), f.x), mix(gh(i + vec3(0,1,1)), gh(i + vec3(1,1,1)), f.x), f.y), f.z);
          }
          void main() {
            // Torn: long down the way it's falling
            float n = 0.6 * gn(vec3(vP.xy * 4.0, vP.z * 1.3 + 2.0)) + 0.4 * gn(vec3(vP.xy * 11.0, vP.z * 4.0));
            float left = n - vThin * 0.62 + 0.12;
            if (left < 0.0) discard;
            vec3 nn = normalize(cross(dFdx(vV), dFdy(vV)));
            vec3 e = normalize(-vV);
            nn = normalize(nn + 0.7 * (vec3(gn(vP * vec3(9.0, 9.0, 5.0)), gn(vP * vec3(9.0, 9.0, 5.0) + 7.0), 0.5) - 0.5));
            if (dot(nn, e) < 0.0) nn = -nn;
            float f = pow(1.0 - clamp(dot(nn, e), 0.0, 1.0), 2.0);
            vec3 up = (viewMatrix * vec4(0.2, 0.95, 0.25, 0.0)).xyz;
            float s = pow(clamp(dot(reflect(-e, nn), up), 0.0, 1.0), 22.0);
            float rim = 1.0 - smoothstep(0.0, 0.07, left);
            vec3 col = uC * (0.16 + 0.5 * f + 0.35 * rim) + vec3(0.8, 1.0, 0.85) * (s * 0.7 + 0.2 * rim * f);
            gl_FragColor = vec4(col, clamp(0.34 + 0.45 * f + 0.35 * rim + s * 0.5, 0.0, 0.93) * smoothstep(0.0, 0.02, left) * (1.0 - smoothstep(0.55, 0.8, uK)));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    this.gout.frustumCulled = false;
    this.gout.renderOrder = 6;
    this.gout.visible = false;
    this.group.add(this.gout);
    // Its glass, for when one's gone through: curved splinters, the same clear stuff, catching the light
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.45, 0.03, 0.55, -0.3, 0.02, 0.1, 0.62, 0, -0.5, -0.45, -0.03, 0.55, -0.3, -0.04, 0.1, 0.62, -0.05], 3));
    sg.setIndex([0, 1, 2, 5, 4, 3, 0, 3, 1, 1, 3, 4, 1, 4, 2, 2, 4, 5, 2, 5, 0, 0, 5, 3]);
    const flat = sg.toNonIndexed();
    flat.computeVertexNormals();
    this.shards = new THREE.InstancedMesh(flat, new THREE.MeshStandardMaterial({ color: 0xc8f4ea, roughness: 0.04, metalness: 0.25, emissive: 0x1a4a38, emissiveIntensity: 0.35, transparent: true, opacity: 0.5, side: THREE.DoubleSide }), SHARDS);
    this.shards.frustumCulled = false;
    this.shards.visible = false;
    this.group.add(this.shards);
    // (a puddle of it, so its shader's compiled with the rest and not on the first shot)
    const first = new Puddle(0, 0, new THREE.Color(1, 1, 1));
    first.mesh.visible = false;
    first.mesh.position.y = -50;
    this.group.add(first.mesh);
  }

  private fill(t: Tank): void {
    t.s.fluid.position.y = t.s.y0;
    t.s.fluid.scale.y = Math.max(0.001, t.level - t.s.y0);
    t.s.fluid.visible = t.level > t.s.y0 + 0.004;
  }

  /**
   * A round into the glass at `point`. Where the fluid is it's stopped, unless it only clips the edge of the
   * tank; over the fluid it goes on out of the far side. Returns where it comes out, if it does.
   */
  shot(s: TankSpec, point: THREE.Vector3, dir: THREE.Vector3, pellet: boolean): THREE.Vector3 | null {
    const t = this.tanks.get(s)!;
    if (t.gone >= 0) return point.clone().addScaledVector(dir, 0.05);
    this.puncture(t, point, pellet ? 0.62 : 1);
    // Across to the far side of the glass
    const ox = point.x - s.x;
    const oz = point.z - s.z;
    const flat = dir.x * dir.x + dir.z * dir.z;
    if (flat < 1e-4) return null;
    const far = (-2 * (ox * dir.x + oz * dir.z)) / flat;
    const wet = point.y < t.level;
    if (far <= 0.01 || (wet && far > (pellet ? 0.2 : 0.4))) return null;
    const out = point.clone().addScaledVector(dir, far);
    if (out.y < s.y0 - 0.05 || out.y > s.cap) return null;
    this.puncture(t, out, pellet ? 0.62 : 1);
    return out.addScaledVector(dir, 0.03);
  }

  /**
   * Somebody's gone through it: the glass out in pieces and what was in it out over the floor, all
   * of it away along `dir` or back out the way he came in; the cap left up on its pillars, a
   * jagged rim round the bottom. `quiet`: it happened a while ago (a restart after the fight).
   * `back`: only the way in's gone — the far side of the glass is still stood there, broken off
   * at the top, and whoever went in has it at his back.
   */
  smash(s: TankSpec, dir: THREE.Vector3, quiet = false, back = false): void {
    const t = this.tanks.get(s);
    if (!t || t.gone >= 0) return;
    t.gone = quiet ? 60 : 0;
    t.out.copy(dir).setY(0).normalize();
    s.glass.visible = false;
    t.marks.visible = t.surface.visible = t.line.visible = false;
    t.holes.length = 0;
    t.rate = 0;
    for (const u of s.tubes) u.mesh.visible = false;
    // What's left stood in the rim, top and bottom
    const mat = (s.glass.material as THREE.Material) ?? this.shards.material;
    for (const [y0, up, much] of [[s.y0 - 0.02, 1, 0.42], [s.cap, -1, 0.26]] as const) {
      const N = back ? 84 : 46;
      const pos: number[] = [];
      let h = 0.1;
      const hs: number[] = [];
      for (let i = 0; i < N; i++) hs.push((h = THREE.MathUtils.clamp(Math.random() < 0.35 ? Math.random() * much : h * (0.45 + Math.random()), 0.012, much)));
      if (back && up > 0) {
        let edge = 0;
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2;
          const far = smooth((Math.cos(a) * t.out.x + Math.sin(a) * t.out.z + 0.02) / 0.62);
          // (steps and points along the top of it, not a wave)
          if (Math.random() < 0.4) edge = Math.random() - 0.5;
          hs[i] = Math.max(hs[i], far * (1.42 + 0.62 * edge + 0.2 * Math.random()));
        }
      }
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const b = ((i + 1) / N) * Math.PI * 2;
        const h0 = hs[i] * up;
        const h1 = hs[(i + 1) % N] * up;
        const p = [Math.cos(a) * s.r, 0, Math.sin(a) * s.r];
        const q = [Math.cos(b) * s.r, 0, Math.sin(b) * s.r];
        pos.push(...p, ...q, q[0], h1, q[2], ...p, q[0], h1, q[2], p[0], h0, p[2]);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat);
      m.position.set(s.x, y0, s.z);
      m.renderOrder = 4;
      this.group.add(m);
    }
    if (!t.puddle) {
      t.puddle = new Puddle(s.x, s.z, s.color);
      this.group.add(t.puddle.mesh);
    }
    if (quiet) {
      t.level = s.y0;
      this.fill(t);
      for (let i = 0; i < 260; i++) t.puddle.pour(s.x + (Math.random() - 0.5) * 2.6, s.z - Math.random() * 1.7, 0.02);
    }
    // The splinters: off the whole height of it, most the way he was going, plenty back past him
    this.shard = [];
    for (let i = 0; i < SHARDS; i++) {
      const a = Math.random() * Math.PI * 2;
      const o = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const p = new THREE.Vector3(s.x + o.x * s.r, s.y0 + Math.random() * (s.cap - s.y0), s.z + o.z * s.r);
      const back = o.dot(t.out) < 0;
      const v = o.multiplyScalar(0.8 + Math.random() * 2.4).addScaledVector(t.out, back ? -Math.random() * 2.2 : 0.6 + Math.random() * 2.2);
      v.y = Math.random() * 2.6 - 0.4;
      const sh: Shard = { p, v, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)), w: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(22), s: 0.022 + 0.13 * Math.pow(Math.random(), 2.2), live: true };
      if (quiet) {
        sh.p.addScaledVector(v, 0.5).setY(0.006);
        sh.q.setFromEuler(new THREE.Euler(Math.PI / 2, 0, Math.random() * 6));
        sh.live = false;
      }
      this.shard.push(sh);
    }
    this.shardsLive = true;
    this.shards.visible = true;
    if (!quiet) this.audio.glassShatter(Math.hypot(s.x - this.eye.x, s.z - this.eye.z));
  }

  /** One that's been gone through: the column of it dropping and spreading, washing out over the floor; what was in it with it. */
  private flood(t: Tank, dt: number): number {
    const s = t.s;
    const was = t.gone;
    t.gone += dt;
    const T = 0.42;
    const k = Math.min(1, t.gone / T);
    if (was < T) {
      // Falls as anything falls, going out sideways as fast as it comes down
      t.level = s.y0 + (s.y1 - s.y0) * Math.max(0, 1 - k * k);
      this.fill(t);
      const w = 1 + 0.75 * smooth(k);
      s.fluid.visible = false;
      let n = Math.random() < (dt * 520) % 1 ? 1 : 0;
      n += Math.floor(dt * 520);
      while (n-- > 0) {
        const a = Math.random() * Math.PI * 2;
        const o = LabTanks.b.set(Math.cos(a), 0, Math.sin(a));
        const y = s.y0 + Math.random() * (t.level - s.y0 + 0.1);
        const i = this.nextDrop++ % DROPS;
        const d = this.drop[i];
        d.p.set(s.x + o.x * s.r * w, y, s.z + o.z * s.r * w);
        d.v.copy(o).multiplyScalar(1 + Math.random() * 2.6).addScaledVector(t.out, (o.dot(t.out) < 0 ? -0.5 : 1) * Math.random() * 1.8);
        d.v.y = Math.random() * 2.2;
        d.s = 0.005 + 0.02 * Math.pow(Math.random(), 2);
        d.life = 1.6;
        this.drops.setColorAt(i, LabTanks.col.copy(s.color).lerp(LabTanks.white, 0.35));
        if (this.drops.instanceColor) this.drops.instanceColor.needsUpdate = true;
        this.dropsLive = true;
      }
    }
    const u = this.gout.material.uniforms;
    if (t.gone < 0.8) {
      this.gout.visible = true;
      this.gout.position.set(s.x, s.y0, s.z);
      u.uK.value = t.gone;
      u.uR.value = s.r * 0.96;
      u.uH.value = s.y1 - s.y0;
      u.uC.value.copy(s.color);
      u.uOut.value.set(-t.out.x, -t.out.z);
    } else if (was < 0.8) this.gout.visible = false;
    // What's in the pipes over it, still coming down on whoever's under it
    if (t.gone < 4.2) {
      const left = 1 - t.gone / 4.2;
      for (let i = 0; i < 7; i++) {
        if (i / 7 > left * 1.35) continue;
        const a = i * 2.399 + 0.4;
        const d = 0.09 + 0.045 * i;
        const o = LabTanks.a.set(s.x + Math.cos(a) * d, s.cap - 0.02, s.z + Math.sin(a) * d);
        const v = LabTanks.b.set(Math.cos(a) * 0.12, -0.5, Math.sin(a) * 0.12);
        // (as far as his shoulders, if he's sat in there)
        const y = 0.72 + 0.32 * ((i * 0.618) % 1);
        const T = (-0.5 + Math.sqrt(0.25 + 2 * G * (o.y - y))) / G;
        this.jet(o, v, T, (0.008 + 0.022 * ((i * 0.377 + 0.3) % 1)) * (0.35 + 0.65 * left), left, i * 3.1, s.color);
        if (Math.random() < dt * 40 * left) this.splash(LabTanks.a.set(o.x + v.x * T, y, o.z + v.z * T), left, s.color);
      }
    }
    // Over the plinth's edge and across the floor for a while yet
    if (t.gone < 2.4) {
      const go = 1 - t.gone / 2.4;
      const r = 0.6 + 1.5 * Math.sqrt(t.gone / 2.4);
      let n = Math.floor(dt * 240 * (0.35 + go)) + (Math.random() < 0.5 ? 1 : 0);
      while (n-- > 0) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.sqrt(Math.random()) * r;
        t.puddle!.pour(s.x + Math.cos(a) * d, s.z + Math.sin(a) * d, 0.014);
      }
    }
    // What was in it: out over the edge with the first of it, on to the floor, and sat there in the wet
    const b = s.body;
    const f = Math.min(1, t.gone / 0.75);
    const land = 0.13;
    b.position.set(s.x - t.out.x * 1.15 * f, Math.max(land, s.home + 0.4 * f - (s.home + 0.4 - land) * f * f), s.z - t.out.z * 1.15 * f);
    b.rotation.set(s.lie * 1.3 * f, b.rotation.y + (f < 1 ? dt * 3 : 0), 0.5 * f);
    if (f >= 1) b.scale.set(1.08, 0.86 + 0.05 * Math.sin(this.t * 3) * Math.exp(-(t.gone - 0.75) * 1.2), 1.08);
    return go2(t.gone);
  }

  private updateShards(dt: number): void {
    if (!this.shardsLive) return;
    let live = 0;
    const m = LabTanks.m;
    this.shard.forEach((d, i) => {
      if (d.live) {
        live++;
        d.v.y -= G * dt;
        d.p.addScaledVector(d.v, dt);
        const w = d.w.length();
        if (w > 0.01) d.q.premultiply(LabTanks.q.setFromAxisAngle(LabTanks.a.copy(d.w).divideScalar(w), w * dt));
        if (d.p.y < 0.006) {
          d.p.y = 0.006;
          if (d.v.y < -1.2) {
            d.v.y *= -0.22;
            d.v.x *= 0.55;
            d.v.z *= 0.55;
            d.w.multiplyScalar(0.5);
          } else {
            // Flat on the floor, slid to where it stops
            d.live = false;
            d.q.setFromEuler(new THREE.Euler(Math.PI / 2, 0, Math.random() * 6));
          }
        }
      }
      m.compose(d.p, d.q, LabTanks.b.setScalar(d.s));
      this.shards.setMatrixAt(i, m);
    });
    this.shards.instanceMatrix.needsUpdate = true;
    this.shardsLive = live > 0;
  }

  private puncture(t: Tank, at: THREE.Vector3, size: number): void {
    const s = t.s;
    if (t.holes.length >= MAX_HOLES) return;
    const out = new THREE.Vector3(at.x - s.x, 0, at.z - s.z).normalize();
    const y = THREE.MathUtils.clamp(at.y, s.y0 + 0.02, s.cap - 0.03);
    const m = LabTanks.m;
    const k = (0.8 + Math.random() * 0.45) * (0.5 + 0.5 * size);
    m.compose(LabTanks.a.set(0, y, 0), LabTanks.q.setFromAxisAngle(LabTanks.up, Math.atan2(out.x, out.z)), LabTanks.b.set(1, Math.random() < 0.5 ? k : -k, 1));
    t.marks.setMatrixAt(t.holes.length, m);
    t.marks.instanceMatrix.needsUpdate = true;
    t.holes.push({ y, out, size, seed: Math.random() * 60, land: new THREE.Vector3(), T: 0.3, onRim: false, look: 0, drops: 0 });
    t.marks.count = t.holes.length;
    t.marks.visible = true;
    if (y < t.level && !t.puddle) {
      t.puddle = new Puddle(s.x, s.z, s.color);
      this.group.add(t.puddle.mesh);
      t.surface.visible = t.line.visible = true;
    }
    this.audio.glassPunch(Math.hypot(at.x - this.eye.x, at.z - this.eye.z));
  }
  private eye = new THREE.Vector3();

  /** Where a jet leaving `o` at `v` comes down: the plinth, something in its way, or the floor. */
  private trace(t: Tank, h: Hole, o: THREE.Vector3, v: THREE.Vector3): void {
    const s = t.s;
    const p = LabTanks.b;
    for (let k = 1; k <= 60; k++) {
      const q = k * 0.018;
      p.set(o.x + v.x * q, o.y - 0.5 * G * q * q, o.z + v.z * q);
      const rim = p.y <= s.rim.y && Math.hypot(p.x - s.x, p.z - s.z) < s.rim.r;
      if (rim || p.y <= 0.01 || t.near.some((c) => !c.disabled && c.box.containsPoint(p))) {
        h.T = q;
        h.onRim = rim;
        h.land.copy(p);
        if (rim) h.land.y = s.rim.y;
        else if (p.y < 0.03) h.land.y = 0.01;
        return;
      }
    }
    h.T = 1.08;
    h.onRim = false;
    h.land.copy(p);
  }

  private jet(o: THREE.Vector3, v: THREE.Vector3, T: number, thick: number, hard: number, seed: number, c: THREE.Color): void {
    if (this.jetN >= MAX_JETS) return;
    const i = this.jetN++;
    this.jetA.aO.setXYZ(i, o.x, o.y, o.z);
    this.jetA.aV.setXYZ(i, v.x, v.y, v.z);
    this.jetA.aP.setXYZW(i, T, thick, hard, seed);
    this.jetA.aC.setXYZ(i, c.r, c.g, c.b);
  }

  private splash(at: THREE.Vector3, hard: number, c: THREE.Color): void {
    const i = this.nextDrop++ % DROPS;
    const d = this.drop[i];
    const a = Math.random() * Math.PI * 2;
    const out = (0.25 + Math.random() * 0.75) * (0.4 + 0.8 * hard);
    d.p.copy(at);
    d.p.y += 0.01;
    d.v.set(Math.cos(a) * out, 0.5 + Math.random() * 1.5 * (0.35 + hard), Math.sin(a) * out);
    d.s = 0.003 + Math.random() * 0.005;
    d.life = 0.9;
    this.drops.setColorAt(i, LabTanks.col.copy(c).lerp(LabTanks.white, 0.45));
    if (this.drops.instanceColor) this.drops.instanceColor.needsUpdate = true;
    this.dropsLive = true;
  }
  private static col = new THREE.Color();
  private static white = new THREE.Color(1, 1, 1);

  update(dt: number, eye: THREE.Vector3): void {
    if (dt <= 0) return;
    this.t += dt;
    this.eye.copy(eye);
    this.jetN = 0;
    let loud = 0;
    let near = 99;
    for (const t of this.tanks.values()) {
      if (t.gone >= 0) {
        const flow = this.flood(t, dt);
        if (flow > 0) {
          loud += flow;
          near = Math.min(near, Math.hypot(t.s.x - eye.x, t.s.z - eye.z));
        }
        t.puddle?.update(dt, flow, t.s, t.s.y0);
        continue;
      }
      const flow = this.drain(t, dt);
      if (flow > 0) {
        loud += flow;
        near = Math.min(near, Math.hypot(t.s.x - eye.x, t.s.z - eye.z));
      }
      t.puddle?.update(dt, flow, t.s, t.level);
      this.float(t, dt);
    }
    this.jets.visible = this.jetN > 0;
    this.jets.geometry.instanceCount = this.jetN;
    if (this.jetN) {
      this.jets.material.uniforms.uT.value = this.t;
      for (const a of Object.values(this.jetA)) a.needsUpdate = true;
    }
    if (loud > 0 && !this.sound) this.sound = this.audio.leakLoop();
    this.sound?.set(Math.min(1, loud), near);
    this.updateDrops(dt);
    this.updateShards(dt);
  }

  /** Every hole under the level running, the level going down for it. How hard it's all running, 0..1 or so. */
  private drain(t: Tank, dt: number): number {
    const s = t.s;
    let want = 0;
    let lowest = Infinity;
    for (const h of t.holes) {
      const over = t.level - h.y;
      if (over <= 0) continue;
      want += LEAK * h.size * h.size * Math.sqrt(over);
      lowest = Math.min(lowest, h.y);
    }
    if (want <= 0) {
      t.rate = 0;
      return 0;
    }
    // (a blast of pellets doesn't empty it in a blink)
    t.rate = want / (1 + want / 0.55);
    t.level = Math.max(lowest, t.level - t.rate * dt);
    // The last skin of it over the hole goes, and that's where it stays
    if (t.level - lowest < 0.0012) t.level = lowest;
    this.fill(t);
    let flow = 0;
    const o = LabTanks.a;
    const v = new THREE.Vector3();
    for (const h of t.holes) {
      const over = t.level - h.y;
      if (over <= 0) continue;
      const speed = 0.82 * Math.sqrt(2 * G * over);
      const hard = Math.min(1, speed / 3.4);
      flow += hard * h.size * h.size * 0.4;
      o.set(s.x + h.out.x * (s.r + 0.004), h.y, s.z + h.out.z * (s.r + 0.004));
      v.copy(h.out).multiplyScalar(Math.max(0.12, speed));
      h.look -= dt;
      if (h.look <= 0) {
        h.look = 0.07;
        this.trace(t, h, o, v);
      }
      const thick = 0.0095 * h.size * (0.55 + 0.45 * smooth(over / 0.12));
      this.jet(o, v, h.T, thick, hard, h.seed, s.color);
      // On the floor: straight there, or over the edge of the plinth and down
      let fx = h.land.x;
      let fz = h.land.z;
      if (h.onRim) {
        const e = s.rim.r + 0.06;
        const lip = new THREE.Vector3(s.x + h.out.x * e, s.rim.y - 0.01, s.z + h.out.z * e);
        const down = Math.sqrt((2 * lip.y) / G);
        this.jet(lip, v.copy(h.out).multiplyScalar(0.16), down, thick * 1.1, hard, h.seed + 9, s.color);
        fx = lip.x + h.out.x * 0.16 * down;
        fz = lip.z + h.out.z * 0.16 * down;
      }
      h.drops += dt * (5 + 26 * hard) * h.size;
      while (h.drops > 1) {
        h.drops--;
        this.splash(h.onRim && Math.random() < 0.5 ? LabTanks.b.set(fx, 0.01, fz) : h.land, hard, s.color);
        t.puddle?.pour(fx, fz, 0.0045 * hard * h.size + 0.0006);
      }
    }
    return flow;
  }

  /** What's in the tank: hung in it till it's holed; then up to the surface, down with it, and set down on the bottom. */
  private float(t: Tank, dt: number): void {
    const s = t.s;
    const b = s.body;
    const T = this.t + t.phase;
    const holed = t.level < s.y1 - 0.0005;
    if (!holed) {
      b.position.y = s.home + Math.sin(T * 0.5) * 0.08;
      t.spin = 0.15 * (Math.floor(t.phase) % 2 ? 1 : -1);
    } else {
      const lively = Math.min(1, t.rate / 0.1);
      const ride = t.level - s.draft + Math.sin(T * 2.3) * (0.006 + 0.014 * lively);
      const lo = THREE.MathUtils.lerp(t.low[0], t.low[1], t.down);
      const rest = s.y0 + 0.01 + lo;
      // Up through the fluid slowly; riding it, it goes with it
      t.vy += ((ride - b.position.y) * 26 - t.vy * 7) * dt;
      t.vy = Math.min(t.vy, 0.26);
      let y = b.position.y + t.vy * dt;
      const top = s.cap - 0.02 - t.high;
      if (y > top) {
        y = top;
        t.vy = Math.min(0, t.vy);
      }
      // As the bottom comes up to it the fluid stops holding it: it settles over
      const aground = smooth((s.y0 + 0.01 + t.low[0] - ride) / 0.22);
      t.down += (aground - t.down) * Math.min(1, dt * 2.5);
      if (y < rest) {
        y = rest;
        t.vy = Math.max(0, t.vy);
      }
      b.position.y = y;
      t.spin += (0.22 * Math.sin(T * 0.23) * (1 - t.down) - t.spin) * Math.min(1, dt);
    }
    b.rotation.y += t.spin * dt;
    const sway = holed ? (1 - t.down) * (0.05 + 0.1 * Math.min(1, t.rate / 0.1)) : 0;
    b.rotation.x = s.lie * t.down + Math.sin(T * 1.3) * sway;
    b.rotation.z = s.lie * 0.3 * t.down + Math.cos(T * 1.05) * sway;
    b.updateMatrixWorld();
    // The sheet of it on top, rocking while it's going down
    if (t.surface.visible) {
      const k = Math.min(1, t.rate / 0.1) * 0.012 + 0.002;
      const on = s.fluid.visible;
      t.surface.position.y = t.line.position.y = t.level;
      t.surface.rotation.set(-Math.PI / 2 + Math.sin(T * 2.9) * k, Math.cos(T * 2.3) * k, 0);
      t.line.rotation.set(Math.PI / 2 + Math.sin(T * 2.9) * k, Math.cos(T * 2.3) * k, 0);
      (t.surface.material as THREE.MeshStandardMaterial).opacity = on ? 0.5 : 0;
      (t.line.material as THREE.MeshBasicMaterial).opacity = on ? 0.55 : 0;
    }
    // The tubes from the cap, paid out to wherever it is
    for (const u of s.tubes) {
      const p = LabTanks.a.copy(u.on).applyMatrix4(b.matrixWorld);
      const d = LabTanks.b.copy(u.top).sub(p);
      const L = Math.max(0.001, d.length());
      u.mesh.position.copy(p).addScaledVector(d, 0.5);
      u.mesh.quaternion.setFromUnitVectors(LabTanks.up, d.multiplyScalar(1 / L));
      u.mesh.scale.set(1, L, 1);
    }
  }

  private updateDrops(dt: number): void {
    if (!this.dropsLive) return;
    let live = 0;
    const m = LabTanks.m;
    this.drop.forEach((d, i) => {
      if (d.life > 0) {
        d.life -= dt;
        d.v.y -= G * dt;
        d.p.addScaledVector(d.v, dt);
        if (d.p.y < 0.004) d.life = 0;
      }
      if (d.life > 0) {
        live++;
        m.makeScale(d.s, d.s * (1 + Math.min(1, Math.abs(d.v.y) * 0.3)), d.s).setPosition(d.p);
      } else m.makeScale(0, 0, 0);
      this.drops.setMatrixAt(i, m);
    });
    this.drops.instanceMatrix.needsUpdate = true;
    this.drops.visible = this.dropsLive = live > 0;
  }

  dispose(): void {
    this.sound?.stop();
    this.sound = null;
  }
}
