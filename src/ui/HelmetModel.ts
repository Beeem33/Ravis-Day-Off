import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/**
 * The inside of the space-suit helmet, as he sees it round the edge of his
 * eye: modelled and lit for real, drawn once per window size and handed back
 * as a picture with a hole in it where the glass is.
 *
 * From the glass out: the visor's rubber seal, the bright metal ring it
 * shuts against with its screws, a dark channel, the moulded shell, and the
 * quilted lining coming back past his face. Fixed to it: a lamp in each top
 * corner, the defogger's vents along the bottom, and the comms mic on its
 * boom. Everything's set out along the visor's outline on the screen, at its
 * true distance from his eye, so it fits any shape of window and still has
 * the depth of something wrapped round his head.
 */

const FOV = 74;
const T = Math.tan(((FOV / 2) * Math.PI) / 180);

export interface OutlinePoint {
  /** On the screen, in half-heights from the middle, y up. */
  x: number;
  y: number;
  /** Straight out from the opening. */
  nx: number;
  ny: number;
  /** How far round it is, in half-heights. */
  s: number;
}

/** The visor's opening: a wide round bubble, drawn in a little toward the chin, the chin piece up into the bottom. */
export function visorOutline(aspect: number, n = 720): OutlinePoint[] {
  const raw: [number, number][] = [];
  const M = 4000;
  const p = 2 / 2.75;
  for (let i = 0; i < M; i++) {
    const a = (i / M) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let x = 0.95 * Math.sign(c) * Math.abs(c) ** p;
    let y = 0.94 * Math.sign(s) * Math.abs(s) ** p;
    const low = Math.max(0, -y);
    x *= 1 - 0.06 * low * low;
    if (y < 0) y += 0.085 * Math.exp(-((x / 0.24) ** 2)) * low * low;
    raw.push([x * aspect, y]);
  }
  let total = 0;
  const at = [0];
  for (let i = 0; i < M; i++) {
    const q = raw[(i + 1) % M];
    total += Math.hypot(q[0] - raw[i][0], q[1] - raw[i][1]);
    at.push(total);
  }
  const pts: OutlinePoint[] = [];
  let k = 0;
  for (let i = 0; i < n; i++) {
    const s = (i / n) * total;
    while (at[k + 1] < s) k++;
    const u = (s - at[k]) / Math.max(1e-9, at[k + 1] - at[k]);
    const q = raw[(k + 1) % M];
    pts.push({ x: raw[k][0] + (q[0] - raw[k][0]) * u, y: raw[k][1] + (q[1] - raw[k][1]) * u, nx: 0, ny: 0, s });
  }
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 3) % n];
    const b = pts[(i + 3) % n];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    pts[i].nx = (b.y - a.y) / l;
    pts[i].ny = -(b.x - a.x) / l;
  }
  return pts;
}

/** A point `o` half-heights out from the opening at `p`, `d` metres in front of his eye. */
const place = (p: OutlinePoint, o: number, d: number, v = new THREE.Vector3()): THREE.Vector3 => v.set((p.x + p.nx * o) * T * d, (p.y + p.ny * o) * T * d, -d);

