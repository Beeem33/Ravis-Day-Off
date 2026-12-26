import * as THREE from 'three';

/**
 * The light through Level 18's big fans. The dusk comes down the exhausts and
 * the plant's own cold light up through the intakes, each cut to pieces by
 * the blades in front of it: shafts of it hang in the dusty air, turning as
 * the blades turn, and the same pieces slide over the walls.
 *
 * Nothing here is a light three.js knows about (six of those with shadows
 * would cost more than the rest of the level). Where any point of the air or
 * the walls is lit is worked out from where its ray crosses the fan it came
 * through: hub, blade, gap or rim. The air's is added up along the view in a
 * dozen steps, on one card held in front of the eye; the walls' is drawn on a
 * shell a finger's width in front of them.
 */

export interface FanShaft {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  /** The wall down the middle, and the two plates across: [x, how low it comes] and [x, how high it goes]. */
  wallZ: number;
  wallX: number;
  hung: [number, number];
  stood: [number, number];
  topY: number;
  botY: number;
  r: number;
}

const COMMON = /* glsl */ `
uniform float uTop[6];
uniform float uBot[6];
uniform float uTime;
uniform float uK;
uniform float uDanger;
const float R = 2.45;
// how much light gets past a fan's blades at q (from its middle), n of them, turned by a, seen from d away
float gap(vec2 q, float n, float a, float d) {
  float r = length(q);
  float soft = 0.05 + d * 0.008;
  float rim = 1.0 - smoothstep(R - soft, R + soft, r);
  float hub = smoothstep(0.55 - soft, 0.55 + soft, r);
  float w = cos((atan(q.y, q.x) - a) * n);
  float e = 0.1 + d * 0.022;
  return rim * hub * smoothstep(-0.15 - e, -0.15 + e, -w);
}
int cell(float x) { return x < 17.5 ? 0 : x < 22.5 ? 1 : 2; }
bool behindPlate(vec3 p, vec3 q) {
  // the plate hung from the top on the way out, the one stood on the bottom on the way back
  bool first = p.z < WALLZ;
  float px = first ? HUNGX : STOODX;
  if ((p.x - px) * (q.x - px) >= 0.0) return false;
  float y = mix(p.y, q.y, (px - p.x) / (q.x - p.x));
  return first ? y > HUNGY : y < STOODY;
}
// the dusk, down through the exhausts
float duskAt(vec3 p) {
  float d = TOPY - p.y;
  if (d < 0.05) return 0.0;
  vec3 q = p + vec3(-0.22, 1.0, 0.1) * d;
  int i = cell(q.x) + (p.z < WALLZ ? 0 : 3);
  vec2 c = vec2(15.0 + float(cell(q.x)) * 5.0, p.z < WALLZ ? -18.35 : -10.7);
  if (behindPlate(p, q)) return 0.0;
  float a = i == 0 ? uTop[0] : i == 1 ? uTop[1] : i == 2 ? uTop[2] : i == 3 ? uTop[3] : i == 4 ? uTop[4] : uTop[5];
  return gap(vec2(q.x - c.x, -(q.z - c.y)) / (1.0 + d * 0.012), 7.0, a, d) * exp(-d * 0.1);
}
// the cold, up through the intakes
float coldAt(vec3 p) {
  float d = p.y - BOTY;
  if (d < 0.05) return 0.0;
  vec3 q = p + vec3(0.1, -1.0, 0.06) * d;
  int i = cell(q.x) + (p.z < WALLZ ? 0 : 3);
  vec2 c = vec2(15.0 + float(cell(q.x)) * 5.0, p.z < WALLZ ? -18.35 : -10.7);
  if (behindPlate(p, q)) return 0.0;
  float a = i == 0 ? uBot[0] : i == 1 ? uBot[1] : i == 2 ? uBot[2] : i == 3 ? uBot[3] : i == 4 ? uBot[4] : uBot[5];
  return gap(vec2(q.x - c.x, -(q.z - c.y)) / (1.0 + d * 0.012), 5.0, a, d) * exp(-d * 0.1);
}
`;

