import * as THREE from 'three';

/**
 * CrowdLod — a crowd of the game's own people, each drawn only as finely as
 * he can be seen.
 *
 * A man is fifty thousand triangles, right down to his fingernails, and a
 * ring of fifty of them was most of what a frame cost, near enough whatever
 * the resolution. So past a couple of metres he's drawn from fewer of his own
 * vertices: each of his meshes gets a shorter list of triangles over the very
 * same vertex data. Everything that hangs off that data — his skin weights,
 * the faces he pulls, what's stained into his shirt — goes on working, and
 * there's nothing more on the GPU than the list. Anybody wholly out of the
 * picture isn't looked at at all: not drawn, and none of his hundred joints
 * worked out, which for a ring of them was longer than drawing it.
 */

/** Below this many triangles a mesh is left as it is. */
const SMALL = 400;
/** The grid the vertices are gathered on (m), at each step: his body's, and his face's and hands'. */
const CELLS: readonly [number, number][] = [
  [0.013, 0.009],
  [0.024, 0.015],
  [0.04, 0.024]
];
/** How far off (as a 74° view would have it) each step starts, and the slack so he doesn't flicker between two. */
const FROM = [2.1, 4.6, 9];
const SLACK = 0.25;
const FINE = /Face|Body_4/;

const still = (): void => {};

const made = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry[]>();

/** `g` again, its vertices the same and its triangles those left once every vertex in a cell is one of them. */
export function thinned(g: THREE.BufferGeometry, cell: number): THREE.BufferGeometry {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const n = pos.count;
  const cells = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    // (which way it faces, too: the two sides of something thin aren't the same place)
    const nx = nor ? nor.getX(i) : 0;
    const ny = nor ? nor.getY(i) : 0;
    const nz = nor ? nor.getZ(i) : 1;
    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);
    const f = ax > ay && ax > az ? (nx > 0 ? 0 : 1) : ay > az ? (ny > 0 ? 2 : 3) : nz > 0 ? 4 : 5;
    const k = `${Math.round(pos.getX(i) / cell)},${Math.round(pos.getY(i) / cell)},${Math.round(pos.getZ(i) / cell)},${f}`;
    const l = cells.get(k);
    if (l) l.push(i);
    else cells.set(k, [i]);
  }
  // The one nearest the middle of each stands for the rest
  const to = new Uint32Array(n);
  for (const l of cells.values()) {
    let x = 0;
    let y = 0;
    let z = 0;
    for (const i of l) {
      x += pos.getX(i);
      y += pos.getY(i);
      z += pos.getZ(i);
    }
    x /= l.length;
    y /= l.length;
    z /= l.length;
    let best = l[0];
    let bd = Infinity;
    for (const i of l) {
      const d = (pos.getX(i) - x) ** 2 + (pos.getY(i) - y) ** 2 + (pos.getZ(i) - z) ** 2;
      if (d < bd) [best, bd] = [i, d];
    }
    for (const i of l) to[i] = best;
  }
  const out = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(g.attributes)) out.setAttribute(k, a);
  out.morphAttributes = g.morphAttributes;
  out.morphTargetsRelative = g.morphTargetsRelative;
  out.boundingBox = g.boundingBox;
  out.boundingSphere = g.boundingSphere;
  const src = g.index;
  const total = src ? src.count : n;
  const idx: number[] = [];
  for (const gr of g.groups.length ? g.groups : [{ start: 0, count: total, materialIndex: -1 }]) {
    const first = idx.length;
    const end = Math.min(gr.start + gr.count, total);
    for (let i = gr.start; i + 2 < end; i += 3) {
      const a = to[src ? src.getX(i) : i];
      const b = to[src ? src.getX(i + 1) : i + 1];
      const c = to[src ? src.getX(i + 2) : i + 2];
      if (a !== b && b !== c && a !== c) idx.push(a, b, c);
    }
    if (gr.materialIndex !== undefined && gr.materialIndex >= 0) out.addGroup(first, idx.length - first, gr.materialIndex);
  }
  out.setIndex(idx);
  return out;
}

/** A mesh's steps, itself first. */
function stepsOf(m: THREE.Mesh, g: THREE.BufferGeometry): THREE.BufferGeometry[] {
  let s = made.get(g);
  if (!s) {
    const fine = FINE.test(m.name);
    s = [g, ...CELLS.map(([body, face]) => thinned(g, fine ? face : body))];
    // (all of them know the set they're in)
    for (const x of s) made.set(x, s);
  }
  return s;
}

