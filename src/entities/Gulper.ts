import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Hound, paint, profiledTube, wetFlesh } from './AlienCreatures';

/**
 * Gulper — a heap of slime with a mouth. Clear enough to see what's in it:
 * its heart, lit and beating, a few loops of gut, the bones of the last
 * thing it had. It gathers itself down, throws itself along in hops and
 * lands in a splat; close to, the whole front of it opens, lipless, toothed
 * all round. What it swallows can be watched going down in it.
 *
 * Most of what's shot at it goes in and does it little harm; the heart's
 * the thing to hit. Acid burns it down. Its mouth open, the grabber can go
 * in after the heart and have it out.
 *
 * (Built on the Hound, so everything that can hit, burn or catch one of
 * those finds it: its own body, its own minds in SinkholeScene.)
 */
export type GulperMode = 'idle' | 'crouch' | 'hop' | 'land' | 'gape' | 'snap' | 'chew' | 'heave' | 'dead';

const R = 1;
/** The mouth: how far round the front it goes (from its middle, across and up), and how high its middle is. */
const MW = 0.92;
const MH = 0.62;
const MY = 0.16;

const SHAPE = `
  uniform float uT; uniform float uOpen; uniform float uSq; uniform float uWob; uniform vec3 uLean;
  // How far round the mouth's rim this way out of it is: 1 on the rim, 0 in the middle of it
  float rim(vec3 d) {
    float a = atan(d.x, max(d.z, -0.2)); float b = asin(clamp(d.y, -1.0, 1.0)) - ${MY.toFixed(2)};
    float h = ${MH.toFixed(2)} * (0.1 + 0.95 * uOpen);
    float w = ${MW.toFixed(2)} * (0.72 + 0.3 * uOpen);
    float corner = b + a * a * 0.16 * (1.0 - uOpen);
    return d.z < -0.1 ? 3.0 : length(vec2(a / w, corner / h));
  }
  vec3 slime(vec3 d) {
    float lumps = 0.055 * sin(d.x * 5.0 + uT * 1.1) * sin(d.y * 4.0 - uT * 0.9 + 1.0) + 0.04 * sin(d.z * 7.0 + d.x * 3.0 + uT * 1.6) + 0.03 * sin(d.y * 11.0 + d.z * 6.0 - uT * 1.3);
    float r = 1.0 + lumps * (1.0 + uWob * 2.4) + uWob * 0.09 * sin(d.y * 6.0 - uT * 17.0);
    float q = rim(d);
    // Its lip standing out round it, and the way in
    r += 0.10 * exp(-pow((q - 1.12) * 5.0, 2.0)) * (0.35 + 0.65 * uOpen);
    float in_ = 1.0 - smoothstep(0.55, 1.0, q);
    vec3 p = d * r;
    vec3 throat = vec3(d.x * 0.34, 0.02 + d.y * 0.3, -0.22 + 0.25 * q);
    p = mix(p, throat, in_ * smoothstep(0.02, 0.35, uOpen));
    // Sat down in a heap, wider at the foot; squashed and stretched
    float foot = smoothstep(0.1, -0.9, p.y);
    p.xz *= 1.0 + foot * 0.22 + uSq * 0.32 * (1.0 - 0.3 * p.y);
    p.y = (p.y < 0.0 ? p.y * (0.62 - 0.12 * foot) : p.y * 0.94) * (1.0 - uSq * 0.36);
    // Its skirt, creeping
    p.xz *= 1.0 + smoothstep(-0.42, -0.55, p.y) * (0.10 + 0.05 * sin(atan(d.x, d.z) * 9.0 + uT * 1.4));
    p += uLean * smoothstep(-0.6, 1.0, p.y);
    return p;
  }`;

function teeth(): THREE.BufferGeometry {
  // Each at the origin pointing +y, told where round the rim it stands: the shader puts it there
  const parts: THREE.BufferGeometry[] = [];
  const add = (n: number, len: number, thick: number, at: number): void => {
    for (let k = 0; k < n; k++) {
      const h = Math.abs(Math.sin(k * 12.9898 + at * 78.2)) % 1;
      const l = len * (0.55 + h * 0.75);
      const g = new THREE.ConeGeometry(thick * (0.8 + h * 0.5), l, 7, 4);
      g.translate(0, l * 0.42, 0);
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - Math.pow(Math.max(0, p.getY(i) / l), 2) * l * 0.3);
      const m = p.count;
      g.setAttribute('ring', new THREE.BufferAttribute(new Float32Array(m * 2).map((_, i) => (i % 2 ? at : ((k + h * 0.5) / n) * Math.PI * 2)), 2));
      parts.push(g.toNonIndexed());
    }
  };
  add(26, 0.24, 0.036, 1.0);
  add(19, 0.17, 0.028, 0.8);
  const g = mergeGeometries(parts, false)!;
  return g;
}

