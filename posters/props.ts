import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { withAK } from '../src/entities/AkModel';

/** Things the posters need that the game either hasn't got or only ever shows from a long way off. */
const std = (color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** Ravi's AR: a short carbine. Gun frame as the Uzi's: muzzle −Z, up +Y, the pistol grip at the origin's foot. */
export function carbine(): THREE.Group {
  const g = new THREE.Group();
  const alu = std(0x4a4e55, 0.42, 0.45), poly = std(0x2e3135, 0.62, 0.1), steel = std(0x3a3d42, 0.35, 0.6), lit = std(0x9aa0a8, 0.3, 0.7), lens = std(0x7a1e14, 0.08, 0.6);
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    g.add(o);
    return o;
  };
  const box = (w: number, h: number, l: number, r = 0.004): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, l, 3, Math.min(r, w / 2.1, h / 2.1, l / 2.1));
  const tube = (r: number, l: number, r2 = r, seg = 28): THREE.BufferGeometry => new THREE.CylinderGeometry(r, r2, l, seg).rotateX(-Math.PI / 2);
  // Receivers, their pins, the port and its cover, the forward assist
  put(box(0.036, 0.05, 0.2, 0.006), alu, 0, 0.0, -0.05);
  put(box(0.034, 0.046, 0.215, 0.01), alu, 0, 0.042, -0.055);
  put(box(0.003, 0.02, 0.07), steel, 0.0175, 0.042, -0.055);
  put(box(0.004, 0.012, 0.066), alu, 0.0185, 0.024, -0.055);
  put(tube(0.008, 0.02), steel, 0.02, 0.034, 0.016, 0, -0.4, 0);
  for (const [y, z] of [[0.012, 0.03], [0.012, -0.13], [-0.012, 0.0], [-0.012, -0.028]]) put(new THREE.CylinderGeometry(0.004, 0.004, 0.0385, 14).rotateZ(Math.PI / 2), lit, 0, y, z);
  put(new THREE.CylinderGeometry(0.0055, 0.0055, 0.042, 14).rotateZ(Math.PI / 2), steel, 0, 0.004, 0.018);
  put(box(0.044, 0.008, 0.02), steel, 0, 0.06, 0.056);
  // Magazine well, magazine: thirty rounds, curving forward
  put(box(0.036, 0.055, 0.075, 0.006), alu, 0, -0.022, -0.115);
  let y = -0.05, z = -0.112, a = 0;
  for (let i = 0; i < 7; i++) {
    put(box(0.024, 0.028, 0.06, 0.004), i === 6 ? poly : steel, 0, y - 0.011, z, a);
    if (i < 6) for (const s of [-1, 1]) put(box(0.002, 0.024, 0.006), poly, s * 0.0125, y - 0.011, z + 0.008, a);
    a += 0.055;
    y -= 0.0225 * Math.cos(a);
    z -= 0.0225 * Math.sin(a);
  }
  // Grip, trigger, guard
  put(box(0.03, 0.1, 0.044, 0.012), poly, 0, -0.072, 0.024, -0.34);
  for (let i = 0; i < 6; i++) put(box(0.0315, 0.003, 0.036), steel, 0, -0.045 - i * 0.011, 0.014 + i * 0.004, -0.34);
  put(box(0.007, 0.03, 0.006), lit, 0, -0.036, -0.03, 0.25);
  put(box(0.01, 0.004, 0.062), alu, 0, -0.056, -0.043);
  put(box(0.01, 0.034, 0.004), alu, 0, -0.04, -0.075);
  // Handguard: eight-sided, slotted, railed top and bottom
  put(new THREE.CylinderGeometry(0.0255, 0.0255, 0.25, 8).rotateY(Math.PI / 8).rotateX(-Math.PI / 2), alu, 0, 0.042, -0.29);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
    put(box(0.003, 0.009, 0.026, 0.0015), std(0x0a0b0d, 0.9), s * 0.0232, 0.042, -0.19 - i * 0.038);
    put(box(0.003, 0.007, 0.026, 0.0015), std(0x0a0b0d, 0.9), s * 0.0166, 0.0255, -0.19 - i * 0.038, 0, 0, s * 0.78);
  }
  put(box(0.016, 0.006, 0.44, 0.001), alu, 0, 0.0665, -0.195);
  for (let i = 0; i < 40; i++) put(box(0.02, 0.0045, 0.0056, 0.001), alu, 0, 0.0705, 0.018 - i * 0.0108);
  for (let i = 0; i < 16; i++) put(box(0.018, 0.004, 0.0056, 0.001), alu, 0, 0.0155, -0.2 - i * 0.0108);
  // A stub grip under it, a light on the side
  put(box(0.024, 0.062, 0.026, 0.01), poly, 0, -0.016, -0.3, 0.12);
  put(tube(0.0105, 0.07), poly, -0.036, 0.046, -0.355);
  put(tube(0.0135, 0.022), steel, -0.036, 0.046, -0.4);
  // Barrel, gas block, brake
  put(tube(0.0085, 0.2), steel, 0, 0.042, -0.48);
  put(box(0.02, 0.03, 0.022), steel, 0, 0.046, -0.432);
  put(tube(0.0125, 0.052, 0.0115), steel, 0, 0.042, -0.6);
  for (let i = 0; i < 3; i++) for (const s of [-1, 1]) put(box(0.004, 0.007, 0.008, 0.001), std(0x050506, 1), s * 0.0115, 0.044, -0.588 - i * 0.012);
  // Sights: a tube dot on its mount, a folded front blade
  put(box(0.022, 0.02, 0.036), steel, 0, 0.083, -0.075);
  put(tube(0.0185, 0.068), alu, 0, 0.106, -0.075);
  put(tube(0.0205, 0.012), steel, 0, 0.106, -0.106);
  put(tube(0.0205, 0.012), steel, 0, 0.106, -0.044);
  put(tube(0.0165, 0.004), lens, 0, 0.106, -0.112);
  put(new THREE.CylinderGeometry(0.0085, 0.0085, 0.016, 18).rotateZ(Math.PI / 2), steel, 0.023, 0.108, -0.075);
  put(box(0.012, 0.024, 0.006), steel, 0, 0.084, -0.395);
  // Buffer tube and a stock run nearly all the way in
  put(tube(0.0145, 0.16), alu, 0, 0.034, 0.12);
  const s = new THREE.Shape();
  ([[0.085, 0.052], [0.205, 0.056], [0.212, -0.062], [0.192, -0.066], [0.15, -0.012], [0.09, 0.006]] as const).forEach(([u, v], i) => (i ? s.lineTo(u, v) : s.moveTo(u, v)));
  const st = new THREE.ExtrudeGeometry(s, { depth: 0.026, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.004, bevelSegments: 3 });
  st.translate(0, 0, -0.013).rotateY(-Math.PI / 2);
  put(st, poly, 0, 0, 0);
  put(box(0.036, 0.122, 0.012, 0.005), std(0x18191b, 0.9), 0, -0.004, 0.214);
  return g;
}
export const MUZZLE = new THREE.Vector3(0, 0.042, -0.63);

