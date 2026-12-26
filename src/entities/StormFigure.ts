import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * People out in the sandstorm who have to do what the level's rig can't: a
 * child, and an old woman, thrown about by the wind. Each is a small skeleton
 * of their own size, and one of the game's own people is hung on it (see
 * StormBody). Forward is -z; every joint at zero has the arms and legs hanging
 * straight down.
 */

const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

export type Joint = 'hips' | 'torso' | 'head' | 'armL' | 'foreL' | 'handL' | 'armR' | 'foreR' | 'handR' | 'thighL' | 'shinL' | 'footL' | 'thighR' | 'shinR' | 'footR';
const JOINTS: Joint[] = ['hips', 'torso', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const PARENT: (Joint | null)[] = [null, 'hips', 'torso', 'torso', 'armL', 'foreL', 'torso', 'armR', 'foreR', 'hips', 'thighL', 'shinL', 'hips', 'thighR', 'shinR'];
export interface FigureLook {
  /** Heights off the ground, stood up: hips, neck. */
  hip: number;
  neck: number;
  shoulder: number;
  hipW: number;
  upper: number;
  fore: number;
  /** How thickset: 1 is the grown-up. */
  girth: number;
}

export const DAD: FigureLook = {
  hip: 0.92, neck: 1.45, shoulder: 0.18, hipW: 0.09, upper: 0.28, fore: 0.25, girth: 1
};
export const KID: FigureLook = {
  hip: 0.47, neck: 0.77, shoulder: 0.105, hipW: 0.056, upper: 0.165, fore: 0.145, girth: 0.63
};
export const GRANNY: FigureLook = {
  hip: 0.8, neck: 1.27, shoulder: 0.155, hipW: 0.085, upper: 0.245, fore: 0.22, girth: 0.98
};

export class StormFigure {
  readonly root = new THREE.Group();
  readonly j = {} as Record<Joint, THREE.Bone>;

  constructor(readonly look: FigureLook) {
    const L = look;
    const S = L.girth;
    // ---- The joints
    const at = {} as Record<Joint, THREE.Vector3>;
    at.hips = V(0, L.hip, 0);
    at.torso = V(0, L.hip + 0.06 * S, 0);
    at.head = V(0, L.neck, 0);
    const ankle = 0.075 * S;
    for (const [sd, x] of [['L', -1], ['R', 1]] as const) {
      const s = V(x * L.shoulder, L.neck - 0.055 * S, 0);
      const d = V(0, -1, 0);
      at[`arm${sd}`] = s;
      at[`fore${sd}`] = s.clone().addScaledVector(d, L.upper);
      at[`hand${sd}`] = s.clone().addScaledVector(d, L.upper + L.fore);
      at[`thigh${sd}`] = V(x * L.hipW, L.hip - 0.02, 0);
      at[`shin${sd}`] = V(x * L.hipW * 1.04, (L.hip - 0.02 + ankle) / 2 + 0.01, 0);
      at[`foot${sd}`] = V(x * L.hipW * 1.08, ankle, 0);
    }
    JOINTS.forEach((n, i) => {
      const b = (this.j[n] = new THREE.Bone());
      b.name = n;
      const p = PARENT[i];
      if (p) this.j[p].add(b);
      else this.root.add(b);
    });
    const place = (n: Joint, i: number): void => {
      const p = PARENT[i];
      this.j[n].position.copy(at[n]);
      if (p) this.j[n].position.sub(at[p]);
    };
    JOINTS.forEach(place);
    this.root.updateMatrixWorld(true);
    this.rest();
  }

  /** Everything hanging straight. */
  rest(): void {
    for (const n of JOINTS) this.j[n].rotation.set(0, 0, 0);
    this.j.hips.position.set(0, this.look.hip, 0);
    this.j.armL.rotation.z = -0.1;
    this.j.armR.rotation.z = 0.1;
  }

  /**
   * An arm reached out so the hand's at `to` (in the torso's frame), the elbow
   * off toward `pole`.
   */
  reach(sd: 'L' | 'R', to: THREE.Vector3, pole: THREE.Vector3): void {
    const a = this.j[`arm${sd}`], f = this.j[`fore${sd}`];
    const { upper: u, fore } = this.look;
    const l = fore + 0.055 * this.look.girth;
    const dir = to.clone().sub(a.position);
    const d = THREE.MathUtils.clamp(dir.length(), 0.08, u + l - 0.004);
    dir.normalize();
    const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
    const k = Math.acos(THREE.MathUtils.clamp((u * u + d * d - l * l) / (2 * u * d), -1, 1));
    const bend = Math.PI - Math.acos(THREE.MathUtils.clamp((u * u + l * l - d * d) / (2 * u * l), -1, 1));
    const down = dir.clone().multiplyScalar(Math.cos(k)).addScaledVector(p, Math.sin(k));
    const z = p.clone().multiplyScalar(Math.cos(k)).addScaledVector(dir, -Math.sin(k));
    const y = down.clone().negate();
    a.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
    f.rotation.set(bend, 0, 0);
  }

  jointWorld(n: Joint, out = V()): THREE.Vector3 {
    return out.setFromMatrixPosition(this.j[n].matrixWorld);
  }

}

/** A scarf's loose end, or anything else long and light, streaming off downwind from where it's tied. */
export class Streamer {
  readonly mesh: THREE.Mesh;
  private t = Math.random() * 9;
  private static readonly N = 16;

  constructor(private len: number, private width: number, colour: number, stripe: number) {
    const g = new THREE.PlaneGeometry(1, 1, Streamer.N, 1);
    const a = new THREE.Color(colour), b = new THREE.Color(stripe);
    const col: number[] = [];
    for (let k = 0; k < 2; k++) for (let i = 0; i <= Streamer.N; i++) (i % 4 === 3 ? b : a).toArray(col, col.length);
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }

  /** Tied at `at` (world); `k` how hard it's blowing. */
  update(dt: number, at: THREE.Vector3, k: number): void {
    this.t += dt;
    const p = this.mesh.geometry.attributes.position;
    const N = Streamer.N;
    let x = at.x, y = at.y, z = at.z;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const w = this.t * 13 - u * 8;
      const roll = 0.9 * Math.sin(w * 0.6 + 1);
      const hx = Math.sin(roll) * this.width * 0.5, hy = Math.cos(roll) * this.width * 0.5;
      p.setXYZ(i, x + hx, y + hy, z);
      p.setXYZ(i + N + 1, x - hx, y - hy, z);
      const s = this.len / N;
      const up = 0.5 * u * Math.sin(w) + (k - 0.9) * 0.5;
      const side = 0.45 * u * Math.sin(w * 0.73 + 2);
      const f = 1 / Math.hypot(1, up, side);
      x += s * side * f;
      y += s * up * f;
      z += s * f;
    }
    p.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Granny's wheelchair, electric. Its middle's on the ground between the back wheels; forward is -z. */
export function wheelchair(): { g: THREE.Group; wheels: THREE.Object3D[] } {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec4, roughness: 0.3, metalness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.85 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x7a1f2b, roughness: 0.9 });
  const parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (m: THREE.Material, q: THREE.BufferGeometry): void => {
    const n = q.index ? q.toNonIndexed() : q;
    parts.set(m, [...(parts.get(m) ?? []), n]);
  };
  const tube = (pts: [number, number, number][], r = 0.012, m: THREE.Material = steel): void => {
    const path = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(V(...pts[i - 1]), V(...pts[i])));
    add(m, new THREE.TubeGeometry(path as unknown as THREE.Curve<THREE.Vector3>, pts.length * 6, r, 7));
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, rx = 0): void => {
    const q = new THREE.BoxGeometry(w, h, d);
    q.rotateX(rx);
    q.translate(x, y, z);
    add(m, q);
  };
  for (const s of [-1, 1]) {
    const x = s * 0.235;
    // The side frame: handle, back post, seat rail, down the front to the footplate; armrest over it
    tube([[x, 0.98, 0.2], [x, 0.98, 0.09], [x, 0.46, 0.03], [x, 0.16, 0.02]]);
    tube([[x, 0.46, 0.03], [x, 0.46, -0.4], [x, 0.12, -0.52]]);
    tube([[x, 0.2, 0.02], [x, 0.2, -0.34], [x, 0.46, -0.34]]);
    tube([[x, 0.7, 0.06], [x, 0.7, -0.28], [x, 0.46, -0.3]]);
    tube([[x, 0.985, 0.11], [x, 0.985, 0.22]], 0.019, dark);
    box(0.055, 0.03, 0.3, x, 0.722, -0.12, dark);
    box(0.17, 0.015, 0.15, s * 0.13, 0.115, -0.57, dark, 0.12);
    // Castors
    const c = new THREE.TorusGeometry(0.07, 0.022, 8, 18);
    c.rotateY(Math.PI / 2);
    c.translate(x, 0.092, -0.36);
    add(dark, c);
    tube([[x, 0.2, -0.36], [x, 0.092, -0.36]], 0.01);
  }
  tube([[-0.235, 0.2, 0.0], [0.235, 0.46, 0.0]]);
  tube([[0.235, 0.2, 0.0], [-0.235, 0.46, 0.0]]);
  box(0.45, 0.05, 0.42, 0, 0.475, -0.18, cloth);
  box(0.45, 0.44, 0.035, 0, 0.74, 0.055, cloth, 0.1);
  // Its battery and motor, slung under the seat, and the stick on the right arm
  box(0.34, 0.16, 0.26, 0, 0.3, -0.12, dark);
  box(0.07, 0.04, 0.09, 0.235, 0.755, -0.24, dark);
  tube([[0.235, 0.77, -0.24], [0.235, 0.83, -0.25]], 0.009, dark);
  for (const [m, q] of parts) g.add(new THREE.Mesh(mergeGeometries(q.map((n) => {
    for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal') n.deleteAttribute(k);
    return n;
  }), false)!, m));
  const wheels: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const w = new THREE.Group();
    const tyre = new THREE.TorusGeometry(0.285, 0.018, 8, 40);
    const rim = [new THREE.TorusGeometry(0.265, 0.008, 6, 40), new THREE.TorusGeometry(0.235, 0.008, 6, 40).translate(0, 0, s * 0.045), new THREE.CylinderGeometry(0.028, 0.028, 0.07, 12).rotateX(Math.PI / 2)];
    for (let i = 0; i < 12; i++) rim.push(new THREE.CylinderGeometry(0.0028, 0.0028, 0.25, 4).translate(0, 0.14, 0).rotateZ((i * Math.PI) / 6));
    w.add(new THREE.Mesh(tyre, dark), new THREE.Mesh(mergeGeometries(rim.map((q) => q.toNonIndexed()), false)!, steel));
    // (turned to roll about the axle)
    for (const c of w.children) c.rotation.y = Math.PI / 2;
    w.position.set(s * 0.285, 0.303, 0.03);
    g.add(w);
    wheels.push(w);
  }
  return { g, wheels };
}