let bodyGeo: THREE.BufferGeometry | null = null;
let teethGeo: THREE.BufferGeometry | null = null;
let innards: THREE.BufferGeometry | null = null;
let bones: THREE.BufferGeometry | null = null;
let gutMat: THREE.MeshPhysicalMaterial | null = null;
let boneMat: THREE.MeshStandardMaterial | null = null;

function guts(): THREE.BufferGeometry {
  if (innards) return innards;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 26; i++) {
    const a = i * 1.02;
    const u = i / 25;
    pts.push(new THREE.Vector3(Math.cos(a) * (0.3 + 0.12 * Math.sin(i * 1.7)), -0.3 + u * 0.34 + 0.06 * Math.sin(i * 2.3), -0.22 + Math.sin(a) * 0.26));
  }
  const c = new THREE.CatmullRomCurve3(pts);
  innards = profiledTube(c, 220, 9, (u, a) => 0.062 * (1 + 0.24 * Math.sin(u * 190) + 0.12 * Math.cos(a * 2)));
  paint(innards, (p, _n, o) => void o.setRGB(0.62, 0.2, 0.34).lerp(new THREE.Color(0.3, 0.42, 0.2), 0.5 + 0.5 * Math.sin(p.x * 9 + p.y * 14)));
  return innards;
}
/** The last thing it had: a hound's skull, some ribs, a leg bone or two. */
function leavings(): THREE.BufferGeometry {
  if (bones) return bones;
  const parts: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, p: [number, number, number], r: [number, number, number]): void => {
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3(1, 1, 1)));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    parts.push(g.index ? g.toNonIndexed() : g);
  };
  const skull = new THREE.SphereGeometry(0.15, 20, 16);
  const p = skull.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const x = p.getX(i);
    const y = p.getY(i);
    const snout = z > 0.03 ? 1 + (z - 0.03) * 9 : 1;
    const socket = Math.exp(-((Math.abs(x) - 0.075) ** 2 + (y - 0.05) ** 2 + (z - 0.1) ** 2) * 900) * 0.05;
    p.setXYZ(i, x * (z > 0.03 ? 0.72 : 1) * (1 - socket * 6), y * (z > 0.03 ? 0.62 : 0.9), z * snout * (1 - socket * 4));
  }
  skull.computeVertexNormals();
  put(skull, [0.3, -0.2, -0.12], [0.3, 0.7, 0.5]);
  for (let k = 0; k < 5; k++) put(new THREE.TorusGeometry(0.15 + (k % 2) * 0.02, 0.013, 6, 18, 3.3), [-0.28 + k * 0.05, -0.02 + k * 0.03, -0.34 + k * 0.05], [0.3 * k, 0.5, k * 0.2]);
  for (const [x, y, z, a] of [[-0.05, -0.34, 0.12, 0.7], [0.1, 0.16, -0.42, -0.9]] as const) {
    put(new THREE.CapsuleGeometry(0.02, 0.3, 3, 8), [x, y, z], [1.2, a, 0.4]);
    put(new THREE.SphereGeometry(0.036, 8, 6), [x + Math.sin(a) * 0.15, y + 0.05, z + 0.12], [0, 0, 0]);
  }
  bones = mergeGeometries(parts, false)!;
  return bones;
}

export class Gulper extends Hound {
  mode: GulperMode = 'idle';
  modeT = 0;
  /** How big: 1 is up to his chest; the big ones' 1.6. */
  readonly size: number;
  /** Its mouth: 0 shut, 1 wide; and what it's going to. */
  gape = 0;
  gapeTo = 0;
  /** Its squash (1 flat down, −1 drawn up) and the wobble left from landing. */
  squash = 0;
  private squashV = 0;
  squashTo = 0;
  wobble = 0;
  readonly lean = new THREE.Vector3();
  /** Somebody else is moving it (a fight it's in). */
  scripted = false;
  /** It knows he's there. */
  roused = false;
  /** Hopping: up at this, along at `vel`. */
  vy = 0;
  /** What's inside it, and how long it's been. */
  meal: THREE.Object3D | null = null;
  mealT = 0;
  heart: THREE.Mesh;
  heartHit: THREE.Mesh;
  private heartMat: THREE.MeshPhysicalMaterial;
  private halo: THREE.Mesh;
  private u: Record<string, THREE.IUniform>;
  private skin: THREE.MeshPhysicalMaterial;
  private pith = new THREE.Group();
  private eyes: { g: THREE.Group; d: THREE.Vector3; blink: number }[] = [];
  private clock = Math.random() * 20;
  /** Coming apart: 0..1. */
  burst = 0;
  tint: THREE.Color;

