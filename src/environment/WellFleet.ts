import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import { box, buildCar, cylX, finish, halfBody, merge, roofTop, seatOf, side, smooth, type Model, type P } from './VehicleProps';

/**
 * WellFleet — what goes round the wall of the Maut ka Kuan, and who's on it:
 *
 *  - the cars: little boxy eighties hatchbacks (eleven feet of tin with
 *    twelve-inch wheels), glass out of the front doors, the paint done by
 *    hand, a number on the roof and the doors, somebody driving and, on some,
 *    somebody else sat out on the window sill with his arms spread;
 *  - the bikes: old two-stroke roadsters — teardrop tank, long flat seat,
 *    round lamp, laced wheels, one long chrome silencer — and their riders,
 *    not all of them holding on.
 *
 * Everybody's posed once from the game's own man and then set: his skinned
 * mesh is frozen into one light vertex-coloured one (see `freeze`), so a rider
 * costs a single draw and nothing a frame.
 *
 * Forward −Z, up +Y, the ground at the origin, as every car in the game.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export interface FleetPiece {
  g: THREE.Group;
  /** Turned about their own X as it rolls (negative is forward). */
  wheels: THREE.Object3D[];
  /** How big a wheel is (m). */
  wheelR: number;
  /** The front wheel and what's above it: turned about Y a touch as it weaves. */
  steer: THREE.Object3D[];
}

/** The materials that want something to reflect (the well hands them its own picture once it's built). */
export interface FleetMats {
  trim: THREE.MeshStandardMaterial;
  chrome: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  people: THREE.MeshStandardMaterial;
  lamps: THREE.MeshBasicMaterial;
  paints: THREE.MeshStandardMaterial[];
}

export function fleetMats(): FleetMats {
  return {
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 }),
    chrome: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.22, metalness: 0.9 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x20302f, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.45, depthWrite: false }),
    people: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    lamps: new THREE.MeshBasicMaterial({ vertexColors: true }),
    paints: []
  };
}

// ------------------------------------------------------------------ people

/** How one of them sits and what his arms are doing (his own frame: facing −Z, metres off where he'd stand). */
export interface Sat {
  shirt: number;
  hair?: string | null;
  sit: number;
  lean: number;
  handL: THREE.Vector3;
  handR: THREE.Vector3;
  curl: number;
  head?: THREE.Euler;
  /** Each thigh out to its side, and each shin back in (rad). */
  astride?: number;
  shins?: number;
  open?: number;
}

/**
 * A man, posed and frozen: every visible piece of him, in one vertex-coloured
 * mesh, its vertices gathered onto a grid of `cell` metres (his fingers and
 * his face are thirty thousand triangles nobody can see at sixty miles an hour).
 */
export function sitter(s: Sat, cell = 0.013): THREE.BufferGeometry {
  const e = new Enemy(V(0, 0, 0), 0, 3, { name: 'RIDER', civilian: true });
  e.restyleCrew({ cap: false, shirt: s.shirt });
  e.setHair(s.hair === undefined ? 'SidePart' : s.hair);
  e.setSitAmount(s.sit);
  const rig = e as unknown as Record<'legL' | 'legR' | 'shinL' | 'shinR', THREE.Group>;
  rig.legL.rotation.z = -(s.astride ?? 0);
  rig.legR.rotation.z = s.astride ?? 0;
  rig.shinL.rotation.z = s.shins ?? 0;
  rig.shinR.rotation.z = -(s.shins ?? 0);
  const stage = new THREE.Group();
  stage.add(e.root);
  e.setMood(s.open ?? 0.1, 1.05, 0.8, 0);
  // (a second and a half of him settling into it)
  for (let i = 0; i < 45; i++) {
    e.pose = { handL: s.handL, handR: s.handR, lean: s.lean, curl: s.curl, head: s.head ?? new THREE.Euler(0, 0, 0) };
    e.update(1 / 30);
  }
  const out = freeze(stage, cell, s.shirt);
  stage.clear();
  return out;
}

/** The rest of the troupe, stood in the middle of the floor: one mesh, their feet at y 0, each at (x, z) and turned to `yaw`. */
export function troupe(at: { x: number; z: number; yaw: number; shirt: number; hair: string | null; act: 'up' | 'wide' | 'fist' | 'arms' }[]): THREE.BufferGeometry {
  return merge(at.map((a) => {
    const g = sitter({
      shirt: a.shirt, hair: a.hair, sit: 0, lean: a.act === 'up' ? 0.12 : 0,
      handL: a.act === 'up' ? V(-0.42, 1.92, -0.12) : a.act === 'wide' ? V(-0.78, 1.36, -0.05) : a.act === 'fist' ? V(-0.24, 0.98, -0.12) : V(0.16, 1.2, -0.3),
      handR: a.act === 'up' ? V(0.42, 1.92, -0.12) : a.act === 'wide' ? V(0.78, 1.36, -0.05) : a.act === 'fist' ? V(0.32, 1.95, -0.16) : V(-0.16, 1.14, -0.32),
      curl: a.act === 'wide' ? 0.1 : 0.8, head: new THREE.Euler(0.3, 0, 0), open: a.act === 'arms' ? 0 : 0.7
    }, 0.02);
    return g.toNonIndexed().rotateY(a.yaw).translate(a.x, 0, a.z);
  }), 'troupe');
}

