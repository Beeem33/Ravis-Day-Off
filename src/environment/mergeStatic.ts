import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * What a material looks like, as a string: two materials with the same key
 * draw the same, so their meshes can share a bucket. Most props make their
 * own materials as they are built — every desk its own copy of the same
 * wood — and keyed on the instance, a floor of forty desks folded into forty
 * meshes instead of one. Anything with shader hooks of its own is only ever
 * itself.
 */
function materialKey(m: THREE.Material): string {
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile || (m as THREE.ShaderMaterial).isShaderMaterial) {
    return m.uuid;
  }
  const a = m as THREE.MeshStandardMaterial & THREE.MeshPhongMaterial;
  const col = (c?: THREE.Color): string => (c ? c.getHexString() : '-');
  const tex = (t?: THREE.Texture | null): string => (t ? t.uuid : '-');
  return [
    m.type, col(a.color), col(a.emissive), a.emissiveIntensity, col(a.specular), a.shininess, a.roughness, a.metalness,
    tex(a.map), tex(a.emissiveMap), tex(a.normalMap), tex(a.roughnessMap), tex(a.metalnessMap), tex(a.alphaMap),
    tex(a.aoMap), tex(a.envMap), tex(a.lightMap), tex(a.bumpMap), tex(a.specularMap),
    m.opacity, m.transparent, m.side, m.blending, m.depthWrite, m.depthTest, m.alphaTest, m.polygonOffset,
    m.polygonOffsetFactor, m.polygonOffsetUnits, m.vertexColors, a.flatShading, a.wireframe, a.fog, m.toneMapped,
    m.colorWrite, m.visible
  ].join('|');
}

/** One prop's run of triangles in a folded mesh, and the box round it. */
export interface Piece {
  first: number;
  count: number;
  box: THREE.Box3;
}

const inverse = new THREE.Matrix4();
const local = new THREE.Ray();
const A = new THREE.Vector3();
const B = new THREE.Vector3();
const C = new THREE.Vector3();
const at3 = new THREE.Vector3();

/**
 * Have rays tried only on the pieces of a folded mesh whose boxes they go
 * through. A bucket is one mesh the size of the level, so three's own test
 * was of every triangle in it for every pellet; this way what a shot costs
 * is the few props in its way, however finely the rest of the floor is made.
 * A mesh of very many pieces has them in bunches, by where they are, each with
 * a box of its own round it, so most of them are never looked at either.
 */
export function raycastByPiece(mesh: THREE.Mesh, pieces: Piece[]): void {
  const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
  const bunches = bunch(pieces);
  mesh.raycast = (raycaster, intersects): void => {
    const side = (mesh.material as THREE.Material).side;
    inverse.copy(mesh.matrixWorld).invert();
    local.copy(raycaster.ray).applyMatrix4(inverse);
    // (how far off a box can be and still matter: only for a mesh that isn't scaled, as none of these are)
    const far = Math.abs(mesh.matrixWorld.getMaxScaleOnAxis() - 1) < 1e-3 ? raycaster.far : Infinity;
    for (const b of bunches) {
     if (b.box.distanceToPoint(local.origin) > far || !local.intersectsBox(b.box)) continue;
     for (const p of b.pieces) {
      if (p.box.distanceToPoint(local.origin) > far || !local.intersectsBox(p.box)) continue;
      for (let i = p.first; i < p.first + p.count; i += 3) {
        A.fromBufferAttribute(pos, i);
        B.fromBufferAttribute(pos, i + 1);
        C.fromBufferAttribute(pos, i + 2);
        const hit = side === THREE.BackSide ? local.intersectTriangle(C, B, A, true, at3) : local.intersectTriangle(A, B, C, side === THREE.FrontSide, at3);
        if (!hit) continue;
        const point = at3.clone().applyMatrix4(mesh.matrixWorld);
        const distance = raycaster.ray.origin.distanceTo(point);
        if (distance < raycaster.near || distance > raycaster.far) continue;
        const normal = new THREE.Triangle(A, B, C).getNormal(new THREE.Vector3());
        intersects.push({ distance, point, object: mesh, face: { a: i, b: i + 1, c: i + 2, normal, materialIndex: 0 }, faceIndex: i / 3 });
      }
     }
    }
  };
}