/** The agents' AK, all of it, in the same frame. */
export function rifle(): THREE.Group {
  const g = new THREE.Group();
  withAK((m) => {
    // (a plain one: none of Ravi's bandages or his charm)
    m.traverse((o) => {
      if (/^(Wrap|Charm|Chain\d|ChainL)/.test(o.name)) o.visible = false;
    });
    m.rotation.y = Math.PI / 2;
    m.scale.setScalar(0.95);
    // (its grip brought to the origin's foot)
    m.position.set(0, 0.02, -0.055);
    g.add(m);
  });
  return g;
}
export const AK_MUZZLE = new THREE.Vector3(0, 0.041, -0.606);

/** A cigar, lit: its cut end at the origin, running down +Z. */
export function cigar(): THREE.Group {
  const g = new THREE.Group();
  const tube = (r: number, r2: number, l: number, at: number, m: THREE.Material): void => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(r2, r, l, 36, 6).rotateX(Math.PI / 2), m);
    o.position.z = at + l / 2;
    g.add(o);
  };
  tube(0.0068, 0.0084, 0.03, -0.012, std(0x5a2f16, 0.7));
  tube(0.0086, 0.0088, 0.011, 0.018, std(0xc8921e, 0.25, 0.6));
  tube(0.0089, 0.0089, 0.003, 0.022, std(0x8c1010, 0.4));
  tube(0.0084, 0.0088, 0.06, 0.029, std(0x643618, 0.72));
  const hot = new THREE.MeshStandardMaterial({ color: 0x40100a, emissive: 0xff5a10, emissiveIntensity: 1.0 });
  tube(0.009, 0.0088, 0.007, 0.088, hot);
  tube(0.0084, 0.007, 0.005, 0.095, new THREE.MeshStandardMaterial({ color: 0x8a8580, roughness: 0.95, emissive: 0xff4a08, emissiveIntensity: 0.25 }));
  return g;
}
export const CIGAR_TIP = 0.1;