/** A strip all the way round, through `[out, depth]` points; `puff` lifts it toward him. */
function band(line: OutlinePoint[], profile: [number, number][], puff?: (s: number, v: number) => number): THREE.BufferGeometry {
  const n = line.length;
  const m = profile.length;
  const pos = new Float32Array((n + 1) * m * 3);
  const uv = new Float32Array((n + 1) * m * 2);
  const idx: number[] = [];
  const v = new THREE.Vector3();
  const total = line[n - 1].s * (n / (n - 1));
  for (let i = 0; i <= n; i++) {
    const p = line[i % n];
    const s = i === n ? total : p.s;
    for (let j = 0; j < m; j++) {
      const [o, d] = profile[j];
      place(p, o, d - (puff ? puff(s / total, o) : 0), v);
      const k = i * m + j;
      pos.set([v.x, v.y, v.z], k * 3);
      uv.set([s, o], k * 2);
      if (i < n && j < m - 1) idx.push(k, k + 1, k + m, k + 1, k + m + 1, k + m);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // The seam where it meets itself
  const nr = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let j = 0; j < m; j++) {
    v.set(nr.getX(j) + nr.getX(n * m + j), nr.getY(j) + nr.getY(n * m + j), nr.getZ(j) + nr.getZ(n * m + j)).normalize();
    nr.setXYZ(j, v.x, v.y, v.z);
    nr.setXYZ(n * m + j, v.x, v.y, v.z);
  }
  return g;
}

/** A profile through a few points, rounded between them. */
function curve(pts: [number, number][], n: number): [number, number][] {
  const c = new THREE.CatmullRomCurve3(pts.map(([a, b]) => new THREE.Vector3(a, b, 0)), false, 'centripetal');
  return c.getPoints(n).map((p) => [p.x, p.y]);
}

function texture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Woven cloth: over, under, a thread at a time. */
const weave = (): THREE.CanvasTexture =>
  texture(128, (g, S) => {
    g.fillStyle = '#404040';
    g.fillRect(0, 0, S, S);
    const c = S / 16;
    for (let i = 0; i < 16; i++)
      for (let j = 0; j < 16; j++) {
        const over = (i + j) % 2 === 0;
        const l = 120 + Math.random() * 60 + (over ? 50 : 0);
        const gr = over ? g.createLinearGradient(i * c, 0, (i + 1) * c, 0) : g.createLinearGradient(0, j * c, 0, (j + 1) * c);
        gr.addColorStop(0, '#303030');
        gr.addColorStop(0.5, `rgb(${l},${l},${l})`);
        gr.addColorStop(1, '#303030');
        g.fillStyle = gr;
        g.fillRect(i * c, j * c, c, c);
      }
  });

/** Fine grain: moulded plastic, or (stretched) brushed metal. */
const grain = (lo: number, hi: number, streak = 1): THREE.CanvasTexture =>
  texture(256, (g, S) => {
    g.fillStyle = `rgb(${(lo + hi) >> 1},${(lo + hi) >> 1},${(lo + hi) >> 1})`;
    g.fillRect(0, 0, S, S);
    for (let k = 0; k < 9000; k++) {
      const v = lo + Math.random() * (hi - lo);
      g.fillStyle = `rgba(${v},${v},${v},0.5)`;
      g.fillRect(Math.random() * S - streak / 2, Math.random() * S, streak, 1 + Math.random());
    }
  });

/** What the metal has to shine with: the bright outside ahead, the dark of the helmet behind. */
function surroundings(r: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x07080a);
  const panel = (x: number, y: number, z: number, w: number, h: number, c: number, k: number): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  panel(0, 2.2, -6, 11, 3.4, 0xb9cbe6, 3.2);
  panel(0, -2.4, -6, 11, 3, 0x6d7a72, 0.8);
  panel(-5, 1, 1.5, 1.2, 3, 0xffdfb4, 0.7);
  panel(5, 1, 1.5, 1.2, 3, 0xbfe0ff, 0.5);
  panel(0, 5, 1, 4, 1, 0xd6e2f2, 1.2);
  const p = new THREE.PMREMGenerator(r);
  const t = p.fromScene(s, 0.03).texture;
  p.dispose();
  return t;
}

