import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * What the night shift has made of a bit of beach: the sand of the ring
 * churned up by the lot of them, tiki torches round it, oil drums to beat,
 * signs, smoke flares; the boss's briefcase, burst, and what was in it
 * blowing about; gulls over it all, that want no part of what's coming.
 */

type Ground = (x: number, z: number) => number;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
/** The breeze: along the shore and inland. */
const WIND = V(-0.75, 0, -0.42);

const GLSL_NOISE = /* glsl */ `
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vn(vec2 p) { vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
  float fb(vec2 p) { return vn(p) * 0.5 + vn(p * 2.03 + 7.1) * 0.3 + vn(p * 4.1 + 3.7) * 0.2; }
`;

let seed = 5;
const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ------------------------------------------------------------------ the sand

/** The ring, trodden: footprints by the hundred, scuffs, and the middle of it dug up by two men going round each other. */
function trampled(at: THREE.Vector3, ground: Ground, R: number): THREE.Mesh {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const px = S / (2 * R);
  const step = (x: number, y: number, a: number, k: number): void => {
    // A bare or a booted foot: the hollow of it in shadow, the sand pushed up at its edge catching the sun
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.globalAlpha = k;
    const w = 0.047 * px;
    const L = 0.14 * px;
    g.fillStyle = 'rgba(255,246,222,0.55)';
    g.beginPath();
    g.ellipse(-1.4, 1.6, w * 1.28, L * 1.1, 0, 0, 6.29);
    g.fill();
    g.fillStyle = 'rgba(112,86,52,0.6)';
    g.beginPath();
    g.ellipse(0, -L * 0.42, w, L * 0.55, 0, 0, 6.29);
    g.ellipse(0, L * 0.6, w * 0.74, L * 0.36, 0, 0, 6.29);
    g.fill();
    g.restore();
  };
  const scuff = (x: number, y: number, a: number, len: number, k: number): void => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    const l = g.createLinearGradient(0, -len / 2, 0, len / 2);
    l.addColorStop(0, 'rgba(112,86,52,0)');
    l.addColorStop(0.6, `rgba(112,86,52,${k})`);
    l.addColorStop(1, `rgba(255,246,222,${k * 1.3})`);
    g.fillStyle = l;
    g.beginPath();
    g.ellipse(0, 0, 0.05 * px, len / 2, 0, 0, 6.29);
    g.fill();
    g.restore();
  };
  for (let i = 0; i < 90; i++) {
    // Churned patches, where the crowd stands and where the fight's been
    const a = rnd() * 6.29;
    const r = (i % 3 ? 0.82 + rnd() * 0.14 : Math.sqrt(rnd()) * 0.42) * (S / 2);
    const q = (0.18 + rnd() * 0.5) * px;
    const l = g.createRadialGradient(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, 0, S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, q);
    l.addColorStop(0, `rgba(128,100,64,${0.1 + rnd() * 0.12})`);
    l.addColorStop(1, 'rgba(128,100,64,0)');
    g.fillStyle = l;
    g.fillRect(0, 0, S, S);
  }
  for (let i = 0; i < 950; i++) {
    const a = rnd() * 6.29;
    const crowd = i % 5 < 3;
    const r = (crowd ? 0.76 + rnd() * 0.2 : Math.sqrt(rnd()) * 0.74) * (S / 2);
    step(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, crowd ? a - Math.PI / 2 + (rnd() - 0.5) * 1.3 : rnd() * 6.29, 0.35 + rnd() * 0.5);
  }
  for (let i = 0; i < 130; i++) {
    const a = rnd() * 6.29;
    const r = Math.sqrt(rnd()) * 0.7 * (S / 2);
    scuff(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r, rnd() * 6.29, (0.2 + rnd() * 0.45) * px, 0.22 + rnd() * 0.25);
  }
  // Out to nothing at its edge
  g.globalCompositeOperation = 'destination-in';
  const f = g.createRadialGradient(S / 2, S / 2, S * 0.4, S / 2, S / 2, S * 0.5);
  f.addColorStop(0, 'rgba(0,0,0,1)');
  f.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = f;
  g.fillRect(0, 0, S, S);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const geo = new THREE.PlaneGeometry(R * 2, R * 2, 56, 56);
  geo.rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, ground(at.x + p.getX(i), at.z + p.getZ(i)) + 0.008);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
  m.position.set(at.x, 0, at.z);
  m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------ fire