export class FanLight {
  readonly group = new THREE.Group();
  private uniforms = {
    uTop: { value: [0, 0, 0, 0, 0, 0] },
    uBot: { value: [0, 0, 0, 0, 0, 0] },
    uTime: { value: 0 },
    uK: { value: 0 },
    uDanger: { value: 0 }
  };

  constructor(S: FanShaft) {
    const f = (v: number): string => v.toFixed(3);
    const defines = {
      WALLZ: f(S.wallZ), WALLX: f(S.wallX), HUNGX: f(S.hung[0]), HUNGY: f(S.hung[1]), STOODX: f(S.stood[0]), STOODY: f(S.stood[1]),
      TOPY: f(S.topY), BOTY: f(S.botY), X0: f(S.x0), X1: f(S.x1), Y0: f(S.y0), Y1: f(S.y1), Z0: f(S.z0), Z1: f(S.z1)
    };
    // ---- The air: a card a little over a metre off (his guns are nearer than it, the place further)
    const air = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        name: 'fan air',
        defines,
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec3 vRay;
          void main() {
            vec4 c = projectionMatrix * vec4(0.0, 0.0, -1.15, 1.0);
            gl_Position = vec4(position.xy, c.z / c.w, 1.0);
            vec3 v = vec3(position.x / projectionMatrix[0][0], position.y / projectionMatrix[1][1], -1.0);
            vRay = transpose(mat3(viewMatrix)) * v;
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vRay;
          ${COMMON}
          // how far along the ray a wall starts (or past the end, if it's not in the way)
          float hit(vec3 o, vec3 inv, vec3 a, vec3 b, float far) {
            vec3 t0 = (a - o) * inv, t1 = (b - o) * inv;
            vec3 lo = min(t0, t1), hi = max(t0, t1);
            float n = max(max(lo.x, lo.y), lo.z), x = min(min(hi.x, hi.y), hi.z);
            return n < x && x > 0.0 ? max(n, 0.0) : far;
          }
          void main() {
            vec3 o = cameraPosition, d = normalize(vRay);
            vec3 inv = 1.0 / (d + vec3(equal(d, vec3(0.0))) * 1e-5);
            vec3 t0 = (vec3(X0, Y0, Z0) - o) * inv, t1 = (vec3(X1, Y1, Z1) - o) * inv;
            vec3 lo = min(t0, t1), hi = max(t0, t1);
            float near = max(max(max(lo.x, lo.y), lo.z), 0.25), far = min(min(hi.x, hi.y), hi.z);
            if (far <= near) discard;
            far = min(far, hit(o, inv, vec3(X0, Y0, WALLZ - 0.2), vec3(WALLX, Y1, WALLZ + 0.2), far));
            far = min(far, hit(o, inv, vec3(HUNGX - 0.15, HUNGY, Z0), vec3(HUNGX + 0.15, Y1, WALLZ), far));
            far = min(far, hit(o, inv, vec3(STOODX - 0.15, Y0, WALLZ), vec3(STOODX + 0.15, STOODY, Z1), far));
            if (far <= near) discard;
            float len = far - near, st = len / 14.0;
            float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            float dusk = 0.0, cold = 0.0;
            for (int i = 0; i < 14; i++) {
              vec3 p = o + d * (near + (float(i) + j) * st);
              // (the dust isn't even: slow banks of it going up)
              float m = 0.72 + 0.28 * sin(p.x * 0.9 + uTime * 0.5) * sin(p.y * 0.55 - uTime * 1.6 + p.z);
              dusk += duskAt(p) * m;
              cold += coldAt(p) * m;
            }
            // brighter looked at up into the light
            float up = 0.65 + 0.75 * pow(max(d.y, 0.0), 2.0);
            vec3 c = mix(vec3(1.0, 0.5, 0.2), vec3(1.0, 0.16, 0.06), uDanger) * dusk * up * 0.15 + vec3(0.16, 0.62, 0.8) * cold * 0.1;
            c *= st * uK;
            gl_FragColor = vec4(c / (1.0 + c * 0.6), 1.0);
          }`
      })
    );
    air.frustumCulled = false;
    air.renderOrder = 6;
    // ---- The walls: a shell just off them
    const g: number[] = [];
    const nrm: number[] = [];
    const idx: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[], n: number[]): void => {
      const i = g.length / 3;
      g.push(...a, ...b, ...c, ...d);
      for (let k = 0; k < 4; k++) nrm.push(...n);
      idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    };
    const e = 0.03;
    const wx = (x: number, za: number, zb: number, ya: number, yb: number, n: number): void => quad([x, ya, za], [x, ya, zb], [x, yb, zb], [x, yb, za], [n, 0, 0]);
    const wz = (z: number, xa: number, xb: number, ya: number, yb: number, n: number): void => quad([xa, ya, z], [xb, ya, z], [xb, yb, z], [xa, yb, z], [0, 0, n]);
    // (round the ways in and out, not over them)
    wx(S.x0 + e, S.z0, -19.6, S.y0, S.topY, 1);
    wx(S.x0 + e, -18.4, S.z1, S.y0, S.topY, 1);
    wx(S.x0 + e, -19.6, -18.4, S.y0, 110, 1);
    wx(S.x0 + e, -19.6, -18.4, 111.35, S.topY, 1);
    wx(S.x1 - e, S.z0, S.z1, S.y0, S.topY, -1);
    wz(S.z0 + e, S.x0, S.x1, S.y0, S.topY, 1);
    wz(S.z1 - e, S.x0, 13.2, S.y0, S.topY, -1);
    wz(S.z1 - e, 14.8, S.x1, S.y0, S.topY, -1);
    wz(S.z1 - e, 13.2, 14.8, S.y0, 115.5, -1);
    wz(S.z1 - e, 13.2, 14.8, 118.6, S.topY, -1);
    wz(S.wallZ - 0.2 - e, S.x0, S.wallX, S.y0, S.topY, -1);
    wz(S.wallZ + 0.2 + e, S.x0, S.wallX, S.y0, S.topY, 1);
    for (const s of [-1, 1]) {
      wx(S.hung[0] + s * (0.15 + e), S.z0, S.wallZ - 0.2, S.hung[1], S.topY, s);
      wx(S.stood[0] + s * (0.15 + e), S.wallZ + 0.2, S.z1, S.y0, S.stood[1], s);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(g, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setIndex(idx);
    const walls = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        name: 'fan walls',
        defines,
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          varying vec3 vP;
          varying vec3 vN;
          void main() {
            vP = position;
            vN = normal;
            gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vP;
          varying vec3 vN;
          ${COMMON}
          void main() {
            vec3 p = vP + vN * 0.05;
            // (facing the light a little or a lot; concrete's not smooth, so never nothing)
            float a = 0.4 + 1.6 * max(0.0, dot(vN, normalize(vec3(-0.22, 1.0, 0.1))));
            float b = 0.45 + 1.4 * max(0.0, dot(vN, normalize(vec3(0.1, -1.0, 0.06))));
            float grain = 0.8 + 0.2 * sin(vP.y * 3.1 + sin(vP.x * 2.3 + vP.z * 1.7) * 2.0);
            vec3 c = mix(vec3(1.0, 0.5, 0.2), vec3(1.0, 0.16, 0.06), uDanger) * duskAt(p) * a * 0.8 + vec3(0.14, 0.55, 0.72) * coldAt(p) * b * 0.42;
            gl_FragColor = vec4(c * grain * uK, 1.0);
          }`
      })
    );
    walls.frustumCulled = false;
    walls.renderOrder = 5;
    this.group.add(walls, air);
  }

  /** The fans as they're turned this frame, how near he is to it all (0 off), how far into the danger. */
  update(dt: number, exhausts: THREE.Object3D[], intakes: THREE.Object3D[], k: number, danger: number): void {
    const u = this.uniforms;
    // (they're made a row at a time: the three on the way out, the three on the way back)
    for (let i = 0; i < 6; i++) {
      u.uTop.value[i] = exhausts[i].rotation.y;
      u.uBot.value[i] = intakes[i].rotation.y;
    }
    u.uTime.value += dt;
    u.uK.value = k;
    u.uDanger.value = danger;
    this.group.visible = k > 0.02;
  }
}
