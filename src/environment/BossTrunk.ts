import * as THREE from 'three';
import type { CarRig } from '../scenes/Level8Contracts';
import { box, C, carMaterials, finish, halfBody, merge, MODELS, strip, V } from './VehicleProps';

/**
 * BossTrunk — the boot of the boss's car made to open.
 *
 * The lid isn't modelled again: it's cut out of the car's own bodywork (the
 * paint, the lamps, the plate, the trim), every triangle that crosses a shut
 * line split along it. So shut, the car is the same car to the pixel but for
 * the lines round the lid; and open, the panel that comes up is the one that
 * was there, with what a boot has under it: a lined well down to the floor,
 * a rubber seal round the opening, a pressed inner skin on the lid.
 */

const m = MODELS.exec;
const HW = halfBody(m);
/** The tail's face, and the lid's shut lines: its front edge, how wide it is each side, how far down the back it comes (car-local; z back). */
const TAIL = m.L / 2 - 0.07;
const FRONT = -(m.rearU - 0.05);
const SIDE = HW - 0.15;
const LIP = 0.64;
const DECK = m.tailY;
/** The well's floor. */
export const TRUNK_FLOOR = 0.4;
/** The top of the back edge he leans out over, and where it is. */
export const TRUNK_LIP = { y: LIP + 0.012, z: TAIL };
const OPEN = THREE.MathUtils.degToRad(80);