/** A skin over ribs: each [z, middle's height, half width, half height, squareness]. u runs round from his right over the top, v along. */
function loft(ribs: [number, number, number, number, number][], round = 72, per = 10): THREE.BufferGeometry {
  const P: number[] = [], U: number[] = [], I: number[] = [];
  const cr = (a: number, b: number, c: number, d: number, t: number): number => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  const rows: number[][] = [];
  for (let i = 0; i < ribs.length - 1; i++) for (let k = 0; k < per + (i === ribs.length - 2 ? 1 : 0); k++) {
    const t = k / per;
    rows.push([0, 1, 2, 3, 4].map((c) => cr(ribs[Math.max(0, i - 1)][c], ribs[i][c], ribs[i + 1][c], ribs[Math.min(ribs.length - 1, i + 2)][c], t)));
  }
  const z0 = rows[0][0], z1 = rows[rows.length - 1][0];
  for (const [z, cy, w, h, e] of rows) for (let j = 0; j <= round; j++) {
    const a = (j / round) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    P.push(Math.sign(c) * Math.pow(Math.abs(c), 2 / e) * Math.max(0.001, w), cy + Math.sign(s) * Math.pow(Math.abs(s), 2 / e) * Math.max(0.001, h), z);
    U.push(j / round, (z - z0) / (z1 - z0));
  }
  const n = round + 1;
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < round; j++) {
    const q = i * n + j;
    I.push(q, q + 1, q + n, q + 1, q + n + 1, q + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
}

/**
 * The boss's helicopter as you'd see it close to: one skin nose to tail with
 * its glass, doors and stripe on it, turbine housing, fin, bowed skids, and
 * rotors going round too fast to count. Nose −Z, right +X, as the game's.
 */
export function chopper(body = '#1b2126', stripe = '#f0a02a'): THREE.Group {
  const g = new THREE.Group();
  const Z0 = -2.8, Z1 = 6.95;
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 4096;
  const q = c.getContext('2d')!;
  q.fillStyle = body;
  q.fillRect(0, 0, 2048, 4096);
  // (a in degrees from his right side up over the top, z in metres; flipped, the canvas runs down)
  const X = (a: number): number => (((a + 360) % 360) / 360) * 2048, Y = (z: number): number => (1 - (z - Z0) / (Z1 - Z0)) * 4096;
  const pane = (pts: [number, number][], fill: string | CanvasGradient, line?: string, w = 10): void => {
    q.beginPath();
    pts.forEach(([a, z], i) => (i ? q.lineTo(X(a), Y(z)) : q.moveTo(X(a), Y(z))));
    q.closePath();
    q.fillStyle = fill;
    q.fill();
    if (line) {
      q.lineJoin = 'round';
      q.strokeStyle = line;
      q.lineWidth = w;
      q.stroke();
    }
  };
  const glass = q.createLinearGradient(0, Y(1), 0, Y(-2.6));
  glass.addColorStop(0, '#2c6a7a');
  glass.addColorStop(0.55, '#123a48');
  glass.addColorStop(1, '#4aa0ae');
  const both = (f: (m: (a: number) => number) => void): void => { f((a) => a); f((a) => 180 - a); };
  both((m) => {
    // stripe low down each side, swept up toward the tail
    pane([[m(-9), -2.2], [m(-14), 1.2], [m(4), 3.2], [m(4), 6.6], [m(16), 6.6], [m(16), 3.0], [m(-6), 1.1], [m(-3), -2.2]], stripe);
    pane([[m(86), -1.45], [m(86), -2.35], [m(60), -2.5], [m(24), -2.45], [m(14), -2.1], [m(20), -1.5]], glass, '#0b0e10', 16);
    pane([[m(12), -1.32], [m(54), -1.32], [m(58), -0.95], [m(54), -0.42], [m(6), -0.42], [m(4), -0.9]], glass, '#0b0e10', 16);
    pane([[m(6), -0.2], [m(52), -0.2], [m(50), 0.82], [m(8), 0.82]], glass, '#0b0e10', 16);
    // doors, handles, panel lines
    q.strokeStyle = 'rgba(0,0,0,0.75)';
    q.lineWidth = 6;
    for (const z of [-1.4, -0.3, 0.95]) { q.beginPath(); q.moveTo(X(m(62)), Y(z)); q.lineTo(X(m(-38)), Y(z)); q.stroke(); }
    q.fillStyle = '#9aa2a8';
    for (const z of [-0.55, 0.65]) q.fillRect(X(m(-6)) - 8, Y(z) - 22, 16, 44);
    // glare
    pane([[m(48), -2.3], [m(40), -2.35], [m(34), -1.7], [m(40), -1.65]], 'rgba(230,250,250,0.35)');
    pane([[m(46), -1.2], [m(38), -1.2], [m(20), -0.55], [m(30), -0.55]], 'rgba(230,250,250,0.28)');
    pane([[m(44), -0.1], [m(38), -0.1], [m(18), 0.7], [m(26), 0.7]], 'rgba(230,250,250,0.22)');
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const skin = new THREE.MeshStandardMaterial({ map: t, roughness: 0.24, metalness: 0.35 });
  const dark = std(0x14181b, 0.5, 0.4), metal = std(0x8a9096, 0.35, 0.7), bodyM = std(new THREE.Color(body).getHex(), 0.28, 0.35);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    g.add(o);
    return o;
  };
  add(loft([[-2.8, 1.22, 0.02, 0.02, 2], [-2.68, 1.24, 0.38, 0.26, 2.1], [-2.3, 1.36, 0.78, 0.56, 2.2], [-1.7, 1.54, 1.03, 0.86, 2.4], [-0.9, 1.68, 1.14, 1.05, 2.6], [0.4, 1.7, 1.16, 1.08, 2.7], [1.3, 1.78, 1.04, 0.96, 2.5], [2.0, 1.94, 0.7, 0.68, 2.3], [2.7, 2.08, 0.4, 0.4, 2.1], [3.6, 2.13, 0.29, 0.3, 2], [6.3, 2.34, 0.16, 0.19, 2], [6.95, 2.4, 0.03, 0.05, 2]]), skin);
  add(loft([[-0.75, 2.66, 0.05, 0.03, 2.2], [-0.45, 2.78, 0.42, 0.22, 2.4], [0.3, 2.86, 0.52, 0.36, 2.6], [1.2, 2.82, 0.48, 0.33, 2.5], [2.0, 2.62, 0.28, 0.22, 2.2], [2.5, 2.45, 0.05, 0.05, 2]]), bodyM);
  for (const s of [-1, 1]) {
    add(new THREE.CylinderGeometry(0.11, 0.13, 0.5, 24).rotateX(Math.PI / 2), metal, s * 0.36, 2.86, 1.75, -0.12, s * 0.22, 0);
    add(new THREE.BoxGeometry(0.02, 0.2, 0.55), dark, s * 0.525, 2.88, 0.35);
    // skids: up at the toes, on bowed struts
    const sk = new THREE.CatmullRomCurve3([[-0.98, 0.4, -2.05], [-0.98, 0.16, -1.8], [-0.98, 0.06, -1.4], [-0.98, 0.05, 0.4], [-0.98, 0.06, 1.75]].map(([x, y2, z2]) => new THREE.Vector3(x * s, y2, z2)));
    add(new THREE.TubeGeometry(sk, 60, 0.05, 14), metal);
    for (const z2 of [-0.95, 0.95]) add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0.45, 0.72], [0.8, 0.5], [0.98, 0.06]].map(([x, y2]) => new THREE.Vector3(x * s, y2, z2))), 24, 0.04, 12), metal);
  }
  // Fin above and below, tailplane with its end plates
  const fin = new THREE.Shape();
  ([[5.9, 2.4], [6.75, 3.75], [7.2, 3.75], [6.95, 2.4], [7.1, 1.65], [6.8, 1.65], [6.2, 2.25]] as const).forEach(([z2, y2], i) => (i ? fin.lineTo(z2, y2) : fin.moveTo(z2, y2)));
  add(new THREE.ExtrudeGeometry(fin, { depth: 0.06, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 }).translate(0, 0, -0.03).rotateY(-Math.PI / 2), bodyM);
  add(new RoundedBoxGeometry(2.1, 0.06, 0.5, 3, 0.03), bodyM, 0, 2.28, 5.2);
  for (const s of [-1, 1]) add(new RoundedBoxGeometry(0.05, 0.62, 0.62, 3, 0.025), std(new THREE.Color(stripe).getHex(), 0.4), s * 1.05, 2.34, 5.25);
  // Mast, hub, and the blades as a camera gets them: four smears in a turning disc
  add(new THREE.CylinderGeometry(0.07, 0.1, 0.62, 20), metal, 0, 3.42, 0.2);
  add(new THREE.CylinderGeometry(0.2, 0.24, 0.14, 24), dark, 0, 3.68, 0.2);
  const spin = (r: number, blades: number, w: number, at: number): THREE.Mesh => {
    const k = document.createElement('canvas');
    k.width = k.height = 2048;
    const d = k.getContext('2d')!;
    d.translate(1024, 1024);
    const N = 1440;
    for (let i = 0; i < N; i++) {
      const ph = ((((i / N) * blades + at) % 1) + 1) % 1; // 0 at a blade's leading edge, trailing after it
      const lead = Math.min(1, (1 - ph) * 22), al = 0.07 + 0.62 * Math.exp(-ph * 20) * Math.min(1, ph * 40) + 0.5 * Math.exp(-(1 - ph) * 40) * lead + 0.16 * Math.exp(-ph * 3.2);
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1.3) / N) * Math.PI * 2;
      const gr = d.createRadialGradient(0, 0, 60, 0, 0, 1010);
      gr.addColorStop(0, `rgba(12,16,18,${Math.min(1, al * 1.3)})`);
      gr.addColorStop(0.8, `rgba(20,26,28,${al * 0.8})`);
      gr.addColorStop(0.955, `rgba(24,30,32,${al * 0.7})`);
      gr.addColorStop(0.965, `rgba(255,214,130,${al * 0.45})`);
      gr.addColorStop(1, 'rgba(255,214,130,0)');
      d.fillStyle = gr;
      d.beginPath();
      d.moveTo(0, 0);
      d.arc(0, 0, 1010, a0, a1);
      d.fill();
    }
    void w;
    const tx = new THREE.CanvasTexture(k);
    tx.colorSpace = THREE.SRGBColorSpace;
    tx.anisotropy = 8;
    return new THREE.Mesh(new THREE.CircleGeometry(r, 96), new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  };
  const top = spin(5.6, 4, 0.3, 0.32);
  top.rotation.x = -Math.PI / 2;
  top.position.set(0, 3.74, 0.2);
  g.add(top);
  const tr = spin(0.85, 2, 0.14, 0.2);
  tr.rotation.y = Math.PI / 2;
  tr.position.set(-0.16, 3.3, 6.85);
  g.add(tr);
  return g;
}