function build(aspect: number): { scene: THREE.Scene; line: OutlinePoint[] } {
  const scene = new THREE.Scene();
  const line = visorOutline(aspect);
  const n = line.length;
  const total = line[n - 1].s * (n / (n - 1));
  const add = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    scene.add(o);
    return o;
  };
  const cloth = weave();
  cloth.repeat.set(26, 26);
  const fine = grain(90, 170);
  fine.repeat.set(5, 5);
  const brushed = grain(70, 200, 34);
  brushed.repeat.set(3, 14);
  const std = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, ...o });

  const rubber = std({ color: 0x0b0c0d, roughness: 0.62, bumpMap: fine, bumpScale: 0.25 });
  const metal = std({ color: 0x9aa0a8, metalness: 1, roughness: 0.36, roughnessMap: brushed, bumpMap: brushed, bumpScale: 0.12 });
  const dark = std({ color: 0x050506, roughness: 0.9 });
  const shell = std({ color: 0x34383d, roughness: 0.52, bumpMap: fine, bumpScale: 0.5 });
  const lining = std({ color: 0x6b6f76, roughness: 0.96, bumpMap: cloth, bumpScale: 1.4 });
  const piping = std({ color: 0x17181b, roughness: 0.85, bumpMap: cloth, bumpScale: 0.8 });
  const steel = std({ color: 0xb9bdc3, metalness: 0.55, roughness: 0.42 });

  // ---- the seal: two soft lips against the glass
  add(band(line, curve([[-0.02, 0.205], [-0.022, 0.196], [-0.012, 0.19], [-0.006, 0.194], [-0.002, 0.189], [0.008, 0.186], [0.012, 0.194]], 26)), rubber);
  // ---- the ring: a bevel, its flat, a step
  add(band(line, [[0.01, 0.192], [0.0135, 0.1835]]), metal);
  add(band(line, curve([[0.0135, 0.1835], [0.02, 0.1795], [0.028, 0.178], [0.048, 0.1765]], 10)), metal);
  add(band(line, [[0.048, 0.1765], [0.052, 0.18], [0.054, 0.186]]), metal);
  // ---- the channel it shuts into, and the shell
  add(band(line, [[0.05, 0.188], [0.066, 0.188]]), dark);
  add(band(line, curve([[0.064, 0.187], [0.066, 0.172], [0.074, 0.166], [0.1, 0.161], [0.128, 0.156], [0.136, 0.162]], 24)), shell);
  // ---- the lining: a piped edge, then quilted, swelling back past his face
  add(band(line, curve([[0.126, 0.162], [0.128, 0.15], [0.14, 0.145], [0.152, 0.15], [0.154, 0.16]], 16)), piping);
  const cells = Math.round(total / 0.3);
  const quilt = (s: number, o: number): number => {
    // Diamonds, a stitched valley between each
    const u = s * cells;
    const v = (o - 0.15) / 0.3;
    const a = Math.abs(Math.sin(Math.PI * (u + v)));
    const b = Math.abs(Math.sin(Math.PI * (u - v)));
    const p = Math.min(1, Math.min(a, b) * 1.9);
    return 0.0085 * Math.sqrt(1 - (1 - p) * (1 - p)) * Math.min(1, (o - 0.146) / 0.05);
  };
  const fineLine = visorOutline(aspect, 1800);
  add(band(fineLine, curve([[0.146, 0.158], [0.17, 0.144], [0.24, 0.13], [0.36, 0.117], [0.55, 0.105], [0.85, 0.092], [1.3, 0.08]], 130), quilt), lining);

  // ---- what's fixed to it
  const frame = (at: number, o: number, d: number, obj: THREE.Object3D, tilt = 0.35): void => {
    const p = line[((Math.round(at * n) % n) + n) % n];
    place(p, o, d, obj.position);
    // Facing back along the ring's own tilt, "up" pointing out from the glass
    const outward = new THREE.Vector3(p.nx, p.ny, 0);
    const toward = new THREE.Vector3(-p.nx * tilt, -p.ny * tilt, 1).normalize();
    const x = new THREE.Vector3().crossVectors(outward, toward).normalize();
    obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(toward, x), toward));
    scene.add(obj);
  };
  const share = (o: THREE.Object3D): THREE.Object3D => {
    o.traverse((m) => (m.castShadow = m.receiveShadow = true));
    return o;
  };
  // Screws round the ring, each in its own sunk seat, turned its own way
  const screws = Math.round(total / 0.42);
  for (let k = 0; k < screws; k++) {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.CircleGeometry(0.0021, 20), dark);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0019, 0.0009, 20), steel);
    head.rotation.x = Math.PI / 2;
    head.position.z = 0.0004;
    const hex = new THREE.Mesh(new THREE.CircleGeometry(0.0009, 6), dark);
    hex.position.z = 0.0009;
    hex.rotation.z = (k * 1.7) % 6;
    g.add(seat, head, hex);
    frame((k + 0.5) / screws, 0.034, 0.1762, share(g), 0.12);
  }
  // The nearest place on the outline to a direction
  const near = (x: number, y: number): number => {
    let best = 0;
    let bd = Infinity;
    line.forEach((p, i) => {
      const d = Math.hypot(p.x - x * aspect, p.y - y);
      if (d < bd) [bd, best] = [d, i / n];
    });
    return best;
  };
  // A lamp in each top corner: a hooded housing, a warm strip under a lens
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.034, 0.0125, 0.012, 4, 0.0035), shell);
    const bezel = new THREE.Mesh(new RoundedBoxGeometry(0.028, 0.0062, 0.0125, 3, 0.0022), dark);
    bezel.position.set(0, -0.0015, 0.0006);
    const lens = new THREE.Mesh(new RoundedBoxGeometry(0.0255, 0.0038, 0.0125, 3, 0.0016), new THREE.MeshStandardMaterial({ color: 0x1a1712, emissive: 0xffd9a0, emissiveIntensity: 2.4, roughness: 0.3 }));
    lens.position.set(0, -0.0015, 0.0011);
    g.add(body, bezel, lens);
    frame(near(s * 0.9, 0.93), 0.115, 0.15, share(g));
    const l = new THREE.PointLight(0xffd2a0, 0.012, 0.4, 2);
    const p = line[Math.round(near(s * 0.9, 0.93) * n) % n];
    place(p, 0.04, 0.128, l.position);
    scene.add(l);
  }
  // The defogger: a row of slots either side of the chin
  for (const s of [-1, 1])
    for (let k = 0; k < 7; k++) {
      const slot = new THREE.Mesh(new RoundedBoxGeometry(0.0042, 0.0016, 0.004, 2, 0.0007), dark);
      frame(near(s * (0.33 + k * 0.034), -0.93), 0.1, 0.1592, slot);
    }
  // The mic: a boom from the shell low on his left, the foam in front of his mouth
  {
    const V = (x: number, y: number, d: number): THREE.Vector3 => new THREE.Vector3(x * T * d * aspect, y * T * d, -d);
    const path = new THREE.CatmullRomCurve3([V(-0.56, -1.02, 0.158), V(-0.5, -0.93, 0.14), V(-0.38, -0.885, 0.128), V(-0.25, -0.875, 0.122)]);
    add(new THREE.TubeGeometry(path, 40, 0.0013, 10), std({ color: 0x0c0d0e, roughness: 0.42, metalness: 0.3 }));
    const end = path.getPoint(1);
    const dir = path.getTangent(1);
    const cuff = add(new THREE.CylinderGeometry(0.0021, 0.0021, 0.005, 16), steel);
    cuff.position.copy(end).addScaledVector(dir, -0.002);
    cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    const foam = new THREE.SphereGeometry(0.0056, 64, 48);
    const q = foam.getAttribute('position');
    const v = new THREE.Vector3();
    for (let i = 0; i < q.count; i++) {
      v.fromBufferAttribute(q, i);
      const h = Math.sin(v.x * 5200 + 1) * Math.sin(v.y * 4700 + 2) * Math.sin(v.z * 5600 + 3);
      v.multiplyScalar(1 + h * 0.035);
      v.x *= 1.25;
      q.setXYZ(i, v.x, v.y, v.z);
    }
    foam.computeVertexNormals();
    const ball = add(foam, std({ color: 0x141517, roughness: 1, bumpMap: fine, bumpScale: 2 }));
    ball.position.copy(end).addScaledVector(dir, 0.0048);
    ball.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
  }

  // ---- the light: the day outside coming in through the glass, high and a little to one side; not much from anywhere else
  const sun = new THREE.DirectionalLight(0xdfe9ff, 3.8);
  sun.position.set(-0.22, 0.42, -0.5);
  sun.target.position.set(0, -0.02, -0.12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera;
  c.left = c.bottom = -0.32;
  c.right = c.top = 0.32;
  c.near = 0.05;
  c.far = 1.4;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.002;
  sun.shadow.radius = 5;
  scene.add(sun, sun.target);
  // Off his own face, back onto what's in front of it
  const face = new THREE.PointLight(0xd8d4d6, 0.03, 0.6, 1.6);
  face.position.set(0, -0.03, 0);
  scene.add(face, new THREE.HemisphereLight(0xaebfd6, 0x3a3632, 0.8));
  return { scene, line };
}