export interface Trunk {
  /** 0 shut .. 1 right up. */
  set(k: number): void;
  readonly k: number;
  /** A point on the inside of the lid (given as it lies shut, car-local, y up from the ground) where it is now, in the body's frame. */
  onLid(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;
  /** The lid's turn, in the body's frame. */
  readonly lid: THREE.Object3D;
}

type Vert = { p: THREE.Vector3; n: THREE.Vector3; u: number; v: number; c: THREE.Color };

/** Split a triangle soup by the lid's outline: what's inside every plane, and all the rest. */
function split(g: THREE.BufferGeometry, planes: THREE.Plane[]): { inside: THREE.BufferGeometry | null; outside: THREE.BufferGeometry | null } {
  const P = g.attributes.position;
  const N = g.attributes.normal;
  const U = g.attributes.uv;
  const K = g.attributes.color;
  const at = (i: number): Vert => ({
    p: new THREE.Vector3().fromBufferAttribute(P, i),
    n: new THREE.Vector3().fromBufferAttribute(N, i),
    u: U.getX(i),
    v: U.getY(i),
    c: new THREE.Color(K.getX(i), K.getY(i), K.getZ(i))
  });
  const mix = (a: Vert, b: Vert, t: number): Vert => ({
    p: a.p.clone().lerp(b.p, t),
    n: a.n.clone().lerp(b.n, t).normalize(),
    u: a.u + (b.u - a.u) * t,
    v: a.v + (b.v - a.v) * t,
    c: a.c.clone().lerp(b.c, t)
  });
  const inn: Vert[] = [];
  const out: Vert[] = [];
  const fan = (poly: Vert[], to: Vert[]): void => {
    for (let i = 1; i < poly.length - 1; i++) to.push(poly[0], poly[i], poly[i + 1]);
  };
  for (let i = 0; i < P.count; i += 3) {
    let poly = [at(i), at(i + 1), at(i + 2)];
    if (planes.some((pl) => poly.every((v) => pl.distanceToPoint(v.p) <= 1e-5))) {
      fan(poly, out);
      continue;
    }
    for (const pl of planes) {
      const a: Vert[] = [];
      const b: Vert[] = [];
      for (let j = 0; j < poly.length; j++) {
        const v = poly[j];
        const w = poly[(j + 1) % poly.length];
        const dv = pl.distanceToPoint(v.p);
        const dw = pl.distanceToPoint(w.p);
        (dv >= 0 ? a : b).push(v);
        if (dv >= 0 !== dw >= 0) {
          const x = mix(v, w, dv / (dv - dw));
          a.push(x);
          b.push(x);
        }
      }
      if (b.length > 2) fan(b, out);
      poly = a;
      if (poly.length < 3) break;
    }
    if (poly.length > 2) fan(poly, inn);
  }
  const build = (list: Vert[]): THREE.BufferGeometry | null => {
    if (!list.length) return null;
    const o = new THREE.BufferGeometry();
    o.setAttribute('position', new THREE.Float32BufferAttribute(list.flatMap((v) => [v.p.x, v.p.y, v.p.z]), 3));
    o.setAttribute('normal', new THREE.Float32BufferAttribute(list.flatMap((v) => [v.n.x, v.n.y, v.n.z]), 3));
    o.setAttribute('uv', new THREE.Float32BufferAttribute(list.flatMap((v) => [v.u, v.v]), 2));
    o.setAttribute('color', new THREE.Float32BufferAttribute(list.flatMap((v) => [v.c.r, v.c.g, v.c.b]), 3));
    return o;
  };
  return { inside: build(inn), outside: build(out) };
}

/** Cut the boot lid out of the boss's car, hang it on its hinge and line the hole. */
export function openingTrunk(rig: CarRig): Trunk {
  const R = m.R;
  const lid = new THREE.Group();
  lid.name = 'trunk-lid';
  const hinge = V(0, DECK - R, FRONT);
  lid.position.copy(hinge);
  rig.body.add(lid);
  // (the body's frame: y from the axle)
  const planes = [
    new THREE.Plane(V(0, 0, 1), -FRONT),
    new THREE.Plane(V(0, 1, 0), -(LIP - R)),
    new THREE.Plane(V(1, 0, 0), SIDE),
    new THREE.Plane(V(-1, 0, 0), SIDE)
  ];
  const trim = carMaterials().trim;
  // The lines down the back of it, which the car doesn't have (they go on before the cut: half each side of it)
  const z = TAIL + 0.0025;
  const lines: THREE.BufferGeometry[] = [strip(V(-SIDE, LIP, z), V(SIDE, LIP, z), 0.009, V(0, 0, 1))];
  const e = TAIL + 0.0145; // (over the lamps)
  for (const s of [-1, 1]) {
    lines.push(strip(V(s * SIDE, LIP, z), V(s * SIDE, DECK - 0.2, z), 0.009, V(0, 0, 1)));
    lines.push(strip(V(s * SIDE, DECK - 0.2, e), V(s * SIDE, DECK - 0.05, e), 0.009, V(0, 0, 1)));
    lines.push(strip(V(s * SIDE, DECK - 0.05, z), V(s * SIDE, DECK - 0.004, TAIL - 0.05), 0.009, V(0, 0.5, 1)));
  }
  const lineGeo = merge(lines.map((g) => finish(g, C.hole)), 'boot lines');
  lineGeo.translate(0, -R, 0);
  const lineMesh = new THREE.Mesh(lineGeo, trim);
  lineMesh.userData.surface = 'metal';
  rig.body.add(lineMesh);
  rig.meshes.push(lineMesh);

  for (const mesh of [...rig.meshes]) {
    if (mesh.parent !== rig.body) continue;
    const bb = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position as THREE.BufferAttribute);
    if (bb.max.z < FRONT || bb.max.y < LIP - R) continue;
    const { inside, outside } = split(mesh.geometry, planes);
    if (!inside || !outside) {
      if (inside) {
        // All of it on the lid
        mesh.geometry.translate(-hinge.x, -hinge.y, -hinge.z);
        lid.add(mesh);
      }
      continue;
    }
    mesh.geometry.dispose();
    outside.computeBoundingBox();
    outside.computeBoundingSphere();
    mesh.geometry = outside;
    inside.translate(-hinge.x, -hinge.y, -hinge.z);
    inside.computeBoundingBox();
    inside.computeBoundingSphere();
    const part = new THREE.Mesh(inside, mesh.material);
    part.userData.surface = mesh.userData.surface;
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    lid.add(part);
    rig.meshes.push(part);
  }

