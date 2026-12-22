import * as THREE from 'three';
import { Kit, M, std } from './WorkstationProps';

/**
 * BasementClutter — what maintenance left lying about under the building:
 * the things that stand round the walls of Level 5's plant corridors. All
 * on the floor at y = 0 with their backs to −Z (front +Z), sizes in the
 * comments for whoever sets their colliders.
 */

const steel = (): THREE.MeshStandardMaterial => std(0x8a9096, 0.4, 0.7);
const dark = (): THREE.MeshStandardMaterial => std(0x1c1e21, 0.7, 0.2);

/** A pallet with sacks of cement on it, one split. 1.2 × 1.0, .62 high. */
export function sackPallet(): THREE.Group {
  const k = new Kit();
  const wood = std(0x8d6b42, 0.95);
  for (const z of [-0.45, 0, 0.45]) {
    k.box(1.2, 0.02, 0.1, wood, 0, 0.01, z);
    for (const x of [-0.53, 0, 0.53]) k.box(0.14, 0.09, 0.1, wood, x, 0.065, z);
  }
  for (let i = 0; i < 7; i++) k.box(0.12, 0.022, 1.0, wood, -0.54 + i * 0.18, 0.121, 0);
  const sack = std(0xb7aa8d, 0.95);
  const label = std(0x3f6a8c, 0.9);
  for (let l = 0; l < 3; l++) {
    for (const x of [-0.29, 0.29]) for (const z of [-0.24, 0.24]) {
      if (l === 2 && x > 0) continue;
      const j = ((l * 7 + (x > 0 ? 3 : 0) + (z > 0 ? 5 : 0)) % 5) * 0.02 - 0.04;
      const y = 0.205 + l * 0.135;
      k.round(0.55, 0.14, 0.45, 0.055, sack, x + j * 0.4, y, z, 0, j, 0);
      k.box(0.3, 0.004, 0.2, label, x + j * 0.4, y + 0.0705, z, 0, j, 0);
      for (const e of [-1, 1]) k.box(0.02, 0.012, 0.4, std(0xd8cfb8, 0.95), x + j * 0.4 + e * 0.27 * Math.cos(j), y, z - e * 0.27 * Math.sin(j), 0, j, 0);
    }
  }
  // What ran out of the split one
  k.add(new THREE.ConeGeometry(0.24, 0.1, 14), std(0x9b9a95, 1), 0.36, 0.52, 0.2);
  k.add(new THREE.ConeGeometry(0.3, 0.07, 14), std(0x9b9a95, 1), 0.74, 0.035, 0.42);
  return k.build();
}

/** A tool trolley, drawers to the front, tools left on top. .7 × .45, .95 high. */
export function toolTrolley(color = 0xa8281e): THREE.Group {
  const k = new Kit();
  const red = std(color, 0.4, 0.3);
  const s = steel();
  k.round(0.68, 0.72, 0.42, 0.015, red, 0, 0.5, 0);
  k.box(0.7, 0.025, 0.44, dark(), 0, 0.872, 0);
  for (const x of [-1, 1]) k.box(0.02, 0.045, 0.44, s, x * 0.34, 0.9, 0);
  k.box(0.7, 0.045, 0.02, s, 0, 0.9, -0.21);
  const hs = [0.09, 0.09, 0.09, 0.13, 0.2];
  let y = 0.84;
  for (const h of hs) {
    k.round(0.62, h - 0.012, 0.014, 0.004, red, 0, y - h / 2, 0.214);
    k.box(0.56, 0.012, 0.022, s, 0, y - 0.018, 0.226);
    y -= h;
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    k.cyl(0.055, 0.055, 0.032, dark(), x * 0.27, 0.055, z * 0.15, 0, 0, Math.PI / 2, 16);
    k.box(0.045, 0.06, 0.05, s, x * 0.27, 0.115, z * 0.15);
  }
  k.cyl(0.014, 0.014, 0.4, s, -0.39, 0.78, 0, Math.PI / 2, 0, 0, 10);
  for (const z of [-0.17, 0.17]) k.box(0.05, 0.02, 0.02, s, -0.365, 0.78, z);
  // On top: a spanner, a hammer, a screwdriver, a rag, a tin of grease
  k.box(0.2, 0.008, 0.022, s, -0.08, 0.889, 0.06, 0, 0.5, 0);
  k.add(new THREE.TorusGeometry(0.019, 0.007, 6, 14), s, -0.17, 0.889, 0.11, Math.PI / 2);
  k.cyl(0.013, 0.016, 0.26, std(0x9a6a34, 0.7), 0.12, 0.9, 0.08, 0, 0.2, Math.PI / 2, 10);
  k.box(0.03, 0.03, 0.1, s, 0.25, 0.9, 0.05, 0, 0.2, 0);
  k.cyl(0.014, 0.014, 0.1, std(0xe0b020, 0.5), -0.02, 0.898, -0.09, 0, -0.4, Math.PI / 2, 10);
  k.cyl(0.004, 0.004, 0.13, s, 0.09, 0.898, -0.04, 0, -0.4, Math.PI / 2, 8);
  k.round(0.16, 0.022, 0.12, 0.01, std(0x6f6a58, 1), -0.24, 0.895, -0.1, 0.04, 0.5, 0.05);
  k.cyl(0.045, 0.045, 0.07, std(0x2f5f86, 0.4, 0.3), 0.24, 0.92, -0.12, 0, 0, 0, 18);
  return k.build();
}