/** Drawn already at a size: a level started again doesn't draw it again. */
let kept: { key: string; canvas: HTMLCanvasElement } | null = null;

/** The helmet, `w` × `h` pixels, showing `pad` (a share of the height) more all round than the screen; null if it can't be drawn. */
export function drawHelmet(w: number, h: number, aspect: number, pad: number): HTMLCanvasElement | null {
  const key = [w, h, aspect.toFixed(4), pad.toFixed(4)].join();
  if (kept?.key === key) return kept.canvas;
  let r: THREE.WebGLRenderer | null = null;
  try {
    r = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1);
    r.setSize(w, h, false);
    r.setClearColor(0, 0);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    const { scene } = build(aspect);
    scene.environment = surroundings(r);
    scene.environmentIntensity = 1.1;
    const cam = new THREE.PerspectiveCamera((Math.atan(T * (1 + 2 * pad)) * 360) / Math.PI, w / h, 0.01, 2);
    r.render(scene, cam);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(r.domElement, 0, 0);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mat = m.material as THREE.MeshStandardMaterial;
      mat.bumpMap?.dispose();
      mat.roughnessMap?.dispose();
      mat.dispose();
    });
    scene.environment.dispose();
    kept = { key, canvas: c };
    return c;
  } catch {
    return null;
  } finally {
    r?.dispose();
    r?.forceContextLoss();
  }
}
