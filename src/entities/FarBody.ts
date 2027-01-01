import * as THREE from 'three';

/**
 * A man seen from across a room: everything he's wearing and made of, folded
 * into one light mesh on the same skeleton.
 *
 * Up close he's nineteen of them (suit, shirt, shoes, hands, face, lips,
 * teeth, each eye, hair, glasses, buttons, a headset), thirty-seven thousand
 * triangles in all. Past nine or ten metres most of that is smaller than a
 * pixel, and thirty people at their desks were half of every frame. None of
 * it is textured, so each part's own colour goes on its corners, and the
 * surface is thinned to about what can be told apart from there.
 */

/** How fine the thinned surface is (m): cloth, and what there's detail in. */
const CLOTH = 0.024;
const FINE = 0.014;
/** A headset, a pair of glasses. */
const SMALL = 0.006;

interface Part {
  pos: number[];
  nor: number[];
  si: number[];
  sw: number[];
  index: number[];
  /** Painted corners, on the parts that have them (the face's shading). */
  col: number[] | null;
}

/** Thinned once for everybody who's wearing it. */
const thinned = new Map<string, Part>();

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

/**
 * Corners that fall in the same cell of a grid become one, in the middle of
 * them; a triangle that's left with two the same is gone. Two sides of a
 * sheet keep a corner each (or its shading would cancel out).
 */