/** Two gas bottles chained in a rack against the wall. .62 × .32, 1.5 high. */
export function gasBottles(): THREE.Group {
  const k = new Kit();
  const s = steel();
  for (const [x, c] of [[-0.15, 0x2f5a3a], [0.15, 0x232629]] as const) {
    const m = std(c, 0.45, 0.35);
    k.cyl(0.115, 0.115, 1.12, m, x, 0.6, 0, 0, 0, 0, 24);
    k.add(new THREE.SphereGeometry(0.115, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), m, x, 1.16, 0);
    k.cyl(0.119, 0.119, 0.05, dark(), x, 0.045, 0, 0, 0, 0, 24);
    k.cyl(0.045, 0.05, 0.06, m, x, 1.285, 0, 0, 0, 0, 16);
    k.cyl(0.016, 0.02, 0.1, std(0xb08d3a, 0.35, 0.8), x, 1.36, 0, 0, 0, 0, 10);
    k.cyl(0.012, 0.012, 0.07, std(0xb08d3a, 0.35, 0.8), x, 1.37, 0.04, Math.PI / 2, 0, 0, 10);
    k.add(new THREE.TorusGeometry(0.028, 0.006, 6, 16), s, x, 1.42, 0, Math.PI / 2);
    k.box(0.12, 0.16, 0.004, M.paper(), x, 0.92, 0.1155);
    k.box(0.1, 0.03, 0.006, std(0xc8261c, 0.7), x, 0.98, 0.1165);
  }
  k.box(0.62, 0.03, 0.3, dark(), 0, 0.015, 0);
  for (const x of [-0.3, 0, 0.3]) k.box(0.025, 1.0, 0.025, dark(), x, 0.52, -0.13);
  k.box(0.62, 0.03, 0.025, dark(), 0, 1.0, -0.13);
  // The chain across them
  for (let i = 0; i < 19; i++) {
    const u = i / 18;
    k.add(new THREE.TorusGeometry(0.016, 0.0042, 5, 10), s, -0.29 + u * 0.58, 0.78 - Math.sin(u * Math.PI) * 0.05, 0.125 + Math.sin(u * Math.PI * 2 + 0.6) * 0.004, i % 2 ? Math.PI / 2 : 0, 0, 0, 1.4, 1, 1);
  }
  return k.build();
}