/** Bamboo torches stood in the sand, burning. */
function torches(spots: THREE.Vector3[], uTime: { value: number }): THREE.Group {
  const out = new THREE.Group();
  const cane: THREE.BufferGeometry[] = [];
  const H = 1.95;
  for (let i = 0; i < 6; i++) {
    const c = new THREE.CylinderGeometry(0.022, 0.024, H / 6 - 0.006, 9);
    c.translate(0, (i + 0.5) * (H / 6), 0);
    const k = new THREE.CylinderGeometry(0.027, 0.027, 0.014, 9);
    k.translate(0, (i + 1) * (H / 6), 0);
    cane.push(c, k);
  }
  const pole = new THREE.InstancedMesh(mergeGeometries(cane, false)!, new THREE.MeshStandardMaterial({ color: 0xb08a4a, roughness: 0.7 }), spots.length);
  const cup = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.075, 0.03, 0.2, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0x6b4a26, roughness: 0.9, side: THREE.DoubleSide }), spots.length);
  const wick = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.05, 10), new THREE.MeshStandardMaterial({ color: 0x120c08, emissive: 0xff5a10, emissiveIntensity: 0.9, roughness: 1 }), spots.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = V(1, 1, 1);
  const fg = new THREE.InstancedBufferGeometry();
  fg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  fg.setIndex([0, 1, 2, 0, 2, 3]);
  const at = new Float32Array(spots.length * 4);
  spots.forEach((s, i) => {
    q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.12, rnd() * 6, (rnd() - 0.5) * 0.12));
    const top = V(0, H, 0).applyQuaternion(q).add(s);
    pole.setMatrixAt(i, m.compose(s, q, one));
    cup.setMatrixAt(i, m.compose(V(0, H + 0.08, 0).applyQuaternion(q).add(s), q, one));
    wick.setMatrixAt(i, m.compose(V(0, H + 0.14, 0).applyQuaternion(q).add(s), q, one));
    at.set([top.x, top.y + 0.15, top.z, rnd() * 50], i * 4);
  });
  fg.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
  fg.instanceCount = spots.length;
  const flame = new THREE.Mesh(
    fg,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime },
      vertexShader: /* glsl */ `
        attribute vec4 aAt;
        uniform float uTime;
        varying vec2 vUv;
        varying float vS;
        void main() {
          vUv = vec2(position.x + 0.5, position.y);
          vS = aAt.w;
          vec3 to = cameraPosition - aAt.xyz;
          vec3 r = normalize(vec3(to.z, 0.0, -to.x));
          vec3 p = aAt.xyz + r * position.x * 0.3 + vec3(0.0, position.y * 0.52, 0.0);
          // (laid over by the breeze, licking)
          float b = position.y * position.y;
          p += vec3(${WIND.x.toFixed(2)}, 0.0, ${WIND.z.toFixed(2)}) * b * (0.24 + 0.08 * sin(uTime * 7.0 + vS));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        varying float vS;
        ${GLSL_NOISE}
        void main() {
          vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
          float t = uTime * 1.9;
          p.x += (fb(vec2(vUv.x * 2.0 + vS, vUv.y * 2.2 - t)) - 0.5) * 1.1 * vUv.y;
          float body = 1.0 - smoothstep(0.0, 1.0, abs(p.x) / (0.62 * pow(1.0 - vUv.y, 0.7) * smoothstep(-0.05, 0.22, vUv.y) + 0.001));
          float n = fb(vec2(p.x * 2.4 + vS, vUv.y * 3.0 - t * 1.6));
          float k = body * smoothstep(0.1, 0.5, n + 0.55 - vUv.y * 0.75);
          vec3 c = mix(vec3(0.95, 0.16, 0.02), vec3(1.0, 0.62, 0.1), smoothstep(0.2, 0.6, k));
          c = mix(c, vec3(1.0, 0.95, 0.62), smoothstep(0.6, 0.95, k));
          gl_FragColor = vec4(c * 2.4, smoothstep(0.04, 0.35, k) * 0.94);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    })
  );
  flame.frustumCulled = false;
  flame.renderOrder = 4;
  for (const o of [pole, cup]) o.castShadow = true;
  out.add(pole, cup, wick, flame);
  return out;
}

// ------------------------------------------------------------------ smoke

const PUFFS = 44;

/** Marine flares: a hard little light, and coloured smoke pouring off it, away down the breeze. */
class Flares {
  readonly mesh: THREE.Mesh;
  private at: THREE.InstancedBufferAttribute;
  private col: THREE.InstancedBufferAttribute;
  private puffs: { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; s: number }[] = [];
  private next = 0;

  constructor(private colors: THREE.Color[]) {
    const n = colors.length * PUFFS;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    // (where, how big; then how old 0..1, and its own number)
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.col = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('aAt', this.at);
    g.setAttribute('aCol', this.col);
    g.instanceCount = n;
    for (let i = 0; i < n; i++) {
      this.puffs.push({ p: V(0, -50, 0), v: V(0, 0, 0), age: 9, life: 1, s: 1 });
      const c = colors[i % colors.length];
      this.col.setXYZW(i, c.r, c.g, c.b, 1);
    }
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: /* glsl */ `
          attribute vec4 aAt;
          attribute vec4 aCol;
          varying vec2 vP;
          varying vec4 vC;
          varying float vS;
          void main() {
            vP = position.xy * 2.0;
            vC = aCol;
            vS = float(gl_InstanceID) * 3.17;
            vec4 mv = viewMatrix * vec4(aAt.xyz, 1.0);
            float a = vS + aCol.w * 1.4;
            mv.xy += mat2(cos(a), -sin(a), sin(a), cos(a)) * position.xy * aAt.w;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vP;
          varying vec4 vC;
          varying float vS;
          ${GLSL_NOISE}
          void main() {
            float r = length(vP);
            float n = fb(vP * 1.7 + vS);
            float d = smoothstep(1.0, 0.25, r + (n - 0.5) * 0.9);
            float age = vC.a;
            float a = d * smoothstep(0.0, 0.05, age) * pow(1.0 - age, 1.4) * 0.5;
            if (a < 0.004) discard;
            // Lit from over it, its own colour deep down in it
            float lit = smoothstep(-0.35, 1.0, vP.y * 0.45 + (n - 0.5) * 1.5 + 0.35);
            vec3 c = vC.rgb * (0.3 + 0.95 * lit) + 0.09 * lit;
            gl_FragColor = vec4(c, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  private acc = 0;
  update(dt: number, from: THREE.Vector3[], k: number): void {
    this.acc += dt * 11 * k;
    while (this.acc >= 1) {
      this.acc -= 1;
      from.forEach((f, i) => {
        const p = this.puffs[(this.next % PUFFS) * this.colors.length + i];
        p.p.copy(f);
        p.v.set((Math.random() - 0.5) * 0.5, 1.15 + Math.random() * 0.6, (Math.random() - 0.5) * 0.5);
        p.age = 0;
        p.life = 3.1 + Math.random() * 0.9;
        p.s = 0.8 + Math.random() * 0.5;
      });
      this.next++;
    }
    this.puffs.forEach((p, i) => {
      p.age += dt;
      const u = Math.min(1, p.age / p.life);
      p.v.x += (WIND.x * 1.7 - p.v.x) * Math.min(1, dt * 0.9);
      p.v.z += (WIND.z * 1.7 - p.v.z) * Math.min(1, dt * 0.9);
      p.v.y += (0.4 - p.v.y) * Math.min(1, dt * 0.8);
      p.p.addScaledVector(p.v, dt);
      this.at.setXYZW(i, p.p.x, p.p.y, p.p.z, u >= 1 ? 0 : (0.16 + 1.9 * Math.pow(u, 0.7)) * p.s);
      this.col.setW(i, u);
    });
    this.at.needsUpdate = this.col.needsUpdate = true;
  }
}

/** One flare to hold: the tube, and the spit of light at the end of it. */
export function handFlare(color: number): { group: THREE.Group; tip: THREE.Object3D } {
  const group = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.24, 10), new THREE.MeshStandardMaterial({ color: 0xc9281c, roughness: 0.5 }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.05, 10), new THREE.MeshStandardMaterial({ color: 0xf0ece2, roughness: 0.6 }));
  cap.position.y = -0.08;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.65).multiplyScalar(3) }));
  tip.position.y = 0.135;
  tip.scale.set(0.8, 1.5, 0.8);
  group.add(tube, cap, tip);
  return { group, tip };
}

