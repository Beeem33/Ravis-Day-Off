import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm } from './Level16Builder';

/**
 * What grows on the island, from the beach: trees whose crowns are sprays of
 * leaves (cards of them, cut out leaf by leaf, turned every way round a dark
 * middle) packed so close up the hill that there's no seeing the ground,
 * big-leaved stuff heaped along the foot of it, grass coming down on to the
 * sand. The breeze goes through all of it. A draw or two for each kind.
 */

type Height = (x: number, z: number) => number;
const TAU = Math.PI * 2;

let seed = 91;
const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;

// ------------------------------------------------------------------ the leaves

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function texture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One leaf from (x, y), `l` long, `w` across, the way `a` points: one half in the light, the other turned from it, a rib down it. */
function leaf(g: CanvasRenderingContext2D, x: number, y: number, a: number, l: number, w: number, c: [number, number, number], k: number): void {
  const rgb = (m: number): string => `rgb(${Math.min(255, c[0] * k * m) | 0},${Math.min(255, c[1] * k * m) | 0},${Math.min(255, c[2] * k * m) | 0})`;
  g.save();
  g.translate(x, y);
  g.rotate(a);
  for (const sd of [1, -1]) {
    g.fillStyle = rgb(sd > 0 ? 1.08 : 0.8);
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(l * 0.42, sd * w, l, 0);
    g.closePath();
    g.fill();
  }
  g.strokeStyle = rgb(1.35);
  g.lineWidth = Math.max(0.7, w * 0.07);
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(l * 0.94, 0);
  g.stroke();
  g.restore();
}

/** A spray of them: the back ones dark, the front ones catching the light, hanging a little. */
function spray(n: number, l0: number, l1: number, wide: number): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = canvas(S, S);
  for (let i = 0; i < n; i++) {
    const front = i / n;
    const a = rnd() * TAU;
    const d = Math.sqrt(rnd()) * S * (0.36 - 0.05 * front);
    const l = l0 + (l1 - l0) * rnd();
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d * 0.92;
    let way = a + (rnd() - 0.5) * 1.5;
    // (down, the most of them)
    way += Math.sin(Math.PI / 2 - way) * 0.45;
    const yellow = rnd() < 0.1 ? 1 : 0;
    leaf(g, x, y, way, l, l * wide * (0.8 + 0.4 * rnd()), [82 + 44 * yellow, 112 + 18 * yellow, 46], 0.36 + 0.72 * front * (0.75 + 0.25 * rnd()));
  }
  return texture(c);
}

/** Half a palm frond: the rib along the bottom, its leaflets off it, longest a third of the way out. */
export function frondTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const [c, g] = canvas(W, H);
  const N = 62;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5 * pass + 0.3 * rnd()) / N;
      const l = H * (0.3 + 0.72 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.86 + 0.16)), 0.7));
      const lean = 0.95 - 0.55 * u + (rnd() - 0.5) * 0.12;
      leaf(g, u * W * 0.97, H - 2, -lean - 0.2, l, 8.5 + 3 * rnd(), [104, 128, 52], pass ? 0.95 + 0.2 * rnd() : 0.62);
    }
  }
  g.fillStyle = 'rgb(126,124,66)';
  g.fillRect(0, H - 6, W, 6);
  return texture(c);
}

function grassTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = canvas(S, S);
  for (let i = 0; i < 74; i++) {
    const k = 0.55 + 0.6 * (i / 74);
    const x0 = S * (0.32 + 0.36 * rnd());
    const x1 = x0 + (x0 - S / 2) * (0.6 + 1.6 * rnd()) + (rnd() - 0.5) * 50;
    const y1 = S * (0.06 + 0.6 * rnd());
    const dry = rnd() < 0.3 ? 1 : 0;
    g.fillStyle = `rgb(${(116 + 50 * dry) * k},${(128 + 14 * dry) * k},${(62 + 14 * dry) * k})`;
    g.beginPath();
    g.moveTo(x0 - 3.2, S);
    g.quadraticCurveTo(x0, S * 0.55, x1, y1);
    g.quadraticCurveTo(x0 + 4, S * 0.55, x0 + 3.2, S);
    g.fill();
  }
  return texture(c);
}

