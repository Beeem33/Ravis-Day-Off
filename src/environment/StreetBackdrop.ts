import * as THREE from 'three';

/**
 * StreetBackdrop — what's out on the horizon round the street level, drawn
 * the way the sky is: bands on the inside of a cylinder that rides along
 * with the camera, so however far he drives they stay out there at the edge
 * of the world and never come any nearer.
 *
 *   dustStorm(bearing, span)  a haboob: a wall of brown dust hundreds of
 *                             metres high rolling along the horizon, its
 *                             top boiling, centred on a world bearing
 *   mountains()               a ragged range of hazy mountains all the way
 *                             round, low, behind everything
 *
 * Bearings are atan2(x, z) of a world direction. Both are added to a scene
 * and need `update(dt)` each frame (the storm churns).
 */

const NOISE = /* glsl */ `
  float h21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float a = 0.5;
    float s = 0.0;
    for (int i = 0; i < 5; i++) {
      s += a * vnoise(p);
      p = p * 2.03 + 17.1;
      a *= 0.5;
    }
    return s;
  }
`;

/**
 * A tiling fbm of value noise (the same on every edge), for the storm's
 * billows to churn with: cheaper to look up than to work out per pixel, and
 * there are a great many pixels of billow when the front's close.
 */
function billowNoise(): THREE.Texture {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  const lattice = (g: number, seed: number): Float32Array => {
    const a = new Float32Array(g * g);
    for (let i = 0; i < a.length; i++) {
      const v = Math.sin((i + seed * 1013) * 12.9898) * 43758.5453;
      a[i] = v - Math.floor(v);
    }
    return a;
  };
  const octaves = [4, 8, 16, 32, 64].map((g, i) => ({ g, l: lattice(g, i + 1), w: 0.5 / Math.pow(2, i) }));
  const sm = (x: number): number => x * x * (3 - 2 * x);
  let lo = Infinity;
  let hi = -Infinity;
  const raw = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      let v = 0;
      for (const o of octaves) {
        const fx = (x / N) * o.g;
        const fy = (y / N) * o.g;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const ux = sm(fx - ix);
        const uy = sm(fy - iy);
        const at = (i: number, j: number): number => o.l[((j + o.g) % o.g) * o.g + ((i + o.g) % o.g)];
        v += o.w * ((at(ix, iy) * (1 - ux) + at(ix + 1, iy) * ux) * (1 - uy) + (at(ix, iy + 1) * (1 - ux) + at(ix + 1, iy + 1) * ux) * uy);
      }
      raw[y * N + x] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  for (let i = 0; i < N * N; i++) {
    const v = Math.round(((raw[i] - lo) / (hi - lo)) * 255);
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Rides on the camera (x and z only: it stands on the ground wherever he is). */
function ride(mesh: THREE.Mesh, baseY: number): void {
  const cam = new THREE.Vector3();
  mesh.frustumCulled = false;
  mesh.onBeforeRender = (_r, _s, camera) => {
    cam.setFromMatrixPosition(camera.matrixWorld);
    mesh.matrixWorld.makeTranslation(cam.x, baseY, cam.z);
  };
}

export class Backdrop {
  readonly group = new THREE.Group();
  private mats: THREE.ShaderMaterial[] = [];
  private storm: THREE.ShaderMaterial | null = null;
  private span0 = 1.35;
  /** The dust overhead, once it's over him. */
  private lid: THREE.Mesh | null = null;
  private front: THREE.Mesh | null = null;

  /**
   * Where the storm's front is: `dist` metres off from him (on its side;
   * 0 or less, it's over him). Far off it's out at the horizon; as it
   * comes in it stands nearer, towers higher and wraps further round him;
   * over him, it's a brown wall on every side, close in.
   */
  setStorm(dist: number): void {
    const m = this.storm;
    if (!m) return;
    const sm = (a: number, b: number, x: number): number => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    m.uniforms.uRadius.value = Math.min(1000, Math.max(170, dist));
    m.uniforms.uSpan.value = this.span0 + (Math.PI + 0.05 - this.span0) * sm(450, 60, dist);
    m.uniforms.uFill.value = sm(140, -30, dist);
    if (this.lid) {
      // (ahead of the wall going right round him: it's over his head before it's on his far side)
      const over = sm(330, 20, dist);
      this.lid.visible = over > 0.001;
      (this.lid.material as THREE.ShaderMaterial).uniforms.uFill.value = over;
    }
  }

  /**
   * The storm. `bearing`: the way it lies from him (radians, atan2(x, z));
   * `span`: how far round the horizon it reaches either side of that.
   * `ground`: the ground's height; `haze`: the fog colour it sits back in.
   */
  dustStorm(bearing: number, span: number, ground: number, haze: THREE.Color): void {
    const H = 460;
    // All the way round (radius 1, scaled in the shader): as the front comes in it wraps further round him,
    // and once it's over him it's on every side
    const geo = new THREE.CylinderGeometry(1, 1, H, 256, 1, true);
    geo.translate(0, H / 2, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.BackSide,
      uniforms: { uTime: { value: 0 }, uCentre: { value: bearing }, uSpan: { value: span }, uHaze: { value: haze.clone() }, uRadius: { value: 1000 }, uFill: { value: 0 } },
      vertexShader: /* glsl */ `
        uniform float uRadius;
        varying vec2 vXZ;
        varying float vH;
        void main() {
          vec3 p = vec3(position.x * uRadius, position.y, position.z * uRadius);
          vXZ = p.xz;
          vH = position.y / ${H.toFixed(1)};
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uCentre, uSpan, uFill, uRadius;
        uniform vec3 uHaze;
        varying vec2 vXZ;
        varying float vH;
        ${NOISE}
        void main() {
          // (the angle worked out here, not passed down: across the one strip of the band where it wraps round
          // from +pi to -pi, an interpolated angle runs the wrong way the whole way round, and shows as a seam)
          float vAng = atan(vXZ.x, vXZ.y);
          float d = vAng - uCentre;
          d = atan(sin(d), cos(d));
          float a = d / uSpan;                       // -1..1 across it
          float sector = uSpan > 3.1 ? 1.0 : 1.0 - smoothstep(0.62, 1.0, abs(a));
          float t = uTime;
          // Its top: highest in the middle of it, boiling up in great heads, rolling along
          float bulk = 0.45 + 0.42 * (1.0 - a * a);
          float heads = 0.22 * fbm(vec2(d * 9.0 + t * 0.012, t * 0.01)) + 0.12 * fbm(vec2(d * 31.0 - t * 0.03, 3.0 + t * 0.02));
          // (over him: a wall of it on every side, up out of sight)
          float top = mix((bulk * 0.62 + heads) * sector, 1.05, uFill);
          float edge = smoothstep(top, top - 0.09, vH);
          if (edge * sector < 0.01) discard;
          // Inside it: big churning billows, dark and thick low down, lit tan on the tops of them
          // (in metres along it and up it, so the billows keep their shape however near it has come)
          vec2 mtr = vec2(d * uRadius, vH * 460.0);
          float bill = fbm(mtr / 62.0 + vec2(t * 0.02, -t * 0.035));
          float fine = fbm(mtr / 20.0 + vec2(-t * 0.05, t * 0.04));
          // (round behind, where the two ends of it meet: each run into the other)
          float back = smoothstep(2.6, 3.1416, abs(d)) * 0.5;
          if (back > 0.0) {
            vec2 far = vec2((d - sign(d) * 6.283185) * uRadius, mtr.y);
            bill = mix(bill, fbm(far / 62.0 + vec2(t * 0.02, -t * 0.035)), back);
            fine = mix(fine, fbm(far / 20.0 + vec2(-t * 0.05, t * 0.04)), back);
          }
          vec3 dark = vec3(0.33, 0.21, 0.12);
          vec3 mid = vec3(0.6, 0.41, 0.24);
          vec3 lit = vec3(0.86, 0.68, 0.46);
          float shade = clamp(vH / max(top, 0.05) * 0.6 + (bill - 0.5) * 1.3 + (fine - 0.5) * 0.4, 0.0, 1.0);
          vec3 col = mix(dark, mid, smoothstep(0.0, 0.55, shade));
          col = mix(col, lit, smoothstep(0.55, 1.0, shade));
          // The sun catching the boiling tops of it
          col += vec3(0.08, 0.06, 0.03) * smoothstep(top - 0.12, top - 0.02, vH);
          // Way off: some of the haze in front of it
          col = mix(col, uHaze, (0.1 + 0.12 * (1.0 - vH)) * (1.0 - uFill));
          float alpha = min(1.0, edge * sector * (0.95 + 0.25 * bill));
          // Thinner out at its ends, where it trails off along the horizon
          alpha *= mix(0.55 + 0.45 * (1.0 - smoothstep(0.35, 0.9, abs(a))), 1.0, uFill);
          alpha = mix(alpha, 0.97, uFill * edge);
          gl_FragColor = vec4(col, alpha);
          #include <colorspace_fragment>
        }
      `
    });
    const m = new THREE.Mesh(geo, mat);
    m.name = 'street-duststorm';
    this.storm = mat;
    this.span0 = span;
    m.renderOrder = -1;
    ride(m, ground - 20);
    this.group.add(m);
    this.mats.push(mat);
    this.stormLid(bearing);
  }

  /**
   * The storm overhead: the wall of it has no top once it's all round him,
   * and straight up there'd be a round hole in it with the sky in. The
   * underside of the dust, then, closing over from the side it's coming
   * from, the same billows as the wall and running into the top of it.
   */
  private stormLid(bearing: number): void {
    const R = 420;
    const geo = new THREE.SphereGeometry(R, 48, 12, 0, Math.PI * 2, 0, 1.2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.BackSide,
      uniforms: { uTime: { value: 0 }, uFill: { value: 0 }, uFrom: { value: new THREE.Vector2(Math.sin(bearing), Math.cos(bearing)) } },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uFill;
        uniform vec2 uFrom;
        varying vec3 vDir;
        ${NOISE}
        void main() {
          vec3 dir = normalize(vDir);
          float t = uTime;
          // On the underside of it, in metres, a few hundred up
          vec2 m = dir.xz / dir.y * 400.0;
          float bill = fbm(m / 74.0 + vec2(t * 0.05, -t * 0.03));
          float fine = fbm(m / 24.0 + vec2(-t * 0.08, t * 0.06) + bill * 1.5);
          float shade = clamp(0.5 + (bill - 0.5) * 1.3 + (fine - 0.5) * 0.45, 0.0, 1.0);
          vec3 col = mix(vec3(0.33, 0.21, 0.12), vec3(0.6, 0.41, 0.24), smoothstep(0.0, 0.55, shade));
          col = mix(col, vec3(0.86, 0.68, 0.46), smoothstep(0.55, 1.0, shade));
          // Across from the side it comes from, ragged at its edge
          float to = 0.5 - 0.5 * dot(dir.xz / 0.92, uFrom);
          float over = smoothstep(0.0, 0.28, uFill * 1.65 - to * 1.1 - fine * 0.24);
          // Into the top of the wall of it, all round
          float a = over * smoothstep(0.38, 0.7, dir.y + (bill - 0.5) * 0.12);
          gl_FragColor = vec4(col, a);
          #include <colorspace_fragment>
        }
      `
    });
    const m = new THREE.Mesh(geo, mat);
    m.name = 'street-duststorm-lid';
    // (over the wall of it, whose top would show as a ring)
    m.renderOrder = -0.9;
    m.visible = false;
    ride(m, 0);
    this.lid = m;
    this.group.add(m);
    this.mats.push(mat);
  }

  /**
   * The storm's front, close to: not a sheet but hundreds of great billows
   * of dust, each one churning on itself, banked up off the ground hundreds
   * of metres — small rolling ones at its foot, the bulk of it behind, great
   * heads boiling up along its top — shaded the way the storm on the
   * horizon is. Out in the world (not on the horizon like the rest), so it
   * can come across the fields and over the road: `placeFront` stands it
   * along a line of points (bending with the road it's coming at).
   */
  stormFront(haze: THREE.Color): void {
    const n = Backdrop.PUFF_COLS * Backdrop.PUFF_PER;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    this.puffCentre = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.puffInfo = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.puffCentre.setUsage(THREE.DynamicDrawUsage);
    this.puffInfo.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aCentre', this.puffCentre);
    geo.setAttribute('aInfo', this.puffInfo);
    geo.instanceCount = n;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: { uTime: { value: 0 }, uHaze: { value: haze.clone() }, uFade: { value: 0 }, uNoise: { value: billowNoise() } },
      vertexShader: /* glsl */ `
        attribute vec3 aCentre;
        attribute vec4 aInfo;   // size, seed, height up the storm (0..1), along it (-1..1)
        varying vec2 vUv;
        varying vec4 vInfo;
        varying float vDepth;
        void main() {
          vUv = uv;
          vInfo = aInfo;
          // Each billow faces him, whichever way he's looking at it
          vec4 mv = viewMatrix * vec4(aCentre, 1.0);
          mv.xy += position.xy * aInfo.x;
          vDepth = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uFade;
        uniform vec3 uHaze;
        uniform sampler2D uNoise;
        varying vec2 vUv;
        varying vec4 vInfo;
        varying float vDepth;
        void main() {
          float seed = vInfo.y;
          vec2 p = vUv - 0.5;
          // Churning on itself: turning, slowly, one way or the other, the dust in it boiling through
          float dir = fract(seed * 3.17) > 0.5 ? 1.0 : -1.0;
          float ang = uTime * (0.05 + 0.07 * fract(seed * 7.31)) * dir + seed * 6.283;
          mat2 R = mat2(cos(ang), -sin(ang), sin(ang), cos(ang));
          float n1 = texture2D(uNoise, R * p * 0.8 + seed * 3.7 + vec2(uTime * 0.012, -uTime * 0.02)).r;
          mat2 R2 = mat2(cos(-ang * 1.6), -sin(-ang * 1.6), sin(-ang * 1.6), cos(-ang * 1.6));
          float n2 = texture2D(uNoise, R2 * (p + (n1 - 0.5) * 0.3) * 1.9 + seed * 1.3 - vec2(0.0, uTime * 0.035)).r;
          float n3 = texture2D(uNoise, (p + (n2 - 0.5) * 0.2) * 4.3 + seed * 5.1 + vec2(-uTime * 0.06, uTime * 0.04)).r;
          float n = n1 * 0.5 + n2 * 0.33 + n3 * 0.17;
          // A billow: round, its edge ragged with the dust in it
          float r = length(p) * 2.0;
          float body = 1.0 - smoothstep(0.38, 1.0, r + (n - 0.5) * 0.9);
          float a = body * uFade;
          // (thinning out along the storm's ends; and fading as he gets right in among them, where the fog has it)
          a *= 1.0 - smoothstep(0.75, 1.0, abs(vInfo.w));
          // (and out there, more haze than dust)
          float far = smoothstep(0.35, 1.0, abs(vInfo.w));
          a *= smoothstep(5.0, 45.0, vDepth);
          if (a < 0.01) discard;
          // Dark and thick low down, lit tan up the storm and on the top of each billow; the dust churning in it
          float shade = clamp(vInfo.z * 0.75 + (n - 0.5) * 1.5 + (vUv.y - 0.5) * 0.55, 0.0, 1.0);
          vec3 dark = vec3(0.31, 0.2, 0.11);
          vec3 mid = vec3(0.6, 0.41, 0.24);
          vec3 lit = vec3(0.86, 0.68, 0.46);
          vec3 col = mix(dark, mid, smoothstep(0.0, 0.55, shade));
          col = mix(col, lit, smoothstep(0.55, 1.0, shade));
          // Far off, the haze in front of it
          col = mix(col, uHaze, 0.06 + 0.2 * smoothstep(250.0, 1300.0, vDepth) + 0.3 * far);
          gl_FragColor = vec4(col, min(1.0, a * (0.85 + 0.3 * n)));
          #include <colorspace_fragment>
        }
      `
    });
    const m = new THREE.Mesh(geo, mat);
    m.name = 'street-stormfront';
    m.frustumCulled = false;
    m.visible = false;
    this.front = m;
    this.group.add(m);
    this.mats.push(mat);
  }

  /** How many points along the front `placeFront` takes. */
  static readonly FRONT_COLS = 97;
  /** The billows: a column of them every so many metres along it, so many to a column. */
  private static readonly PUFF_STEP = 40;
  private static readonly PUFF_SPAN = 2600;
  private static readonly PUFF_COLS = Math.ceil(2600 / 40) + 1;
  private static readonly PUFF_PER = 8;
  private puffCentre: THREE.InstancedBufferAttribute | null = null;
  private puffInfo: THREE.InstancedBufferAttribute | null = null;
  private puffOrder: { d: number; c: THREE.Vector3; i: [number, number, number, number] }[] = [];
  private puffTime = 0;

  /**
   * The front: its foot along `feet` (FRONT_COLS points on the ground, in
   * order along it), `along[i]` how far along it each is (metres, fixed to
   * the world so its billows stay put), `mid` the middle of that; `out`
   * the way back into the storm from it (flat); `eye` the camera (they're
   * drawn furthest first); `fade` 0 gone … 1 there.
   */
  placeFront(feet: THREE.Vector3[] | null, along: number[] | null, mid: number, fade: number, out?: THREE.Vector3, eye?: THREE.Vector3): void {
    const m = this.front;
    if (!m) return;
    m.visible = fade > 0.01 && !!feet;
    if (!m.visible || !feet || !along || !out || !eye || !this.puffCentre || !this.puffInfo) return;
    const u = (m.material as THREE.ShaderMaterial).uniforms;
    u.uFade.value = fade;
    this.puffTime = u.uTime.value as number;
    const t = this.puffTime;
    const STEP = Backdrop.PUFF_STEP;
    const half = Backdrop.PUFF_SPAN / 2;
    const nF = Backdrop.FRONT_COLS;
    const a0 = along[0];
    const a1 = along[nF - 1];
    const hash = (x: number): number => {
      const v = Math.sin(x * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const c0 = Math.ceil((mid - half) / STEP);
    let k = 0;
    const foot = new THREE.Vector3();
    for (let ci = 0; ci < Backdrop.PUFF_COLS; ci++) {
      const c = c0 + ci;
      const a = c * STEP;
      // (where on the line of feet: between the two either side of it)
      const fi = Math.min(nF - 1, Math.max(0, ((a - a0) / (a1 - a0)) * (nF - 1)));
      const i0 = Math.floor(fi);
      const i1 = Math.min(nF - 1, i0 + 1);
      foot.lerpVectors(feet[i0], feet[i1], fi - i0);
      const uAlong = (a - mid) / half;
      for (let j = 0; j < Backdrop.PUFF_PER; j++) {
        const h = (q: number): number => hash(c * 13.7 + j * 3.1 + q * 0.71);
        let depth: number;
        let up: number;
        let size: number;
        if (j < 2) {
          // At its foot: smaller ones, rolling along the ground out in front of it
          size = 38 + 30 * h(1);
          depth = -14 + 26 * h(2) + j * 10;
          up = size * 0.28;
        } else if (j < 6) {
          // The bulk of it, banked up behind
          size = 85 + 55 * h(1);
          depth = 25 + 85 * h(2);
          up = 45 + (j - 2) * 62 + 30 * h(3);
        } else {
          // The heads boiling up along its top — not every column has them, so the top's lumpy
          size = h(4) < 0.35 ? 0 : 110 + 70 * h(1);
          depth = 60 + 90 * h(2);
          up = 260 + 60 * h(3) + (j - 6) * 55;
        }
        // Lower and smaller out toward its ends: it slopes away into the haze rather than stopping
        const e = Math.min(1, Math.max(0, (Math.abs(uAlong) - 0.25) / 0.75));
        const taper = 1 - 0.8 * e * e * (3 - 2 * e);
        up *= taper;
        size *= 0.55 + 0.45 * taper;
        depth *= 0.6 + 0.4 * taper;
        // Each one rolling and heaving in place, the foot ones most
        const ph = h(5) * 6.283;
        const roll = j < 2 ? 1 : 0.5;
        const c3 = new THREE.Vector3(
          foot.x + out.x * (depth + Math.sin(t * 0.25 + ph) * 9 * roll) + Math.cos(t * 0.17 + ph) * 6,
          foot.y + up + Math.sin(t * 0.21 + ph * 1.3) * 7 * roll,
          foot.z + out.z * (depth + Math.sin(t * 0.25 + ph) * 9 * roll) + Math.sin(t * 0.19 + ph) * 6
        );
        const o = (this.puffOrder[k] ??= { d: 0, c: new THREE.Vector3(), i: [0, 0, 0, 0] });
        o.c.copy(c3);
        o.d = c3.distanceToSquared(eye);
        o.i[0] = size;
        o.i[1] = hash(c * 1.91 + j * 7.3);
        o.i[2] = Math.min(1, up / 360);
        o.i[3] = uAlong;
        k++;
      }
    }
    // Furthest first, so the near ones lie over the far
    const order = this.puffOrder.slice(0, k).sort((p, q) => q.d - p.d);
    const C = this.puffCentre.array as Float32Array;
    const I = this.puffInfo.array as Float32Array;
    order.forEach((o, i) => {
      C[i * 3] = o.c.x;
      C[i * 3 + 1] = o.c.y;
      C[i * 3 + 2] = o.c.z;
      I[i * 4] = o.i[0];
      I[i * 4 + 1] = o.i[1];
      I[i * 4 + 2] = o.i[2];
      I[i * 4 + 3] = o.i[3];
    });
    (m.geometry as THREE.InstancedBufferGeometry).instanceCount = k;
    this.puffCentre.needsUpdate = true;
    this.puffInfo.needsUpdate = true;
  }

  /** A low ragged range of mountains all the way round, far off and blue with it. */
  mountains(ground: number, haze: THREE.Color): void {
    const R = 1120;
    const H = 150;
    const geo = new THREE.CylinderGeometry(R, R, H, 256, 1, true);
    geo.translate(0, H / 2, 0);
    const mat = new THREE.ShaderMaterial({
      depthWrite: false,
      fog: false,
      side: THREE.BackSide,
      uniforms: { uHaze: { value: haze.clone() } },
      vertexShader: /* glsl */ `
        varying vec2 vXZ;
        varying float vH;
        void main() {
          vXZ = position.xz;
          vH = position.y / ${H.toFixed(1)};
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uHaze;
        varying vec2 vXZ;
        varying float vH;
        ${NOISE}
        void main() {
          // (the angle worked out here, not passed down: across the one strip of the band where it wraps round
          // from +pi to -pi, an interpolated angle runs the wrong way the whole way round, and shows as a seam)
          float vAng = atan(vXZ.x, vXZ.y);
          // Two ranges: a nearer, darker, lower one, and a paler taller one behind it
          vec2 q = vec2(cos(vAng), sin(vAng));
          float back = 0.34 + 0.38 * fbm(q * 2.2 + 4.0) + 0.12 * fbm(q * 9.0) + 0.04 * fbm(q * 30.0);
          float front = 0.2 + 0.26 * fbm(q * 3.1 - 7.0) + 0.08 * fbm(q * 14.0 + 2.0) + 0.03 * fbm(q * 45.0);
          vec3 cBack = vec3(0.50, 0.53, 0.61);
          vec3 cFront = vec3(0.40, 0.40, 0.44);
          vec3 col;
          if (vH < front) col = cFront * (0.92 + 0.12 * fbm(q * 60.0 + vH * 9.0));
          else if (vH < back) col = cBack;
          else discard;
          // Lighter toward its feet, in the haze over the plain
          col = mix(col, uHaze, 0.2 + 0.35 * (1.0 - smoothstep(0.0, 0.4, vH)));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }
      `
    });
    const m = new THREE.Mesh(geo, mat);
    m.name = 'street-mountains';
    // (after the sky, which doesn't keep its depth: drawn before it, the sky would paint over them)
    m.renderOrder = -0.5;
    ride(m, ground - 25);
    this.group.add(m);
    this.mats.push(mat);
  }

  update(dt: number): void {
    for (const m of this.mats) if (m.uniforms.uTime) m.uniforms.uTime.value += dt;
  }
}