function thin(g: THREE.BufferGeometry, start: number, count: number, cell: number, place: THREE.Matrix4 | null, bone: number, painted: boolean): Part {
  const P = g.attributes.position;
  const N = g.attributes.normal;
  const I = g.index;
  const SI = bone < 0 ? g.attributes.skinIndex : null;
  const SW = bone < 0 ? g.attributes.skinWeight : null;
  const C = painted ? g.attributes.color : null;
  const turn = place ? new THREE.Matrix3().getNormalMatrix(place) : null;
  const cells = new Map<string, { n: number; x: number; y: number; z: number }>();
  const corners = new Map<string, number>();
  const at: { n: number; x: number; y: number; z: number }[] = [];
  const out: Part = { pos: [], nor: [], si: [], sw: [], index: [], col: C ? [] : null };
  const seen = new Map<number, number>();
  const corner = (i: number): number => {
    const had = seen.get(i);
    if (had !== undefined) return had;
    _v.fromBufferAttribute(P, i);
    _n.fromBufferAttribute(N, i);
    if (place) {
      _v.applyMatrix4(place);
      _n.applyMatrix3(turn!).normalize();
    }
    const key = `${Math.round(_v.x / cell)},${Math.round(_v.y / cell)},${Math.round(_v.z / cell)}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { n: 0, x: 0, y: 0, z: 0 }));
    c.n++;
    c.x += _v.x;
    c.y += _v.y;
    c.z += _v.z;
    const ax = Math.abs(_n.x);
    const ay = Math.abs(_n.y);
    const az = Math.abs(_n.z);
    const side = ax > ay && ax > az ? (_n.x > 0 ? 0 : 1) : ay > az ? (_n.y > 0 ? 2 : 3) : _n.z > 0 ? 4 : 5;
    const ck = `${key}/${side}`;
    let k = corners.get(ck);
    if (k === undefined) {
      k = at.length;
      corners.set(ck, k);
      at.push(c);
      out.nor.push(0, 0, 0);
      if (SI && SW) {
        out.si.push(SI.getX(i), SI.getY(i), SI.getZ(i), SI.getW(i));
        out.sw.push(SW.getX(i), SW.getY(i), SW.getZ(i), SW.getW(i));
      } else {
        out.si.push(bone, 0, 0, 0);
        out.sw.push(1, 0, 0, 0);
      }
      if (C) out.col!.push(C.getX(i), C.getY(i), C.getZ(i));
    }
    out.nor[k * 3] += _n.x;
    out.nor[k * 3 + 1] += _n.y;
    out.nor[k * 3 + 2] += _n.z;
    seen.set(i, k);
    return k;
  };
  for (let t = start; t < start + count; t += 3) {
    const a = corner(I ? I.getX(t) : t);
    const b = corner(I ? I.getX(t + 1) : t + 1);
    const c = corner(I ? I.getX(t + 2) : t + 2);
    if (at[a] === at[b] || at[b] === at[c] || at[a] === at[c]) continue;
    out.index.push(a, b, c);
  }
  for (const [i, c] of at.entries()) {
    out.pos.push(c.x / c.n, c.y / c.n, c.z / c.n);
    const l = Math.hypot(out.nor[i * 3], out.nor[i * 3 + 1], out.nor[i * 3 + 2]) || 1;
    for (let k = 0; k < 3; k++) out.nor[i * 3 + k] /= l;
  }
  return out;
}

export class FarBody {
  private static mat: THREE.MeshStandardMaterial | null = null;

  /** What he's drawn as up close. */
  private near: THREE.Object3D[] = [];
  private mesh: THREE.SkinnedMesh | null = null;
  private on = false;

  /** `bounds`: the sphere his other parts are culled by. */
  constructor(
    private readonly model: THREE.Object3D,
    private readonly bounds: THREE.Sphere
  ) {}

  set(on: boolean): void {
    if (on === this.on) return;
    if (on && !this.mesh && !this.build()) return;
    this.on = on;
    // (by layer, so whatever else turns a part of him on or off isn't undone)
    for (const o of this.near) o.layers.mask = on ? 0 : 1;
    this.mesh!.visible = on;
  }

  private build(): boolean {
    const skins: THREE.SkinnedMesh[] = [];
    const worn: THREE.Mesh[] = [];
    this.model.updateWorldMatrix(true, true);
    this.model.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.layers.mask !== 1) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.some((q) => !q.visible || q.transparent || !(q as THREE.MeshStandardMaterial).color)) return;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh) skins.push(m as THREE.SkinnedMesh);
      else worn.push(m);
    });
    const first = skins[0];
    if (!first) return false;
    const skeleton = first.skeleton;
    const pos: number[] = [];
    const nor: number[] = [];
    const si: number[] = [];
    const sw: number[] = [];
    const col: number[] = [];
    const index: number[] = [];
    const add = (m: THREE.Mesh, place: THREE.Matrix4 | null, bone: number): void => {
      const g = m.geometry;
      const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
      const all = g.index ? g.index.count : g.attributes.position.count;
      const runs = Array.isArray(m.material) && g.groups.length ? g.groups : [{ start: 0, count: all, materialIndex: 0 }];
      for (const r of runs) {
        const mat = mats[r.materialIndex ?? 0];
        const painted = mat.vertexColors && !!g.attributes.color;
        const hair = mat.name === 'HM_Hair' ? (mat.userData.skin as THREE.Color | undefined) : undefined;
        const cell = /Body_[1256]/.test(m.name) ? CLOTH : bone < 0 || hair ? FINE : SMALL;
        const key = `${g.uuid}/${r.start}/${bone}/${place ? place.elements.map((e) => e.toFixed(3)).join() : ''}`;
        let p = thinned.get(key);
        if (!p) thinned.set(key, (p = thin(g, r.start, Math.min(r.count, all - r.start), cell, place, bone, painted)));
        const base = pos.length / 3;
        // (one at a time: a spread of a few thousand is a stack overflow waiting to happen)
        for (const v of p.pos) pos.push(v);
        for (const v of p.nor) nor.push(v);
        for (const v of p.si) si.push(v);
        for (const v of p.sw) sw.push(v);
        for (const v of p.index) index.push(v + base);
        const c = mat.color;
        for (let i = 0; i < p.pos.length / 3; i++) {
          if (p.col && hair) {
            const k = p.col[i * 3];
            col.push(hair.r + (c.r - hair.r) * k, hair.g + (c.g - hair.g) * k, hair.b + (c.b - hair.b) * k);
          } else if (p.col) col.push(c.r * p.col[i * 3], c.g * p.col[i * 3 + 1], c.b * p.col[i * 3 + 2]);
          else col.push(c.r, c.g, c.b);
        }
      }
      this.near.push(m);
    };
    for (const s of skins) if (s.skeleton === skeleton) add(s, null, -1);
    // His hair, his glasses, a headset: each rides one bone, so it's skinned to that and nothing else
    const inv = new THREE.Matrix4();
    for (const m of worn) {
      let b: THREE.Object3D | null = m.parent;
      while (b && !(b as THREE.Bone).isBone) b = b.parent;
      const bone = b ? skeleton.bones.indexOf(b as THREE.Bone) : -1;
      if (bone < 0) continue;
      const place = inv.copy(skeleton.boneInverses[bone]).multiply(first.bindMatrix).invert().clone();
      place.multiply(b!.matrixWorld.clone().invert()).multiply(m.matrixWorld);
      add(m, place, bone);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(index);
    FarBody.mat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
    const mesh = new THREE.SkinnedMesh(g, FarBody.mat);
    mesh.name = 'HitmanFar';
    mesh.boundingSphere = this.bounds;
    mesh.visible = false;
    first.parent!.add(mesh);
    mesh.position.copy(first.position);
    mesh.quaternion.copy(first.quaternion);
    mesh.scale.copy(first.scale);
    mesh.updateWorldMatrix(false, false);
    mesh.bind(skeleton, first.bindMatrix);
    this.mesh = mesh;
    return true;
  }
}

/** Across the room or not, for everyone in `people`, by how big they look through `camera` (a zoomed-in sight brings them nearer). */
export function farOff(people: Iterable<{ alive: boolean; position: THREE.Vector3; setFar(on: boolean): void; readonly isFar: boolean }>, camera: THREE.PerspectiveCamera, at = 9): void {
  const zoom = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((74 * Math.PI) / 360);
  const eye = camera.getWorldPosition(_v);
  for (const e of people) {
    const d = eye.distanceTo(e.position) * zoom;
    e.setFar(e.alive && d > (e.isFar ? at - 1 : at));
  }
}