/** A mop in its bucket on castors. .4 round, the handle up to 1.4. */
export function mopBucket(): THREE.Group {
  const k = new Kit();
  const y = std(0xd9b024, 0.5);
  k.add(new THREE.CylinderGeometry(0.2, 0.16, 0.3, 20, 1, true), std(0xd9b024, 0.5, 0, { side: THREE.DoubleSide }), 0, 0.24, 0, 0, 0, 0, 1.15, 1, 0.9);
  k.cyl(0.16, 0.16, 0.012, y, 0, 0.1, 0, 0, 0, 0, 20);
  k.add(new THREE.TorusGeometry(0.2, 0.011, 8, 26), y, 0, 0.39, 0, Math.PI / 2, 0, 0, 1.15, 0.9, 1);
  k.cyl(0.18, 0.18, 0.004, std(0x3d4038, 0.15), 0, 0.27, 0, 0, 0, 0, 20);
  k.round(0.26, 0.13, 0.13, 0.02, y, 0.03, 0.42, -0.08);
  for (let i = 0; i < 6; i++) k.box(0.014, 0.1, 0.004, dark(), -0.06 + i * 0.036, 0.42, -0.013);
  k.cyl(0.01, 0.01, 0.42, steel(), 0.2, 0.6, -0.08, 0, 0, -0.3, 8);
  for (const x of [-0.13, 0.13]) for (const z of [-0.1, 0.1]) k.cyl(0.03, 0.03, 0.02, dark(), x, 0.03, z, 0, 0, Math.PI / 2, 12);
  k.cyl(0.013, 0.013, 1.25, std(0xb08a56, 0.8), -0.13, 0.83, 0.0, 0.05, 0, 0.17, 10);
  const strand = std(0xb9b2a0, 1);
  for (let i = 0; i < 22; i++) {
    const a = i * 2.4;
    k.cyl(0.008, 0.011, 0.2, strand, -0.02 + Math.cos(a) * 0.045, 0.3, Math.sin(a) * 0.045, Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3, 5);
  }
  return k.build();
}

/** A fire hose on its reel, for the wall: flat to it at z = 0, 1.5 m up to its middle. .6 round, .22 deep. */
export function hoseReel(): THREE.Group {
  const k = new Kit();
  const red = std(0xa8201a, 0.4, 0.2);
  const hose = std(0x9a2a20, 0.85);
  k.box(0.16, 0.5, 0.02, red, 0, 1.5, 0.01);
  k.cyl(0.03, 0.03, 0.2, steel(), 0, 1.5, 0.1, Math.PI / 2, 0, 0, 14);
  for (const z of [0.05, 0.19]) {
    k.add(new THREE.TorusGeometry(0.29, 0.013, 8, 36), red, 0, 1.5, z);
    for (let i = 0; i < 4; i++) k.box(0.57, 0.02, 0.012, red, 0, 1.5, z, 0, 0, (i / 4) * Math.PI);
    k.cyl(0.06, 0.06, 0.014, red, 0, 1.5, z, Math.PI / 2, 0, 0, 18);
  }
  for (let l = 0; l < 3; l++) for (let i = 0; i < 3; i++) k.add(new THREE.TorusGeometry(0.17 + l * 0.034, 0.018, 7, 30), hose, 0, 1.5, 0.082 + i * 0.037);
  // Its end hanging down, and the nozzle
  k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0.25, 1.46, 0.12), new THREE.Vector3(0.27, 1.1, 0.12), new THREE.Vector3(0.21, 0.82, 0.1), new THREE.Vector3(0.14, 0.95, 0.09)]), 20, 0.017, 8), hose);
  k.cyl(0.013, 0.022, 0.13, std(0xb08d3a, 0.35, 0.8), 0.12, 1.02, 0.085, 0, 0, 0.35, 12);
  return k.build();
}

/** A stepladder folded and stood against the wall. .5 × .22, 1.9 high. */
export function foldedLadder(): THREE.Group {
  const k = new Kit();
  const alu = std(0xb4b9be, 0.35, 0.7);
  for (const [z, lean] of [[-0.02, 0.0], [0.07, 0.045]] as const) {
    for (const x of [-1, 1]) {
      k.box(0.03, 1.86, 0.06, alu, x * 0.22, 0.95, z, lean, 0, 0);
      k.box(0.04, 0.05, 0.07, dark(), x * 0.22, 0.025, z);
    }
  }
  for (let i = 0; i < 6; i++) k.box(0.42, 0.022, 0.085, alu, 0, 0.28 + i * 0.27, 0.085 - i * 0.004);
  for (let i = 0; i < 3; i++) k.box(0.42, 0.03, 0.02, alu, 0, 0.35 + i * 0.55, -0.02);
  k.round(0.48, 0.05, 0.16, 0.01, std(0xd0301c, 0.5), 0, 1.89, 0.02);
  k.box(0.2, 0.14, 0.003, std(0xe0b020, 0.6), 0, 1.72, 0.095);
  return k.build();
}