  // ---- the well: carpeted, a step up over the back axle, going on forward under the shelf
  const W = SIDE - 0.02;
  const back = TAIL - 0.045;
  const step = -(m.uR - m.R - m.arch) + 0.02;
  const fore = 1.3;
  const wall = 0.02;
  const lining = 0x211f1e;
  const dark = 0x100f0f;
  const well: THREE.BufferGeometry[] = [];
  const put = (g: THREE.BufferGeometry, colour: number): void => void well.push(finish(g, colour));
  put(box(2 * W, 0.02, back - step, 0, TRUNK_FLOOR - 0.01, (back + step) / 2), lining);
  put(box(2 * W, 0.75 - TRUNK_FLOOR, wall, 0, (0.75 + TRUNK_FLOOR) / 2, step), lining);
  put(box(2 * W, 0.02, step - fore, 0, 0.74, (step + fore) / 2), lining);
  put(box(2 * W, 0.3, wall, 0, 0.86, fore), dark);
  // (its ceiling, from the shelf back to the opening)
  put(box(2 * W + 0.06, 0.02, FRONT - fore + 0.02, 0, 0.965, (FRONT + fore) / 2), dark);
  put(box(2 * W + 0.06, 0.05, 0.03, 0, 0.982, FRONT - 0.005), dark);
  for (const s of [-1, 1]) {
    put(box(wall, 1.0 - TRUNK_FLOOR, back - fore, s * (W + wall / 2), (1.0 + TRUNK_FLOOR) / 2, (back + fore) / 2), lining);
    // The seal along the side of the opening and down the back of it, and the painted channel it sits in
    put(box(0.028, 0.026, TAIL - FRONT - 0.03, s * (SIDE - 0.004), DECK - 0.022, (TAIL + FRONT) / 2), C.black);
    put(box(0.03, DECK - LIP - 0.03, 0.05, s * (SIDE - 0.004), (DECK + LIP) / 2 - 0.02, TAIL - 0.032), C.black);
  }
  put(box(2 * W, LIP - TRUNK_FLOOR, wall, 0, (LIP + TRUNK_FLOOR) / 2, back), lining);
  // The back edge: a sill plate, the seal along it, the striker in the middle
  put(box(2 * SIDE, 0.014, 0.05, 0, LIP - 0.006, TAIL - 0.026), 0x2a2b2e);
  put(box(2 * SIDE - 0.04, 0.02, 0.016, 0, LIP + 0.002, TAIL - 0.04), C.black);
  put(box(0.05, 0.03, 0.012, 0, LIP + 0.012, TAIL - 0.02), C.rim);
  const wellGeo = merge(well, 'boot well');
  wellGeo.translate(0, -R, 0);
  const wellMesh = new THREE.Mesh(wellGeo, trim);
  wellMesh.userData.surface = 'metal';
  wellMesh.receiveShadow = true;
  rig.body.add(wellMesh);
  rig.meshes.push(wellMesh);

  // ---- the lid's inner skin: trimmed, the edge of the panel turned in round it, its arms
  const skin: THREE.BufferGeometry[] = [];
  const on = (g: THREE.BufferGeometry, colour: number): void => void skin.push(finish(g, colour));
  const w2 = 2 * SIDE;
  on(box(w2 - 0.1, 0.014, TAIL - FRONT - 0.11, 0, DECK - 0.05, (TAIL + FRONT) / 2 - 0.02), lining);
  on(box(w2 - 0.1, DECK - LIP - 0.08, 0.014, 0, (DECK + LIP) / 2 - 0.01, TAIL - 0.06), lining);
  const edge = 0x14151a;
  for (const s of [-1, 1]) {
    on(box(0.05, 0.05, TAIL - FRONT - 0.09, s * (SIDE - 0.026), DECK - 0.032, (TAIL + FRONT) / 2 - 0.02), edge);
    on(box(0.05, DECK - LIP - 0.06, 0.05, s * (SIDE - 0.026), (DECK + LIP) / 2 - 0.02, TAIL - 0.036), edge);
    on(box(0.03, 0.03, 0.2, s * (SIDE - 0.09), DECK - 0.075, FRONT + 0.09), C.rimDark);
  }
  on(box(w2 - 0.004, 0.05, 0.045, 0, DECK - 0.032, FRONT + 0.026), edge);
  on(box(w2 - 0.004, 0.036, 0.05, 0, LIP + 0.02, TAIL - 0.034), edge);
  on(box(0.1, 0.05, 0.03, 0, LIP + 0.05, TAIL - 0.07), C.rimDark);
  const skinGeo = merge(skin, 'boot lid lining');
  skinGeo.translate(0, -DECK, -FRONT);
  const skinMesh = new THREE.Mesh(skinGeo, trim);
  skinMesh.userData.surface = 'metal';
  lid.add(skinMesh);
  rig.meshes.push(skinMesh);

  const tmp = new THREE.Vector3();
  const X = V(1, 0, 0);
  const T = {
    k: 0,
    lid,
    set(k: number): void {
      T.k = k;
      // (+ about X would take the back edge down)
      lid.rotation.x = -k * OPEN;
    },
    onLid(p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
      tmp.set(p.x, p.y - DECK, p.z - FRONT).applyAxisAngle(X, lid.rotation.x);
      return out.copy(tmp).add(hinge);
    }
  };
  return T;
}
