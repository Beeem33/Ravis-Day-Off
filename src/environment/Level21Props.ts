import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { VanRig } from './VanProps';

/**
 * Level 21's things: what makes the van a boat, the spray it throws up, and
 * what else is out there at sundown.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The van's roof: how high its top is over the van's own ground (m), and the axle height its body hangs from. */
export const ROOF_Y = 3.21;
const AXLE = 0.4;

export interface BoatKit {
  /** Everything it adds, on the van's body. */
  group: THREE.Group;
  update(t: number, dt: number): void;
}

/**
 * The van, made to float: a fat inflatable collar all the way round it, open
 * at the back, a pair of outboards on the step bumper, life rings and rope,
 * and a sheet off somebody's bed flown from the roof.
 */
export function boatKit(van: VanRig): BoatKit {
  const group = new THREE.Group();
  group.position.y = -AXLE;
  van.body.add(group);
  const rubber = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.62 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xd9581b, roughness: 0.55 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe9e6dc, roughness: 0.6 });
  const black = new THREE.MeshStandardMaterial({ color: 0x131416, roughness: 0.32 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.7 });
  const rope = new THREE.MeshStandardMaterial({ color: 0xc9b88c, roughness: 0.95 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, to: THREE.Object3D = group): THREE.Mesh => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.castShadow = o.receiveShadow = true;
    to.add(o);
    return o;
  };

  // ---- the collar: up one side, round the nose (lifted there), down the other
  const pts: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    const run = [V(1.6, 0.42, 4.75), V(1.6, 0.41, 2.4), V(1.6, 0.41, 0), V(1.6, 0.44, -2.4), V(1.5, 0.52, -3.9), V(1.0, 0.62, -4.75)].map((p) => p.multiply(V(sx, 1, 1)));
    pts.push(...(sx < 0 ? run : run.reverse()));
    if (sx < 0) pts.push(V(0, 0.66, -5.0));
  }
  const path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  add(new THREE.TubeGeometry(path, 150, 0.36, 18, false), rubber);
  // Its ends, coned off behind
  for (const sx of [-1, 1]) {
    add(new THREE.SphereGeometry(0.36, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), rubber, sx * 1.6, 0.42, 4.75, Math.PI / 2).scale.set(1, 1.7, 1);
  }
  // Seams round it, an orange stripe along the outside, and a grab line looped down each side
  const seams: THREE.BufferGeometry[] = [];
  const stripe: THREE.Vector3[] = [];
  const outOf = (u: number): { p: THREE.Vector3; out: THREE.Vector3; along: THREE.Vector3 } => {
    const p = path.getPointAt(u);
    const along = path.getTangentAt(u);
    const out = V(-along.z, 0, along.x).normalize();
    // (away from the middle of the van)
    if (out.x * p.x + out.z * (p.z + (Math.abs(p.x) < 1.2 ? 0 : -p.z)) < 0) out.negate();
    return { p, out, along };
  };
  for (const u of [0.03, 0.14, 0.25, 0.36, 0.445, 0.555, 0.64, 0.75, 0.86, 0.97]) {
    const { p, along } = outOf(u);
    const r = new THREE.TorusGeometry(0.362, 0.014, 6, 26);
    r.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), along));
    r.translate(p.x, p.y, p.z);
    seams.push(r);
  }
  add(mergeGeometries(seams)!, black);
  for (let i = 0; i <= 90; i++) {
    const { p, out } = outOf(i / 90);
    stripe.push(p.clone().addScaledVector(out, 0.35).add(V(0, 0.06, 0)));
  }
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(stripe), 150, 0.045, 8, false), orange);
  const line: THREE.Vector3[] = [];
  for (let i = 0; i <= 160; i++) {
    const u = 0.03 + (0.94 * i) / 160;
    const { p, out } = outOf(u);
    const sag = Math.abs(Math.sin(u * Math.PI * 17));
    line.push(p.clone().addScaledVector(out, 0.27).add(V(0, 0.28 - 0.1 * sag, 0)));
  }
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 260, 0.013, 5, false), rope);
  // Straps holding it on, up over the sills
  for (const sx of [-1, 1]) for (const z of [-1.95, 1.15, 3.9]) add(new THREE.BoxGeometry(0.5, 0.03, 0.09), orange, sx * 1.33, 0.76, z, 0, 0, sx * -0.35);

  // ---- the engines
  const props: THREE.Object3D[] = [];
  for (const sx of [-0.52, 0.52]) {
    const e = new THREE.Group();
    e.position.set(sx, 0, 4.92);
    group.add(e);
    add(new RoundedBoxGeometry(0.4, 0.5, 0.6, 5, 0.12), black, 0, 1.12, 0.1, -0.1, 0, 0, e);
    add(new RoundedBoxGeometry(0.41, 0.09, 0.56, 3, 0.03), orange, 0, 1.06, 0.1, -0.1, 0, 0, e);
    add(new RoundedBoxGeometry(0.42, 0.05, 0.3, 2, 0.02), steel, 0, 1.24, 0.08, -0.1, 0, 0, e);
    add(new RoundedBoxGeometry(0.17, 0.85, 0.28, 4, 0.06), black, 0, 0.5, 0.12, -0.06, 0, 0, e);
    add(new THREE.BoxGeometry(0.34, 0.025, 0.42), black, 0, 0.2, 0.2, 0, 0, 0, e);
    add(new THREE.CapsuleGeometry(0.075, 0.34, 6, 12), black, 0, 0.02, 0.16, Math.PI / 2, 0, 0, e);
    add(new THREE.BoxGeometry(0.26, 0.3, 0.16), steel, 0, 0.78, -0.18, 0, 0, 0, e);
    const prop = new THREE.Group();
    prop.position.set(0, 0.02, 0.42);
    for (let i = 0; i < 3; i++) {
      const b = add(new THREE.BoxGeometry(0.085, 0.17, 0.012), steel, 0, 0.1, 0, 0, 0.5, 0, prop);
      const h = new THREE.Group();
      h.rotation.z = (i / 3) * Math.PI * 2;
      h.add(b);
      prop.add(h);
    }
    e.add(prop);
    props.push(prop);
  }

  // ---- life rings on her left side, a fender or two, and a cool box and Lucille's place on the roof
  const ring = (x: number, y: number, z: number): void => {
    const r = new THREE.Group();
    r.position.set(x, y, z);
    r.rotation.y = Math.PI / 2;
    for (let i = 0; i < 8; i++) {
      const g = new THREE.TorusGeometry(0.3, 0.075, 10, 10, Math.PI / 4 + 0.01);
      const m = new THREE.Mesh(g, i % 2 ? white : orange);
      m.rotation.z = (i / 8) * Math.PI * 2;
      m.castShadow = true;
      r.add(m);
    }
    group.add(r);
  };
  ring(-1.33, 2.05, 0.4);
  ring(-1.33, 2.05, 2.9);
  ring(1.33, 2.05, 2.6);
  add(new RoundedBoxGeometry(0.62, 0.34, 0.4, 4, 0.05), new THREE.MeshStandardMaterial({ color: 0x2f6f9f, roughness: 0.5 }), 0.55, ROOF_Y + 0.17, 0.15, 0, 0.18);
  add(new RoundedBoxGeometry(0.65, 0.09, 0.43, 4, 0.035), white, 0.55, ROOF_Y + 0.38, 0.15, 0, 0.18);

  // ---- the flag
  const poleX = -0.95;
  const poleZ = 3.75;
  add(new THREE.CylinderGeometry(0.018, 0.024, 2.3, 8), steel, poleX, ROOF_Y + 1.1, poleZ);
  add(new THREE.SphereGeometry(0.035, 10, 8), steel, poleX, ROOF_Y + 2.27, poleZ);
  const flagGeo = new THREE.PlaneGeometry(1.55, 0.92, 34, 16);
  flagGeo.translate(0.775, 0, 0);
  const wind = { value: 0 };
  const flagMat = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.9 });
  const wave = (sh: { uniforms: Record<string, THREE.IUniform>; vertexShader: string }): void => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWind;
        vec3 flagAt(vec3 p) {
          float u = p.x / 1.55;
          float a = 0.17 * smoothstep(0.0, 0.5, u);
          p.z += a * sin(p.x * 5.2 - uWind * 11.0 + p.y * 1.1) + a * 0.45 * sin(p.x * 9.3 - uWind * 17.0 - p.y * 2.3);
          p.y += -0.13 * u * u + 0.03 * u * sin(uWind * 5.0 + p.x * 3.0);
          p.x *= 0.95;
          return p;
        }`
      )
      .replace(
        '#include <beginnormal_vertex>',
        `vec3 fA = flagAt(position); vec3 fB = flagAt(position + vec3(0.02, 0.0, 0.0)); vec3 fC = flagAt(position + vec3(0.0, 0.02, 0.0));
        vec3 objectNormal = normalize(cross(fB - fA, fC - fA));`
      )
      .replace('#include <begin_vertex>', 'vec3 transformed = flagAt(position);');
  };
  flagMat.onBeforeCompile = wave;
  flagMat.customProgramCacheKey = () => 'l21-flag';
  const flag = add(flagGeo, flagMat, poleX, ROOF_Y + 1.76, poleZ, 0, -Math.PI / 2 + 0.12, 0);
  flag.frustumCulled = false;
  const flagDepth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  flagDepth.onBeforeCompile = (sh) => {
    wave(sh);
  };
  flag.customDepthMaterial = flagDepth;

  return {
    group,
    update(t, dt) {
      wind.value = t;
      for (const p of props) p.rotation.z += dt * 46;
    }
  };
}

/** A bedsheet and a can of paint. */
function flagTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 384;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e7e0d0';
  g.fillRect(0, 0, 640, 384);
  let s = 5;
  const r = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 500; i++) {
    g.fillStyle = `rgba(120,100,70,${0.02 + r() * 0.04})`;
    g.fillRect(r() * 640, r() * 384, 2 + r() * 90, 1 + r() * 2);
  }
  g.fillStyle = '#a3161c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '150px Impact, "Arial Black", sans-serif';
  g.save();
  g.translate(320, 118);
  g.rotate(-0.03);
  g.fillText('DAY', 0, 0);
  g.restore();
  g.save();
  g.translate(326, 268);
  g.rotate(0.025);
  g.fillText('OFF', 0, 0);
  g.restore();
  // Where the paint ran
  for (let i = 0; i < 16; i++) {
    const x = 190 + r() * 270;
    const y = 160 + r() * 160;
    g.fillRect(x, y, 3 + r() * 4, 14 + r() * 48);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ spray

/** Soft round dot, for spray and smoke. */
export function puffTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  gr.addColorStop(0.7, 'rgba(255,255,255,0.13)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Motes with a life each: spray (falls) or smoke (hangs). One draw. */
export class Motes {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly look: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly made: Float32Array;
  private at = 0;
  private readonly mat: THREE.ShaderMaterial;

  constructor(
    private readonly n: number,
    private readonly o: { gravity: number; drag: number; grow: number; air?: THREE.Vector3; curl?: number; near?: number }
  ) {
    this.pos = new Float32Array(n * 3);
    this.look = new Float32Array(n * 2);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.made = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.BufferAttribute(this.look, 2).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMap: { value: puffTexture() },
        uH: { value: 800 },
        // (nearer the lens than this it's let go: a drop there is a disc half the picture wide)
        uNear: { value: o.near ?? 0.5 },
        uSun: { value: new THREE.Vector3(0, 0, -1) },
        uLit: { value: new THREE.Color() },
        uShade: { value: new THREE.Color() }
      },
      vertexShader: /* glsl */ `
        attribute vec2 aLook;
        uniform float uH, uNear; uniform vec3 uSun, uLit, uShade;
        varying float vA; varying vec3 vC;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vec4 mv = viewMatrix * w;
          gl_Position = projectionMatrix * mv;
          gl_PointSize = min(aLook.x * uH * projectionMatrix[1][1] / max(-mv.z, 0.05), 420.0);
          vA = aLook.y * smoothstep(uNear * 0.3, uNear, -mv.z);
          // Lit through from behind it's all light; from in front, not much
          float thru = pow(max(dot(normalize(w.xyz - cameraPosition), uSun), 0.0), 6.0);
          vC = uShade + uLit * (0.32 + 1.5 * thru);
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying float vA; varying vec3 vC;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a * vA;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vC, a);
        }`
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }

  clear(): void {
    this.life.fill(0);
    this.look.fill(0);
  }

  light(sun: THREE.Vector3, lit: THREE.Color, shade: THREE.Color, height: number): void {
    const u = this.mat.uniforms;
    u.uSun.value.copy(sun);
    u.uLit.value.copy(lit);
    u.uShade.value.copy(shade);
    u.uH.value = height * 0.5;
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, alpha: number, life: number): void {
    const i = this.at;
    this.at = (i + 1) % this.n;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life;
    this.made.set([size, alpha, life], i * 3);
  }

  update(dt: number, t: number): void {
    const { gravity, drag, grow, air, curl = 0 } = this.o;
    const k = Math.exp(-drag * dt);
    const ax = air?.x ?? 0;
    const ay = air?.y ?? 0;
    const az = air?.z ?? 0;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) {
        this.look[i * 2 + 1] = 0;
        continue;
      }
      this.life[i] -= dt;
      const a = i * 3;
      const u = 1 - Math.max(0, this.life[i]) / this.made[a + 2];
      this.vel[a] = ax + (this.vel[a] - ax) * k;
      this.vel[a + 1] = ay + (this.vel[a + 1] - ay) * k - gravity * dt;
      this.vel[a + 2] = az + (this.vel[a + 2] - az) * k;
      if (curl) {
        const p = this.pos;
        this.vel[a] += Math.sin(p[a + 1] * 9 + t * 2.1 + i) * curl * dt * u;
        this.vel[a + 1] += Math.sin(p[a] * 8 - t * 1.7 + i * 0.7) * curl * 0.7 * dt * u;
        this.vel[a + 2] += Math.cos(p[a + 1] * 7 + t * 1.9) * curl * dt * u;
      }
      for (let c = 0; c < 3; c++) this.pos[a + c] += this.vel[a + c] * dt;
      this.look[i * 2] = this.made[a] * (1 + grow * u);
      this.look[i * 2 + 1] = this.made[a + 1] * Math.min(1, u * 14) * Math.pow(1 - u, 1.4);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aLook.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ gulls

/** A few gulls keeping up with the van: long glides, a flap now and then. */
export class Gulls {
  readonly mesh: THREE.InstancedMesh;
  private readonly time = { value: 0 };
  private static readonly m = new THREE.Matrix4();
  private static readonly q = new THREE.Quaternion();
  private static readonly e = new THREE.Euler();

  constructor(private readonly n: number) {
    // Body, tail, two wings of two panels each: a flat shape that reads as a gull from any way round
    const p: number[] = [];
    const w: number[] = [];
    const tri = (...v: number[][]): void => {
      for (const [x, y, z] of v) {
        p.push(x, y, z);
        w.push(Math.abs(x));
      }
    };
    for (const s of [-1, 1]) {
      tri([0, 0.045, -0.1], [s * 0.3, 0.05, -0.13], [0, 0.03, 0.1]);
      tri([s * 0.3, 0.05, -0.13], [s * 0.3, 0.045, 0.05], [0, 0.03, 0.1]);
      tri([s * 0.3, 0.05, -0.13], [s * 0.72, 0.03, 0.06], [s * 0.3, 0.045, 0.05]);
      tri([0, 0, -0.3], [s * 0.055, 0.02, -0.08], [0, 0.05, -0.08]);
      tri([0, 0.05, -0.08], [s * 0.055, 0.02, -0.08], [0, 0.02, 0.24]);
      tri([0, -0.05, -0.04], [s * 0.055, 0.02, -0.08], [0, 0, -0.3]);
      tri([0, -0.05, -0.04], [0, 0.02, 0.24], [s * 0.055, 0.02, -0.08]);
      tri([0, 0.02, 0.16], [s * 0.08, 0.02, 0.33], [0, 0.02, 0.33]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('aOut', new THREE.Float32BufferAttribute(w, 1));
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0xd9d6d2, roughness: 0.9, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.time;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aOut; uniform float uT;').replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float id = float(gl_InstanceID);
          float on = smoothstep(0.1, 0.6, sin(uT * 0.7 + id * 2.1));
          float beat = sin(uT * 8.5 + id * 1.7) * on * 0.55 + 0.16 * (1.0 - on);
          transformed.y += aOut * beat + aOut * aOut * beat * 0.5;
        }`
      );
    };
    mat.customProgramCacheKey = () => 'l21-gull';
    this.mesh = new THREE.InstancedMesh(g, mat, n);
    this.mesh.frustumCulled = false;
  }

  /** Round about (x, y, z), going the way (dx, dz). */
  update(t: number, at: THREE.Vector3, dx: number, dz: number): void {
    this.time.value = t;
    for (let i = 0; i < this.n; i++) {
      const a = i * 2.39996;
      const r = 5 + (i % 5) * 4.5;
      const sway = Math.sin(t * 0.32 + a * 3) * 2.4;
      const side = Math.cos(a) * r + sway;
      const along = Math.sin(a) * r + Math.sin(t * 0.21 + a) * 3;
      const y = 3 + ((i * 7) % 6) * 1.3 + Math.sin(t * 0.5 + a * 2) * 0.9;
      Gulls.e.set(Math.cos(t * 0.5 + a * 2) * -0.08, Math.atan2(-dx, -dz), -Math.cos(t * 0.32 + a * 3) * 0.3, 'YXZ');
      Gulls.q.setFromEuler(Gulls.e);
      Gulls.m.compose(V(at.x + dx * along - dz * side, at.y + y, at.z + dz * along + dx * side), Gulls.q, V(1.15, 1.15, 1.15));
      this.mesh.setMatrixAt(i, Gulls.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ dolphins

/** A dolphin, nose down −Z, 2.4 m long, its middle at the origin. */
function dolphinGeometry(): THREE.BufferGeometry {
  // How far up and down, and how wide, down its length: [z, top, bottom, half width]
  const P: [number, number, number, number][] = [
    [-1.2, -0.03, -0.055, 0.012], [-1.16, -0.015, -0.075, 0.034], [-1.05, 0.0, -0.085, 0.045], [-0.97, 0.03, -0.095, 0.062], [-0.92, 0.09, -0.105, 0.09],
    [-0.8, 0.15, -0.135, 0.13], [-0.6, 0.19, -0.18, 0.17], [-0.3, 0.22, -0.215, 0.2], [0.0, 0.215, -0.205, 0.195], [0.3, 0.18, -0.16, 0.155],
    [0.6, 0.125, -0.1, 0.1], [0.85, 0.075, -0.055, 0.052], [1.02, 0.045, -0.03, 0.028], [1.12, 0.02, -0.015, 0.02]
  ];
  const S = 18;
  const pos: number[] = [];
  const idx: number[] = [];
  const col: number[] = [];
  const back = new THREE.Color(0x27313c);
  const side = new THREE.Color(0x5c6a77);
  const belly = new THREE.Color(0xc3c9cc);
  const c = new THREE.Color();
  P.forEach(([z, t, b, w], i) => {
    for (let j = 0; j <= S; j++) {
      const a = (j / S) * Math.PI * 2;
      const up = Math.cos(a);
      pos.push(Math.sin(a) * w, (t + b) / 2 + (up * (t - b)) / 2, z);
      c.copy(side).lerp(up > 0 ? back : belly, Math.min(1, Math.abs(up) * 1.6));
      col.push(c.r, c.g, c.b);
    }
    if (i) for (let j = 0; j < S; j++) idx.push((i - 1) * (S + 1) + j, i * (S + 1) + j, (i - 1) * (S + 1) + j + 1, (i - 1) * (S + 1) + j + 1, i * (S + 1) + j, i * (S + 1) + j + 1);
  });
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  body.setIndex(idx);
  // The fins: thin plates cut to shape
  const fin = (out: [number, number][], place: (g: THREE.BufferGeometry) => void): THREE.BufferGeometry => {
    const s = new THREE.Shape();
    s.moveTo(out[0][0], out[0][1]);
    s.splineThru(out.slice(1).map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2, curveSegments: 14 });
    g.translate(0, 0, -0.006);
    place(g);
    const n = g.attributes.position.count;
    g.deleteAttribute('uv');
    const k = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) k.set([back.r, back.g, back.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(k, 3));
    return g;
  };
  const parts = [
    body.toNonIndexed(),
    // Dorsal: swept back (shape x is along the body)
    fin([[0, 0], [0.11, 0.13], [0.27, 0.24], [0.23, 0.11], [0.25, 0]], (g) => g.rotateY(-Math.PI / 2).translate(0, 0.19, -0.08)),
    ...[-1, 1].map((s) => fin([[0, 0], [0.16, -0.05], [0.36, -0.2], [0.17, -0.17], [0, -0.13]], (g) => (s < 0 ? g.scale(-1, 1, 1) : g).rotateX(-Math.PI / 2).rotateZ(-s * 0.55).translate(s * 0.13, -0.1, -0.55))),
    ...[-1, 1].map((s) => fin([[0, 0.06], [0.16, 0.0], [0.33, -0.15], [0.15, -0.1], [0, -0.07]], (g) => (s < 0 ? g.scale(-1, 1, 1) : g).rotateX(-Math.PI / 2).translate(0, 0.0, 1.08)))
  ];
  for (const g of parts) {
    g.deleteAttribute('normal');
    g.computeVertexNormals();
  }
  const all = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
  return all;
}

/** One dolphin; `bend` arches its back (the nose and the tail both let fall). */
export function dolphin(geo = dolphinGeometry()): { m: THREE.Mesh; bend: { value: number } } {
  const bend = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0.0, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBend = bend;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uBend;').replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.y -= uBend * position.z * position.z;');
  };
  mat.customProgramCacheKey = () => 'l21-dolphin';
  return { m: new THREE.Mesh(geo, mat), bend };
}

