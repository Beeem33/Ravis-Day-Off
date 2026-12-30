import * as THREE from 'three';
import { profiledTube } from './AlienCreatures';

/**
 * Drifter — bigger than a bus, and lighter than it looks: a great slow
 * thing between a ray and a jellyfish, going round and round the shaft on
 * its wings. The light comes through them; under it hang its feelers, and in
 * the middle of its belly a knot of the same flesh as grows on the rock.
 *
 * It takes no notice of anything. He can hang from it.
 */
const SPAN = 6.4;
const WAVE = `
  uniform float uT;
  // Out along the wing it lags: the beat runs from its back to its tips, and from its nose to its tail
  float beat(vec3 p) { float s = abs(p.x) / ${SPAN.toFixed(1)}; return sin(uT * 1.25 - s * 2.1 - p.z * 0.16) * s * s * 2.3 + sin(uT * 1.25 - 0.4) * 0.16 * (1.0 - s); }
  float ripple(vec3 p) { float s = abs(p.x) / ${SPAN.toFixed(1)}; return sin(p.z * 2.1 - uT * 3.2 + s * 3.0) * 0.12 * smoothstep(0.35, 1.0, s); }`;

export class Drifter {
  readonly group = new THREE.Group();
  private u = { uT: { value: 0 } };
  private feelers: THREE.InstancedMesh;
  private path: THREE.CatmullRomCurve3;
  /** Round its path, 0..1. */
  k = 0;
  /** The seconds it takes to go round. */
  static readonly ROUND = 34;
  /** Where its belly is (its own space): the grip hangs there. */
  static readonly BELLY = new THREE.Vector3(0, -0.72, 0.3);
  readonly vel = new THREE.Vector3();
  private was = new THREE.Vector3();
  /** Sunk a little with him hanging on it. */
  load = 0;
  private dip = 0;

