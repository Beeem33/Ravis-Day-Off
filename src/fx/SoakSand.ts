import * as THREE from 'three';

/**
 * SoakSand — the bit of beach under a man who's going down on it.
 *
 * A patch of finer sand laid exactly over the beach's own (which is cut away
 * under it): it's pushed down by whatever leans on it, banks up round it,
 * and runs back down when it's stood too steep; it's thrown up in grains and
 * dust; and what's spilt on it soaks in. A drop is a dark spot that spreads
 * and dries dull, ragged at the edges where it's crept from grain to grain —
 * never a pool lying on top.
 */

const SIZE = 5;
const R = SIZE / 2;
/** Cells across: the height of it, and the stain in it. */
const N = 250;
const CELL = SIZE / N;
const S = 1024;
const PX = SIZE / S;
/** How steep dry sand stands, as height over one cell. */
const REPOSE = 0.62 * CELL;
const GRAINS = 4200;

interface Soak {
  x: number;
  z: number;
  r0: number;
  r1: number;
  t: number;
  T: number;
  k: number;
  /** Which way it's longer, and how much. */
  ax: number;
  az: number;
  long: number;
  seed: number;
  fresh: boolean;
}

interface Grain {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  size: number;
  puff: boolean;
}

const NOISE = /* glsl */ `
  float ssH(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float ssN(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(ssH(i), ssH(i + vec2(1.0, 0.0)), f.x), mix(ssH(i + vec2(0.0, 1.0)), ssH(i + vec2(1.0, 1.0)), f.x), f.y); }
`;

export class SoakSand {
  readonly group = new THREE.Group();
  readonly mesh: THREE.Mesh;
  private h = new Float32Array(N * N);
  private hData = new Uint16Array(N * N);
  private hTex: THREE.DataTexture;
  private hDirty = false;
  /** The cells that have been touched, and so might still be running. */
  private box = { x0: N, x1: 0, z0: N, z1: 0 };
  private slumpT = 0;
  private s = new Uint8Array(S * S);
  private sTex: THREE.DataTexture;
  private sDirty = false;
  private sT = 0;
  private soaks: Soak[] = [];
  private seeps = new Map<string, Soak & { rate: number }>();
  private at = new THREE.Vector3();
  private patch = { value: new THREE.Vector4(0, 0, 0, 0) };
  private grains: Grain[] = [];
  private nextGrain = 0;
  private pts: THREE.Points;
  private gP: THREE.BufferAttribute;
  private gA: THREE.BufferAttribute;
  private uH = { value: 400 };
  on = false;