/** Pieces in bunches by where they stand, 6 m to a side; a long one (a pipe the height of a shaft) on its own. */
function bunch(pieces: Piece[]): { box: THREE.Box3; pieces: Piece[] }[] {
  if (pieces.length < 24) return pieces.map((p) => ({ box: p.box, pieces: [p] }));
  const size = new THREE.Vector3();
  const mid = new THREE.Vector3();
  const cells = new Map<string, { box: THREE.Box3; pieces: Piece[] }>();
  const out: { box: THREE.Box3; pieces: Piece[] }[] = [];
  for (const p of pieces) {
    p.box.getSize(size);
    if (Math.max(size.x, size.y, size.z) > 9) {
      out.push({ box: p.box, pieces: [p] });
      continue;
    }
    p.box.getCenter(mid).divideScalar(6).floor();
    const k = mid.x + ',' + mid.y + ',' + mid.z;
    const c = cells.get(k);
    if (c) {
      c.box.union(p.box);
      c.pieces.push(p);
    } else cells.set(k, { box: p.box.clone(), pieces: [p] });
  }
  return [...out, ...cells.values()];
}

/**
 * Fold static dressing into one mesh per material, in place.
 *
 * Every prop is a group of ten-odd little meshes, and a room full of them is
 * draw-call bound long before it is light bound — on level four the props
 * were 1205 of 2040 calls on the worst sightline. Nothing here moves, so it
 * can be baked.
 *
 * Anything that cannot be folded in — multi-material meshes, sprites, or a
 * bucket whose geometries disagree on their attributes — is put back with its
 * world transform baked into its geometry, so it stands exactly where it did.
 * Skipping those on the way in and deleting them with everything else is how
 * level four lost first its pictures and then its vending machine shells.
 *
 * @param group     the level's root; merged meshes are added to it
 * @param roots     the prop groups to fold (each is removed afterwards)
 * @param shootables the bullet-target list, updated to match
 * @param opts.cell  for a long level: fold per square of this many metres
 *                   (by where each prop stands) rather than level-wide, and
 *                   keep each piece frustum-culled, so a merged bucket is
 *                   only drawn when its part of the level is in view
 * @returns the new shootables list
 */
export function mergeStatic(
  group: THREE.Group,
  roots: THREE.Object3D[],
  shootables: THREE.Object3D[],
  opts: { cell?: number } = {}
): THREE.Object3D[] {
  group.updateMatrixWorld(true);
  const buckets = new Map<string, { mat: THREE.Material; entries: { geo: THREE.BufferGeometry; src: THREE.Mesh }[] }>();
  const same = new Map<string, THREE.Material>();
  const salvage: { obj: THREE.Object3D; world: THREE.Matrix4 }[] = [];
  const at = new THREE.Vector3();

  for (const root of roots) {
    let where = '';
    if (opts.cell) {
      root.getWorldPosition(at);
      where = Math.floor(at.x / opts.cell) + ',' + Math.floor(at.y / opts.cell) + ',' + Math.floor(at.z / opts.cell);
    }
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry || Array.isArray(m.material)) {
        if (!(o as THREE.Group).isGroup) salvage.push({ obj: o, world: o.matrixWorld.clone() });
        return;
      }
      const geo = m.geometry.clone().applyMatrix4(m.matrixWorld);
      const key = materialKey(m.material as THREE.Material);
      let mat = same.get(key);
      if (!mat) {
        mat = m.material as THREE.Material;
        same.set(key, mat);
      }
      const k = mat.uuid + '@' + where;
      const b = buckets.get(k);
      if (b) b.entries.push({ geo, src: m });
      else buckets.set(k, { mat, entries: [{ geo, src: m }] });
    });
  }

  const folded = new Set<THREE.Object3D>();
  const added: THREE.Mesh[] = [];
  for (const { mat, entries } of buckets.values()) {
    const flat = entries.map((e) => (e.geo.index ? e.geo.toNonIndexed() : e.geo));
    const keys = Object.keys(flat[0].attributes).sort().join(',');
    const ok = flat.every((g) => Object.keys(g.attributes).sort().join(',') === keys);
    const one = ok ? mergeGeometries(flat, false) : null;
    if (!one) {
      for (const e of entries) {
        salvage.push({ obj: e.src, world: e.src.matrixWorld.clone() });
        e.geo.dispose();
      }
      continue;
    }
    const mesh = new THREE.Mesh(one, mat);
    let first = 0;
    const pieces: Piece[] = flat.map((g) => {
      const count = g.attributes.position.count;
      g.computeBoundingBox();
      const piece = { first, count, box: g.boundingBox!.clone() };
      first += count;
      return piece;
    });
    raycastByPiece(mesh, pieces);
    // (the surface most of its pieces were: a bucket of desk wood still sounds like wood when it's shot)
    const votes = new Map<string, number>();
    for (const e of entries) {
      const s = e.src.userData.surface as string | undefined;
      if (s) votes.set(s, (votes.get(s) ?? 0) + 1);
    }
    let surface = 'metal';
    let best = 0;
    for (const [s, n] of votes) if (n > best) [surface, best] = [s, n];
    mesh.userData.surface = surface;
    if (opts.cell) one.computeBoundingSphere();
    else mesh.frustumCulled = false;
    group.add(mesh);
    added.push(mesh);
    for (const e of entries) {
      folded.add(e.src);
      e.geo.dispose();
    }
  }

  for (const root of roots) root.removeFromParent();
  for (const { obj, world } of salvage) {
    obj.removeFromParent();
    const m = obj as THREE.Mesh;
    if (m.isMesh && m.geometry) {
      m.geometry = m.geometry.clone().applyMatrix4(world);
      obj.position.set(0, 0, 0);
      obj.rotation.set(0, 0, 0);
      obj.scale.set(1, 1, 1);
    } else {
      world.decompose(obj.position, obj.quaternion, obj.scale);
    }
    group.add(obj);
  }
  return shootables.filter((o) => !folded.has(o)).concat(added);
}

