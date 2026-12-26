import * as THREE from 'three';
import { takesGlow } from './LabKit';
import type { GlowLamp } from './LabKit';
import { blockCanvas, concreteCanvas, gkit, tex } from './GalleryKit';
import type { GK } from './GalleryKit';
import * as P from './GalleryProps';

/**
 * Stairwell B: the one flight between the ground-floor corridor and the
 * gallery. He climbs it at the end of one level and comes out of it at the
 * start of the next, so both are built from here and are the same place.
 *
 * Its own frame: the foot of the top door's middle is the origin, the flight
 * goes down along +Z, so x −1.55..1.45, the top landing z 0..1.8, sixteen
 * risers down to z 6.2, the bottom landing on to the corridor's wall at
 * z 7.99, 3.2 m below. The bottom door's middle is at x −0.3.
 */
export const STAIR_B = { x0: -1.55, x1: 1.45, land: 1.8, foot: 6.2, end: 7.99, drop: 3.2, top: 2.8, door: { x: -0.3, w: 1.1, h: 2.2 }, topDoor: { w: 1.1, h: 2.2 }, colour: 0x5f6e66 };

export interface StairB {
  group: THREE.Group;
  /** What's lit in it, and what's solid, and what gives when it's shot, in its own frame. */
  glows: GlowLamp[];
  solid: THREE.Box3[];
  extinguishers: THREE.Vector3[];
}

const HP = Math.PI / 2;
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/**
 * Lit by its own lamps and nothing else: no daylight gets in here, and the
 * two levels it's in have very different skies over them. What's baked on it,
 * over a flat fill that's a little less on the walls than on the floor.
 */