interface One {
  root: THREE.Object3D;
  meshes: THREE.Mesh[];
  step: number;
  /** Something of his (a sign, a flare) that throws its own shadow: he's always drawn. */
  always: boolean;
  hid: boolean;
  /** For one who can fall (see addFaller): the model that comes out from under the root when he does, where he is, and whether that can be seen from here. */
  faller?: Faller;
}

export interface Faller {
  model: THREE.Object3D | null;
  /** Where he is now, on his feet or on the floor. */
  at: (out: THREE.Vector3) => THREE.Vector3;
  /** Whether there's any seeing that place from here at all. */
  seen: (at: THREE.Vector3) => boolean;
}

export class CrowdLod {
  private people: One[] = [];
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private ball = new THREE.Sphere(new THREE.Vector3(), 1.75);

  /**
   * One who may be shot dead: once he is, his model lies loose in the scene
   * and hiding his root hides nothing of him. Hidden or not, he's drawn (and
   * his joints worked out) only if where he's lying can be seen.
   */
  addFaller(root: THREE.Object3D, faller: Faller): void {
    this.add(root);
    this.people[this.people.length - 1].faller = faller;
  }

  add(root: THREE.Object3D, always = false): void {
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as THREE.Object3D as THREE.InstancedMesh).isInstancedMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.every((x) => !x.visible || x.type === 'MeshBasicMaterial')) return;
      const g = m.geometry;
      if ((g.index ? g.index.count : g.attributes.position.count) / 3 < SMALL) return;
      meshes.push(m);
      // (made now, behind the loading card, for whatever he has on)
      if (m.visible) stepsOf(m, g);
    });
    this.people.push({ root, meshes, step: 0, always, hid: false });
  }

  /** Before a frame's drawn from `cam`: everyone as fine as he needs to be, and whoever's out of it hidden. */
  before(cam: THREE.PerspectiveCamera): void {
    cam.updateWorldMatrix(true, false);
    this.m.copy(cam.matrixWorld).invert().premultiply(cam.projectionMatrix);
    this.frustum.setFromProjectionMatrix(this.m);
    const zoom = Math.tan((cam.fov * Math.PI) / 360) / Math.tan((74 * Math.PI) / 360);
    const at = this.ball.center;
    const eye = cam.matrixWorld.elements;
    for (const p of this.people) {
      const r = p.root;
      p.hid = false;
      const f = p.faller;
      if (f) {
        // (loose: he's dead, and it's the model that counts)
        const loose = !!f.model && f.model.parent !== r;
        f.at(at);
        if (loose ? !f.seen(at) : !r.visible) {
          this.hide(p);
          continue;
        }
        if (!loose) at.y += 1.25;
        if (!this.frustum.intersectsSphere(this.ball)) {
          this.hide(p);
          continue;
        }
      } else if (!r.visible) continue;
      else {
        at.copy(r.position);
        at.y += 1.25;
      }
      if (!p.always && !this.frustum.intersectsSphere(this.ball)) {
        p.hid = true;
        r.visible = false;
        // (over the method, on him alone, till the frame's done; anything that asks where a bit of him is still gets told)
        r.updateMatrixWorld = still;
        continue;
      }
      const d = Math.hypot(at.x - eye[12], at.z - eye[14], Math.max(0, Math.abs(at.y - eye[13]) - 1)) * zoom;
      let s = 0;
      for (let i = 0; i < FROM.length; i++) if (d > FROM[i] + (p.step > i ? -SLACK : SLACK)) s = i + 1;
      p.step = s;
      for (const m of p.meshes) {
        if (!m.visible) continue;
        // (a wound can give him a mesh of its own mid-fight: that's no time to be thinning it)
        if (f && !made.has(m.geometry)) continue;
        const g = stepsOf(m, m.geometry)[s];
        if (m.geometry !== g) m.geometry = g;
      }
    }
  }

  private shown = new Set<THREE.Object3D>();

  /** A faller out of sight, whole: him, his model, and none of his joints worked out till the frame's done. */
  private hide(p: One): void {
    for (const o of [p.root, p.faller!.model]) {
      if (!o) continue;
      if (o.visible) this.shown.add(o);
      o.visible = false;
      o.updateMatrixWorld = still;
    }
  }

  /** And after: everyone back as he was. */
  after(): void {
    for (const o of this.shown) o.visible = true;
    this.shown.clear();
    for (const p of this.people) {
      if (p.faller) {
        delete (p.root as Partial<THREE.Object3D>).updateMatrixWorld;
        if (p.faller.model) delete (p.faller.model as Partial<THREE.Object3D>).updateMatrixWorld;
        continue;
      }
      if (!p.hid) continue;
      p.root.visible = true;
      delete (p.root as Partial<THREE.Object3D>).updateMatrixWorld;
    }
  }
}