/** Everything showing under `root`, as it stands, in one mesh: position, normal, colour. */
function freeze(root: THREE.Object3D, cell: number, shirt: number): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const pos: number[] = [];
  const col: number[] = [];
  /** The spatial cell each vertex is in: what its normal is shared over. */
  const at: number[] = [];
  const idx: number[] = [];
  const cells = new Map<string, number>();
  const byKey = new Map<string, number>();
  const p = new THREE.Vector3();
  const c = new THREE.Color();
  const walk = (o: THREE.Object3D): void => {
    const m = o as THREE.SkinnedMesh;
    // (his tie's off, and the shirt's cut away behind it: it goes in as shirt, to fill the gap)
    const tie = m.isMesh && !Array.isArray(m.material) && m.material.name === 'HM_Tie';
    if (!o.visible && !tie) return;
    for (const ch of o.children) walk(ch);
    if (!m.isMesh) return;
    let g = m.geometry;
    if (tie || m.name === 'HitmanBody_2') {
      // (what's under the front of the shirt lies a millimetre behind it: thinned out, they'd come through
      // each other in rags. Back a couple of centimetres, all but the collar and the cuffs)
      const P = g.attributes.position.clone() as THREE.BufferAttribute;
      for (let i = 0; i < P.count; i++) if (Math.abs(P.getX(i)) < 0.2 && P.getZ(i) < 0) P.setZ(i, P.getZ(i) + 0.022 * (1 - THREE.MathUtils.smoothstep(P.getY(i), 1.38, 1.44)));
      const back = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) back.setAttribute(k, a);
      back.setAttribute('position', P);
      back.morphAttributes = g.morphAttributes;
      back.morphTargetsRelative = g.morphTargetsRelative;
      back.setIndex(g.index);
      for (const q of g.groups) back.addGroup(q.start, q.count, q.materialIndex);
      m.geometry = g = back;
    }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    if (mats.every((t) => !t.visible || t.type === 'MeshBasicMaterial')) return;
    const n = g.attributes.position.count;
    const vc = g.attributes.color as THREE.BufferAttribute | undefined;
    const groups = Array.isArray(m.material) && g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : n, materialIndex: 0 }];
    const world = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld);
      world[i * 3] = p.x;
      world[i * 3 + 1] = p.y;
      world[i * 3 + 2] = p.z;
    }
    for (const gr of groups) {
      const mat = mats[gr.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      if (!mat.visible) continue;
      const seen = new Map<number, number>();
      const vert = (i: number): number => {
        const had = seen.get(i);
        if (had !== undefined) return had;
        const x = world[i * 3];
        const y = world[i * 3 + 1];
        const z = world[i * 3 + 2];
        const where = `${Math.round(x / cell)},${Math.round(y / cell)},${Math.round(z / cell)}`;
        const key = `${where}|${mat.uuid}`;
        let v = byKey.get(key);
        if (v === undefined) {
          v = pos.length / 3;
          byKey.set(key, v);
          let k = cells.get(where);
          if (k === undefined) cells.set(where, (k = cells.size));
          at.push(k);
          pos.push(x, y, z);
          if (tie) c.setHex(shirt).multiplyScalar(0.82);
          // (young men, all of them: black hair)
          else if (mat.name === 'HM_Hair' || mat.name === 'HM_Brow') c.setHex(0x17110d);
          else c.copy(mat.color);
          if (vc && mat.vertexColors && mat.name !== 'HM_Hair' && mat.name !== 'HM_Brow') c.multiply(new THREE.Color(vc.getX(i), vc.getY(i), vc.getZ(i)));
          col.push(c.r, c.g, c.b);
        }
        seen.set(i, v);
        return v;
      };
      const end = Math.min(gr.start + gr.count, g.index ? g.index.count : n);
      for (let i = gr.start; i + 2 < end; i += 3) {
        const a = vert(g.index ? g.index.getX(i) : i);
        const b = vert(g.index ? g.index.getX(i + 1) : i + 1);
        const d = vert(g.index ? g.index.getX(i + 2) : i + 2);
        if (at[a] !== at[b] && at[b] !== at[d] && at[a] !== at[d]) idx.push(a, b, d);
      }
    }
  };
  walk(root);
  // Normals shared over a cell, whatever colour each side of it is
  const nx = new Float32Array(cells.size * 3);
  const A = new THREE.Vector3();
  const B = new THREE.Vector3();
  const D = new THREE.Vector3();
  for (let i = 0; i < idx.length; i += 3) {
    A.fromArray(pos, idx[i] * 3);
    B.fromArray(pos, idx[i + 1] * 3).sub(A);
    D.fromArray(pos, idx[i + 2] * 3).sub(A);
    B.cross(D);
    for (let k = 0; k < 3; k++) {
      const q = at[idx[i + k]] * 3;
      nx[q] += B.x;
      nx[q + 1] += B.y;
      nx[q + 2] += B.z;
    }
  }
  const nor = new Float32Array(pos.length);
  for (let i = 0; i < at.length; i++) {
    A.fromArray(nx, at[i] * 3).normalize();
    A.toArray(nor, i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

// ------------------------------------------------------------------ the cars

/** Eleven feet of eighties hatchback: upright, slab-sided, a wheel at each corner. */
const EIGHT: Model = {
  L: 3.5, W: 1.52, H: 1.44, R: 0.27, arch: 0.03, tyreW: 0.155, rimR: 0.16, track: 0.645,
  uF: 1.12, uR: -1.12, clear: 0.17, belt: 0.88, noseY: 0.74, noseLow: 0.23, tailY: 0.9, tailLow: 0.26,
  bumperH: 0.15, cowlU: 0.72, roofFU: 0.14, roofRU: -1.36, roofDrop: 0.03, rearU: -1.6, rearY: 0.9,
  tumble: 0.15, doors: [0.82, -0.2, -0.94], doorFront: 0.82, doorRear: -0.2, bPillar: -0.2,
  dloRear: [-1.16, -1.34], skinRear: -0.72, bumper: 'black', grille: 'slot', blackMirrors: true
};

export interface CarLook {
  color: number;
  /** The stripe along it and the number's ring. */
  second: number;
  num: string;
  /** Painted across the top of the windscreen. */
  name: string;
  /** Sat out of the window, arms out: on its right (up the wall), its left, or nobody. */
  out: ('r' | 'l')[];
  shirt: number;
}

let carGeo: Record<'paint' | 'trim' | 'chrome' | 'glass' | 'lamps' | 'wheel', THREE.BufferGeometry> | null = null;

/** The car's shell, once: its layers, and one wheel (its outside +X). */
function carShell(): NonNullable<typeof carGeo> {
  if (carGeo) return carGeo;
  const m = EIGHT;
  const hw = halfBody(m);
  const parts = buildCar(m, { rig: true, wheels: { fl: 'steel', fr: 'steel', rl: 'steel', rr: 'steel' } });
  const by: Record<string, THREE.BufferGeometry[]> = { paint: [], trim: [], chrome: [], glass: [], lamps: [], wheel: [] };
  const mid = new THREE.Vector3();
  const st = seatOf(m);
  for (const part of parts) {
    if (part.node === 'fl') {
      by.wheel.push(part.g);
      continue;
    }
    if (part.node === 'fr' || part.node === 'rl' || part.node === 'rr') continue;
    if (part.layer === 'glass') {
      // The front doors' glass is out, both sides
      part.g.computeBoundingBox();
      part.g.boundingBox!.getCenter(mid);
      if (Math.abs(mid.x) > 0.4 && mid.z < 0.25) continue;
    }
    if (part.node === 'wheel') {
      part.g.rotateX(-Math.asin(st.wheelFacing.y)).translate(st.wheel.x, st.wheel.y, st.wheel.z);
    }
    const slot = part.layer === 'paint' || part.layer === 'primer' ? 'paint' : part.layer === 'glass' ? 'glass' : part.layer === 'trim' ? 'trim' : 'lamps';
    by[slot].push(part.g);
  }
  // What an old one has on it: chrome hub caps, gutters down the roof's edges, a strip along the doors, a rack of lamps
  by.wheel.push(finish(cylX(0.075, 0.04, 14, m.tyreW / 2 + 0.008, 0, 0, 0.05), 0xb8bcc2));
  for (const s of [-1, 1]) {
    by.trim.push(finish(box(0.012, 0.035, 2.1, s * (hw + 0.008), 0.56, 0.02), 0x17181a));
    by.chrome.push(finish(box(0.014, 0.014, 1.42, s * 0.63, roofTop(m, -0.6) - 0.028, 0.6), 0xc9ced3));
    // Round lamps in the grille's place, in chrome rims: what makes its face
    by.chrome.push(finish(new THREE.TorusGeometry(0.082, 0.013, 8, 22).translate(s * 0.44, 0.61, -(m.L / 2 - 0.045)), 0xd4d8dc));
    by.lamps.push(finish(new THREE.CircleGeometry(0.078, 20).rotateY(Math.PI).translate(s * 0.44, 0.61, -(m.L / 2 - 0.043)), 0xfff2d0));
  }
  // A bar over the front bumper, bent round
  const bar = new THREE.CatmullRomCurve3([V(-0.6, 0.3, -1.66), V(-0.52, 0.46, -1.82), V(0, 0.47, -1.86), V(0.52, 0.46, -1.82), V(0.6, 0.3, -1.66)]);
  by.chrome.push(finish(new THREE.TubeGeometry(bar, 24, 0.022, 8), 0xc9ced3));
  carGeo = {
    paint: merge(by.paint, 'well car paint'),
    trim: merge(by.trim, 'well car trim'),
    chrome: merge(by.chrome, 'well car chrome'),
    glass: merge(by.glass, 'well car glass'),
    lamps: merge(by.lamps, 'well car lamps'),
    wheel: merge(by.wheel, 'well car wheel')
  };
  for (const g of Object.values(carGeo)) g.computeBoundingSphere();
  return carGeo;
}

const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** What's painted on it by hand: the roof's number and stripes, a door's number, the name over the screen. One sheet, 2 × 2. */
function signs(l: CarLook): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const wear = (x: number, y: number, w: number, h: number): void => {
    // (brushed on years ago, and rubbed since)
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(0,0,0,${0.12 + Math.random() * 0.4})`;
      g.fillRect(x + Math.random() * w, y + Math.random() * h, 1 + Math.random() * 7, 1 + Math.random() * 1.6);
    }
    g.globalCompositeOperation = 'source-over';
  };
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // The roof (0..256, 0..256): two stripes and the number in its ring
  g.fillStyle = hex(l.second);
  g.fillRect(28, 0, 26, 256);
  g.fillRect(202, 0, 26, 256);
  for (const [x, y, r] of [[128, 128, 78], [384, 128, 92]]) {
    g.fillStyle = '#f4efe2';
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = 9;
    g.strokeStyle = hex(l.second);
    g.beginPath();
    g.arc(x, y, r - 5, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = '#151515';
    g.font = `bold ${Math.round(r * 1.25)}px Impact, "Arial Black", sans-serif`;
    g.fillText(l.num, x, y + 6);
  }
  wear(0, 0, 512, 256);
  // The name (0..512, 256..320)
  g.fillStyle = hex(l.second);
  g.fillRect(0, 256, 512, 72);
  g.fillStyle = '#fff6df';
  g.font = 'bold 52px Impact, "Nirmala UI", "Arial Black", sans-serif';
  g.fillText(l.name, 256, 294, 480);
  wear(0, 256, 512, 72);
  // Flames along the wing (0..512, 336..512)
  g.fillStyle = hex(l.second);
  g.beginPath();
  g.moveTo(0, 512);
  g.lineTo(0, 400);
  for (let i = 0; i < 5; i++) {
    const x = 40 + i * 92;
    g.quadraticCurveTo(x + 30, 380 + i * 14, x + 92, 356 + i * 26);
    g.quadraticCurveTo(x + 40, 420 + i * 12, x + 60, 452 + i * 8);
  }
  g.lineTo(512, 512);
  g.fill();
  wear(0, 336, 512, 176);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A flat painted patch: corners in order (top left, top right, bottom right, bottom left as read), and its place on the sheet (px of 512). */
function patch(q: THREE.Vector3[], u0: number, v0: number, u1: number, v1: number, across = 1): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= across; i++) {
    const k = i / across;
    const a = q[0].clone().lerp(q[1], k);
    const b = q[3].clone().lerp(q[2], k);
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    const u = (u0 + (u1 - u0) * k) / 512;
    uv.push(u, 1 - v0 / 512, u, 1 - v1 / 512);
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2 + 1, i * 2 - 2, i * 2 + 1, i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function carSigns(l: CarLook): THREE.Mesh {
  const m = EIGHT;
  const hw = halfBody(m) + 0.011;
  const roof = (x: number, u: number): THREE.Vector3 => V(x, roofTop(m, u) + 0.006, -u);
  const gs: THREE.BufferGeometry[] = [patch([roof(-0.52, 0.02), roof(0.52, 0.02), roof(0.52, -1.24), roof(-0.52, -1.24)], 0, 0, 256, 256)];
  for (const s of [-1, 1]) {
    // A number on each front door, read from outside; and the flames back off the front arch
    const zf = s > 0 ? -0.52 : -0.06;
    const zb = s > 0 ? -0.06 : -0.52;
    gs.push(patch([V(s * hw, 0.82, zb), V(s * hw, 0.82, zf), V(s * hw, 0.36, zf), V(s * hw, 0.36, zb)], 288, 32, 480, 224));
  }
  // Over the windscreen, on the screen itself
  const f = 0.14;
  const uw = m.cowlU - m.roofFU;
  const hs = roofTop(m, m.roofFU) - m.belt;
  const scr = (x: number, k: number): THREE.Vector3 => V(x, m.belt + hs * k, -(m.cowlU - uw * k)).add(V(0, 0.007, -0.007));
  gs.push(patch([scr(0.5, 0.93), scr(-0.5, 0.93), scr(-0.53, 0.93 - f - 0.08), scr(0.53, 0.93 - f - 0.08)], 0, 256, 512, 328));
  const g = merge(gs.map((x) => (x.index ? x.toNonIndexed() : x)), 'well car signs');
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: signs(l), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
}

/** One of the troupe's cars, driven, and its stuntmen out of the windows. */
export function wellCar(l: CarLook, mats: FleetMats): FleetPiece {
  const m = EIGHT;
  const s = carShell();
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: l.color, vertexColors: true, roughness: 0.42, metalness: 0.12 });
  mats.paints.push(paint);
  g.add(new THREE.Mesh(s.paint, paint), new THREE.Mesh(s.trim, mats.trim), new THREE.Mesh(s.chrome, mats.chrome), new THREE.Mesh(s.lamps, mats.lamps));
  g.add(carSigns(l));
  const glass = new THREE.Mesh(s.glass, mats.glass);
  glass.renderOrder = 2;
  g.add(glass);

  const wheels: THREE.Object3D[] = [];
  const steer: THREE.Object3D[] = [];
  for (const [u, side1] of [[m.uF, -1], [m.uF, 1], [m.uR, -1], [m.uR, 1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(side1 * m.track, m.R, -u);
    const w = new THREE.Mesh(s.wheel, mats.trim);
    // (the wheel's outside is +X; the left ones face the other way)
    if (side1 < 0) w.rotation.order = 'YXZ';
    const flip = new THREE.Group();
    if (side1 < 0) flip.rotation.y = Math.PI;
    const spin = new THREE.Group();
    pivot.add(spin);
    spin.add(flip);
    flip.add(w);
    g.add(pivot);
    wheels.push(spin);
    if (u > 0) steer.push(pivot);
  }

  // At the wheel
  const st = seatOf(m);
  const driver = new THREE.Mesh(driverGeo(), mats.people);
  driver.position.set(st.hip.x, st.hip.y, st.hip.z);
  g.add(driver);
  for (const o of l.out) {
    const man = new THREE.Mesh(sitter({
      shirt: l.shirt, hair: o === 'r' ? 'CurlyTop' : 'Undercut', sit: 1, lean: 0.34, curl: 0.12,
      handL: V(-0.74, 1.12, 0.06), handR: V(0.74, 1.2, 0.02), head: new THREE.Euler(-0.05, 0.2, 0), open: 0.7
    }), mats.people);
    // Sat on the sill of the front window, his legs in the car, his back to the drop
    const sx = o === 'r' ? 1 : -1;
    man.position.set(sx * (halfBody(m) - 0.03), m.belt + 0.06 - SIT_Y, -0.28);
    man.rotation.y = sx * Math.PI * 0.5;
    g.add(man);
  }
  return { g, wheels, wheelR: m.R, steer };
}

/** How high off where he'd stand a sat man's backside is. */
export const SIT_Y = 0.47;

let driverG: THREE.BufferGeometry | null = null;
function driverGeo(): THREE.BufferGeometry {
  if (driverG) return driverG;
  const m = EIGHT;
  const st = seatOf(m);
  const w = st.wheel.clone().sub(st.hip);
  driverG = sitter({
    shirt: 0xc9c2b0, hair: 'Crew', sit: 1, lean: 0.12, curl: 0.9,
    handL: V(-0.16, SIT_Y + w.y + 0.04, w.z), handR: V(0.16, SIT_Y + w.y + 0.04, w.z)
  });
  // (his hips at the origin)
  driverG.translate(0, -SIT_Y - 0.02, 0);
  return driverG;
}

// ------------------------------------------------------------------ the bikes

const BIKE_R = 0.3;
const FRONT = -0.66;
const REAR = 0.6;

let bikeGeo: Record<'paint' | 'trim' | 'chrome' | 'lamps' | 'fork' | 'forkChrome' | 'forkLamp' | 'wheel' | 'wheelChrome', THREE.BufferGeometry> | null = null;

/** A tube through points. */
function tube(r: number, pts: [number, number, number][], seg = 14): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => V(x, y, z)), false, 'centripetal'), seg, r, 8);
}

/** An old two-stroke roadster, once. The front end is its own piece, about the steering head. */
const HEAD = V(0, 0.86, -0.4);
function roadster(): NonNullable<typeof bikeGeo> {
  if (bikeGeo) return bikeGeo;
  const by: Record<string, THREE.BufferGeometry[]> = { paint: [], trim: [], chrome: [], lamps: [], fork: [], forkChrome: [], forkLamp: [], wheel: [], wheelChrome: [] };
  const BLACK = 0x18191b;
  const ALLOY = 0x8d9298;
  const CHROME = 0xcdd2d7;
  const add = (to: string, g: THREE.BufferGeometry, c: number): void => {
    by[to].push(finish(g, c));
  };
  // ---- a wheel, centred: tyre with a tread's shoulder, chrome rim, thirty-odd spokes, the drum brake
  add('wheel', new THREE.TorusGeometry(0.258, 0.043, 10, 30).rotateY(Math.PI / 2), 0x141416);
  add('wheelChrome', new THREE.TorusGeometry(0.222, 0.014, 6, 30).scale(1, 1, 1.9).rotateY(Math.PI / 2), CHROME);
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const lean = (i % 2 ? 1 : -1) * 0.12;
    const sp = new THREE.CylinderGeometry(0.0028, 0.0028, 0.2, 4);
    sp.rotateX(lean).translate((i % 4 < 2 ? 1 : -1) * 0.02, 0.13, 0).rotateX(a);
    add('wheelChrome', sp, CHROME);
  }
  add('wheel', cylX(0.07, 0.1, 18, 0, 0, 0), ALLOY);
  add('wheel', cylX(0.02, 0.17, 8, 0, 0, 0), 0x55595e);
  // ---- the frame: spine and cradle, the swing arm
  add('trim', tube(0.022, [[0, 0.84, -0.38], [0, 0.74, 0.1], [0, 0.72, 0.62]]), BLACK);
  add('trim', tube(0.018, [[0, 0.8, -0.37], [0, 0.42, -0.3], [0, 0.26, -0.16], [0, 0.25, 0.2], [0, 0.7, 0.32]], 22), BLACK);
  for (const s of [-1, 1]) {
    add('trim', tube(0.016, [[s * 0.06, 0.32, 0.18], [s * 0.09, BIKE_R, REAR]], 4), BLACK);
    add('trim', tube(0.013, [[s * 0.09, 0.72, 0.55], [s * 0.1, 0.5, 0.36], [s * 0.07, 0.36, 0.2]]), BLACK);
    // The twin shocks, their springs showing
    const top = V(s * 0.11, 0.69, 0.46);
    const bot = V(s * 0.105, 0.34, 0.585);
    const d = bot.clone().sub(top);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
    const mid = top.clone().add(bot).multiplyScalar(0.5);
    add('chrome', new THREE.CylinderGeometry(0.014, 0.014, d.length(), 8).applyQuaternion(q).translate(mid.x, mid.y, mid.z), CHROME);
    for (let i = 0; i < 9; i++) {
      const p = top.clone().lerp(bot, 0.18 + i * 0.075);
      add('chrome', new THREE.TorusGeometry(0.028, 0.006, 5, 12).rotateX(Math.PI / 2).applyQuaternion(q).translate(p.x, p.y, p.z), CHROME);
    }
    // Footrests, and their rubbers
    add('trim', cylX(0.014, 0.14, 8, s * 0.2, 0.29, 0.06), 0x101112);
  }
  // ---- the engine: crankcase, a finned barrel leant a little forward, the carburettor
  add('trim', cylX(0.12, 0.2, 20, 0, 0.36, 0.06), ALLOY);
  add('trim', cylX(0.1, 0.23, 20, 0, 0.35, -0.06), ALLOY);
  add('chrome', cylX(0.075, 0.25, 20, 0, 0.35, -0.06), CHROME);
  for (let i = 0; i < 8; i++) {
    const fin = new THREE.CylinderGeometry(0.088 - (i === 7 ? 0.015 : 0), 0.088, 0.011, 16);
    fin.translate(0, 0.47 + i * 0.026, 0).rotateX(-0.12).translate(0, 0, -0.03);
    add('trim', fin, i > 5 ? ALLOY : 0x3a3c40);
  }
  add('trim', new THREE.CylinderGeometry(0.066, 0.066, 0.22, 14).translate(0, 0.56, 0).rotateX(-0.12).translate(0, 0, -0.03), 0x2c2e31);
  add('trim', new THREE.CylinderGeometry(0.03, 0.03, 0.13, 10).rotateX(Math.PI / 2).translate(0, 0.55, 0.1), ALLOY);
  // ---- the pipe: round out of the barrel, under, and the long silencer
  add('chrome', tube(0.021, [[0, 0.52, -0.16], [0.06, 0.46, -0.27], [0.12, 0.28, -0.2], [0.14, 0.24, 0.05], [0.15, 0.27, 0.2]], 24), CHROME);
  const can = new THREE.LatheGeometry([[0.018, -0.44], [0.046, -0.3], [0.05, 0.2], [0.03, 0.42], [0.014, 0.44]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
  can.rotateX(Math.PI / 2 - 0.07).translate(0.155, 0.31, 0.58);
  add('chrome', can, CHROME);
  // ---- the tank: a teardrop, chrome cheeks with rubber knee pads, the filler
  const tk: P[] = [[0.38, 0.78], [0.41, 0.87], [0.35, 0.965], [0.18, 1.0], [0.0, 0.965], [-0.13, 0.89], [-0.16, 0.8], [0.1, 0.74]];
  const tank = smooth(side(tk, -0.14, 0.14, 0.09, 0.04, 5), 1.2);
  {
    // Narrowing back to the seat
    const p = tank.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * THREE.MathUtils.lerp(1.12, 0.66, THREE.MathUtils.smoothstep(p.getZ(i), -0.22, 0.16)));
    tank.computeVertexNormals();
  }
  add('paint', tank, 0xffffff);
  add('chrome', new THREE.CylinderGeometry(0.026, 0.028, 0.02, 14).translate(0, 1.005, -0.14), CHROME);
  for (const s of [-1, 1]) {
    add('trim', new THREE.SphereGeometry(0.1, 14, 8).scale(0.1, 0.55, 1).translate(s * 0.122, 0.87, -0.04), 0x101112);
    // Side panels under the seat
    add('paint', smooth(side([[-0.18, 0.7], [-0.2, 0.52], [-0.42, 0.52], [-0.46, 0.7]], s > 0 ? 0.075 : -0.1, s > 0 ? 0.1 : -0.075, 0.012, 0.012, 2)), 0xffffff);
  }
  // ---- the long flat seat, a chrome strip round its foot
  add('trim', smooth(side([[-0.13, 0.79], [-0.1, 0.86], [-0.3, 0.855], [-0.6, 0.885], [-0.72, 0.87], [-0.73, 0.8]], -0.12, 0.12, 0.05, 0.03, 3)), 0x1b1a1a);
  add('chrome', box(0.246, 0.014, 0.58, 0, 0.793, 0.43), CHROME);
  // ---- mudguards: arcs over each wheel
  const guard = (from: number, to: number): THREE.BufferGeometry => {
    const g = new THREE.TorusGeometry(0.33, 0.055, 6, 22, to - from).rotateZ(from).scale(1, 1, 1);
    g.rotateY(Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    // (a flattened tube: thin, wide, and dished)
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const z = p.getZ(i);
      const r = Math.hypot(y, z);
      const k = (0.33 + (r - 0.33) * 0.22) / r;
      p.setXYZ(i, p.getX(i), y * k, z * k);
    }
    g.computeVertexNormals();
    return g;
  };
  add('chrome', guard(-0.25, 2.2).rotateY(Math.PI).translate(0, BIKE_R, REAR), CHROME);
  add('lamps', box(0.075, 0.06, 0.03, 0, 0.66, 0.905), 0xc01810);
  add('trim', box(0.16, 0.12, 0.008, 0, 0.55, 0.93, 0.15), 0xd8d4c4);
  // ---- the front end, about the steering head
  const F = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.translate(-HEAD.x, -HEAD.y, -HEAD.z);
  for (const s of [-1, 1]) {
    add('forkChrome', F(tube(0.016, [[s * 0.075, 0.9, -0.38], [s * 0.075, 0.6, -0.52]], 4)), CHROME);
    add('fork', F(tube(0.025, [[s * 0.075, 0.62, -0.51], [s * 0.075, BIKE_R - 0.02, FRONT]], 4)), ALLOY);
    // Ears for the lamp, a mirror's stalk, the grips and levers
    add('forkChrome', F(box(0.012, 0.09, 0.1, s * 0.085, 0.82, -0.47)), CHROME);
    add('fork', F(cylX(0.019, 0.13, 10, s * 0.335, 1.02, -0.27)), 0x101112);
    add('forkChrome', F(tube(0.005, [[s * 0.25, 1.02, -0.33], [s * 0.38, 1.01, -0.32]], 3)), CHROME);
  }
  add('forkChrome', F(tube(0.0125, [[-0.4, 1.02, -0.27], [-0.24, 1.03, -0.3], [-0.1, 0.94, -0.39], [0.1, 0.94, -0.39], [0.24, 1.03, -0.3], [0.4, 1.02, -0.27]], 34)), CHROME);
  add('fork', F(box(0.19, 0.03, 0.06, 0, 0.7, -0.47)), BLACK);
  // The lamp: a chrome bowl and rim, its lens lit; the clock on top of it
  add('forkChrome', F(new THREE.SphereGeometry(0.088, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, 0.83, -0.5)), CHROME);
  add('forkChrome', F(new THREE.TorusGeometry(0.086, 0.011, 8, 24).translate(0, 0.83, -0.503)), CHROME);
  add('forkLamp', F(new THREE.SphereGeometry(0.082, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.25, 1).rotateX(-Math.PI / 2).translate(0, 0.83, -0.503)), 0xfff0c8);
  add('fork', F(new THREE.CylinderGeometry(0.04, 0.036, 0.05, 16).rotateX(0.4).translate(0, 0.95, -0.44)), BLACK);
  const fg = guard(0.55, 2.75).rotateY(Math.PI).translate(0, BIKE_R, FRONT);
  add('forkChrome', F(fg), CHROME);
  bikeGeo = {
    paint: merge(by.paint, 'bike paint'), trim: merge(by.trim, 'bike trim'), chrome: merge(by.chrome, 'bike chrome'), lamps: merge(by.lamps, 'bike lamps'),
    fork: merge(by.fork, 'bike fork'), forkChrome: merge(by.forkChrome, 'bike fork chrome'), forkLamp: merge(by.forkLamp, 'bike lamp'), wheel: merge(by.wheel, 'bike wheel'), wheelChrome: merge(by.wheelChrome, 'bike wheel chrome')
  };
  return bikeGeo;
}

/** The same for a man half up off a seat, astride a bike. */
const BIKE_SIT = 0.565;

export interface BikeLook {
  color: number;
  shirt: number;
  hair: string | null;
  /** Holding on; both arms out; one fist up; down over the tank; or nobody on it. */
  act: 'ride' | 'spread' | 'fist' | 'low' | 'parked';
}

/** A roadster and whoever's on it. */
export function wellBike(l: BikeLook, mats: FleetMats): FleetPiece {
  const s = roadster();
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color: l.color, vertexColors: true, roughness: 0.32, metalness: 0.25 });
  mats.paints.push(paint);
  g.add(new THREE.Mesh(s.paint, paint), new THREE.Mesh(s.trim, mats.trim), new THREE.Mesh(s.chrome, mats.chrome), new THREE.Mesh(s.lamps, mats.lamps));
  const fork = new THREE.Group();
  fork.position.copy(HEAD);
  fork.add(new THREE.Mesh(s.fork, mats.trim), new THREE.Mesh(s.forkChrome, mats.chrome), new THREE.Mesh(s.forkLamp, mats.lamps));
  g.add(fork);
  const wheels: THREE.Object3D[] = [];
  for (const z of [FRONT, REAR]) {
    const w = new THREE.Group();
    w.add(new THREE.Mesh(s.wheel, mats.trim), new THREE.Mesh(s.wheelChrome, mats.chrome));
    w.position.set(0, BIKE_R, z);
    if (z === FRONT) {
      w.position.sub(HEAD);
      fork.add(w);
    } else g.add(w);
    wheels.push(w);
  }
  if (l.act === 'parked') return { g, wheels, wheelR: BIKE_R, steer: [fork] };
  // Him: on the seat, his feet on the pegs; the bars at arm's length
  const seat = V(0, 0.86 - BIKE_SIT, 0.2);
  const barL = V(-0.33, 1.04, -0.27).sub(seat);
  const barR = V(0.33, 1.04, -0.27).sub(seat);
  const act = l.act;
  const man = new THREE.Mesh(sitter({
    shirt: l.shirt, hair: l.hair, sit: 0.86, astride: 0.3, shins: 0.22,
    lean: act === 'low' ? -0.72 : act === 'spread' ? 0.02 : -0.42,
    handL: act === 'spread' ? V(-0.78, 1.16, 0.02) : barL,
    handR: act === 'spread' ? V(0.78, 1.16, 0.02) : act === 'fist' ? V(0.34, 1.62, -0.1) : barR,
    curl: act === 'spread' ? 0.1 : 0.95,
    head: new THREE.Euler(act === 'low' ? 0.45 : 0.2, act === 'fist' ? -0.3 : 0, 0),
    open: act === 'ride' || act === 'low' ? 0.05 : 0.65
  }), mats.people);
  man.position.copy(seat);
  g.add(man);
  return { g, wheels, wheelR: BIKE_R, steer: [fork] };
}
