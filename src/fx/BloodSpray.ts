import * as THREE from 'three';
import type { Footing } from './BloodPatch';

/** One drop. Metres, seconds. */
export interface SprayDrop {
  alive: boolean;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** How far it's come, so its smear never reaches back past where it started. */
  gone: number;
  age: number;
  life: number;
  /** Radius. */
  r: number;
  alpha: number;
  drag: number;
  gravity: number;
  floorY: number;
  /** What there is of that floor (null: all of it): over a drop, it goes on past. */
  foot: Footing | null;
  /** Lies where it lands, rather than being gone. */
  stays: boolean;
  down: boolean;
  cr: number; cg: number; cb: number;
}

const LIGHT = /* glsl */ `
  vec3 ambient = ambientLightColor;
  vec3 direct = vec3(0.0);
  IncidentLight l;
  #if NUM_POINT_LIGHTS > 0
  for (int i = 0; i < NUM_POINT_LIGHTS; i++) { getPointLightInfo(pointLights[i], h, l); direct += l.color; }
  #endif
  #if NUM_SPOT_LIGHTS > 0
  for (int i = 0; i < NUM_SPOT_LIGHTS; i++) { getSpotLightInfo(spotLights[i], h, l); direct += l.color; }
  #endif
  #if NUM_DIR_LIGHTS > 0
  for (int i = 0; i < NUM_DIR_LIGHTS; i++) direct += directionalLights[i].color;
  #endif
  #if NUM_HEMI_LIGHTS > 0
  for (int i = 0; i < NUM_HEMI_LIGHTS; i++) ambient += 0.5 * (hemisphereLights[i].skyColor + hemisphereLights[i].groundColor);
  #endif
  vCol = pow(aCol.rgb, vec3(2.2)) * (ambient + 0.6 * direct) * RECIPROCAL_PI;
`;

const VERT = (lit: boolean): string => /* glsl */ `
  ${lit ? '#include <common>\n#include <lights_pars_begin>' : ''}
  attribute vec4 aHead;
  attribute vec3 aTail;
  attribute vec4 aCol;
  uniform float uPx;
  varying vec3 vCol;
  varying float vA;
  varying vec2 vP;
  varying float vLen;
  varying float vBig;
  void main() {
    vec3 h = (modelViewMatrix * vec4(aHead.xyz, 1.0)).xyz;
    vec3 t = (modelViewMatrix * vec4(aTail, 1.0)).xyz;
    ${lit ? LIGHT : 'vCol = aCol.rgb;'}
    vec3 v = normalize(-h);
    vec3 ax = h - t;
    ax -= v * dot(ax, v);
    float len = length(ax);
    vec3 up = len > 1e-5 ? ax / len : normalize(cross(v, vec3(1.0, 0.0, 0.0)));
    vec3 side = cross(up, v);
    // Never thinner than a pixel: a speck too small to see gets fainter instead of flickering
    float px = max(0.02, -h.z) * 2.0 / (projectionMatrix[1][1] * uPx);
    float w = max(aHead.w, px * 0.75);
    vA = aCol.a * clamp(aHead.w / w, 0.42, 1.0);
    vBig = w / px;
    vLen = len / w;
    vP = vec2(position.x, position.y > 0.0 ? vLen + 1.0 : -1.0);
    vec3 p = h + side * position.x * w + up * (position.y > 0.0 ? w : -len - w);
    gl_Position = -h.z < 0.06 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * vec4(p, 1.0);
  }
`;

const FRAG = (lit: boolean): string => /* glsl */ `
  varying vec3 vCol;
  varying float vA;
  varying vec2 vP;
  varying float vLen;
  varying float vBig;
  void main() {
    // A drop with its tail drawn out behind it, coming to a point
    float k = clamp(vP.y / max(vLen, 1e-3), 0.0, 1.0);
    float r = vLen < 0.05 ? 1.0 : mix(0.3, 1.0, k);
    float d = length(vec2(vP.x, vP.y - k * vLen)) / r;
    float soft = clamp(1.2 / vBig, 0.12, 0.75);
    float a = 1.0 - smoothstep(1.0 - soft, 1.0, d);
    if (a < 0.01) discard;
    vec3 c = vCol;
    // Near enough to make out: round and wet, a glint on the top of it
    float near = smoothstep(2.0, 5.0, vBig);
    c *= 1.0 + near * (0.25 - 0.5 * d * d);
    c += near * 0.22 * (1.0 - smoothstep(0.1, 0.4, length(vec2(vP.x + 0.3, vP.y - vLen - 0.25))));
    gl_FragColor = vec4(c, vA * a * (vLen < 0.05 ? 1.0 : mix(0.35, 1.0, k)));
    ${lit ? '#include <tonemapping_fragment>\n#include <colorspace_fragment>' : ''}
  }
`;