// ------------------------------------------------------------------ signs, drums

/** A bit of a cardboard box on a stick, written on with whatever there was. Its writing faces −Z. */
export function handSign(text: string[], ink: string, tilt: number): THREE.Group {
  const W = 512;
  const H = 340;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#b98f5e';
  g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 7) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '90,62,34' : '224,190,140'},${0.05 + rnd() * 0.07})`;
    g.fillRect(x, 0, 3, H);
  }
  for (let i = 0; i < 12; i++) {
    g.fillStyle = `rgba(70,46,22,${0.05 + rnd() * 0.08})`;
    g.beginPath();
    g.ellipse(rnd() * W, rnd() * H, 20 + rnd() * 70, 10 + rnd() * 40, rnd() * 3, 0, 6.29);
    g.fill();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  text.forEach((s, i) => {
    let size = 190 / Math.sqrt(text.length);
    g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
    const w = g.measureText(s).width;
    if (w > W * 0.88) size *= (W * 0.88) / w;
    // (each letter its own way up, gone over a few times)
    g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
    let x = W / 2 - g.measureText(s).width / 2;
    const y = H * ((i + 0.5) / text.length) * 0.92 + H * 0.04;
    for (const ch of s) {
      const cw = g.measureText(ch).width;
      g.save();
      g.translate(x + cw / 2, y + (rnd() - 0.5) * 10);
      g.rotate((rnd() - 0.5) * 0.12);
      g.fillStyle = ink;
      g.fillText(ch, 0, 0);
      g.strokeStyle = ink;
      g.globalAlpha = 0.5;
      g.lineWidth = 3;
      for (let k = 0; k < 2; k++) g.strokeText(ch, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6);
      g.restore();
      x += cw;
    }
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const card = new THREE.MeshStandardMaterial({ color: 0xa87f50, roughness: 0.95 });
  const front = new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 });
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.49, 0.008), [card, card, card, card, card, front]);
  board.position.y = 0.86;
  board.rotation.z = tilt;
  const stick = new THREE.Mesh(new THREE.BoxGeometry(0.028, 1.0, 0.016), new THREE.MeshStandardMaterial({ color: 0xc8a878, roughness: 0.85 }));
  stick.position.set(0, 0.42, 0.013);
  const out = new THREE.Group();
  out.add(board, stick);
  board.castShadow = true;
  return out;
}

/** An oil drum washed up here some time ago, stood on its end. */
export function oilDrum(color: number): THREE.Mesh {
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 40; i++) {
    const y = i / 40;
    const rib = Math.exp(-(((y - 0.34) / 0.016) ** 2)) + Math.exp(-(((y - 0.67) / 0.016) ** 2));
    pts.push(new THREE.Vector2(0.283 + 0.011 * rib + (y < 0.02 || y > 0.98 ? 0.008 : 0), y * 0.86));
  }
  pts.push(new THREE.Vector2(0.277, 0.86), new THREE.Vector2(0.275, 0.842), new THREE.Vector2(0.001, 0.838));
  const geo = new THREE.LatheGeometry(pts, 36);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 512;
  const g = cv.getContext('2d')!;
  const c = new THREE.Color(color);
  g.fillStyle = `#${c.getHexString()}`;
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const y = Math.pow(rnd(), 0.6) * 512;
    g.fillStyle = `rgba(${90 + rnd() * 50},${38 + rnd() * 22},14,${0.12 + rnd() * 0.4})`;
    g.beginPath();
    g.ellipse(rnd() * 512, rnd() < 0.5 ? y : 512 - y * 0.3, 2 + rnd() * 26, 2 + rnd() * 12, rnd() * 3, 0, 6.29);
    g.fill();
  }
  for (let i = 0; i < 50; i++) {
    g.fillStyle = `rgba(120,54,20,${0.15 + rnd() * 0.25})`;
    g.fillRect(rnd() * 512, rnd() * 300, 1 + rnd() * 4, 40 + rnd() * 160);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.25, side: THREE.DoubleSide }));
  m.castShadow = m.receiveShadow = true;
  return m;
}