  /**
   * `sand` is the beach's own mesh: a flat grid, its rows along x, turned level, with colours.
   * `tracks`, if there's one, is a flat sheet of footprints laid over it: they go with the sand they're in.
   */
  constructor(
    private sand: THREE.Mesh,
    tracks?: THREE.Mesh
  ) {
    const src = sand.material as THREE.MeshStandardMaterial;
    // The beach's own sand (and what's printed on it), not drawn where the patch is
    const cut = (sh: THREE.WebGLProgramParametersWithUniforms): void => {
      sh.uniforms.uSoak = this.patch;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSoakAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSoakAt = (modelMatrix * vec4(position, 1.0)).xz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSoakAt;\nuniform vec4 uSoak;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (uSoak.w > 0.5 && distance(vSoakAt, uSoak.xy) < uSoak.z) discard;');
    };
    const tm = tracks?.material as THREE.MeshStandardMaterial | undefined;
    for (const m of [src, tm]) {
      if (!m) continue;
      m.onBeforeCompile = cut;
      m.customProgramCacheKey = () => 'soak-under';
      m.needsUpdate = true;
    }
    const tw = tracks ? (tracks.geometry as THREE.PlaneGeometry).parameters.width : 1;

    this.hTex = new THREE.DataTexture(this.hData, N, N, THREE.RedFormat, THREE.HalfFloatType);
    this.hTex.minFilter = this.hTex.magFilter = THREE.LinearFilter;
    this.sTex = new THREE.DataTexture(this.s, S, S, THREE.RedFormat, THREE.UnsignedByteType);
    this.sTex.minFilter = this.sTex.magFilter = THREE.LinearFilter;
    this.hTex.needsUpdate = this.sTex.needsUpdate = true;

    const geo = new THREE.PlaneGeometry(SIZE, SIZE, 180, 180);
    geo.rotateX(-Math.PI / 2);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: src.map, roughness: src.roughness, transparent: true });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uSoak = this.patch;
      sh.uniforms.uHgt = { value: this.hTex };
      sh.uniforms.uStn = { value: this.sTex };
      sh.uniforms.uTrk = { value: tm?.map ?? null };
      sh.uniforms.uTrkAt = { value: tracks ? new THREE.Vector3(tracks.position.x - tw / 2, tracks.position.z + tw / 2, tw) : new THREE.Vector3() };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vSk;\nvarying vec2 vSw;\nuniform sampler2D uHgt;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vSk = position.xz / ${SIZE.toFixed(1)} + 0.5;
          vSw = (modelMatrix * vec4(position, 1.0)).xz;
          transformed.y += texture2D(uHgt, vSk).r + 0.002;`
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec2 vSk;\nvarying vec2 vSw;\nuniform sampler2D uHgt;\nuniform sampler2D uStn;\nuniform vec4 uSoak;\nuniform sampler2D uTrk;\nuniform vec3 uTrkAt;\n${NOISE}\nfloat ssWet = 0.0;`)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          {
            float rim = length(vSk - 0.5) * ${SIZE.toFixed(1)};
            diffuseColor.a *= 1.0 - smoothstep(${(R - 0.32).toFixed(2)}, ${(R - 0.04).toFixed(2)}, rim);
            // Close to, it's grains: pale ones, dark ones, the odd fleck of shell
            // (each lot of noise only where it'd show: near enough, or by a stain — this was the dearest thing on the screen)
            float far = clamp(1.0 - length(vViewPosition) / 3.2, 0.0, 1.0);
            float sp = ${(1 / S).toFixed(6)};
            bool wetBy = texture2D(uStn, vSk).r + texture2D(uStn, vSk + vec2(sp, sp)).r + texture2D(uStn, vSk + vec2(-sp, sp)).r
              + texture2D(uStn, vSk + vec2(sp, -sp)).r + texture2D(uStn, vSk - vec2(sp, sp)).r > 0.0;
            float mm = 0.5;
            float cm = 0.5;
            if (far > 0.0 || wetBy) {
              mm = ssH(floor(vSw * 700.0));
              cm = ssN(vSw * 160.0);
            }
            diffuseColor.rgb *= 1.0 + far * ((mm - 0.5) * 0.3 + (cm - 0.5) * 0.12);
            // What's been turned up from underneath is damp and darker; what's banked up is dry
            float dh = texture2D(uHgt, vSk).r;
            float rough = ssN(vSw * 45.0);
            if (uTrkAt.z > 0.5 && distance(vSw, uSoak.xy) < uSoak.z) {
              vec4 tk = texture2D(uTrk, vec2(vSw.x - uTrkAt.x, uTrkAt.y - vSw.y) / uTrkAt.z);
              diffuseColor.rgb = mix(diffuseColor.rgb, tk.rgb, tk.a * (1.0 - smoothstep(0.002, 0.009, abs(dh) + (rough - 0.5) * 0.004)));
            }
            diffuseColor.rgb *= 1.0 - 0.26 * smoothstep(0.004, 0.035, -dh + (rough - 0.5) * 0.012);
            diffuseColor.rgb *= 1.0 + 0.05 * smoothstep(0.004, 0.02, dh);
            // Soaked in: crept out from grain to grain, so its edge is ragged however round the drop was
            float st = 0.0;
            if (wetBy) {
              vec2 w = vec2(ssN(vSw * 75.0), ssN(vSw * 75.0 + 19.0)) - 0.5;
              vec2 w2 = vec2(ssN(vSw * 260.0), ssN(vSw * 260.0 + 7.0)) - 0.5;
              st = texture2D(uStn, vSk + (w * 0.0065 + w2 * 0.0035) / ${SIZE.toFixed(1)}).r;
            }
            float in1 = st * (0.82 + 0.36 * cm) + (mm - 0.5) * 0.22 * smoothstep(0.02, 0.3, st) * (1.0 - st);
            ssWet = clamp(in1, 0.0, 1.0);
            vec3 dry = diffuseColor.rgb;
            // (a halo gone the colour of weak tea, then rust, then nearly black where it's gone deepest)
            vec3 c = mix(dry, dry * vec3(0.6, 0.37, 0.28), smoothstep(0.03, 0.34, ssWet));
            c = mix(c, dry * vec3(0.19, 0.036, 0.029), smoothstep(0.24, 0.6, ssWet));
            c = mix(c, dry * vec3(0.085, 0.011, 0.011), smoothstep(0.6, 1.0, ssWet));
            diffuseColor.rgb = c;
          }`
        )
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.72, smoothstep(0.5, 1.0, ssWet));')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            float e = ${(1 / N).toFixed(5)};
            float k = ${(1 / (2 * CELL)).toFixed(3)};
            float gx = (texture2D(uHgt, vSk + vec2(e, 0.0)).r - texture2D(uHgt, vSk - vec2(e, 0.0)).r) * k;
            float gz = (texture2D(uHgt, vSk + vec2(0.0, e)).r - texture2D(uHgt, vSk - vec2(0.0, e)).r) * k;
            float far = clamp(1.0 - length(vViewPosition) / 3.0, 0.0, 1.0);
            if (far > 0.0) {
              gx += (ssN(vSw * 330.0) - 0.5) * 0.7 * far;
              gz += (ssN(vSw * 330.0 + 51.0) - 0.5) * 0.7 * far;
            }
            vec3 nW = inverseTransformDirection(normal, viewMatrix);
            nW = normalize(nW - vec3(gx, 0.0, gz));
            normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
          }`
        );
    };
    mat.customProgramCacheKey = () => 'soak-sand';
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    // (first of what's see-through, though all but its rim is solid)
    this.mesh.renderOrder = -20;
    this.mesh.visible = false;

    const g = new THREE.BufferGeometry();
    this.gP = new THREE.BufferAttribute(new Float32Array(GRAINS * 3), 3).setUsage(THREE.DynamicDrawUsage);
    // (size, how solid, its shade, puff)
    this.gA = new THREE.BufferAttribute(new Float32Array(GRAINS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.gP);
    g.setAttribute('aG', this.gA);
    for (let i = 0; i < GRAINS; i++) this.grains.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, size: 0, puff: false });
    this.pts = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uH: this.uH, uC: { value: new THREE.Color(0.86, 0.74, 0.52) } },
        vertexShader: /* glsl */ `
          attribute vec4 aG;
          uniform float uH;
          varying vec4 vG;
          varying float vThin;
          void main() {
            vG = aG;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_Position = projectionMatrix * mv;
            float px = aG.x * projectionMatrix[1][1] * uH / max(0.05, -mv.z);
            vThin = min(1.0, px / 1.6);
            gl_PointSize = aG.y <= 0.0 ? 0.0 : clamp(px, 1.6, 420.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uC;
          varying vec4 vG;
          varying float vThin;
          void main() {
            vec2 q = gl_PointCoord * 2.0 - 1.0;
            float d = dot(q, q);
            if (d > 1.0) discard;
            float a = vG.w > 0.5 ? (1.0 - d) * (1.0 - d) * vG.y : vG.y * vThin;
            // Lit from up and behind, as the beach is
            float l = vG.w > 0.5 ? 1.0 : 0.86 - 0.3 * q.y;
            gl_FragColor = vec4(uC * vG.z * l, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `
      })
    );
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 6;
    this.pts.visible = false;
    this.pts.onBeforeRender = (r) => {
      this.uH.value = r.getDrawingBufferSize(_v2).y / 2;
    };
    this.group.add(this.mesh, this.pts);
  }

  /** The beach's own surface, exactly as it's drawn (y, and its slope and colour if asked). */
  y(x: number, z: number, n?: THREE.Vector3, c?: THREE.Color): number {
    const { width: W, height: D, widthSegments: gx, heightSegments: gz } = (this.sand.geometry as THREE.PlaneGeometry).parameters;
    const P = this.sand.geometry.attributes.position;
    const x0 = P.getX(0);
    const z0 = P.getZ(0);
    const u = THREE.MathUtils.clamp(((x - x0) / W) * gx, 0, gx - 1e-4);
    const v = THREE.MathUtils.clamp(((z - z0) / D) * gz, 0, gz - 1e-4);
    const ix = Math.floor(u);
    const iz = Math.floor(v);
    const fx = u - ix;
    const fz = v - iz;
    const a = iz * (gx + 1) + ix;
    const b = a + gx + 1;
    // (the two triangles of the cell, split the way PlaneGeometry splits it)
    const [i, j, k, wi, wj, wk] = fx + fz <= 1 ? [a, b, a + 1, 1 - fx - fz, fz, fx] : [b + 1, b, a + 1, fx + fz - 1, 1 - fx, 1 - fz];
    if (n) {
      const A = this.sand.geometry.attributes.normal;
      n.set(A.getX(i) * wi + A.getX(j) * wj + A.getX(k) * wk, A.getY(i) * wi + A.getY(j) * wj + A.getY(k) * wk, A.getZ(i) * wi + A.getZ(j) * wj + A.getZ(k) * wk).normalize();
    }
    if (c) {
      const A = this.sand.geometry.attributes.color;
      c.setRGB(A.getX(i) * wi + A.getX(j) * wj + A.getX(k) * wk, A.getY(i) * wi + A.getY(j) * wj + A.getY(k) * wk, A.getZ(i) * wi + A.getZ(j) * wj + A.getZ(k) * wk);
    }
    return P.getY(i) * wi + P.getY(j) * wj + P.getY(k) * wk;
  }

  /** As it stands now, dents and all. */
  top(x: number, z: number): number {
    const i = this.cell(x, z);
    return this.y(x, z) + (i < 0 ? 0 : this.h[i]);
  }

  /** Laid down round here. */
  place(cx: number, cz: number): void {
    const cy = this.y(cx, cz);
    this.at.set(cx, cy, cz);
    this.mesh.position.copy(this.at);
    const g = this.mesh.geometry;
    const P = g.attributes.position as THREE.BufferAttribute;
    const A = g.attributes.normal as THREE.BufferAttribute;
    const C = g.attributes.color as THREE.BufferAttribute;
    const U = g.attributes.uv as THREE.BufferAttribute;
    const { width: W, height: D } = (this.sand.geometry as THREE.PlaneGeometry).parameters;
    const SP = this.sand.geometry.attributes.position;
    const n = new THREE.Vector3();
    const c = new THREE.Color();
    for (let i = 0; i < P.count; i++) {
      const x = cx + P.getX(i);
      const z = cz + P.getZ(i);
      P.setY(i, this.y(x, z, n, c) - cy);
      A.setXYZ(i, n.x, n.y, n.z);
      C.setXYZ(i, c.r, c.g, c.b);
      U.setXY(i, (x - SP.getX(0)) / W, 1 - (z - SP.getZ(0)) / D);
    }
    P.needsUpdate = A.needsUpdate = C.needsUpdate = U.needsUpdate = true;
    this.patch.value.set(cx, cz, R - 0.34, 1);
    this.on = this.mesh.visible = this.pts.visible = true;
  }

  /** Taken up again: the beach's own sand back where it was cut away for it. */
  lift(): void {
    this.patch.value.w = 0;
    this.on = this.mesh.visible = this.pts.visible = false;
  }

  private cell(x: number, z: number): number {
    const i = Math.floor((x - this.at.x + R) / CELL);
    const j = Math.floor((z - this.at.z + R) / CELL);
    return i < 1 || j < 1 || i >= N - 1 || j >= N - 1 ? -1 : j * N + i;
  }

  private touch(x0: number, x1: number, z0: number, z1: number): void {
    const b = this.box;
    b.x0 = Math.min(b.x0, Math.max(2, x0));
    b.x1 = Math.max(b.x1, Math.min(N - 3, x1));
    b.z0 = Math.min(b.z0, Math.max(2, z0));
    b.z1 = Math.max(b.z1, Math.min(N - 3, z1));
    this.hDirty = true;
    this.slumpT = 1.2;
  }

  /**
   * Something round, `r` across the middle, at `p`, going `v`: the sand it's in
   * is pushed out from under it, and banks up round it — ahead of it, if it's
   * ploughing along. Gives back how much was shifted (m³).
   */
  press(p: THREE.Vector3, r: number, v?: { x: number; z: number }): number {
    if (!this.on) return 0;
    const base = this.y(p.x, p.z);
    if (p.y - r > base + 0.05 || p.y + r < base) return 0;
    const cx = (p.x - this.at.x + R) / CELL;
    const cz = (p.z - this.at.z + R) / CELL;
    const out = 0.085;
    const n = Math.ceil((r + out) / CELL);
    const i0 = Math.floor(cx) - n;
    const j0 = Math.floor(cz) - n;
    if (i0 < 3 || j0 < 3 || i0 + 2 * n > N - 4 || j0 + 2 * n > N - 4) return 0;
    const sp = v ? Math.hypot(v.x, v.z) : 0;
    let took = 0;
    for (let j = j0; j <= j0 + 2 * n; j++)
      for (let i = i0; i <= i0 + 2 * n; i++) {
        const dx = (i + 0.5 - cx) * CELL;
        const dz = (j + 0.5 - cz) * CELL;
        const d2 = dx * dx + dz * dz;
        if (d2 >= r * r) continue;
        const under = Math.max(-0.055, p.y - Math.sqrt(r * r - d2) - base);
        const k = j * N + i;
        if (this.h[k] > under) {
          took += this.h[k] - under;
          this.h[k] = under;
        }
      }
    if (took < 1e-4) return 0;
    // Round the edge of it, most of it the way it's going
    let sum = 0;
    const w: number[] = [];
    for (let j = j0; j <= j0 + 2 * n; j++)
      for (let i = i0; i <= i0 + 2 * n; i++) {
        const dx = (i + 0.5 - cx) * CELL;
        const dz = (j + 0.5 - cz) * CELL;
        const d = Math.hypot(dx, dz);
        let q = d > r * 0.82 && d < r + out ? 1 - Math.abs(d - r * 0.95 - out * 0.3) / out : 0;
        if (q > 0 && sp > 0.15 && v) q *= Math.max(0.06, 0.35 + (dx * v.x + dz * v.z) / (d * sp));
        q = Math.max(0, q) * (0.6 + 0.8 * Math.random());
        w.push(q);
        sum += q;
      }
    if (sum > 0) {
      let m = 0;
      for (let j = j0; j <= j0 + 2 * n; j++) for (let i = i0; i <= i0 + 2 * n; i++) this.h[j * N + i] = Math.min(0.075, this.h[j * N + i] + (took * 0.85 * w[m++]) / sum);
    }
    this.touch(i0 - 3, i0 + 2 * n + 3, j0 - 3, j0 + 2 * n + 3);
    return took * CELL * CELL;
  }

  /** Thrown up from `at` along `dir`: grains, a few clods of it, and the dust off it. */
  kick(at: THREE.Vector3, dir: THREE.Vector3, n: number, speed: number, spread = 0.6, dust = 0.1): void {
    for (let i = 0; i < n; i++) {
      const g = this.grains[this.nextGrain++ % GRAINS];
      g.puff = Math.random() < dust;
      const q = g.puff ? 0.25 + 0.4 * Math.random() : 0.3 + 1.0 * Math.random() ** 1.6;
      g.v.copy(dir).multiplyScalar(speed * q);
      const s = speed * spread * q;
      g.v.x += (Math.random() - 0.5) * 2 * s;
      g.v.y += (Math.random() - 0.35) * s;
      g.v.z += (Math.random() - 0.5) * 2 * s;
      g.p.copy(at);
      g.p.x += (Math.random() - 0.5) * 0.09;
      g.p.y += Math.random() * 0.02;
      g.p.z += (Math.random() - 0.5) * 0.09;
      g.size = g.puff ? 0.09 + 0.16 * Math.random() : 0.003 + 0.005 * Math.random() ** 2 + (Math.random() < 0.07 ? 0.004 + 0.009 * Math.random() : 0);
      g.life = g.max = g.puff ? 0.7 + 0.9 * Math.random() : 2;
    }
  }

  /** A drop of `r` lands here, going `v`: it's in the sand at once, and creeps. */
  drop(x: number, z: number, r: number, v?: { x: number; z: number }, k = 0.75): void {
    if (!this.on) return;
    const sp = v ? Math.hypot(v.x, v.z) : 0;
    const r0 = Math.max(PX * 1.1, r * 1.7);
    this.soaks.push({
      x,
      z,
      r0,
      r1: r0 * (1.5 + Math.random() * 0.9),
      t: 0,
      T: 1.2 + Math.random() * 2.6,
      k: k * (0.75 + 0.35 * Math.random()),
      ax: sp > 0.2 && v ? v.x / sp : 1,
      az: sp > 0.2 && v ? v.z / sp : 0,
      long: 1 + Math.min(1.6, sp * 0.4),
      seed: Math.random() * 100,
      fresh: true
    });
    if (this.soaks.length > 420) this.soaks.shift();
  }

  /** Something wet lying on it, here: what's coming out of it goes straight in, further out the longer it's there (up to `max` across). */
  seep(id: string, x: number, z: number, dt: number, max: number): void {
    if (!this.on || dt <= 0) return;
    let q = this.seeps.get(id);
    if (!q || Math.hypot(q.x - x, q.z - z) > 0.07) {
      q = { x, z, r0: 0.012, r1: max, t: 0, T: 0, k: 0.9, ax: 1, az: 0, long: 1 + Math.random() * 0.5, seed: Math.random() * 100, fresh: true, rate: 1 };
      const a = Math.random() * 6.3;
      q.ax = Math.cos(a);
      q.az = Math.sin(a);
      this.seeps.set(id, q);
    }
    q.t += dt;
  }

  private stamp(q: Soak, r: number): void {
    const cx = (q.x - this.at.x + R) / PX;
    const cz = (q.z - this.at.z + R) / PX;
    const rad = r / PX;
    const n = Math.ceil(rad * q.long * 1.5) + 1;
    const add = q.fresh ? 0.3 : 0;
    q.fresh = false;
    const i0 = Math.max(0, Math.floor(cx) - n);
    const i1 = Math.min(S - 1, Math.floor(cx) + n);
    const j0 = Math.max(0, Math.floor(cz) - n);
    const j1 = Math.min(S - 1, Math.floor(cz) + n);
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const dx = i + 0.5 - cx;
        const dz = j + 0.5 - cz;
        const a = (dx * q.ax + dz * q.az) / q.long;
        const b = -dx * q.az + dz * q.ax;
        // (out in tongues, no two the same)
        const th = Math.atan2(b, a);
        const e = 1 + 0.2 * Math.sin(th * 2 + q.seed) + 0.16 * Math.sin(th * 3 + q.seed * 2.3) + 0.1 * Math.sin(th * 7 + q.seed * 5.1);
        const d = Math.hypot(a, b) / (rad * e);
        if (d >= 1) continue;
        const v = q.k * (1 - d * d);
        const k = j * S + i;
        const was = this.s[k] / 255;
        this.s[k] = Math.min(255, Math.round(255 * Math.max(was + add * v * (1 - was), v)));
      }
    this.sDirty = true;
  }

  update(dt: number): void {
    if (!this.on || dt <= 0) return;
    // ---- what's in the air
    let any = 0;
    for (let i = 0; i < GRAINS; i++) {
      const g = this.grains[i];
      if (g.life <= 0) {
        if (this.gA.getY(i) !== 0) this.gA.setY(i, 0);
        continue;
      }
      any++;
      g.life -= dt;
      if (g.puff) {
        g.v.multiplyScalar(Math.exp(-dt * 2.6));
        g.v.y += (0.02 - g.v.y) * Math.min(1, dt * 1.5);
        g.size += dt * 0.16;
      } else {
        g.v.y -= 9.8 * dt;
        g.v.multiplyScalar(Math.exp(-dt * 0.7));
      }
      g.p.addScaledVector(g.v, dt);
      if (!g.puff && g.v.y < 0 && g.p.y < this.top(g.p.x, g.p.z)) g.life = 0;
      const k = g.life / g.max;
      this.gP.setXYZ(i, g.p.x, g.p.y, g.p.z);
      this.gA.setXYZW(i, g.size, g.life <= 0 ? 0 : g.puff ? 0.34 * Math.min(1, k * 1.6) * Math.min(1, (1 - k) * 9) : 1, (g.puff ? 1.02 : 0.5) + ((i * 37) % 23) / (g.puff ? 160 : 34), g.puff ? 1 : 0);
    }
    this.pts.visible = any > 0;
    this.gP.needsUpdate = this.gA.needsUpdate = true;

    // ---- running back down where it's too steep to stand
    if (this.slumpT > 0) {
      this.slumpT -= dt;
      const { x0, x1, z0, z1 } = this.box;
      const h = this.h;
      const go = Math.min(0.24, dt * 7);
      for (let it = 0; it < 2; it++)
        for (let j = z0; j <= z1; j++)
          for (let i = x0; i <= x1; i++) {
            const k = j * N + i;
            for (const o of NEXT) {
              const d = h[k] - h[k + o];
              if (d > REPOSE) {
                const m = (d - REPOSE) * go;
                h[k] -= m;
                h[k + o] += m;
              } else if (d < -REPOSE) {
                const m = (-d - REPOSE) * go;
                h[k] += m;
                h[k + o] -= m;
              }
            }
          }
      this.hDirty = true;
      if (this.slumpT <= 0) this.box = { x0: N, x1: 0, z0: N, z1: 0 };
    }
    if (this.hDirty) {
      this.hDirty = false;
      for (let i = 0; i < N * N; i++) this.hData[i] = this.h[i] === 0 ? 0 : THREE.DataUtils.toHalfFloat(this.h[i]);
      this.hTex.needsUpdate = true;
    }

    // ---- soaking in
    this.sT += dt;
    for (const q of this.soaks) q.t += dt;
    if (this.sT > 0.05) {
      this.sT = 0;
      for (const q of this.soaks) this.stamp(q, q.r0 + (q.r1 - q.r0) * (1 - Math.exp((-3 * q.t) / q.T)));
      this.soaks = this.soaks.filter((q) => q.t < q.T);
      for (const q of this.seeps.values()) this.stamp(q, q.r0 + (q.r1 - q.r0) * (1 - Math.exp(-q.t / 2.8)));
      if (this.sDirty) {
        this.sDirty = false;
        this.sTex.needsUpdate = true;
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.pts.geometry.dispose();
    (this.pts.material as THREE.Material).dispose();
    this.hTex.dispose();
    this.sTex.dispose();
  }
}

const _v2 = new THREE.Vector2();
const NEXT = [1, N, N + 1, N - 1];
