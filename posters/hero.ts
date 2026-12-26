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

export interface Carry { at: THREE.Vector3; aim: THREE.Vector3; up: THREE.Vector3; elbow: THREE.Vector3; pose?: Partial<RaviPose> }
export function hero(c: Carry | null, cigar = true, clean = false): Still {
  const r = new Ravi('menu');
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
    legs: { l: { ankle: V(0.19, 0.078, 0.2), knee: V(0.22, 0, 1), turn: 12 }, r: { ankle: V(-0.17, 0.16, -0.24), knee: V(-0.2, 0, 1), turn: -12 } },
    r: right,
    l: { wrist: V(0.31, 0.92, 0.07), along: V(0.06, -1, 0.2), palm: V(-1, 0, 0.1), elbow: V(0.6, 0, -1), shape: kit.HAND.fist },
    ...c?.pose
  });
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
