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
  }

  /**
   * The storm's front, close to: a wall of dust standing up off the ground
   * hundreds of metres, boiling at its top, rolling at its foot, a long way
   * along either side. Out in the world (not on the horizon like the rest),
   * so it can come across the fields and over the road: `placeFront` lays
   * it along a line of points (bending with the road it's coming at).
   */
  stormFront(haze: THREE.Color): void {
    const W = 2600;
    const H = 520;
    const geo = new THREE.BufferGeometry();
    const n = Backdrop.FRONT_COLS;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 2 * 3), 3));
    // (its own coordinates: metres along it, metres up it, for the shader)
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2 * 2), 2));
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uHaze: { value: haze.clone() }, uFade: { value: 0 }, uMid: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vM;
        void main() {
          vM = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uFade, uMid;
        uniform vec3 uHaze;
        varying vec2 vM;
        ${NOISE}
        void main() {
          float t = uTime;
          float u = (vM.x - uMid) / ${(W / 2).toFixed(1)};      // -1..1 along it
          float h = vM.y / ${H.toFixed(1)};             // 0..1 up it
          // Its top: great heads of it boiling up, rolling along
          float top = 0.62 + 0.2 * fbm(vec2(vM.x / 260.0 + t * 0.02, t * 0.015)) + 0.1 * fbm(vec2(vM.x / 70.0 - t * 0.05, 4.0 + t * 0.03));
          float edge = smoothstep(top, top - 0.06, h);
          float ends = 1.0 - smoothstep(0.55, 1.0, abs(u));
          float a = edge * ends * uFade;
          if (a < 0.01) discard;
          // Churning billows in it, big and slow, finer stuff tearing across them; darkest low down
          float bill = fbm(vM / 55.0 + vec2(t * 0.05, -t * 0.08));
          // (finer churn the nearer it is to the ground, where he sees it close to: rolling at its foot)
          float fine = fbm(vM / 16.0 + vec2(-t * 0.16, t * 0.11)) * 0.5 + fbm(vM / 5.0 + vec2(t * 0.4, -t * 0.25)) * 0.3 + fbm(vM / 1.7 + vec2(-t * 0.9, t * 0.6)) * 0.2;
          float curl = fbm(vec2(vM.x / 24.0 + t * 0.3, vM.y / 9.0 - t * 0.5));
          vec3 dark = vec3(0.3, 0.19, 0.11);
          vec3 mid = vec3(0.58, 0.4, 0.23);
          vec3 lit = vec3(0.84, 0.66, 0.44);
          float shade = clamp(h / max(top, 0.05) * 0.7 + (bill - 0.5) * 1.4 + (fine - 0.5) * 0.8 + (curl - 0.5) * 0.7 * (1.0 - smoothstep(0.0, 0.25, h)), 0.0, 1.0);
          vec3 col = mix(dark, mid, smoothstep(0.0, 0.55, shade));
          col = mix(col, lit, smoothstep(0.55, 1.0, shade));
          col += vec3(0.08, 0.06, 0.03) * smoothstep(top - 0.1, top - 0.01, h);
          col = mix(col, uHaze, 0.08);
          // Thick: you can't see through it, only its very top thinning out
          gl_FragColor = vec4(col, min(1.0, a * (0.9 + 0.3 * bill)));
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
  static readonly FRONT_H = 520;

  /**
   * The front: its foot along `feet` (FRONT_COLS points on the ground, in
   * order along it), `along[i]` how far along it each is (metres, fixed to
   * the world so its billows stay put), `mid` the middle of that;
   * `fade` 0 gone … 1 there.
   */
  placeFront(feet: THREE.Vector3[] | null, along: number[] | null, mid: number, fade: number): void {
    const m = this.front;
    if (!m) return;
    m.visible = fade > 0.01 && !!feet;
    if (!m.visible || !feet || !along) return;
    const pos = m.geometry.getAttribute('position') as THREE.BufferAttribute;
    const uv = m.geometry.getAttribute('uv') as THREE.BufferAttribute;
    const H = Backdrop.FRONT_H;
    for (let i = 0; i < Backdrop.FRONT_COLS; i++) {
      const p = feet[i];
      pos.setXYZ(i * 2, p.x, p.y, p.z);
      pos.setXYZ(i * 2 + 1, p.x, p.y + H, p.z);
      uv.setXY(i * 2, along[i], 0);
      uv.setXY(i * 2 + 1, along[i], H);
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    const u = (m.material as THREE.ShaderMaterial).uniforms;
    u.uFade.value = fade;
    u.uMid.value = mid;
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