  constructor(path: THREE.Vector3[]) {
    this.path = new THREE.CatmullRomCurve3(path, true, 'centripetal');
    // ---- Its body: a wide thin wing thickest down the middle, a notch at the nose, a tail
    const N = 60;
    const M = 24;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const lead = (s: number): number => 2.5 * Math.pow(Math.max(0, 1 - Math.pow(s, 1.7)), 0.62) - 0.32 * Math.exp(-s * s * 60) + s * s * 0.35;
    const trail = (s: number): number => -2.1 * Math.pow(Math.max(0, 1 - Math.pow(s, 1.25)), 0.8) + s * s * 0.35 - 0.16 * Math.abs(Math.sin(s * 22)) * (1 - s);
    for (const side of [1, -1])
      for (let i = 0; i <= N; i++) {
        const x = (i / N) * 2 - 1;
        const s = Math.abs(x);
        const a = lead(s);
        const b = trail(s);
        for (let j = 0; j <= M; j++) {
          const v = j / M;
          const z = a + (b - a) * v;
          const thick = (0.62 * Math.exp(-s * s * 9) + 0.12 * (1 - s)) * Math.pow(Math.sin(Math.PI * Math.min(1, v * 0.96 + 0.02)), 0.7);
          pos.push(x * SPAN, side * thick * (side > 0 ? 0.75 : 1), z);
          uv.push(x, v);
        }
      }
    const row = M + 1;
    const sheet = (N + 1) * row;
    for (const [o, flip] of [[0, false], [sheet, true]] as const)
      for (let i = 0; i < N; i++)
        for (let j = 0; j < M; j++) {
          const q = o + i * row + j;
          if (flip) idx.push(q, q + row, q + 1, q + row, q + row + 1, q + 1);
          else idx.push(q, q + 1, q + row, q + row, q + 1, q + row + 1);
        }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const skin = new THREE.MeshStandardMaterial({ color: 0x9fb8d8, roughness: 0.32, transparent: true, side: THREE.DoubleSide });
    skin.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>\n${WAVE}\nvarying vec2 vQ;`)
        .replace(
          '#include <beginnormal_vertex>',
          `float bx = (beat(position + vec3(0.1, 0.0, 0.0)) - beat(position - vec3(0.1, 0.0, 0.0))) / 0.2; float bz = (ripple(position + vec3(0.0, 0.0, 0.05)) - ripple(position - vec3(0.0, 0.0, 0.05))) / 0.1;
           vec3 objectNormal = normalize(normal + vec3(-bx, 0.0, -bz) * normal.y);`
        )
        .replace('#include <begin_vertex>', 'vec3 transformed = position; transformed.y += beat(position) + ripple(position); transformed.x *= 1.0 - 0.05 * abs(beat(position)); vQ = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nuniform float uT; varying vec2 vQ;
          float dh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float dn(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(dh(i), dh(i+vec2(1,0)), f.x), mix(dh(i+vec2(0,1)), dh(i+vec2(1,1)), f.x), f.y); }`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float ds = abs(vQ.x);
          float up = gl_FrontFacing ? 1.0 : 0.0;
          float spots = smoothstep(0.62, 0.7, dn(vec2(vQ.x * 26.0, vQ.y * 13.0))) * smoothstep(0.9, 0.3, ds);
          vec3 dc = mix(vec3(0.16, 0.2, 0.36), vec3(0.46, 0.34, 0.5), dn(vec2(vQ.x * 7.0, vQ.y * 5.0 + 3.0)));
          dc = mix(dc, vec3(0.86, 0.66, 0.7), smoothstep(0.55, 1.0, ds) * 0.6);
          dc = mix(dc, vec3(0.62, 0.86, 0.9), spots * 0.8);
          // Its bones: rays running out to the edge, light going along them
          float ray = abs(fract(ds * 9.0 + vQ.y * 1.2) - 0.5) * 2.0; float rib = smoothstep(0.86, 0.98, ray) * smoothstep(0.06, 0.2, ds);
          diffuseColor.rgb = mix(dc, vec3(0.1, 0.12, 0.2), rib * 0.6);
          diffuseColor.a = mix(0.97, 0.62, smoothstep(0.25, 0.95, ds)) + rib * 0.2;`
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float run = pow(0.5 + 0.5 * sin(ds * 11.0 - uT * 2.2 + vQ.y * 3.0), 5.0);
          totalEmissiveRadiance += vec3(0.18, 0.75, 0.9) * (rib * (0.25 + 1.5 * run) + spots * 0.7) + dc * vec3(0.5, 0.42, 0.4) * smoothstep(0.3, 1.0, ds) * 0.35;`
        );
    };
    skin.customProgramCacheKey = () => 'drifter';
    const m = new THREE.Mesh(g, skin);
    m.frustumCulled = false;
    this.group.add(m);
    // ---- Two horns either side of its mouth, a tail behind, eyes at the roots of the horns
    const dark = new THREE.MeshStandardMaterial({ color: 0x4a4a6a, roughness: 0.4 });
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(s * 0.55, 0, 2.0), new THREE.Vector3(s * 0.75, -0.1, 2.75), new THREE.Vector3(s * 0.45, -0.3, 3.3)]);
      this.group.add(new THREE.Mesh(profiledTube(c, 16, 10, (u, a) => (0.2 - 0.14 * u) * (1 + 0.4 * Math.abs(Math.cos(a)))), dark));
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), new THREE.MeshStandardMaterial({ color: 0x0a0806, roughness: 0.05, emissive: 0x2a5a70, emissiveIntensity: 0.4 }));
      e.position.set(s * 0.95, 0.12, 1.75);
      this.group.add(e);
    }
    const tc = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, -1.6), new THREE.Vector3(0, 0.1, -3.4), new THREE.Vector3(0, -0.25, -5.4), new THREE.Vector3(0, -0.1, -7.2)]);
    this.group.add(new THREE.Mesh(profiledTube(tc, 34, 8, (u) => 0.16 * (1 - u * 0.93)), dark));
    // ---- Feelers off its belly, trailing
    const F = 34;
    const fc = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -0.33, 0), new THREE.Vector3(0, -0.66, 0), new THREE.Vector3(0, -1, 0)]);
    const fg = profiledTube(fc, 22, 4, (u) => 0.011 * (1 - u * 0.6) * (1 + 0.8 * Math.pow(Math.max(0, Math.sin(u * 40)), 4)));
    const fm = new THREE.MeshLambertMaterial({ color: 0x1c3448, emissive: 0x2ab8d8, transparent: true, opacity: 0.85, depthWrite: false });
    fm.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.u);
      // (beads of light down each, running; and thinned to nothing right by his eye, hanging in among them)
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uT; varying float vF;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= smoothstep(0.7, 2.6, length(vViewPosition));')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= 0.1 + 1.1 * pow(max(0.0, sin(vF * 40.0)), 4.0) * (0.45 + 0.55 * sin(uT * 2.4 - vF * 5.0));');
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; varying float vF;').replace(
        '#include <begin_vertex>',
        `vec3 transformed = position; vF = -position.y; { float d = -position.y; float s = instanceMatrix[3].x * 2.0 + instanceMatrix[3].z;
          transformed.xz += vec2(sin(uT * 1.5 - d * 4.0 + s), cos(uT * 1.2 - d * 3.4 + s)) * d * d * 0.16; transformed.z -= d * d * 0.3; }`
      );
    };
    fm.customProgramCacheKey = () => 'drifter-feeler';
    this.feelers = new THREE.InstancedMesh(fg, fm, F);
    const mt = new THREE.Matrix4();
    for (let i = 0; i < F; i++) {
      const a = i * 2.4;
      const r = 0.55 + (i % 5) * 0.2;
      const l = 1.6 + (i % 7) * 0.5;
      mt.compose(new THREE.Vector3(Math.cos(a) * r * 1.3, -0.42, 0.2 + Math.sin(a) * r), new THREE.Quaternion(), new THREE.Vector3(1.4, l, 1.4));
      this.feelers.setMatrixAt(i, mt);
    }
    this.feelers.frustumCulled = false;
    this.group.add(this.feelers);
    this.path.getPointAt(0, this.was);
    this.group.position.copy(this.was);
  }

  /** Its belly's grip (world). */
  belly(out: THREE.Vector3): THREE.Vector3 {
    return this.group.localToWorld(out.copy(Drifter.BELLY));
  }
  /** Where it'll be `s` seconds on. */
  ahead(s: number, out: THREE.Vector3): THREE.Vector3 {
    return this.path.getPointAt((this.k + s / Drifter.ROUND) % 1, out);
  }

  update(dt: number): void {
    this.u.uT.value += dt;
    this.k = (this.k + dt / Drifter.ROUND) % 1;
    const p = this.path.getPointAt(this.k, new THREE.Vector3());
    this.dip += (this.load - this.dip) * Math.min(1, dt * 1.6);
    p.y += Math.sin(this.u.uT.value * 1.25 - 1.6) * 0.18 - this.dip * 0.7;
    const f = this.path.getTangentAt(this.k, new THREE.Vector3());
    const f2 = this.path.getTangentAt((this.k + 0.02) % 1, new THREE.Vector3());
    const yaw = Math.atan2(f.x, f.z);
    let turn = Math.atan2(f2.x, f2.z) - yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.group.position.copy(p);
    this.group.rotation.set(-Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)) * 0.7, yaw, -THREE.MathUtils.clamp(turn * 1.7, -0.5, 0.5), 'YXZ');
    this.vel.subVectors(p, this.was).divideScalar(Math.max(dt, 1e-4));
    this.was.copy(p);
    this.group.updateMatrixWorld(true);
  }
}

