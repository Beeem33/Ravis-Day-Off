import * as THREE from 'three';
import { Kit, std } from './WorkstationProps';
import { side, type P } from './VehicleProps';

/**
 * BreachTruck — the police force's armoured truck, the one that comes
 * through the wall of the sister office. Built nose-first along +Z: a ram
 * bar and a louvred nose, a sloped bonnet, a raked screen behind bars, a
 * tall armoured body on four big wheels in round arches, a side door that
 * swings, and a hatch in the roof with a heavy machine gun on its ring.
 *
 * The body is plates round a real bay: the door opens on to benches, and
 * the gunner stands on a step inside with the hatch round his ribs.
 */

export interface BreachTruckRig {
  group: THREE.Group;
  doorPivot: THREE.Group;
  /** Pitches: the gun and its shield. Forward is −Z. */
  gunMount: THREE.Group;
  /** Yaws: the ring in the roof. Its origin is the middle of the hatch, on the roof. */
  gunYaw: THREE.Group;
  /** Where the team steps out, on the ground. */
  doorMouth: THREE.Vector3;
  roofY: number;
  bounds: { hw: number; z0: number; z1: number; top: number };
  /** The same shape for the physics, with the hatch left open. */
  solids: THREE.Box3[];
  /** How high the gunner's feet are, up at the gun and ducked down inside. */
  gunnerUp: number;
  gunnerDown: number;
  /** In the mount's space: the spade grips, the cocking handle, the muzzle. */
  grips: [THREE.Vector3, THREE.Vector3];
  handle: THREE.Object3D;
  muzzle: THREE.Vector3;
  /** Each turns about its own X. */
  wheels: THREE.Group[];
  wheelR: number;
  /** Headlights thrown out in front, hidden until wanted. */
  beams: THREE.Group;
  /** What going through a wall leaves on it, hidden until it has. */
  scars: THREE.Group;
}

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

const HW = 1.28; // half the body's width
const ROOF = 2.5;
const SILL = 0.62;
const REAR = -3.0;
const NOSE = 3.1;
const FRONT_AXLE = 2.2;
const REAR_AXLE = -1.75;
const ARCH = 0.66;
const WHEEL_R = 0.52;
const HATCH_Z = -0.55;
const HATCH_R = 0.5;
const DOOR: [number, number] = [-0.78, 0.4];
const DOOR_TOP = 2.28;

let livery: THREE.MeshStandardMaterial | null = null;
function liveryMat(): THREE.MeshStandardMaterial {
  if (livery) return livery;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 176;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e9edf0';
  g.font = '900 122px "Arial Black", Impact, Arial, sans-serif';
  g.textBaseline = 'middle';
  let size = 122;
  while (g.measureText('POLICE FORCE').width > 1000 && size > 40) g.font = `900 ${--size}px "Arial Black", Impact, Arial, sans-serif`;
  g.fillText('POLICE FORCE', 10, 64);
  g.fillStyle = '#5f8fe0';
  g.fillRect(12, 132, 1000, 7);
  g.fillStyle = '#c3ccd4';
  g.font = 'bold 27px Arial, sans-serif';
  g.fillText('TACTICAL RESPONSE UNIT 07', 12, 160);
  // Knocks and scrapes: it has been through things before
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 90; i++) {
    g.globalAlpha = 0.25 + Math.random() * 0.6;
    g.fillRect(Math.random() * 1024, Math.random() * 176, 2 + Math.random() * 26, 1 + Math.random() * 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  livery = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.6, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2 });
  return livery;
}

/** A side-view plate: (z, y) outline, from x0 to x1. */
const plate = (pts: P[], x0: number, x1: number, holes: P[][] = []): THREE.BufferGeometry =>
  side(pts.map(([z, y]) => [-z, y] as P), x0, x1, 0, 0, 1, holes.map((h) => h.map(([z, y]) => [-z, y] as P)));