/**
 * Blood in the air: thousands of drops, most of them fine as mist, each a
 * tapering streak along the way it's going and a speck once it's slowed. All
 * one draw. `lit`: they take the scene's lights, as the other particles do.
 */
export class SprayPool {
  private drops: SprayDrop[] = [];
  private cursor = 0;
  private live = 0;
  private head: Float32Array;
  private tail: Float32Array;
  private col: Float32Array;
  private geo = new THREE.InstancedBufferGeometry();
  private attrs: THREE.InstancedBufferAttribute[];

  constructor(scene: THREE.Scene, private max: number, lit: boolean) {
    for (let i = 0; i < max; i++) {
      this.drops.push({ alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, gone: 0, age: 0, life: 1, r: 0.002, alpha: 1, drag: 0, gravity: 9.8, floorY: -1e9, foot: null, stays: false, down: false, cr: 0, cg: 0, cb: 0 });
    }
    this.head = new Float32Array(max * 4);
    this.tail = new Float32Array(max * 3);
    this.col = new Float32Array(max * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.attrs = [new THREE.InstancedBufferAttribute(this.head, 4), new THREE.InstancedBufferAttribute(this.tail, 3), new THREE.InstancedBufferAttribute(this.col, 4)];
    ['aHead', 'aTail', 'aCol'].forEach((k, i) => this.geo.setAttribute(k, this.attrs[i].setUsage(THREE.DynamicDrawUsage)));
    this.geo.instanceCount = 0;
    const px = { value: 1080 };
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT(lit),
      fragmentShader: FRAG(lit),
      uniforms: lit ? { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), uPx: px } : { uPx: px },
      lights: lit,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    const mesh = new THREE.Mesh(this.geo, mat);
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    const size = new THREE.Vector2();
    mesh.onBeforeRender = (r) => {
      px.value = r.getDrawingBufferSize(size).y;
    };
    scene.add(mesh);
  }

  spawn(): SprayDrop {
    const d = this.drops[this.cursor];
    this.cursor = (this.cursor + 1) % this.max;
    d.alive = true;
    d.down = false;
    d.stays = false;
    d.foot = null;
    d.age = d.gone = 0;
    this.live = 1;
    return d;
  }

  clear(): void {
    for (const d of this.drops) d.alive = false;
    this.geo.instanceCount = 0;
    this.live = 0;
  }

  update(dt: number): void {
    if (!this.live) return;
    let n = 0;
    for (const d of this.drops) {
      if (!d.alive) continue;
      d.age += dt;
      if (d.age >= d.life) {
        d.alive = false;
        continue;
      }
      let tx = 0, ty = 0, tz = 0;
      if (!d.down) {
        const k = Math.exp(-d.drag * dt);
        d.vy -= d.gravity * dt;
        d.vx *= k;
        d.vy *= k;
        d.vz *= k;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;
        const sp = Math.hypot(d.vx, d.vy, d.vz);
        d.gone += sp * dt;
        if (d.y < d.floorY + 0.004 && d.vy < 0 && d.foot && !d.foot.has(d.x, d.z)) d.floorY = -1e9;
        if (d.y < d.floorY + 0.004 && d.vy < 0) {
          if (!d.stays) {
            d.alive = false;
            continue;
          }
          d.y = d.floorY + 0.004;
          d.down = true;
        } else if (sp > 1e-3) {
          // As far as it moves while the shutter's open
          const len = Math.min(0.3, sp * 0.013, d.gone) / sp;
          tx = d.vx * len;
          ty = d.vy * len;
          tz = d.vz * len;
        }
      }
      const i4 = n * 4, i3 = n * 3;
      this.head[i4] = d.x;
      this.head[i4 + 1] = d.y;
      this.head[i4 + 2] = d.z;
      this.head[i4 + 3] = d.r;
      this.tail[i3] = d.x - tx;
      this.tail[i3 + 1] = d.y - ty;
      this.tail[i3 + 2] = d.z - tz;
      this.col[i4] = d.cr;
      this.col[i4 + 1] = d.cg;
      this.col[i4 + 2] = d.cb;
      this.col[i4 + 3] = d.alpha * Math.min(1, (1 - d.age / d.life) * 1.8);
      n++;
    }
    this.live = n;
    this.geo.instanceCount = n;
    if (!n) return;
    this.attrs.forEach((a) => {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    });
  }
}