/** A flock of what lives in the holes: a long thin body and two webbed wings, light showing in the web of them; all of it on the card. */
export class Flock {
  readonly mesh: THREE.Mesh;
  private u = { uT: { value: 0 }, uAt: { value: new THREE.Vector3() }, uR: { value: 12 }, uFog: { value: new THREE.Vector3(0.05, 0.05, 0.12) }, uTint: { value: new THREE.Color() }, uFrom: { value: new THREE.Vector3() }, uGo: { value: 99 } };

  constructor(n: number, at: THREE.Vector3, r: number, tint = 0x3a6cff) {
    this.u.uAt.value.copy(at);
    this.u.uR.value = r;
    this.u.uTint.value.set(tint);
    const v: number[] = [];
    // (what each corner is: how far out along the wing, how far back across it, 0 wing / 1 body)
    const w: number[] = [];
    const put = (x: number, y: number, z: number, a: number, b: number, k: number): void => {
      v.push(x, y, z);
      w.push(a, b, k);
    };
    // The body: four long sides, a head at the front of it, a tail
    const ring: [number, number][] = [[0.26, 0.012], [0.2, 0.034], [0.08, 0.04], [-0.12, 0.022], [-0.4, 0.002]];
    for (let j = 0; j + 1 < ring.length; j++)
      for (let i = 0; i < 4; i++) {
        const [z0, r0] = ring[j];
        const [z1, r1] = ring[j + 1];
        const c = (q: number): [number, number] => [Math.cos((q * Math.PI) / 2), Math.sin((q * Math.PI) / 2)];
        const [a, b] = [c(i), c(i + 1)];
        const t0 = j / 4;
        const t1 = (j + 1) / 4;
        put(a[0] * r0, a[1] * r0, z0, t0, a[1], 1);
        put(b[0] * r0, b[1] * r0, z0, t0, b[1], 1);
        put(a[0] * r1, a[1] * r1, z1, t1, a[1], 1);
        put(b[0] * r0, b[1] * r0, z0, t0, b[1], 1);
        put(b[0] * r1, b[1] * r1, z1, t1, b[1], 1);
        put(a[0] * r1, a[1] * r1, z1, t1, a[1], 1);
      }
    // The wings: the bone along the front of each, the web hung back from it to points
    const lead = [[0.02, 0.14], [0.17, 0.2], [0.32, 0.13], [0.45, -0.04]];
    const back = [[0.02, -0.16], [0.13, -0.09], [0.27, -0.13], [0.45, -0.05]];
    for (const s of [1, -1])
      for (let i = 0; i < 3; i++) {
        const q = [lead[i], lead[i + 1], back[i], back[i + 1]];
        const a = [i / 3, (i + 1) / 3, i / 3, (i + 1) / 3];
        const b = [0, 0, 1, 1];
        for (const k of [0, 1, 2, 1, 3, 2]) put(q[k][0] * s, 0, q[k][1], a[k], b[k], 0);
      }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('w', new THREE.Float32BufferAttribute(w, 3));
    const sd = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) sd[i] = Math.random();
    g.setAttribute('sd', new THREE.InstancedBufferAttribute(sd, 3));
    g.instanceCount = n;
    const m = new THREE.ShaderMaterial({
      uniforms: this.u,
      vertexShader: `attribute vec3 sd; attribute vec3 w; uniform float uT; uniform vec3 uAt; uniform float uR; uniform vec3 uFrom; uniform float uGo; varying float vD; varying vec3 vW; varying float vS; varying float vL;
        vec3 way(float t) { float a = t * (0.42 + sd.x * 0.1) + sd.y * 1.7; float r = uR * (0.6 + 0.4 * sin(t * 0.23 + sd.z * 1.3)) + (sd.x - 0.5) * uR * 0.4;
          // (one after another, those still on their way from where they were)
          float g = smoothstep(0.0, 1.0, (uGo - sd.y * 1.9) / 1.0); r *= 0.25 + 0.75 * g;
          return mix(uFrom, uAt, g) + (0.3 + 0.7 * g) * vec3(cos(a) * r, sin(t * 0.31 + sd.y * 0.9) * uR * 0.36 + (sd.z - 0.5) * uR * 0.4 + sin(t * 1.3 + sd.x * 6.0) * 0.5, sin(a) * r * 0.85); }
        void main(){ float t = uT + sd.z * 2.4; vec3 p = way(t); vec3 f = normalize(way(t + 0.12) - p); vec3 s = normalize(cross(vec3(0.0, 1.0, 0.0), f)); vec3 u = cross(f, s);
          float beat = uT * (9.0 + sd.x * 4.0) + sd.y * 20.0; float how = 0.55 + 0.45 * sin(uT * 0.9 + sd.z * 9.0);
          float o = w.z > 0.5 ? 0.0 : w.x;
          // (the ends of them coming after the rest)
          float up = (sin(beat) * o * 0.16 + sin(beat - 1.1) * o * o * 0.24) * how;
          float in_ = 1.0 - abs(sin(beat)) * 0.16 * o;
          vec3 q = p + (s * position.x * in_ + u * (position.y + up) + f * (position.z - o * 0.05 * cos(beat))) * (0.8 + sd.x * 0.6);
          vW = w; vS = sd.y; vL = 0.5 + 0.5 * sin(beat); vec4 mv = viewMatrix * vec4(q, 1.0); vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uFog; uniform vec3 uTint; varying float vD; varying vec3 vW; varying float vS; varying float vL;
        void main(){
          vec3 c;
          if (vW.z > 0.5) {
            // The back of it dark, its belly paler; a row of lights down it, and one in its head
            c = mix(vec3(0.05, 0.045, 0.075), vec3(0.015, 0.014, 0.03), vW.y * 0.5 + 0.5);
            c += uTint * smoothstep(0.75, 1.0, sin(vW.x * 34.0)) * (1.0 - abs(vW.y)) * 0.7;
          } else {
            // The web, thin toward its edge, the bones across it
            float bone = 1.0 - smoothstep(0.0, 0.10, abs(fract(vW.x * 3.0 + 0.5) - 0.5));
            float web = smoothstep(0.0, 0.25, vW.y);
            c = mix(vec3(0.02, 0.018, 0.04), uTint * (0.16 + 0.26 * vL), web * (1.0 - bone * 0.8));
            c += uTint * 0.8 * smoothstep(0.84, 1.0, vW.y) * (1.0 - bone);
          }
          gl_FragColor = vec4(mix(c, uFog, 1.0 - exp(-vD * vD * 0.0002)), 1.0);
        }`,
      side: THREE.DoubleSide
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
  }
  /** On their way out of `from`, `t` seconds after the first of them went. */
  leave(from: THREE.Vector3, t: number): void {
    this.u.uFrom.value.copy(from);
    this.u.uGo.value = t;
  }
  /** The colour of the air they're off in. */
  haze(x: number, y: number, z: number): void {
    this.u.uFog.value.set(x, y, z);
  }
  /** Where they're wheeling about, and how wide. */
  get at(): THREE.Vector3 {
    return this.u.uAt.value;
  }
  set spread(r: number) {
    this.u.uR.value = r;
  }
  update(dt: number): void {
    this.u.uT.value += dt;
  }
}