/** Three steel lockers in a run, one hanging open with overalls in it. 1.05 × .45, 1.85 high; the open door swings .3 out. */
export function staffLockers(): THREE.Group {
  const k = new Kit();
  const body = std(0x59646b, 0.5, 0.35);
  const door = std(0x66737b, 0.45, 0.35);
  k.box(1.05, 0.08, 0.42, dark(), 0, 0.04, 0);
  k.box(1.05, 1.74, 0.02, body, 0, 0.95, -0.215);
  for (let i = 0; i < 4; i++) k.box(0.014, 1.74, 0.44, body, -0.518 + i * 0.3453, 0.95, 0);
  for (const y of [0.087, 1.827]) k.box(1.05, 0.014, 0.44, body, 0, y, 0);
  const leaf = (x: number, z: number, yaw: number): void => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const at = (u: number, y: number, out: number): [number, number, number] => [x + u * c + out * s, y, z - u * s + out * c];
    k.box(0.332, 1.71, 0.016, door, ...at(0.166, 0.957, 0), 0, yaw, 0);
    for (const y0 of [0.3, 1.52]) for (let i = 0; i < 5; i++) k.box(0.17, 0.008, 0.006, dark(), ...at(0.166, y0 + i * 0.03, 0.009), 0, yaw, 0);
    k.box(0.03, 0.09, 0.012, steel(), ...at(0.29, 1.0, 0.013), 0, yaw, 0);
    k.box(0.09, 0.045, 0.004, M.paper(), ...at(0.166, 1.42, 0.01), 0, yaw, 0);
  };
  leaf(-0.511, 0.222, 0);
  leaf(-0.166, 0.222, -1.25);
  leaf(0.18, 0.222, 0);
  // In the open one: a shelf, overalls on a hook, boots
  k.box(0.33, 0.012, 0.4, body, 0, 1.55, 0);
  k.round(0.2, 0.62, 0.09, 0.035, std(0xc8641c, 0.95), 0, 1.13, -0.06);
  for (const x of [-0.05, 0.05]) k.round(0.09, 0.55, 0.08, 0.03, std(0xc8641c, 0.95), x, 0.6, -0.06);
  for (const x of [-1, 1]) {
    k.round(0.07, 0.6, 0.075, 0.03, std(0xb8581a, 0.95), x * 0.125, 1.08, -0.05, 0, 0, x * 0.06);
    k.round(0.085, 0.09, 0.26, 0.03, dark(), x * 0.07, 0.15, 0.03);
    k.cyl(0.042, 0.045, 0.16, dark(), x * 0.07, 0.24, -0.05, 0, 0, 0, 12);
  }
  k.add(new THREE.SphereGeometry(0.11, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), std(0xe0c22a, 0.45), 0, 1.565, 0.02);
  k.cyl(0.14, 0.14, 0.01, std(0xe0c22a, 0.45), 0, 1.566, 0.035, 0, 0, 0, 20);
  return k.build();
}

/** A drain in the floor: an iron grating, .34 square, in a kerb of its own. */
export function floorDrain(): THREE.Group {
  const k = new Kit();
  k.box(0.34, 0.008, 0.34, M.black(), 0, 0.004, 0);
  for (const s of [-1, 1]) {
    k.box(0.36, 0.014, 0.025, dark(), 0, 0.007, s * 0.168);
    k.box(0.025, 0.014, 0.36, dark(), s * 0.168, 0.007, 0);
  }
  for (let i = 0; i < 7; i++) k.box(0.018, 0.012, 0.32, dark(), -0.135 + i * 0.045, 0.009, 0);
  return k.build();
}