/** Leaves on cards: lit as the tree they're on is (not each as the flat thing it is), kept whole far off, moving in the breeze. */
export function leafMaterial(map: THREE.Texture, time: { value: number }, sway: number, size = 512, tree = true): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, vertexColors: true, roughness: 0.72 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <project_vertex>',
      `vec4 leafAt = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        leafAt = instanceMatrix * leafAt;
      #endif
      float gust = 0.55 + 0.45 * sin(uTime * 0.43 + leafAt.x * 0.021 + leafAt.z * 0.034);
      leafAt.xyz += vec3(sin(uTime * 1.7 + leafAt.x * 0.9 + leafAt.y * 0.7), 0.4 * sin(uTime * 2.3 + leafAt.z * 1.3 + leafAt.x), cos(uTime * 1.4 + leafAt.z * 0.8)) * ${sway.toFixed(3)} * gust;
      vec4 mvPosition = modelViewMatrix * leafAt;
      gl_Position = projectionMatrix * mvPosition;`
    );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 lx = dFdx(vMapUv) * ${size.toFixed(1)}, ly = dFdy(vMapUv) * ${size.toFixed(1)};
        diffuseColor.a *= 1.0 + 0.3 * max(0.0, 0.5 * log2(max(dot(lx, lx), dot(ly, ly))));`
      )
      .replace('#include <normal_fragment_begin>', tree ? '#include <normal_fragment_begin>\nnormal = normalize(vNormal); nonPerturbedNormal = normal;' : '#include <normal_fragment_begin>');
  };
  m.customProgramCacheKey = () => `leaf:${sway}:${size}:${tree}`;
  return m;
}

/** A crown, one across from its middle: `n` cards round it, lumped into boughs. */
function crownGeometry(n: number, flat: number, big: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const bough = Array.from({ length: 5 }, (_, i) => {
    const a = (i / 5) * TAU + rnd();
    return new THREE.Vector3(Math.cos(a) * 0.8, 0.25 + 0.6 * rnd(), Math.sin(a) * 0.8).normalize();
  });
  const d = new THREE.Vector3();
  const at = new THREE.Vector3();
  const X = new THREE.Vector3();
  const Y = new THREE.Vector3();
  const v = new THREE.Vector3();
  const nn = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    // Evenly round it, none much under it
    const y = 1 - ((i + 0.5) / n) * 1.42;
    const a = i * 2.39996 + rnd() * 0.5;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    d.set(Math.cos(a) * r, y, Math.sin(a) * r);
    const lump = Math.max(...bough.map((b) => b.dot(d)));
    const out = 0.52 + 0.24 * THREE.MathUtils.smoothstep(lump, 0.5, 1) + 0.08 * rnd();
    at.copy(d).multiplyScalar(out);
    at.y *= flat;
    // Facing out, more or less, and tipped up; any way round
    nn.copy(d).add(v.set(rnd() - 0.5, rnd() * 0.9, rnd() - 0.5)).normalize();
    X.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).cross(nn).normalize();
    Y.crossVectors(nn, X);
    if (Y.y < 0) {
      Y.negate();
      X.negate();
    }
    const s = big * (0.36 + 0.14 * rnd());
    const k0 = i * 4;
    for (const [u, w] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      v.copy(at).addScaledVector(X, u * s).addScaledVector(Y, w * s);
      pos.push(v.x, v.y, v.z);
      const shade = (0.3 + 0.75 * THREE.MathUtils.smoothstep(v.y / flat, -0.55, 0.85)) * (0.72 + 0.34 * THREE.MathUtils.smoothstep(lump, 0.35, 0.95));
      col.push(shade, shade, shade);
      v.setY(v.y / flat).normalize().addScaledVector(d, 0.5).add(X.clone().multiplyScalar(0)).normalize();
      nor.push(v.x, v.y, v.z);
      uv.push(u * 0.5 + 0.5, w * 0.5 + 0.5);
    }
    idx.push(k0, k0 + 1, k0 + 2, k0, k0 + 2, k0 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

/** A tuft: three cards through each other, stood on the ground. */
function tuftGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.PlaneGeometry(1, 1);
    g.translate(0, 0.5, 0);
    g.rotateX(0.14);
    g.rotateY((i / 3) * Math.PI + 0.3);
    const n = g.attributes.normal as THREE.BufferAttribute;
    for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    const y = g.attributes.position as THREE.BufferAttribute;
    const col = new Float32Array(n.count * 3);
    for (let k = 0; k < n.count; k++) col.fill(0.5 + 0.5 * y.getY(k), k * 3, k * 3 + 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

/**
 * Trees stood round an island's shore, for when it's come down on from the
 * air: along the edge of the forest and back into it a way, where its own
 * colours can't give it a height. In the island's frame.
 */
export function shoreTrees(s: { x: number; z: number; r: number }, height: Height, time: { value: number }): THREE.Group {
  seed = 517;
  const group = new THREE.Group();
  const N = 3600;
  const crown = new THREE.InstancedMesh(crownGeometry(15, 0.82, 1.32), leafMaterial(spray(300, 34, 62, 0.2), time, 0.05), N);
  const mid = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.52, 0), new THREE.MeshStandardMaterial({ color: 0x2c4a1c, roughness: 1 }), N);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const P = new THREE.Vector3();
  const S = new THREE.Vector3();
  const c = new THREE.Color();
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) {
    const a = ((i + rnd()) / N) * TAU;
    let r = s.r * 1.45;
    while (r > s.r * 0.3 && height(s.x + Math.cos(a) * r, s.z + Math.sin(a) * r) < 4.1) r -= 4;
    r -= 2 + Math.pow(rnd(), 1.5) * 130;
    const x = s.x + Math.cos(a) * r;
    const z = s.z + Math.sin(a) * r;
    const R = 3.4 + 3.2 * rnd();
    q.setFromAxisAngle(up, rnd() * TAU);
    m.compose(P.set(x, height(x, z) + R * (0.4 + 0.75 * rnd()), z), q, S.set(R * 1.1, R, R * 1.1));
    crown.setMatrixAt(i, m);
    mid.setMatrixAt(i, m);
    crown.setColorAt(i, c.setRGB(0.55 + 0.5 * rnd() * rnd(), 0.7 + 0.35 * rnd(), 0.5 + 0.3 * rnd()).multiplyScalar(4.6));
  }
  group.add(mid, crown);
  return group;
}

/** The hill behind the beach, and down to the sand. `time` drives the breeze. */
export function jungle(hillY: Height, sandY: Height, time: { value: number }): THREE.Group {
  seed = 91;
  const group = new THREE.Group();
  group.name = 'jungle';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  const P = new THREE.Vector3();
  const S = new THREE.Vector3();

  const leaves = leafMaterial(spray(300, 34, 62, 0.2), time, 0.05);
  const broad = leafMaterial(spray(74, 90, 170, 0.17), time, 0.03);
  const grass = leafMaterial(grassTexture(), time, 0.02, 256);
  const dark = new THREE.MeshStandardMaterial({ color: 0x0d1808, roughness: 1 });
  const bark = new THREE.MeshStandardMaterial({ color: 0x6a5a48, roughness: 0.95 });

  // ---- the forest: a loose grid of them, jogged about, so there's one over every bit of the hill
  interface Tree { x: number; y: number; z: number; r: number; h: number; tall: boolean }
  const near: Tree[] = [];
  const far: Tree[] = [];
  const STEP = 5.4;
  for (let z = -45; z > -262; z -= STEP) {
    for (let x = -330; x < 330; x += STEP) {
      const px = x + (rnd() - 0.5) * STEP * 1.1;
      const pz = z + (rnd() - 0.5) * STEP * 1.1;
      // (nothing past the skyline but what stands on it)
      if (pz < -170 && rnd() < 0.45) continue;
      const tall = rnd() < 0.09;
      const patch = 0.5 + 0.5 * fbm(px / 38, pz / 38, 2);
      const r = (3.3 + 2.1 * rnd()) * (0.82 + 0.4 * patch) * (tall ? 1.18 : 1) * (pz > -52 ? 0.75 : 1);
      // (lowest along the front of it, where there's light all the way down)
      const h = (3.2 + 3.4 * patch + 2 * rnd()) * (tall ? 1.6 : 1) * (0.22 + 0.78 * THREE.MathUtils.smoothstep(-pz, 48, 84));
      const t: Tree = { x: px, y: hillY(px, pz), z: pz, r, h, tall };
      (Math.abs(px) < 150 && pz > -125 ? near : far).push(t);
    }
  }
  for (const [set, kinds, n] of [[near, 3, 30], [far, 2, 15]] as const) {
    for (let k = 0; k < kinds; k++) {
      const mine = set.filter((_, i) => i % kinds === k);
      const crown = new THREE.InstancedMesh(crownGeometry(n, 0.78, n > 20 ? 1 : 1.32), leaves, mine.length);
      const mid = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.52, 0), dark, mine.length);
      mine.forEach((t, i) => {
        q.setFromAxisAngle(up, rnd() * TAU);
        m.compose(P.set(t.x, t.y + t.h + t.r * 0.35, t.z), q, S.set(t.r * (0.95 + 0.2 * rnd()), t.r * (0.85 + 0.3 * rnd()), t.r));
        crown.setMatrixAt(i, m);
        mid.setMatrixAt(i, m);
        // Greens: most of them deep, some yellower, one in a while gone reddish with new leaf
        const w = rnd();
        if (w < 0.025) c.setRGB(1.35, 0.72, 0.5);
        else c.setRGB(0.52 + 0.5 * rnd() * rnd() + (w > 0.82 ? 0.28 : 0), 0.66 + 0.34 * rnd() + (w > 0.82 ? 0.12 : 0), 0.5 + 0.3 * rnd());
        crown.setColorAt(i, c.multiplyScalar(t.tall ? 2.3 : 2.0));
      });
      group.add(mid, crown);
    }
  }
  // Trunks: only where they'd be seen, along the front and on the tall ones
  {
    const mine = near.filter((t) => t.tall || (t.z < -56 && t.z > -80));
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.13, 0.24, 1, 7), bark, mine.length);
    mine.forEach((t, i) => {
      q.setFromAxisAngle(P.set(rnd() - 0.5, 0, rnd() - 0.5).normalize(), 0.08 * rnd());
      m.compose(P.set(t.x, t.y + t.h * 0.5, t.z), q, S.set(1, t.h + 1.5, 1));
      trunk.setMatrixAt(i, m);
    });
    group.add(trunk);
  }

  // ---- along the foot of it: big leaves, heaped, down to nothing at the sand
  {
    const N = 900;
    const bush = new THREE.InstancedMesh(crownGeometry(15, 0.8, 1.35), broad, N);
    const mid = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.48, 0), dark, N);
    for (let i = 0; i < N; i++) {
      const x = -235 + rnd() * 470;
      const back = Math.pow(rnd(), 0.7);
      const z = -35.5 - 2.5 * fbm(x / 14, 3, 2) - back * 19;
      const s = (0.7 + 1.5 * rnd()) * (0.5 + 1.15 * back);
      q.setFromAxisAngle(up, rnd() * TAU);
      m.compose(P.set(x, (z > -46 ? sandY(x, z) : hillY(x, z)) + s * 0.32, z), q, S.set(s * 1.25, s, s * 1.2));
      bush.setMatrixAt(i, m);
      mid.setMatrixAt(i, m);
      bush.setColorAt(i, c.setRGB(0.6 + 0.4 * rnd(), 0.75 + 0.35 * rnd(), 0.5 + 0.3 * rnd()).multiplyScalar(2.1));
    }
    group.add(mid, bush);
  }

  // ---- and grass, thinning out down the sand
  {
    const N = 1500;
    const tuft = new THREE.InstancedMesh(tuftGeometry(), grass, N);
    for (let i = 0; i < N; i++) {
      const x = -215 + rnd() * 430;
      const down = Math.pow(rnd(), 1.9);
      const z = -38.5 + down * 14 + 3 * fbm(x / 11, 9, 2);
      const s = (0.5 + 0.65 * rnd()) * (1 - 0.45 * down);
      q.setFromAxisAngle(up, rnd() * TAU);
      m.compose(P.set(x, sandY(x, z) - 0.03, z), q, S.set(s * 1.2, s, s * 1.2));
      tuft.setMatrixAt(i, m);
      tuft.setColorAt(i, c.setRGB(0.8 + 0.35 * rnd(), 0.85 + 0.25 * rnd(), 0.7 + 0.3 * rnd()));
    }
    group.add(tuft);
  }
  return group;
}