export interface Leap {
  /** Seconds into the shot it comes out of the water; how far off to the side; how far ahead. */
  at: number;
  side: number;
  ahead: number;
}

/** Dolphins up alongside, each leaping when its time comes. */
export class Dolphins {
  readonly group = new THREE.Group();
  private readonly all: { m: THREE.Mesh; bend: { value: number }; leap: Leap; was: number }[];

  constructor(leaps: Leap[]) {
    const geo = dolphinGeometry();
    this.all = leaps.map((leap) => {
      const { m, bend } = dolphin(geo);
      m.castShadow = true;
      m.frustumCulled = false;
      m.rotation.order = 'YXZ';
      this.group.add(m);
      return { m, bend, leap, was: -1 };
    });
  }

  /**
   * `s` seconds into the shot. `place` puts a point off the van's line (side, ahead) in the
   * world; `splash` is told where one goes out or in.
   */
  update(s: number, heading: number, place: (side: number, ahead: number, out: THREE.Vector3) => THREE.Vector3, splash: (p: THREE.Vector3, out: boolean) => void): void {
    const T = 1.18;
    const G = 9.8;
    const v0 = (G * T) / 2;
    for (const d of this.all) {
      // (one leap, and a second a bit later for whoever's early)
      const cycle = 2.5;
      const n = Math.floor((s - d.leap.at) / cycle);
      const u = s - d.leap.at - Math.max(0, n) * cycle;
      const on = u > -0.25 && u < T + 0.35;
      d.m.visible = on;
      if (!on) {
        d.was = -1;
        continue;
      }
      const vy = v0 - G * u;
      place(d.leap.side, d.leap.ahead + u * 0.8, d.m.position);
      const sea = d.m.position.y;
      const y = v0 * u - 0.5 * G * u * u - 0.35;
      d.m.position.y = sea + y;
      d.m.rotation.set(Math.atan2(vy, 8.6), heading, 0.12 * Math.sin(u * 3 + d.leap.side));
      d.bend.value = 0.06 + 0.13 * Math.sin(Math.PI * THREE.MathUtils.clamp(u / T, 0, 1)) + 0.05 * Math.sin(u * 9);
      const now = u < 0.05 ? 0 : u < T - 0.05 ? 1 : 2;
      if (now !== d.was && d.was >= 0) splash(d.m.position.clone().setY(sea), now === 1);
      d.was = now;
    }
  }
}