function indoors(m: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  takesGlow(m);
  const was = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    was.call(m, s, r);
    s.vertexShader = 'varying vec3 vFacing;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFacing = normal;');
    s.fragmentShader = 'varying vec3 vFacing;\n' + s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.directDiffuse *= 0.0;
  reflectedLight.indirectDiffuse = diffuseColor.rgb * vec3(0.97, 1.0, 1.02) * (vFacing.y > 0.5 ? 0.62 : vFacing.y < -0.5 ? 0.34 : abs(vFacing.x) > 0.5 ? 0.6 : 0.52);`);
  };
  return m;
}

let mats: { block: THREE.MeshLambertMaterial; concrete: THREE.MeshLambertMaterial } | null = null;

export function stairB(): StairB {
  const S = STAIR_B;
  const group = new THREE.Group();
  const glows: GlowLamp[] = [];
  const solid: THREE.Box3[] = [];
  const M = (mats ??= { block: indoors(new THREE.MeshLambertMaterial({ map: tex(blockCanvas()) })), concrete: indoors(new THREE.MeshLambertMaterial({ map: tex(concreteCanvas()) })) });
  const W = S.x1 - S.x0;
  const cx = (S.x0 + S.x1) / 2;
  const lo = -S.drop;

  const kit = (x: number, y: number, z: number, ry: number, fn: (k: GK) => void): void => {
    const k = gkit();
    fn(k);
    const g = k.build();
    g.position.set(x, y, z);
    g.rotation.y = ry;
    group.add(g);
  };
  /** A flat piece of it, its map laid on in metres, cut fine enough for the light baked on it. */
  const face = (mat: THREE.Material, w: number, h: number, x: number, y: number, z: number, n: 'x' | '-x' | 'y' | '-y' | 'z' | '-z', cell = 0.35): void => {
    if (w <= 0.001 || h <= 0.001) return;
    const per = mat === M.block ? [0.9, 0.4] : [2, 2];
    const g = new THREE.PlaneGeometry(w, h, Math.max(1, Math.round(w / cell)), Math.max(1, Math.round(h / cell)));
    if (n === 'x') g.rotateY(HP);
    else if (n === '-x') g.rotateY(-HP);
    else if (n === 'y') g.rotateX(-HP);
    else if (n === '-y') g.rotateX(HP);
    else if (n === '-z') g.rotateY(Math.PI);
    g.translate(x, y, z);
    const p = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const flat = n === 'y' || n === '-y';
    const side = n === 'x' || n === '-x';
    for (let i = 0; i < p.count; i++) uv.setXY(i, ((side ? p.getZ(i) : p.getX(i)) * (n === '-z' || n === 'x' ? -1 : 1)) / per[0], (flat ? p.getZ(i) : p.getY(i)) / per[1]);
    const m = new THREE.Mesh(g, mat);
    m.userData.surface = 'concrete';
    group.add(m);
  };
  const glow = (x: number, y: number, z: number, hex: number, k: number, r: number): void => {
    glows.push({ p: V(x, y, z), c: new THREE.Color(hex).multiplyScalar(k), r });
  };

  // ---- The floors, the flight, a yellow-gritted nosing to every tread
  const n = 16;
  const run = (S.foot - S.land) / n;
  const rise = S.drop / n;
  face(M.concrete, W, S.land, cx, 0, S.land / 2, 'y');
  face(M.concrete, W, S.end - S.foot, cx, lo, (S.foot + S.end) / 2, 'y');
  for (let i = 0; i < n; i++) {
    const top = -(i + 1) * rise;
    const z = S.land + i * run;
    if (i < n - 1) face(M.concrete, W, run, cx, top, z + run / 2, 'y', 0.5);
    face(M.concrete, W, rise, cx, top + rise / 2, z, 'z', 0.5);
  }
  kit(cx, 0, 0, 0, (k) => {
    for (let i = 0; i < n; i++) {
      const y = -i * rise;
      const z = S.land + i * run;
      k.box('metal', 0x9aa1a7, W - 0.08, 0.008, 0.055, 0, y + 0.004, z - 0.026, 0, 0, 0, 0);
      k.box('metal', 0x9aa1a7, W - 0.08, 0.03, 0.006, 0, y - 0.012, z + 0.003, 0, 0, 0, 0);
      k.box('matte', 0xe0b51e, W - 0.12, 0.004, 0.034, 0, y + 0.0085, z - 0.028, 0, 0, 0, 0);
    }
  });

  // ---- Painted block all round, concrete over it
  for (const [x, d] of [[S.x0, 'x'], [S.x1, '-x']] as [number, 'x' | '-x'][]) face(M.block, S.end, S.top + S.drop, x, (S.top - S.drop) / 2, S.end / 2, d);
  face(M.concrete, W, S.end, cx, S.top, S.end / 2, '-y');
  const wall = (z: number, d: 'z' | '-z', y0: number, dx: number, dw: number, dh: number): void => {
    const a = dx - dw / 2;
    const b = dx + dw / 2;
    face(M.block, a - S.x0, S.top - y0, (S.x0 + a) / 2, (S.top + y0) / 2, z, d);
    face(M.block, S.x1 - b, S.top - y0, (S.x1 + b) / 2, (S.top + y0) / 2, z, d);
    face(M.block, dw, S.top - y0 - dh, dx, (S.top + y0 + dh) / 2, z, d);
  };
  wall(0, 'z', 0, 0, S.topDoor.w, S.topDoor.h);
  // (a shade in front of the corridor's own wall, or the two fight over the same plane)
  wall(S.end - 0.008, '-z', lo, S.door.x, S.door.w, S.door.h);

  // ---- Paint and shading: a green band along both landings, a black skirting, dirt in the corners
  kit(0, 0, 0, 0, (k) => {
    for (const [y, z0, z1] of [[0, 0, S.land], [lo, S.foot, S.end]]) {
      const len = z1 - z0;
      const z = (z0 + z1) / 2;
      for (const s of [-1, 1]) {
        const x = s < 0 ? S.x0 : S.x1;
        k.slab('matte', 0x35694a, 0.006, 0.12, len, x - s * 0.003, y + 1.0, z, 0.4);
        k.slab('matte', 0x35694a, 0.006, 0.02, len, x - s * 0.003, y + 1.09, z, 0.4);
        k.box('matte', 0x4a4d50, 0.014, 0.1, len, x - s * 0.007, y + 0.05, z, 0, 0, 0, 0);
        k.print('ao', len, 0.4, x - s * 0.2, y + 0.0035, z, -HP, 0, s * HP);
      }
      k.print('ao', W, 0.35, cx, y + 0.0035, y ? S.end - 0.18 : 0.18, -HP, 0, y ? 0 : Math.PI);
    }
    for (const s of [-1, 1]) for (let i = 0; i < 5; i++) k.print('ao', S.end / 5, 0.4, (s < 0 ? S.x0 : S.x1) - s * 0.002, S.top - 0.2, ((i + 0.5) * S.end) / 5, 0, -s * HP, Math.PI);
  });

  // ---- The handrails: down both walls with the flight, turned back into the wall at the ends
  const slope = S.drop / (S.foot - S.land);
  kit(0, 0, 0, 0, (k) => {
    for (const s of [-1, 1]) {
      const wx = s < 0 ? S.x0 : S.x1;
      const x = wx - s * 0.075;
      const y = (z: number): number => 0.95 - Math.max(0, Math.min(S.foot, z) - S.land) * slope;
      const a = 0.95;
      k.hose('satin', 0x8a2f26, [[wx, 0.95, a], [x, 0.95, a + 0.06], [x, 0.95, S.land - 0.3], [x, y(S.land + 0.02), S.land + 0.02], [x, y(2.9), 2.9], [x, y(4), 4], [x, y(5.1), 5.1], [x, y(S.foot), S.foot], [x, y(S.foot), S.foot + 0.35], [wx, y(S.foot), S.foot + 0.4]], 0.022, 90, 10);
      for (const z of [a + 0.25, S.land - 0.2, 2.7, 3.8, 4.9, S.foot - 0.1]) {
        k.hose('metal', P.G.steel, [[x, y(z) - 0.02, z], [x, y(z) - 0.06, z], [wx - s * 0.03, y(z) - 0.075, z], [wx, y(z) - 0.075, z]], 0.007, 10, 6);
        k.cyl('metal', P.G.steel, 0.028, 0.028, 0.006, wx - s * 0.003, y(z) - 0.075, z, 0, 0, HP, 12);
      }
    }
  });

  // ---- On the walls. Up top: the pipes, the floor painted big, the sign, the plan, the powder, the alarm
  const extinguishers: THREE.Vector3[] = [];
  kit(S.x1, 0, 0.32, -HP, (k) => P.riser(k, S.top));
  kit(S.x1, 1.72, 1.32, -HP, (k) => k.print('one', 0.74, 0.863, 0, 0, 0.004));
  kit(S.x0, 1.66, 1.24, HP, (k) => P.signPlate(k, 'sStairs1', 0.62, 0.217));
  kit(S.x0, 1.55, 0.5, HP, (k) => {
    k.box('satin', P.G.black, 0.34, 0.26, 0.016, 0, 0, 0.008);
    k.print('plan', 0.31, 0.22, 0, 0, 0.0172);
  });
  kit(S.x0, 0, 0.42, HP, (k) => P.extinguisher(k, 1.24));
  extinguishers.push(V(S.x0 + 0.12, 0.36, 0.42));
  kit(-0.95, 1.38, 0, 0, (k) => P.callPoint(k));
  // At the foot: which floor it is, another of each
  kit(S.x1, lo + 1.66, 7.1, -HP, (k) => P.signPlate(k, 'sStairsG', 0.62, 0.237));
  kit(S.x0, lo, 7.45, HP, (k) => P.extinguisher(k, 1.24));
  extinguishers.push(V(S.x0 + 0.12, lo + 0.36, 7.45));
  kit(0.6, lo + 1.38, S.end, Math.PI, (k) => P.callPoint(k));
  // The lamps: caged battens over each landing, one more half way down the wall, their conduit
  const batten = (x: number, y: number, z: number): void => {
    kit(x, y, z, 0, (k) => {
      k.box('satin', P.G.white, 0.1, 0.05, 1.25, 0, -0.025, 0, 0, 0, 0, 0.008);
      k.cyl('glow', 0xf4f8ff, 0.019, 0.019, 1.16, 0, -0.075, 0, HP, 0, 0, 10);
      for (const s of [-1, 1]) k.box('satin', P.G.white, 0.05, 0.05, 0.03, 0, -0.07, s * 0.595);
      for (let i = 0; i < 9; i++) k.hose('metal', 0x9aa1a7, [[-0.075, -0.02, -0.56 + i * 0.14], [-0.07, -0.11, -0.56 + i * 0.14], [0, -0.135, -0.56 + i * 0.14], [0.07, -0.11, -0.56 + i * 0.14], [0.075, -0.02, -0.56 + i * 0.14]], 0.0025, 12, 4);
      for (const q of [-0.06, 0, 0.06]) k.rod('metal', 0x9aa1a7, [q, q ? -0.115 : -0.136, -0.58], [q, q ? -0.115 : -0.136, 0.58], 0.0025, 4);
    });
    glow(x, y - 0.2, z, 0xe6f0ff, 0.34, 2.7);
  };
  batten(cx, S.top, 0.95);
  batten(cx, S.top, 4.2);
  kit(cx, S.top, 0, 0, (k) => k.hose('metal', 0x9aa1a7, [[0, -0.012, 1.6], [0, -0.012, 3.56]], 0.009, 4, 6));
  glow(cx, 0.6, 3.4, 0xe6f0ff, 0.16, 3.2);
  kit(S.x1, lo + 2.5, 6.8, -HP, (k) => P.bulkhead(k));
  glow(S.x1 - 0.28, lo + 2.45, 6.8, 0xe6f0ff, 0.34, 3.0);
  kit(S.x0, lo + 2.5, 5.4, HP, (k) => P.bulkhead(k));
  glow(S.x0 + 0.28, lo + 2.45, 5.4, 0xe6f0ff, 0.26, 2.8);
  // The way out, lit, over the top door
  kit(0, 2.44, 0, 0, (k) => {
    k.box('satin', P.G.white, 0.44, 0.19, 0.05, 0, 0, 0.025, 0, 0, 0, 0.008);
    k.print('exit', 0.42, 0.158, 0, 0, 0.0512, 0, 0, 0, true);
  });
  glow(0, 2.42, 0.16, 0x20ff70, 0.12, 1.3);

  solid.push(
    new THREE.Box3(V(S.x0 - 0.2, lo, 0), V(S.x0, S.top, S.end)),
    new THREE.Box3(V(S.x1, lo, 0), V(S.x1 + 0.2, S.top, S.end)),
    new THREE.Box3(V(S.x0, S.top, 0), V(S.x1, S.top + 0.2, S.end))
  );
  return { group, glows, solid, extinguishers };
}

/** How high the floor is at (x, z) in the stairwell's own frame, or null outside it. Down the flight it's the slope of it. */
export function stairBFloor(x: number, z: number): number | null {
  const S = STAIR_B;
  if (x < S.x0 - 0.3 || x > S.x1 + 0.3 || z < 0 || z > S.end + 1) return null;
  if (z <= S.land) return 0;
  if (z >= S.foot) return -S.drop;
  return -((z - S.land) / (S.foot - S.land)) * S.drop;
}

/** The frame round one of its doors: the wall `deep`, centred on z = 0, the stops the leaf shuts on at `stop`. */
export function fireFrame(k: GK, w: number, h: number, deep: number, stop: number): void {
  const x1 = w / 2;
  for (const s of [-1, 1]) {
    k.box('satin', P.G.trim, 0.083, h + 0.08, deep + 0.05, s * (x1 + 0.0385), (h + 0.08) / 2, 0, 0, 0, 0, 0.008);
    k.box('satin', P.G.trim, 0.04, h, 0.03, s * (x1 - 0.02), h / 2, stop, 0, 0, 0, 0);
  }
  k.box('satin', P.G.trim, w + 0.16, 0.083, deep + 0.05, 0, h + 0.0385, 0, 0, 0, 0, 0.008);
  k.box('satin', P.G.trim, w, 0.05, 0.03, 0, h - 0.025, stop, 0, 0, 0, 0);
  k.box('metal', P.G.steel, w, 0.008, deep, 0, 0.004, 0, 0, 0, 0, 0.002);
}