export function breachTruck(): BreachTruckRig {
  const group = new THREE.Group();
  const k = new Kit();
  const hull = std(0x46525d, 0.5, 0.22);
  const hullDark = std(0x333c45, 0.55, 0.25);
  const trim = std(0x1d2126, 0.6, 0.3);
  const steel = std(0x7a838c, 0.42, 0.55);
  const rubber = std(0x131416, 0.92);
  const black = std(0x0c0d0f, 0.9);
  const glass = std(0x22303a, 0.12, 0.35, { emissive: 0x0b141b, emissiveIntensity: 0.8 });
  const lining = std(0x2c333a, 0.85);
  const canvas = std(0x3a3f35, 0.95);

  /** A flat plate laid from (zA, yA) to (zB, yB) across the body, its top face on the line. */
  const slab = (zA: number, yA: number, zB: number, yB: number, w: number, t: number, m: THREE.Material, x = 0, lift = 0): void => {
    const len = Math.hypot(zB - zA, yB - yA);
    const a = Math.atan2(yB - yA, zB - zA);
    const n = lift - t / 2;
    k.box(w, t, len, m, x, (yA + yB) / 2 + Math.abs(Math.cos(a)) * n, (zA + zB) / 2 - Math.sin(a) * Math.sign(Math.cos(a)) * n, -a);
  };

  // ------------------------------------------------------------- the body
  const arch = (zc: number): P[] => {
    const a0 = Math.asin((SILL - WHEEL_R) / ARCH);
    return Array.from({ length: 15 }, (_, i) => {
      const a = a0 + ((Math.PI - 2 * a0) * i) / 14;
      return [zc + ARCH * Math.cos(a), WHEEL_R + ARCH * Math.sin(a)] as P;
    });
  };
  const outline: P[] = [
    [REAR, SILL], [REAR, 2.4], [REAR + 0.1, ROOF], [1.25, ROOF], [1.9, 1.74], [2.98, 1.54], [NOSE, 1.42], [NOSE, 0.74], [2.98, SILL],
    ...arch(FRONT_AXLE), ...arch(REAR_AXLE)
  ];
  const doorHole: P[] = [[DOOR[0], SILL + 0.04], [DOOR[0], DOOR_TOP], [DOOR[1], DOOR_TOP], [DOOR[1], SILL + 0.04]];
  k.add(plate(outline, -HW, -HW + 0.08), hull);
  k.add(plate(outline, HW - 0.08, HW, [doorHole]), hull);

  const inW = HW * 2 - 0.16;
  // Bonnet with a raised centre and louvres, the nose, the screen's frame
  slab(1.9, 1.74, 2.98, 1.54, inW, 0.06, hull);
  slab(2.05, 1.745, 2.9, 1.585, 1.5, 0.07, hull, 0, 0.035);
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) k.box(0.34, 0.018, 0.035, trim, s * 0.42, 1.755 - i * 0.0165, 2.2 + i * 0.088, 0.55);
  k.box(inW, 0.72, 0.06, hullDark, 0, 1.08, NOSE - 0.03);
  slab(2.96, 1.55, NOSE, 1.41, inW, 0.05, hull);
  slab(1.9, 1.74, 1.25, ROOF, inW, 0.07, hull);
  // Grille: a recess with thick slats
  k.box(1.24, 0.54, 0.03, black, 0, 1.12, NOSE + 0.005);
  for (let i = 0; i < 6; i++) k.box(1.24, 0.045, 0.06, hull, 0, 0.9 + i * 0.09, NOSE + 0.03, 0.45);
  k.box(0.07, 0.6, 0.08, hull, 0, 1.12, NOSE + 0.03);
  for (const s of [-1, 1]) k.box(0.05, 0.62, 0.09, hull, s * 0.645, 1.12, NOSE + 0.03);

  // Windscreen: two thick panes, bars across them, a sun visor over the lot, wipers
  {
    const dz = ROOF - 1.74;
    const dl = 1.9 - 1.25;
    const len = Math.hypot(dz, dl);
    const rx = Math.atan2(dz, dl); // (the pane's own up runs up the slope)
    const on = (u: number, out: number): [number, number] => [1.74 + (dz * u) / 1 + (dl / len) * out, 1.9 - dl * u + (dz / len) * out];
    for (const s of [-1, 1]) {
      const [y, z] = on(0.5, 0.012);
      k.box(0.98, 0.05, len * 0.68, glass, s * 0.55, y, z, rx);
      for (const e of [0.14, 0.86]) {
        const [fy, fz] = on(e, 0.02);
        k.box(1.08, 0.07, 0.06, hullDark, s * 0.55, fy, fz, rx);
      }
      for (const fx of [0.04, 1.06]) k.box(0.06, 0.07, len * 0.78, hullDark, s * fx, y + 0.008, z + 0.006, rx);
      for (let i = 0; i < 5; i++) k.box(0.014, 0.014, len * 0.74, trim, s * (0.2 + i * 0.175), y + 0.05, z + 0.05, rx);
      const [wy, wz] = on(0.26, 0.07);
      k.box(0.6, 0.014, 0.02, black, s * 0.52, wy, wz, rx, s * 0.24);
    }
    k.box(inW + 0.1, 0.03, 0.28, hullDark, 0, ROOF - 0.0, 1.32, 0.2);
  }

  // Roof with the hatch cut in it
  {
    const s = new THREE.Shape([new THREE.Vector2(-HW + 0.02, REAR + 0.08), new THREE.Vector2(HW - 0.02, REAR + 0.08), new THREE.Vector2(HW - 0.02, 1.27), new THREE.Vector2(-HW + 0.02, 1.27)]);
    const h = new THREE.Path();
    h.absarc(0, HATCH_Z, HATCH_R, 0, Math.PI * 2, true);
    s.holes.push(h);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false, curveSegments: 20 }).rotateX(Math.PI / 2);
    k.add(g, hull, 0, ROOF, 0);
  }
  // Floor, the wall behind the cab, the back
  k.box(inW, 0.06, 4.2, lining, 0, SILL, -0.9);
  k.box(inW, ROOF - SILL - 0.06, 0.06, lining, 0, (ROOF + SILL) / 2 - 0.03, 0.62);
  k.box(inW, ROOF - SILL - 0.02, 0.07, hull, 0, (ROOF + SILL) / 2 - 0.02, REAR + 0.035);
  // Behind the wheels: dark, so an arch isn't a hole into the cab
  for (const s of [-1, 1]) {
    for (const z of [FRONT_AXLE, REAR_AXLE]) {
      k.box(0.03, 0.72, 1.4, black, s * 0.86, 0.92, z);
      k.box(0.36, 0.03, 1.4, black, s * 1.02, 1.24, z);
    }
    // The arches' lips
    for (const z of [FRONT_AXLE, REAR_AXLE]) k.add(new THREE.TorusGeometry(ARCH + 0.015, 0.045, 6, 22, Math.PI).rotateY(Math.PI / 2), trim, s * (HW + 0.02), WHEEL_R, z);
  }

  // ---- The flanks: shut lines, hinges, handles, slit windows, gun ports, bolts, steps
  for (const s of [-1, 1]) {
    const x = s * (HW + 0.004);
    const line = (z0: number, y0: number, z1: number, y1: number): void => {
      k.box(0.008, Math.max(0.016, Math.abs(y1 - y0)), Math.max(0.016, Math.abs(z1 - z0)), black, x, (y0 + y1) / 2, (z0 + z1) / 2);
    };
    // The cab door
    line(0.58, 0.72, 0.58, 2.36);
    line(1.42, 1.3, 1.42, 2.2);
    line(0.58, 2.36, 1.3, 2.36);
    line(0.58, 0.72, 1.42, 0.72);
    k.box(0.05, 0.44, 0.66, hullDark, s * (HW + 0.02), 2.0, 0.98);
    k.box(0.05, 0.34, 0.56, glass, s * (HW + 0.03), 2.0, 0.98);
    k.box(0.04, 0.03, 0.2, trim, s * (HW + 0.03), 1.5, 0.74);
    for (const y of [1.05, 2.12]) k.cyl(0.028, 0.028, 0.16, trim, s * (HW + 0.02), y, 1.44, 0, 0, 0, 8);
    // Armoured slits with a port under each
    for (const z of [-2.5, -1.45]) {
      k.box(0.06, 0.32, 0.62, hullDark, s * (HW + 0.015), 2.08, z);
      k.box(0.06, 0.2, 0.5, glass, s * (HW + 0.026), 2.08, z);
      k.cyl(0.075, 0.075, 0.05, hullDark, s * (HW + 0.02), 1.82, z, 0, 0, Math.PI / 2, 14);
      k.cyl(0.04, 0.04, 0.06, black, s * (HW + 0.025), 1.82, z, 0, 0, Math.PI / 2, 12);
    }
    // Seams of the plating, and its bolts
    for (const z of [-0.95, 0.5]) k.box(0.02, ROOF - 0.75, 0.05, hullDark, s * (HW + 0.004), (ROOF + 0.7) / 2, z);
    for (let i = 0; i < 9; i++) for (const z of [-0.95, 0.5]) k.cyl(0.013, 0.013, 0.014, steel, s * (HW + 0.018), 0.78 + i * 0.2, z, 0, 0, Math.PI / 2, 6);
    k.box(0.03, 0.05, 4.1, hullDark, s * (HW + 0.01), 2.36, -0.92);
    // Running board on brackets, tread on it
    k.box(0.24, 0.045, 2.35, trim, s * (HW + 0.12), 0.5, 0.35);
    for (let i = 0; i < 9; i++) k.box(0.2, 0.012, 0.03, steel, s * (HW + 0.12), 0.527, -0.65 + i * 0.25);
    for (const z of [-0.6, 0.35, 1.3]) k.box(0.2, 0.12, 0.05, trim, s * (HW + 0.02), 0.56, z);
    // Mirror on its arm, a grab rail by the cab
    k.cyl(0.013, 0.013, 0.3, trim, s * (HW + 0.14), 1.86, 1.62, 0, 0, Math.PI / 2, 6);
    k.round(0.05, 0.34, 0.2, 0.02, trim, s * (HW + 0.3), 1.92, 1.62);
    k.cyl(0.014, 0.014, 0.7, steel, s * (HW + 0.05), 1.62, 0.5, 0, 0, 0, 6);
    // Livery, aft of the door
    const l = new THREE.Mesh(new THREE.PlaneGeometry(1.98, 0.34), liveryMat());
    l.position.set(s * (HW + 0.012), 1.5, -1.97);
    l.rotation.y = (s * Math.PI) / 2;
    group.add(l);
    // Lamps down the side
    for (const z of [-2.85, 1.72]) k.box(0.02, 0.05, 0.09, std(0xb86a10, 0.4, 0, { emissive: 0xff8a1a, emissiveIntensity: 0.7 }), s * (HW + 0.012), 1.34, z);
  }
  k.cyl(0.05, 0.05, 1.5, steel, -(HW + 0.09), 1.75, -2.98, 0, 0, 0, 10); // exhaust, up the back corner
  k.cyl(0.065, 0.065, 0.8, trim, -(HW + 0.09), 1.5, -2.98, 0, 0, 0, 10);

  // ---- The nose: headlamps in cages, the ram bar on its frame, a winch, tow eyes
  const lens = std(0xfff6dc, 0.3, 0, { emissive: 0xfff0c8, emissiveIntensity: 2.6 });
  for (const s of [-1, 1]) {
    k.cyl(0.17, 0.17, 0.09, trim, s * 0.92, 1.16, NOSE + 0.03, Math.PI / 2, 0, 0, 20);
    k.cyl(0.14, 0.14, 0.03, lens, s * 0.92, 1.16, NOSE + 0.07, Math.PI / 2, 0, 0, 20);
    k.box(0.02, 0.34, 0.02, trim, s * 0.92, 1.16, NOSE + 0.11);
    for (const y of [1.09, 1.23]) k.box(0.34, 0.016, 0.02, trim, s * 0.92, y, NOSE + 0.11);
    k.box(0.16, 0.06, 0.04, std(0xc06a10, 0.4, 0, { emissive: 0xff8a1a, emissiveIntensity: 1.1 }), s * 0.92, 0.9, NOSE + 0.02);
    // Ram bar frame: uprights off the chassis, raked back at the top
    k.box(0.11, 0.86, 0.13, trim, s * 0.5, 0.92, NOSE + 0.24);
    k.box(0.11, 0.34, 0.12, trim, s * 0.5, 1.46, NOSE + 0.18, -0.4);
    k.box(0.1, 0.12, 0.34, trim, s * 0.5, 0.62, NOSE + 0.08);
    k.add(new THREE.TorusGeometry(0.06, 0.02, 6, 12), std(0x9a2a1c, 0.5, 0.3), s * 0.82, 0.5, NOSE + 0.32, 0, Math.PI / 2, 0);
  }
  k.round(2.72, 0.36, 0.2, 0.05, trim, 0, 0.7, NOSE + 0.26);
  k.box(2.62, 0.2, 0.03, steel, 0, 0.7, NOSE + 0.37); // worn bright along the front
  for (const s of [-1, 1]) k.round(0.3, 0.34, 0.2, 0.05, trim, s * 1.37, 0.7, NOSE + 0.13, 0, s * 0.75, 0);
  for (const y of [1.04, 1.32]) k.cyl(0.045, 0.045, 1.5, trim, 0, y, NOSE + 0.27, 0, 0, Math.PI / 2, 10);
  k.cyl(0.07, 0.07, 0.5, steel, 0, 0.94, NOSE + 0.2, 0, 0, Math.PI / 2, 12);

  // ---- Underneath
  k.box(1.0, 0.2, 5.8, black, 0, 0.46, 0);
  for (const z of [FRONT_AXLE, REAR_AXLE]) {
    k.cyl(0.07, 0.07, 2.1, black, 0, WHEEL_R, z, 0, 0, Math.PI / 2, 8);
    k.add(new THREE.SphereGeometry(0.17, 10, 8), black, 0, WHEEL_R, z);
  }

  // ---- The back: two doors, the spare, lamps, a step
  k.box(0.02, 1.6, 0.012, black, 0, 1.5, REAR - 0.006);
  for (const s of [-1, 1]) {
    k.box(0.44, 0.24, 0.05, hullDark, s * 0.62, 2.1, REAR - 0.01);
    k.box(0.34, 0.15, 0.05, glass, s * 0.62, 2.1, REAR - 0.02);
    for (const y of [0.9, 1.5, 2.2]) k.cyl(0.025, 0.025, 0.14, trim, s * 1.16, y, REAR - 0.02, 0, 0, 0, 8);
    k.box(0.1, 0.26, 0.04, std(0x5a0f0c, 0.4, 0, { emissive: 0xff2416, emissiveIntensity: 0.9 }), s * 1.16, 1.15, REAR - 0.02);
  }
  k.box(2.4, 0.12, 0.3, trim, 0, 0.5, REAR - 0.1);
  k.cyl(0.42, 0.42, 0.24, rubber, -0.55, 1.36, REAR - 0.16, Math.PI / 2, 0, 0, 24);
  k.cyl(0.2, 0.2, 0.26, steel, -0.55, 1.36, REAR - 0.16, Math.PI / 2, 0, 0, 16);
  for (const s of [-1, 1]) k.box(0.035, 1.7, 0.035, steel, 0.62 + s * 0.17, 1.6, REAR - 0.1);
  for (let i = 0; i < 6; i++) k.cyl(0.013, 0.013, 0.34, steel, 0.62, 0.85 + i * 0.28, REAR - 0.1, 0, 0, Math.PI / 2, 6);

  // ---- On the roof: the lightbar, spots, a rack with kit strapped in it, aerials, a vent
  k.box(1.7, 0.05, 0.3, trim, 0, ROOF + 0.05, 0.92);
  const lamp = (c: number, e: number): THREE.Material => std(c, 0.25, 0, { emissive: e, emissiveIntensity: 1.7 });
  for (const [x, w, m] of [
    [-0.62, 0.42, lamp(0x16306a, 0x2b62ff)], [-0.22, 0.32, lamp(0x16306a, 0x2b62ff)], [0.22, 0.32, lamp(0x6a1616, 0xff2f2b)], [0.62, 0.42, lamp(0x6a1616, 0xff2f2b)]
  ] as const) k.round(w, 0.11, 0.24, 0.035, m, x, ROOF + 0.13, 0.92);
  for (const s of [-1, 1]) {
    k.cyl(0.09, 0.07, 0.12, trim, s * 1.05, ROOF + 0.12, 1.02, Math.PI / 2, 0, 0, 14);
    k.cyl(0.08, 0.08, 0.015, lens, s * 1.05, ROOF + 0.12, 1.085, Math.PI / 2, 0, 0, 14);
    k.box(0.03, 0.08, 0.03, trim, s * 1.05, ROOF + 0.04, 1.02);
    k.cyl(0.018, 0.018, 1.7, trim, s * 1.12, ROOF + 0.17, -2.05, Math.PI / 2, 0, 0, 6);
    for (const z of [-2.85, -2.05, -1.25]) k.cyl(0.014, 0.014, 0.17, trim, s * 1.12, ROOF + 0.085, z, 0, 0, 0, 6);
  }
  k.round(0.85, 0.24, 0.5, 0.05, canvas, -0.5, ROOF + 0.12, -2.5, 0, 0.06, 0);
  k.round(0.7, 0.2, 0.46, 0.03, std(0x2b3a2a, 0.8), 0.5, ROOF + 0.1, -2.5, 0, -0.04, 0);
  for (const x of [-0.75, -0.3]) k.box(0.05, 0.26, 0.53, trim, x, ROOF + 0.125, -2.5, 0, 0.06, 0);
  k.cyl(0.13, 0.15, 0.1, hullDark, 0.75, ROOF + 0.05, 0.2, 0, 0, 0, 14);
  for (const [x, h] of [[-1.0, 0.75], [1.0, 0.6]] as const) k.cyl(0.004, 0.009, h, black, x, ROOF + h / 2, -1.12, -0.16, 0, 0, 5);

  // ---- The bay: benches, a rail, a net of kit, the gunner's step, a lamp
  for (const s of [-1, 1]) {
    k.box(0.38, 0.06, s > 0 ? 1.9 : 3.2, lining, s * 0.98, 1.1, s > 0 ? -1.95 : -1.3);
    k.box(0.05, 0.4, s > 0 ? 1.9 : 3.2, canvas, s * 1.15, 1.4, s > 0 ? -1.95 : -1.3);
  }
  k.cyl(0.02, 0.02, 3.2, steel, -0.75, ROOF - 0.2, -1.2, Math.PI / 2, 0, 0, 8);
  k.box(0.62, 0.05, 0.62, steel, 0, 1.66, HATCH_Z + 0.1);
  for (const [x, z] of [[-0.28, -0.18], [0.28, -0.18], [-0.28, 0.38], [0.28, 0.38]]) k.box(0.045, 1.0, 0.045, steel, x, 1.14, HATCH_Z + z);
  k.box(0.3, 0.04, 0.16, std(0x1b1f24, 0.5, 0, { emissive: 0xffd9a8, emissiveIntensity: 1.2 }), -0.6, ROOF - 0.1, -1.7);
  const bayLight = new THREE.PointLight(0xffd2a0, 2.2, 3.4, 2);
  bayLight.position.set(-0.4, ROOF - 0.35, -0.9);
  group.add(bayLight);
  k.build(group);

  // ------------------------------------------------------------- wheels
  const wheels: THREE.Group[] = [];
  for (const z of [FRONT_AXLE, REAR_AXLE])
    for (const s of [-1, 1]) {
      const w = new THREE.Group();
      w.position.set(s * 1.13, WHEEL_R, z);
      const q = new Kit();
      q.cyl(WHEEL_R - 0.03, WHEEL_R - 0.03, 0.32, rubber, 0, 0, 0, 0, 0, Math.PI / 2, 28);
      for (let i = 0; i < 22; i++) {
        const a = (i / 22) * Math.PI * 2;
        for (const o of [-1, 1]) q.box(0.15, 0.05, 0.075, rubber, o * 0.085, Math.cos(a + o * 0.07) * (WHEEL_R - 0.022), Math.sin(a + o * 0.07) * (WHEEL_R - 0.022), a + o * 0.07, o * 0.25, 0);
      }
      q.add(new THREE.TorusGeometry(0.36, 0.045, 8, 28).rotateY(Math.PI / 2), rubber, s * 0.135, 0, 0);
      q.cyl(0.29, 0.29, 0.02, trim, s * 0.15, 0, 0, 0, 0, Math.PI / 2, 24);
      q.add(new THREE.TorusGeometry(0.285, 0.022, 6, 28).rotateY(Math.PI / 2), hullDark, s * 0.165, 0, 0);
      q.cyl(0.11, 0.14, 0.07, hullDark, s * 0.18, 0, 0, 0, 0, -s * Math.PI / 2, 16);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        q.cyl(0.018, 0.018, 0.04, steel, s * 0.17, Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0, 0, Math.PI / 2, 6);
        q.cyl(0.032, 0.032, 0.012, black, s * 0.162, Math.cos(a + 0.39) * 0.235, Math.sin(a + 0.39) * 0.235, 0, 0, Math.PI / 2, 10);
      }
      q.build(w);
      group.add(w);
      wheels.push(w);
    }

  // --------------------------------------------------------- the side door
  const doorPivot = new THREE.Group();
  doorPivot.position.set(HW + 0.01, SILL + 0.05, DOOR[1] - 0.01);
  group.add(doorPivot);
  {
    const d = new Kit();
    const dw = DOOR[1] - DOOR[0] - 0.03;
    const dh = DOOR_TOP - SILL - 0.07;
    d.box(0.07, dh, dw, hull, 0, dh / 2, -dw / 2);
    d.box(0.012, dh - 0.1, dw - 0.1, lining, -0.04, dh / 2, -dw / 2);
    d.box(0.03, 0.4, 0.6, hullDark, 0.035, dh - 0.36, -dw / 2);
    d.box(0.1, 0.28, 0.48, glass, 0.0, dh - 0.36, -dw / 2);
    d.box(0.04, 0.035, 0.22, steel, 0.055, 0.86, -dw + 0.2);
    d.box(0.03, 0.03, dw - 0.2, hullDark, 0.04, 0.3, -dw / 2);
    d.cyl(0.013, 0.013, 0.5, steel, -0.08, 0.95, -dw + 0.16, 0, 0, 0, 6);
    for (const y of [0.25, dh / 2, dh - 0.25]) d.cyl(0.03, 0.03, 0.16, trim, 0.03, y, 0.01, 0, 0, 0, 8);
    d.build(doorPivot);
  }
  // The step under it, folded down
  {
    const st = new Kit();
    st.box(0.36, 0.04, 0.95, steel, HW + 0.24, 0.32, (DOOR[0] + DOOR[1]) / 2);
    for (const z of [DOOR[0] + 0.15, DOOR[1] - 0.15]) st.box(0.03, 0.2, 0.05, trim, HW + 0.16, 0.42, z);
    st.build(group);
  }

  // ------------------------------------------------- the gun, on its ring
  const gunYaw = new THREE.Group();
  gunYaw.position.set(0, ROOF, HATCH_Z);
  group.add(gunYaw);
  const gm = std(0x1b1d20, 0.45, 0.45);
  const gmWorn = std(0x3b3f44, 0.38, 0.6);
  {
    const r = new Kit();
    r.add(new THREE.TorusGeometry(HATCH_R + 0.05, 0.05, 8, 32).rotateX(Math.PI / 2), trim, 0, 0.05, 0);
    r.add(new THREE.TorusGeometry(HATCH_R + 0.05, 0.022, 6, 32).rotateX(Math.PI / 2), steel, 0, 0.1, 0);
    for (let i = 0; i < 12; i++) r.cyl(0.014, 0.014, 0.03, steel, Math.cos(i * 0.524) * 0.61, 0.03, Math.sin(i * 0.524) * 0.61, 0, 0, 0, 6);
    // The lid, thrown back behind him, and the pad on its inside
    r.cyl(0.5, 0.5, 0.045, hull, 0, 0.36, 0.78, 1.22, 0, 0, 24);
    r.cyl(0.42, 0.42, 0.03, canvas, 0, 0.375, 0.74, 1.22, 0, 0, 20);
    r.box(0.3, 0.05, 0.12, trim, 0, 0.08, 0.6);
    // The gun's post, out on the front of the ring
    r.box(0.26, 0.07, 0.26, trim, 0, 0.08, -0.58);
    r.cyl(0.045, 0.06, 0.24, gmWorn, 0, 0.22, -0.58, 0, 0, 0, 12);
    r.build(gunYaw);
  }
  const gunMount = new THREE.Group();
  gunMount.position.set(0, 0.44, -0.58);
  gunYaw.add(gunMount);
  const handle = new THREE.Group();
  {
    const g = new Kit();
    // Cradle, receiver, its cover and feed, back plate
    for (const s of [-1, 1]) g.box(0.02, 0.18, 0.2, gmWorn, s * 0.085, -0.06, 0);
    g.round(0.13, 0.17, 0.66, 0.012, gm, 0, 0.02, 0.02);
    g.box(0.115, 0.035, 0.36, gmWorn, 0, 0.12, -0.04);
    g.box(0.03, 0.03, 0.06, gm, 0, 0.15, 0.1);
    g.box(0.145, 0.19, 0.03, gmWorn, 0, 0.02, 0.36);
    // Jacket with its vents, the long barrel, the flash hider, the front sight
    g.cyl(0.05, 0.05, 0.36, gm, 0, 0.04, -0.48, Math.PI / 2, 0, 0, 14);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) {
      const a = (j / 6) * Math.PI * 2;
      g.cyl(0.013, 0.013, 0.006, black, Math.cos(a) * 0.05, 0.04 + Math.sin(a) * 0.05, -0.36 - i * 0.075, 0, 0, a - Math.PI / 2, 8);
    }
    g.cyl(0.021, 0.026, 0.78, gm, 0, 0.04, -1.02, Math.PI / 2, 0, 0, 12);
    g.cyl(0.034, 0.027, 0.13, gmWorn, 0, 0.04, -1.43, Math.PI / 2, 0, 0, 12);
    g.box(0.008, 0.05, 0.02, gm, 0, 0.11, -0.62);
    g.box(0.05, 0.05, 0.008, gm, 0, 0.17, 0.2);
    // Spades: two grips on a yoke, the trigger between them
    g.box(0.24, 0.028, 0.035, gmWorn, 0, 0.09, 0.42);
    g.box(0.24, 0.028, 0.035, gmWorn, 0, -0.07, 0.42);
    for (const s of [-1, 1]) g.cyl(0.02, 0.022, 0.17, rubber, s * 0.11, 0.01, 0.44, 0, 0, 0, 10);
    g.box(0.05, 0.06, 0.012, steel, 0, 0.01, 0.39);
    // Ammunition: a can in its tray, a belt over the lip and in at the feed, one to go out the other side
    const olive = std(0x3c452c, 0.75, 0.1);
    g.round(0.18, 0.2, 0.32, 0.01, olive, 0.25, -0.08, -0.02);
    g.box(0.2, 0.02, 0.34, gm, 0.25, -0.19, -0.02);
    const brass = std(0xb98a3c, 0.35, 0.75);
    for (let i = 0; i < 11; i++) {
      const u = i / 10;
      const x = 0.27 - 0.2 * u;
      const y = 0.03 + Math.sin(u * Math.PI * 0.62) * 0.11;
      g.cyl(0.011, 0.011, 0.1, brass, x, y, 0.0, Math.PI / 2, 0, 0, 7);
      g.cyl(0.002, 0.009, 0.035, std(0x8a5a30, 0.4, 0.6), x, y, -0.066, -Math.PI / 2, 0, 0, 7);
    }
    // The shield: two plates either side of the gun, wings swept back, a thick window to look through
    for (const s of [-1, 1]) {
      g.box(0.34, 0.36, 0.025, hull, s * 0.27, -0.04, -0.5);
      g.box(0.24, 0.36, 0.025, hull, s * 0.545, -0.04, -0.42, 0, -s * 0.6, 0);
      g.box(0.36, 0.03, 0.04, hullDark, s * 0.27, 0.14, -0.5);
      for (const y of [-0.17, -0.04, 0.09]) g.cyl(0.012, 0.012, 0.04, steel, s * 0.4, y, -0.5, Math.PI / 2, 0, 0, 6);
      g.box(0.02, 0.05, 0.3, gmWorn, s * 0.11, -0.1, -0.35);
    }
    g.box(0.2, 0.08, 0.025, hull, 0, -0.15, -0.5);
    g.build(gunMount);
    // The cocking handle, on its right side
    handle.position.set(0.085, 0.03, -0.12);
    const h = new Kit();
    h.cyl(0.012, 0.012, 0.09, steel, 0.045, 0, 0, 0, 0, Math.PI / 2, 8);
    h.add(new THREE.SphereGeometry(0.022, 10, 8), rubber, 0.095, 0, 0);
    h.build(handle);
    gunMount.add(handle);
  }

  // ----------------------------------------------------------- headlights
  const beams = new THREE.Group();
  beams.visible = false;
  {
    const LEN = 5;
    const cone = new THREE.CylinderGeometry(0.8, 0.13, LEN, 28, 6, true).rotateX(Math.PI / 2).translate(0, 0, LEN / 2);
    const pos = cone.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const f = Math.pow(Math.max(0, 1 - pos.getZ(i) / LEN), 1.6);
      col.set([f, f * 0.93, f * 0.74], i * 3);
    }
    cone.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const halo = document.createElement('canvas');
    halo.width = halo.height = 64;
    const c = halo.getContext('2d')!;
    const gr = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,244,214,1)');
    gr.addColorStop(0.25, 'rgba(255,232,180,0.45)');
    gr.addColorStop(1, 'rgba(255,220,150,0)');
    c.fillStyle = gr;
    c.fillRect(0, 0, 64, 64);
    const glow = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(halo), transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(cone, mat);
      m.position.set(s * 0.92, 1.16, NOSE + 0.1);
      m.rotation.set(0.06, s * 0.05, 0);
      m.userData.fx = true;
      beams.add(m);
      const sp = new THREE.Sprite(glow);
      sp.position.set(s * 0.92, 1.16, NOSE + 0.2);
      sp.scale.setScalar(1.1);
      beams.add(sp);
    }
  }
  group.add(beams);

  // ------------------------------------------------- bits of wall it wears
  const scars = new THREE.Group();
  scars.visible = false;
  {
    const c = new Kit();
    const stone = std(0x9b958a, 0.95);
    const stone2 = std(0x7f7a71, 0.95);
    const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
    const lump = new THREE.DodecahedronGeometry(0.5, 0);
    for (let i = 0; i < 26; i++) {
      const z = rnd(1.95, 2.95);
      const s = 0.05 + Math.random() ** 2 * 0.2;
      c.add(lump, i % 2 ? stone : stone2, rnd(-1.1, 1.1), 1.74 - (z - 1.9) * 0.185 + s * 0.3, z, rnd(0, 3), rnd(0, 3), rnd(0, 3), s, s * 0.7, s * 1.2);
    }
    for (let i = 0; i < 14; i++) {
      const s = 0.04 + Math.random() ** 2 * 0.14;
      c.add(lump, i % 2 ? stone : stone2, rnd(-1.1, 1.1), ROOF + s * 0.3, rnd(0.1, 0.7), rnd(0, 3), rnd(0, 3), rnd(0, 3), s, s * 0.7, s);
    }
    // A stud and a bent length of bar caught in the ram bar
    c.box(0.05, 0.1, 1.1, std(0xa98a5c, 0.9), -0.2, 1.42, NOSE + 0.2, 0.2, 1.25, 0.1);
    c.cyl(0.011, 0.011, 1.3, std(0x6b4a35, 0.8, 0.3), 0.5, 1.62, NOSE + 0.05, 0.4, 0.2, 1.1, 6);
    // Dust over the bonnet
    const dust = new THREE.MeshStandardMaterial({ color: 0xb5afa4, roughness: 1, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    c.box(2.36, 0.004, 1.06, dust, 0, 1.655, 2.44, 0.183);
    c.build(scars);
  }
  group.add(scars);

  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.Box3 => new THREE.Box3(V(x0, y0, z0), V(x1, y1, z1));
  return {
    group, doorPivot, gunMount, gunYaw,
    doorMouth: V(HW + 0.85, 0, (DOOR[0] + DOOR[1]) / 2),
    roofY: ROOF,
    bounds: { hw: HW + 0.12, z0: REAR - 0.25, z1: NOSE + 0.39, top: ROOF },
    solids: [
      box(-HW, 0, REAR, HW, SILL + 0.03, 0.6),
      box(-HW, 0, 0.6, HW, ROOF, 1.6),
      box(-HW, 0, 1.6, HW, 1.65, NOSE + 0.38),
      box(-HW, SILL, REAR, -HW + 0.12, ROOF, 0.6),
      box(HW - 0.12, SILL, REAR, HW, ROOF, 0.6),
      box(-HW, SILL, REAR, HW, ROOF, REAR + 0.12),
      box(-HW, ROOF - 0.14, REAR, HW, ROOF, HATCH_Z - HATCH_R),
      box(-HW, ROOF - 0.14, HATCH_Z + HATCH_R, HW, ROOF, 0.6),
      box(-HW, ROOF - 0.14, HATCH_Z - HATCH_R, -HATCH_R, ROOF, HATCH_Z + HATCH_R),
      box(HATCH_R, ROOF - 0.14, HATCH_Z - HATCH_R, HW, ROOF, HATCH_Z + HATCH_R)
    ],
    gunnerUp: 1.69,
    gunnerDown: 0.72,
    grips: [V(0.11, 0.01, 0.44), V(-0.11, 0.01, 0.44)],
    handle,
    muzzle: V(0, 0.04, -1.55),
    wheels, wheelR: WHEEL_R, beams, scars
  };
}