// ------------------------------------------------------------------ his briefcase

function briefcase(): THREE.Group {
  const g = new THREE.Group();
  const hide = new THREE.MeshStandardMaterial({ color: 0x3a2114, roughness: 0.45 });
  const lining = new THREE.MeshStandardMaterial({ color: 0x7d1a1c, roughness: 0.8 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd0a040, roughness: 0.3, metalness: 0.6 });
  const half = (): THREE.Group => {
    const h = new THREE.Group();
    const add = (w: number, y: number, d: number, px: number, py: number, pz: number, m: THREE.Material): void => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, y, d), m);
      b.position.set(px, py, pz);
      b.castShadow = true;
      h.add(b);
    };
    add(0.46, 0.008, 0.32, 0, 0.004, 0.16, hide);
    add(0.45, 0.004, 0.31, 0, 0.01, 0.16, lining);
    for (const s of [-1, 1]) add(0.008, 0.055, 0.32, s * 0.226, 0.0275, 0.16, hide);
    for (const z of [0.004, 0.316]) add(0.46, 0.055, 0.008, 0, 0.0275, z, hide);
    for (const s of [-1, 1]) add(0.03, 0.02, 0.006, s * 0.15, 0.04, 0.322, brass);
    return h;
  };
  const lid = half();
  lid.rotation.x = -Math.PI + 1.15;
  lid.position.y = 0.05;
  g.add(half(), lid);
  return g;
}