/**
 * Fold a rig's meshes one moving part at a time: every mesh that hangs off
 * `node` without passing through another of the `parts` is baked into
 * `node`'s own frame and folded in with the rest of its material, as one mesh
 * that's a child of `node`. So a tank's hull, turret, gun and barrel each come
 * out as a handful of meshes and still turn, elevate and recoil as they did.
 * Anything that isn't a plain single-material mesh is left where it is.
 */
export function foldRig(parts: THREE.Object3D[]): void {
  const stop = new Set(parts);
  const inv = new THREE.Matrix4();
  const rel = new THREE.Matrix4();
  for (const node of parts) node.updateMatrixWorld(true);
  for (const node of parts) {
    inv.copy(node.matrixWorld).invert();
    const buckets = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[]; src: THREE.Mesh[] }>();
    const walk = (o: THREE.Object3D): void => {
      for (const c of o.children) {
        if (stop.has(c)) continue;
        const m = c as THREE.Mesh;
        if (m.isMesh && m.geometry && !Array.isArray(m.material) && !(m as THREE.SkinnedMesh).isSkinnedMesh && !(m as THREE.InstancedMesh).isInstancedMesh) {
          rel.multiplyMatrices(inv, m.matrixWorld);
          const g = m.geometry.clone().applyMatrix4(rel);
          const key = materialKey(m.material as THREE.Material);
          const b = buckets.get(key);
          if (b) {
            b.geos.push(g);
            b.src.push(m);
          } else buckets.set(key, { mat: m.material as THREE.Material, geos: [g], src: [m] });
        }
        walk(c);
      }
    };
    walk(node);
    for (const { mat, geos, src } of buckets.values()) {
      if (src.length < 2) {
        geos.forEach((g) => g.dispose());
        continue;
      }
      const flat = geos.map((g) => (g.index ? g.toNonIndexed() : g));
      const keys = Object.keys(flat[0].attributes).sort().join(',');
      const one = flat.every((g) => Object.keys(g.attributes).sort().join(',') === keys) ? mergeGeometries(flat, false) : null;
      geos.forEach((g) => g.dispose());
      if (!one) continue;
      one.computeBoundingSphere();
      const mesh = new THREE.Mesh(one, mat);
      node.add(mesh);
      for (const s of src) {
        // (its children, if it had any that aren't folded away, stay where they were)
        for (const k of [...s.children]) s.parent!.attach(k);
        s.removeFromParent();
      }
    }
  }
}
