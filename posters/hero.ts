import * as THREE from 'three';
import { V, Ravi, stillRavi, kit, type RaviPose } from './studio';
import * as paint from './paint';
import type { Still } from './cast';
import type { HandShape } from '../src/entities/RaviVisual';

/** Ravi for the one-sheet and the icon: the white suit after a long day, a cigar, and the pump gun over his shoulder. */
const FIST: HandShape = { fingers: [[52, 66, 30], [58, 72, 36], [62, 76, 38], [64, 78, 40]], thumb: [0.35, 0.5, 0.45] };

/** Down his front: one good soak low on his side, the rest thrown across him. */
const blood = (g: paint.G): void => {
  paint.soak(g, 0.13, 1.17, 0.05, 0.058, 8);
  ([[0.112, 0.17, 0.0075], [0.14, 0.24, 0.0085], [0.162, 0.1, 0.006]] as const).forEach(([x, l, w], i) => paint.run(g, x, 1.13, l, w, i + 21));
  paint.spatter(g, 0.12, 1.2, 2.2, 0.5, 0.9, 430, 0.0085, 6);
  paint.spatter(g, -0.05, 1.36, 0.5, 0.25, 1.4, 120, 0.0045, 19);
  paint.spatter(g, 0.1, 1.15, -1.7, 0.25, 0.9, 90, 0.005, 27);
};

/** His headset from the floor, in the frame of his head at rest: band over the top, a cup on each ear, the mic on its boom. */
function headset(): THREE.Group {
  const g = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.42 }), pad = new THREE.MeshStandardMaterial({ color: 0xe8301c, roughness: 0.5 });
  const cy = 1.612, cz = 0.0, rx = 0.093;
  const pts = Array.from({ length: 41 }, (_, i) => { const a = Math.PI * (i / 40); return V(Math.cos(a) * rx, cy + Math.sin(a) * 0.128, cz - 0.004); });
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.0085, 14), dark));
  for (const sd of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.039, 0.024, 40), dark);
    cup.rotation.z = (-sd * Math.PI) / 2;
    cup.position.set(sd * (rx + 0.004), cy - 0.004, cz);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.023, 0.023, 0.006, 40), pad);
    disc.rotation.z = Math.PI / 2;
    disc.position.set(sd * (rx + 0.018), cy - 0.004, cz);
    g.add(cup, disc);
  }
  const boom = new THREE.CatmullRomCurve3([V(0.1, 1.588, 0.012), V(0.106, 1.545, 0.05), V(0.084, 1.52, 0.1), V(0.046, 1.518, 0.128)]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(boom, 40, 0.0052, 12), dark));
  const mic = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.018, 8, 18), dark);
  mic.rotation.z = Math.PI / 2;
  mic.position.set(0.04, 1.518, 0.129);
  g.add(mic);
  return g;
}
/** Hang something on his head, given where it sits on him at rest. */
function wear(r: Ravi, o: THREE.Object3D): void {
  const head = r.rig.bones.get('head')!;
  const inv = new THREE.Matrix4();
  let found = false;
  r.root.traverse((q) => {
    const m = q as THREE.SkinnedMesh;
    if (found || !m.isSkinnedMesh) return;
    const i = m.skeleton.bones.indexOf(head);
    if (i < 0) return;
    inv.copy(m.skeleton.boneInverses[i]).multiply(m.bindMatrix);
    found = true;
  });
  inv.decompose(o.position, o.quaternion, o.scale);
  head.add(o);
}
export interface Carry { at: THREE.Vector3; aim: THREE.Vector3; up: THREE.Vector3; elbow: THREE.Vector3; pose?: Partial<RaviPose> }
export function hero(c: Carry | null, cigar = true, clean = false, calls = false, lean?: number[], dress: 'menu' | 'work' = 'menu'): Still {
  const r = new Ravi(dress);
  const q = new THREE.Quaternion();
  let right: RaviPose['r'] = { wrist: V(-0.27, 0.9, 0.05), along: V(-0.02, -1, 0.15), palm: V(1, 0, 0.1), elbow: V(-0.4, 0, -1) };
  if (c) {
    const z = c.aim.clone().normalize().negate();
    const y = c.up.clone().addScaledVector(z, -c.up.dot(z)).normalize();
    q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
    const f = (x: number, yy: number, zz: number): THREE.Vector3 => V(x, yy, zz).applyQuaternion(q);
    // Round the wrist of the stock, thumb over the top, palm to its right-hand side
    right = { wrist: c.at.clone().add(f(0.036, 0.05, 0.155)), along: f(-0.12, -0.55, -0.82), palm: f(-1, 0.1, 0), elbow: c.elbow, shape: FIST };
  }
  r.pose({
    lean: [0, 1, 2, 1, 0, -2], twist: [0, 2, 3, 3, -3, -5], roll: [0, 0, 1, 1, 0, 0],
    legs: { l: { ankle: V(0.19, 0.078, 0.2), knee: V(0.22, 0, 1), turn: 12 }, r: { ankle: V(-0.17, dress === 'work' ? 0.078 : 0.16, -0.24), knee: V(-0.2, 0, 1), turn: -12 } },
    r: right,
    l: { wrist: V(0.31, 0.92, 0.07), along: V(0.06, -1, 0.2), palm: V(-1, 0, 0.1), elbow: V(0.6, 0, -1), shape: kit.HAND.fist },
    ...c?.pose, ...(lean ? { lean } : {})
  });
  if (calls) wear(r, headset());
  let tip: THREE.Object3D | null = null;
  if (cigar) tip = r.smoke(V(0.014, 1.5465, 0.098), V(0.42, -0.1, 1));
  if (c) kit.withShotgun((g) => {
    const h = new THREE.Group();
    // (the model runs out along +X; everything here points down −Z)
    g.rotation.y = Math.PI / 2;
    h.add(g);
    h.quaternion.copy(q);
    h.position.copy(c.at);
    r.rig.root.add(h);
  });
  r.root.updateMatrixWorld(true);
  return { g: stillRavi(r, clean ? null : blood, clean), head: r.head().add(V(0, 0.07, 0)), f: 1, tip: tip?.getWorldPosition(V(0, 0, 0)) };
}
Object.assign((window as unknown as { P: object }).P, { hero });