/** The boss's paperwork: loose sheets, over and over along the sand on the breeze; up in the air with everybody's hats, at the end. */
class Papers {
  readonly mesh: THREE.InstancedMesh;
  private s: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; ph: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor(private from: THREE.Vector3, private middle: THREE.Vector3, private ground: Ground, n: number) {
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 180;
    const g = cv.getContext('2d')!;
    g.fillStyle = '#f6f3ea';
    g.fillRect(0, 0, 128, 180);
    g.fillStyle = '#b0151b';
    g.font = 'bold 15px Arial';
    g.textAlign = 'center';
    g.fillText('TIME OFF', 64, 26);
    g.fillText('REQUEST', 64, 43);
    g.fillStyle = '#8c8a86';
    for (let y = 58; y < 120; y += 9) g.fillRect(14, y, 60 + rnd() * 40, 3);
    g.save();
    g.translate(66, 142);
    g.rotate(-0.22);
    g.strokeStyle = g.fillStyle = 'rgba(190,20,24,0.9)';
    g.lineWidth = 3;
    g.strokeRect(-48, -15, 96, 30);
    g.font = '900 20px Arial';
    g.fillText('DENIED', 0, 7);
    g.restore();
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(0.21, 0.297, 4, 5);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, 0.012 * Math.sin(p.getX(i) * 16) + 0.9 * p.getY(i) * p.getY(i));
    geo.computeVertexNormals();
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, side: THREE.DoubleSide }), n);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < n; i++) {
      const p0 = from.clone().add(V((rnd() - 0.65) * 7, 0, (rnd() - 0.5) * 4));
      p0.y = ground(p0.x, p0.z) + 0.02;
      this.s.push({ p: p0, v: V(0, 0, 0), r: new THREE.Euler(-Math.PI / 2 + (rnd() - 0.5) * 0.3, 0, rnd() * 6), w: V(0, 0, 0), ph: rnd() * 40 });
    }
  }

  /** All of it up in the air, out of the middle of them. */
  fling(at: THREE.Vector3): void {
    for (const s of this.s) {
      const a = Math.random() * 6.29;
      const r = 0.6 + Math.random() * 2.6;
      s.p.set(at.x + Math.cos(a) * r, this.ground(at.x, at.z) + 1.7, at.z + Math.sin(a) * r);
      s.v.set(Math.cos(a) * 0.7, 4.2 + Math.random() * 3.2, Math.sin(a) * 0.7);
      s.w.set(Math.random() * 14 - 7, Math.random() * 10 - 5, Math.random() * 14 - 7);
    }
  }

  update(dt: number, t: number): void {
    const one = V(1, 1, 1);
    this.s.forEach((s, i) => {
      const gy = this.ground(s.p.x, s.p.z) + 0.026;
      const up = s.p.y - gy;
      // A gust now and then gets under one
      const gust = Math.max(0, Math.sin(t * 0.55 + s.ph) - 0.86) * 7 * (0.6 + 0.4 * Math.sin(t * 3 + s.ph));
      if (up < 0.05 && gust <= 0) {
        s.v.multiplyScalar(Math.max(0, 1 - dt * 7));
        s.w.multiplyScalar(Math.max(0, 1 - dt * 8));
        s.r.x += (-Math.PI / 2 - s.r.x) * Math.min(1, dt * 6);
        s.r.y += -s.r.y * Math.min(1, dt * 6);
      } else {
        s.v.x += (WIND.x * 1.5 - s.v.x) * Math.min(1, dt * 1.2);
        s.v.z += (WIND.z * 1.5 - s.v.z) * Math.min(1, dt * 1.2);
        s.v.y += gust * 2.2 * dt - 9.8 * dt * 0.35;
        // (flat to the air it all but floats, side-slipping)
        s.v.y = Math.max(s.v.y, -0.75);
        s.v.x += Math.sin(t * 4 + s.ph) * dt * 2.4;
        s.w.x += (Math.sin(t * 3.1 + s.ph) * 4 - s.w.x) * Math.min(1, dt);
      }
      s.p.addScaledVector(s.v, dt);
      s.r.x += s.w.x * dt;
      s.r.y += s.w.y * dt;
      s.r.z += s.w.z * dt;
      if (s.p.y < gy) {
        s.p.y = gy;
        s.v.y = Math.max(0, s.v.y);
      }
      // Gone off down the beach: another out of the case
      if (s.p.distanceTo(this.middle) > 13) {
        s.p.copy(this.from).setY(this.ground(this.from.x, this.from.z) + 0.06);
        s.v.set(0, 0, 0);
      }
      this.mesh.setMatrixAt(i, this.m.compose(s.p, this.q.setFromEuler(s.r), one));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ gulls

const GULLS = 18;

class Gulls {
  readonly mesh: THREE.Mesh;
  private at: THREE.InstancedBufferAttribute;
  private dir: THREE.InstancedBufferAttribute;
  private b: { a: number; r: number; h: number; w: number; ph: number; p: THREE.Vector3 }[] = [];
  private flee = 0;
  private gone = false;

  constructor(private middle: THREE.Vector3, uTime: { value: number }) {
    // A body, a tail, a wing either side in two joints; `aWing` how far out along it
    const pos: number[] = [];
    const col: number[] = [];
    const wing: number[] = [];
    const tri = (pts: [number, number, number, number][], c: [number, number, number]): void => {
      for (const p of pts) {
        pos.push(p[0], p[1], p[2]);
        wing.push(p[3]);
        col.push(...c);
      }
    };
    const W: [number, number, number] = [0.95, 0.95, 0.93];
    const G: [number, number, number] = [0.6, 0.64, 0.7];
    const K: [number, number, number] = [0.08, 0.08, 0.1];
    for (const s of [-1, 1]) {
      tri([[0, 0.02, -0.1, 0], [s * 0.3, 0.02, -0.14, s * 0.5], [0, 0.02, 0.09, 0]], G);
      tri([[s * 0.3, 0.02, -0.14, s * 0.5], [s * 0.3, 0.02, 0.05, s * 0.5], [0, 0.02, 0.09, 0]], G);
      tri([[s * 0.3, 0.02, -0.14, s * 0.5], [s * 0.6, 0.02, -0.02, s], [s * 0.3, 0.02, 0.05, s * 0.5]], G);
      tri([[s * 0.52, 0.021, -0.055, s * 0.86], [s * 0.67, 0.021, 0.04, s * 1.1], [s * 0.5, 0.021, 0.01, s * 0.83]], K);
      tri([[0, 0.05, -0.05, 0], [s * 0.05, 0, 0, 0], [0, 0.0, -0.25, 0]], W);
      tri([[0, 0.05, -0.05, 0], [0, 0.03, 0.25, 0], [s * 0.05, 0, 0, 0]], W);
      tri([[0, -0.045, 0, 0], [s * 0.05, 0, 0, 0], [0, 0.03, 0.25, 0]], W);
      tri([[0, -0.045, 0, 0], [0, 0.0, -0.25, 0], [s * 0.05, 0, 0, 0]], W);
      tri([[0, 0.03, 0.2, 0], [s * 0.07, 0.03, 0.33, 0], [0, 0.03, 0.31, 0]], W);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(GULLS * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.dir = new THREE.InstancedBufferAttribute(new Float32Array(GULLS * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    g.setAttribute('aAt', this.at);
    g.setAttribute('aDir', this.dir);
    g.instanceCount = GULLS;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        vertexColors: true,
        uniforms: { uTime },
        vertexShader: /* glsl */ `
          attribute float aWing;
          attribute vec4 aAt;
          attribute vec4 aDir;
          uniform float uTime;
          varying vec3 vC;
          varying float vL;
          void main() {
            vec3 p = position;
            // (beating, then a glide; both joints, the outer after the inner)
            float beat = mix(smoothstep(-0.2, 0.5, sin(uTime * 0.7 + aAt.w)), 1.0, aDir.w);
            float a = uTime * (8.0 + 5.0 * aDir.w) + aAt.w * 9.0;
            float w = abs(aWing);
            p.y += (sin(a) * 0.24 * w + sin(a - 1.1) * 0.16 * w * w) * beat + 0.07 * w * (1.0 - beat);
            float yaw = atan(-aDir.x, -aDir.z);
            float bank = aDir.y;
            p.xy = mat2(cos(bank), sin(bank), -sin(bank), cos(bank)) * p.xy;
            p.xz = mat2(cos(yaw), -sin(yaw), sin(yaw), cos(yaw)) * p.xz;
            vL = 0.72 + 0.28 * smoothstep(-0.05, 0.05, position.y) - 0.1 * w;
            vC = color;
            gl_Position = projectionMatrix * viewMatrix * vec4(aAt.xyz + p * 1.15, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vC;
          varying float vL;
          void main() {
            gl_FragColor = vec4(vC * (gl_FrontFacing ? 1.0 : 0.8) * vL, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`
      })
    );
    this.mesh.frustumCulled = false;
    for (let i = 0; i < GULLS; i++) {
      const w = (i % 4 ? 1 : -1) * (0.28 + rnd() * 0.22);
      this.b.push({ a: rnd() * 6.29, r: 7 + rnd() * 13, h: 5.5 + rnd() * 6, w, ph: rnd() * 40, p: V(0, 0, 0) });
    }
  }

  /** Off, the lot of them. */
  scatter(): void {
    this.gone = true;
  }

  update(dt: number, t: number): void {
    if (this.gone) this.flee = Math.min(1, this.flee + dt * 1.2);
    this.b.forEach((b, i) => {
      b.a += b.w * dt * (1 + this.flee * 0.5);
      b.r += this.flee * dt * 6;
      b.h += this.flee * dt * 1.6;
      const x = this.middle.x + Math.cos(b.a) * b.r;
      const y = b.h + Math.sin(t * 0.6 + b.ph) * 0.7;
      const z = this.middle.z + Math.sin(b.a) * b.r;
      const s = Math.sign(b.w);
      // (round, and more and more straight out)
      const o = this.flee * 0.8;
      this.at.setXYZW(i, x, y, z, b.ph);
      this.dir.setXYZW(i, -Math.sin(b.a) * s * (1 - o) + Math.cos(b.a) * o, -s * 0.38 * (1 - o), Math.cos(b.a) * s * (1 - o) + Math.sin(b.a) * o, this.flee);
    });
    this.at.needsUpdate = this.dir.needsUpdate = true;
  }
}

// ------------------------------------------------------------------ shadows

/**
 * The shadow of a man with his arms up, for the sun to throw: sixty people's
 * own meshes drawn all over again would cost what the rest of the level does,
 * and on the sand nobody can tell. Nothing of it is seen but its shadow.
 */
function stands(n: number): THREE.InstancedMesh {
  const parts: THREE.BufferGeometry[] = [];
  const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
    const g = new THREE.CapsuleGeometry(r, a.distanceTo(b), 2, 7);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    parts.push(g);
  };
  for (const s of [-1, 1]) {
    limb(V(s * 0.11, 0.05, 0), V(s * 0.1, 0.85, 0), 0.075);
    limb(V(s * 0.21, 1.38, 0), V(s * 0.29, 1.6, -0.08), 0.05);
    limb(V(s * 0.29, 1.6, -0.08), V(s * 0.27, 1.86, -0.1), 0.045);
  }
  const chest = new THREE.CapsuleGeometry(0.165, 0.32, 3, 10);
  chest.scale(1.2, 1, 0.8);
  chest.translate(0, 1.15, 0);
  const head = new THREE.SphereGeometry(0.11, 10, 8);
  head.translate(0, 1.62, 0);
  parts.push(chest, head);
  const m = new THREE.InstancedMesh(mergeGeometries(parts, false)!, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), n);
  m.castShadow = true;
  m.frustumCulled = false;
  return m;
}

// ------------------------------------------------------------------ all of it

export class Level20Ring {
  readonly group = new THREE.Group();
  private uTime = { value: 0 };
  private flares: Flares;
  private papers: Papers;
  private gulls: Gulls;
  private men: THREE.InstancedMesh;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();

  constructor(
    private middle: THREE.Vector3,
    private ground: Ground,
    people: number,
    flareColors: number[]
  ) {
    seed = 5;
    const on = (x: number, z: number): THREE.Vector3 => V(x, ground(x, z), z);
    this.group.add(trampled(middle, ground, 6.4));
    const spots: THREE.Vector3[] = [];
    for (let i = 0; i < 13; i++) {
      const a = (i / 13) * Math.PI * 2 + 0.2;
      const p = on(middle.x + Math.cos(a) * 6.9, middle.z + Math.sin(a) * 6.9);
      // (not in the sea)
      if (p.y > 0.02) spots.push(p);
    }
    this.group.add(torches(spots, this.uTime));
    // His briefcase, off up the ring behind where he starts, burst
    const at = on(middle.x - 3.1, middle.z - 2.5);
    const bc = briefcase();
    bc.position.copy(at).add(V(0, 0.01, 0));
    bc.rotation.set(0.05, 0.9, -0.06);
    this.group.add(bc);
    this.papers = new Papers(at, middle, ground, 34);
    this.group.add(this.papers.mesh);
    // Coconuts, down off the palms
    const nuts = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.095, 2), new THREE.MeshStandardMaterial({ color: 0x5d4227, roughness: 0.92 }), 12);
    for (let i = 0; i < 12; i++) {
      const a = Math.PI + rnd() * Math.PI + 0.1;
      const r = i < 4 ? 3.75 + rnd() * 0.3 : 6.6 + rnd() * 4;
      const p = on(middle.x + Math.cos(a) * r, middle.z + Math.sin(a) * r);
      this.q.setFromEuler(new THREE.Euler(rnd() * 6, rnd() * 6, rnd() * 6));
      nuts.setMatrixAt(i, this.m.compose(p.add(V(0, 0.06, 0)), this.q, V(1, 1.18, 1).multiplyScalar(0.85 + rnd() * 0.3)));
    }
    nuts.castShadow = true;
    this.group.add(nuts);
    this.flares = new Flares(flareColors.map((c) => new THREE.Color(c)));
    this.gulls = new Gulls(middle, this.uTime);
    this.men = stands(people);
    this.group.add(this.flares.mesh, this.gulls.mesh, this.men);
  }

  /** The sun set to throw shadows over the ring, and no further. */
  static shine(sun: THREE.DirectionalLight, middle: THREE.Vector3, scene: THREE.Scene): void {
    const dir = sun.position.clone().normalize();
    sun.target.position.copy(middle);
    scene.add(sun.target);
    sun.position.copy(middle).addScaledVector(dir, 24);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const c = sun.shadow.camera;
    c.left = c.bottom = -8.2;
    c.right = c.top = 8.2;
    c.near = 8;
    c.far = 40;
    c.updateProjectionMatrix();
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.012;
    sun.shadow.radius = 2.2;
  }

  /** One of them, stood here (or not at all). */
  man(i: number, x: number, y: number, z: number, yaw: number, on = true): void {
    this.men.setMatrixAt(i, on ? this.m.makeRotationY(yaw).setPosition(x, y, z) : this.m.makeScale(0, 0, 0));
    this.men.instanceMatrix.needsUpdate = true;
  }

  /** Every gull over the beach up and away. */
  scatter(): void {
    this.gulls.scatter();
  }

  fling(at: THREE.Vector3): void {
    this.papers.fling(at);
  }

  update(dt: number, flareAt: THREE.Vector3[], flareK: number): void {
    this.uTime.value += dt;
    const t = this.uTime.value;
    this.flares.update(dt, flareAt, flareK);
    this.papers.update(dt, t);
    this.gulls.update(dt, t);
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) {
        (x as THREE.MeshStandardMaterial).map?.dispose();
        x.dispose();
      }
    });
  }
}