  constructor(size = 1, tint = 0x7fd8a0) {
    super(true);
    this.size = size;
    this.hp = 7 + size * 4;
    this.tint = new THREE.Color(tint);
    const g = this.group;
    g.scale.setScalar(size);
    g.add(this.body);
    this.body.position.y = 0.55;
    this.u = { uT: { value: this.clock }, uOpen: { value: 0 }, uSq: { value: 0 }, uWob: { value: 0 }, uLean: { value: this.lean }, uBurst: { value: 0 }, uTint: { value: this.tint } };
    if (!bodyGeo) {
      bodyGeo = new THREE.SphereGeometry(R, 96, 64);
      // (finest round the mouth, which is where it's bent most)
      bodyGeo.rotateX(Math.PI / 2);
    }
    // ---- Its skin: thick clear slime, darker and denser seen edge on, wet all over
    const skin = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08, transparent: true, side: THREE.FrontSide, depthWrite: true });
    this.skin = skin;
    skin.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${SHAPE}\nvarying float vRim; varying vec3 vD; varying float vLow;`)
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 sd = normalize(position); vec3 st = normalize(cross(sd, abs(sd.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))); vec3 sb = cross(sd, st);
           vec3 s0 = slime(sd); vec3 s1 = slime(normalize(sd + st * 0.03)); vec3 s2 = slime(normalize(sd + sb * 0.03));
           vec3 objectNormal = normalize(cross(s1 - s0, s2 - s0)); if (dot(objectNormal, sd) < 0.0 && rim(sd) > 1.0) objectNormal = -objectNormal;`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = s0; vRim = rim(sd); vD = sd; vLow = s0.y;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uT; uniform float uOpen; uniform float uBurst; uniform vec3 uTint; varying float vRim; varying vec3 vD; varying float vLow;
          float sh1(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          float sn(vec3 p){ vec3 i = floor(p); vec3 f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(mix(sh1(i), sh1(i+vec3(1,0,0)), f.x), mix(sh1(i+vec3(0,1,0)), sh1(i+vec3(1,1,0)), f.x), f.y), mix(mix(sh1(i+vec3(0,0,1)), sh1(i+vec3(1,0,1)), f.x), mix(sh1(i+vec3(0,1,1)), sh1(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          {
            float face = abs(dot(normalize(vNormal), normalize(vViewPosition)));
            float n1 = sn(vD * 3.0 + vec3(0.0, -uT * 0.12, 0.0)); float n2 = sn(vD * 9.0 + vec3(3.0, -uT * 0.2, 1.0));
            vec3 deep = uTint * vec3(0.16, 0.24, 0.2); vec3 pale = uTint * 1.05;
            vec3 c = mix(pale, deep, smoothstep(0.1, 0.8, n1 * 0.7 + n2 * 0.3 + (1.0 - face) * 0.25));
            // Bubbles caught in it, and veins
            float bub = smoothstep(0.80, 0.86, sn(vD * 15.0 + vec3(0.0, -uT * 0.35, 0.0)));
            c += pale * bub * 0.55;
            float vein = 1.0 - smoothstep(0.0, 0.05, abs(sn(vD * 4.2 + 7.0) - 0.5));
            c = mix(c, vec3(0.42, 0.08, 0.16), vein * 0.5);
            float mouthK = 1.0 - smoothstep(0.82, 1.12, vRim);
            float lipK = exp(-pow((vRim - 1.1) * 5.5, 2.0));
            c = mix(c, vec3(0.62, 0.16, 0.24), lipK * 0.75);
            c = mix(c, mix(vec3(0.34, 0.03, 0.08), vec3(0.02, 0.0, 0.01), smoothstep(0.85, 0.2, vRim)), mouthK);
            // Grit it's picked up along its foot
            float grit = smoothstep(-0.2, -0.5, vLow) * smoothstep(0.42, 0.62, sn(vD * 22.0));
            c = mix(c, vec3(0.13, 0.11, 0.12), grit * 0.8);
            diffuseColor.rgb = c;
            float al = mix(0.34, 0.93, pow(1.0 - face, 1.5)) + bub * 0.25 + vein * 0.2 + grit * 0.5 + smoothstep(0.0, -0.5, vLow) * 0.25;
            diffuseColor.a = clamp(mix(al, 1.0, max(mouthK, lipK * 0.8)), 0.0, 1.0);
            if (uBurst > 0.0 && sn(vD * 6.0) < uBurst * 1.25) discard;
          }`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          { // (light in it, coming back out: at its edges, and round the heart)
            float fr = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.4);
            float mk = smoothstep(0.82, 1.12, vRim);
            totalEmissiveRadiance += uTint * (0.05 + 0.34 * fr) * mk + vec3(0.30, 0.05, 0.05) * (1.0 - mk) * 0.25;
          }`
        );
    };
    skin.customProgramCacheKey = () => 'gulper';
    const m = new THREE.Mesh(bodyGeo, skin);
    m.frustumCulled = false;
    m.renderOrder = 2;
    this.body.add(m);
    // ---- Teeth, set round the rim wherever it's gone
    teethGeo ??= teeth();
    const tooth = new THREE.MeshPhysicalMaterial({ color: 0xe8dcb8, roughness: 0.26, clearcoat: 0.8 });
    tooth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader
        .replace(
          '#include <common>',
          `#include <common>\n${SHAPE}\nattribute vec2 ring; varying float vTip;
           vec3 rimDir(float t, float q) { float h = ${MH.toFixed(2)} * (0.1 + 0.95 * uOpen); float w = ${MW.toFixed(2)} * (0.72 + 0.3 * uOpen);
             float a = cos(t) * w * q; float b = sin(t) * h * q - a * a * 0.16 * (1.0 - uOpen) + ${MY.toFixed(2)}; return vec3(sin(a) * cos(b), sin(b), cos(a) * cos(b)); }`
        )
        .replace(
          '#include <beginnormal_vertex>',
          `vec3 rc = slime(rimDir(ring.x, ring.y)); vec3 ro = slime(rimDir(ring.x, ring.y + 0.12)); vec3 rs = slime(rimDir(ring.x + 0.05, ring.y));
           vec3 ty = normalize(slime(vec3(0.0, sin(${MY.toFixed(2)}), cos(${MY.toFixed(2)}))) * 0.0 + (rc - ro) + vec3(0.0, 0.0, 0.05)); vec3 tx = normalize(rs - rc); vec3 tz = normalize(cross(tx, ty));
           if (tz.z < 0.0) tz = -tz; float grow = 0.3 + 0.7 * smoothstep(0.02, 0.4, uOpen);
           vec3 objectNormal = normalize(tx * normal.x + ty * normal.y + tz * normal.z);`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = rc + (tx * position.x + ty * position.y + tz * position.z) * grow; vTip = position.y / 0.25;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vTip;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(0.5, 0.2, 0.2), vec3(1.0), smoothstep(0.0, 0.5, vTip));');
    };
    tooth.customProgramCacheKey = () => 'gulper-tooth';
    const tm = new THREE.Mesh(teethGeo, tooth);
    tm.frustumCulled = false;
    tm.renderOrder = 3;
    this.body.add(tm);
    // ---- What's in it
    gutMat ??= wetFlesh(3, { clearcoat: 0.6, rough: 0.4 });
    boneMat ??= new THREE.MeshStandardMaterial({ color: 0xd8ceb0, roughness: 0.55, emissive: 0x3a3828, emissiveIntensity: 0.4 });
    this.pith.add(new THREE.Mesh(guts(), gutMat), new THREE.Mesh(leavings(), boneMat));
    this.body.add(this.pith);
    this.heartMat = new THREE.MeshPhysicalMaterial({ color: 0xff5a30, emissive: 0xff4a18, emissiveIntensity: 2.4, roughness: 0.25, clearcoat: 1 });
    const hg = new THREE.SphereGeometry(0.15, 22, 16);
    const hp = hg.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < hp.count; i++) {
      const y = hp.getY(i);
      hp.setX(i, hp.getX(i) * (1 + y * 2) + (y > 0.05 ? Math.sign(hp.getX(i)) * 0.02 : 0));
      hp.setY(i, y * 1.25);
    }
    hg.computeVertexNormals();
    this.heart = new THREE.Mesh(hg, this.heartMat);
    this.heart.position.set(0.02, 0.24, -0.28);
    this.body.add(this.heart);
    this.halo = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff5a20, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.heart.add(this.halo);
    // ---- Three eyes, set in the top of it wherever they've drifted to
    const white = new THREE.MeshPhysicalMaterial({ color: 0xe8e2b0, roughness: 0.1, clearcoat: 1 });
    const dark = new THREE.MeshBasicMaterial({ color: 0x050204 });
    for (const [x, y, r] of [[-0.4, 0.86, 0.085], [0.12, 0.98, 0.115], [0.5, 0.8, 0.07]] as const) {
      const e = new THREE.Group();
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), white);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(r * 0.62, 12, 8), dark);
      pupil.position.z = r * 0.5;
      pupil.scale.set(0.42, 1, 0.9);
      e.add(ball, pupil);
      this.body.add(e);
      const d = new THREE.Vector3(x, y, 0.62).normalize();
      this.eyes.push({ g: e, d, blink: Math.random() * 6 });
    }
    // ---- What a shot can find: all of it, and the heart
    const hm = new THREE.MeshBasicMaterial({ visible: false });
    const hb = new THREE.Mesh(new THREE.SphereGeometry(1.02, 12, 9), hm);
    hb.position.y = 0.55;
    hb.scale.set(1.08, 0.82, 1.08);
    hb.userData.hound = this;
    this.heartHit = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 8), hm);
    this.heartHit.position.copy(this.heart.position).setY(0.55 + this.heart.position.y);
    this.heartHit.userData.hound = this;
    this.heartHit.userData.head = true;
    g.add(hb, this.heartHit);
    this.hitboxes.push(hb);
  }

  mouthWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.group.localToWorld(out.set(0, 0.72, 0.8));
  }

  /** Down its throat: something it's shut its mouth on. It shrinks into the middle of it. */
  swallow(o: THREE.Object3D): void {
    this.meal = o;
    this.mealT = 0;
    this.body.attach(o);
  }

  animate(dt: number, _t: number): void {
    this.clock += dt * (this.alive ? 1 : 0.2);
    this.modeT += dt;
    // Its squash on a spring: it never just stops
    this.squashV += ((this.squashTo - this.squash) * 150 - this.squashV * 9) * dt;
    this.squash = THREE.MathUtils.clamp(this.squash + this.squashV * dt, -0.9, 1.3);
    this.wobble *= Math.exp(-dt * 2.6);
    const k = this.gapeTo > this.gape ? 9 : 14;
    this.gape += (this.gapeTo - this.gape) * Math.min(1, dt * k);
    const u = this.u;
    u.uT.value = this.clock;
    u.uOpen.value = this.gape;
    u.uSq.value = this.squash;
    u.uWob.value = Math.min(1, this.wobble + Math.abs(this.squashV) * 0.03);
    u.uBurst.value = this.burst;
    // The heart
    const rate = this.mode === 'idle' ? 1.1 : 1.9;
    const b = (this.clock * rate) % 1;
    const beat = Math.exp(-b * 9) + 0.6 * Math.exp(-Math.max(0, b - 0.22) * 11) * (b > 0.22 ? 1 : 0);
    this.heart.scale.setScalar(1 + beat * 0.16);
    this.heartMat.emissiveIntensity = this.alive ? 1.6 + beat * 2.6 : 0.2;
    this.halo.scale.setScalar(1 + beat * 0.5);
    this.halo.visible = this.alive;
    const sy = 1 - this.squash * 0.3;
    this.heart.position.set(0.02 + this.lean.x * 0.4, 0.24 * sy, -0.28);
    this.pith.scale.set(1 + this.squash * 0.2, sy, 1 + this.squash * 0.2);
    this.pith.rotation.y = Math.sin(this.clock * 0.5) * 0.25;
    this.pith.position.y = Math.sin(this.clock * 1.3) * 0.03;
    // Its eyes on the top of it, riding it
    for (const e of this.eyes) {
      const open = this.gape;
      const up = e.d.y + open * 0.12;
      e.g.position.set(e.d.x, up * 0.94 * (1 - this.squash * 0.34), e.d.z - open * 0.12).multiplyScalar(0.97).add(this.lean);
      e.blink -= dt;
      if (e.blink < -0.12) e.blink = 1.5 + Math.random() * 5;
      e.g.scale.set(1, e.blink < 0 || !this.alive ? 0.1 : 1, 1);
    }
    // What it's had, going down: tumbling slow, smaller, till it's not much
    if (this.meal) {
      this.mealT += dt;
      const m = this.meal;
      const s = Math.max(0.3, 0.62 - this.mealT * 0.05);
      m.scale.lerp(new THREE.Vector3(s, s, s), Math.min(1, dt * 5));
      m.position.lerp(new THREE.Vector3(0, -0.12, -0.02), Math.min(1, dt * 5));
      m.rotation.x += dt * (1.2 + Math.sin(this.clock * 6) * 1.5);
      m.rotation.z += dt * 0.8;
    }
  }

  ragdollRest(): void {}

  /** Its own things, off the card. */
  free(): void {
    this.skin.dispose();
    this.heartMat.dispose();
  }
}
