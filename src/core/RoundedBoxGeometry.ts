import * as THREE from 'three';

/**
 * three.js's RoundedBoxGeometry, number for number, a good deal quicker.
 *
 * A level has hundreds of these, and working each one out was the biggest
 * single piece of a restart. But a corner's roundness is the same whatever
 * the box's size: which way each point faces, and how far round its arc it
 * is, depend only on how many segments there are. So that's worked out once
 * for each number of segments, and a box is only sizes put to it.
 */
interface Ball {
  /** Which corner each point is in (−1, 0, 1 on each axis), and which way it faces. */
  sign: Int8Array;
  dir: Float64Array;
  nrm: Float32Array;
  /** For u and v: how far round its arc, on the near side of the middle or the far. */
  arc: Float64Array;
  near: Uint8Array;
  perFace: number;
}
const balls = new Map<number, Ball>();

const X = 0, Y = 1, Z = 2;
/** For each face: its direction, then for u and for v which axis it runs along, which is left out, and whether it's turned round. */
const FACES: [dir: [number, number, number], u: [number, number, boolean], v: [number, number, boolean]][] = [
  [[1, 0, 0], [Z, Y, false], [Y, Z, true]],
  [[-1, 0, 0], [Z, Y, true], [Y, Z, true]],
  [[0, 1, 0], [X, Z, true], [Z, X, false]],
  [[0, -1, 0], [X, Z, true], [Z, X, true]],
  [[0, 0, 1], [X, Y, true], [Y, X, true]],
  [[0, 0, -1], [X, Y, false], [Y, X, true]]
];

function ball(segments: number): Ball {
  const had = balls.get(segments);
  if (had) return had;
  const cube = new THREE.BoxGeometry(1, 1, 1, segments, segments, segments).toNonIndexed();
  const p = cube.attributes.position.array;
  const n = p.length / 3;
  const b: Ball = { sign: new Int8Array(n * 3), dir: new Float64Array(n * 3), nrm: new Float32Array(n * 3), arc: new Float64Array(n * 2), near: new Uint8Array(n * 2), perFace: n / 6 };
  const half = 0.5 / segments;
  const normal = new THREE.Vector3();
  const flat = new THREE.Vector3();
  const face = new THREE.Vector3();
  for (let k = 0; k < n; k++) {
    const i = k * 3;
    normal.fromArray(p, i);
    for (let a = 0; a < 3; a++) b.sign[i + a] = Math.sign(p[i + a]);
    normal.x -= Math.sign(normal.x) * half;
    normal.y -= Math.sign(normal.y) * half;
    normal.z -= Math.sign(normal.z) * half;
    normal.normalize();
    normal.toArray(b.dir, i);
    normal.toArray(b.nrm, i);
    const [dir, ...uv] = FACES[Math.floor(k / b.perFace)];
    face.fromArray(dir);
    uv.forEach(([along, out], j) => {
      flat.copy(normal).setComponent(out, 0).normalize();
      b.arc[k * 2 + j] = 1.0 - flat.angleTo(face) / (Math.PI / 4);
      b.near[k * 2 + j] = Math.sign(flat.getComponent(along)) === 1 ? 1 : 0;
    });
  }
  balls.set(segments, b);
  return b;
}

export class RoundedBoxGeometry extends THREE.BufferGeometry {
  constructor(width = 1, height = 1, depth = 1, segments = 2, radius = 0.1) {
    super();
    const type = 'BoxGeometry';
    (this as { type: string }).type = type;
    const seg = segments * 2 + 1;
    radius = Math.min(width / 2, height / 2, depth / 2, radius);
    if (seg === 1) {
      this.copy(new THREE.BoxGeometry(1, 1, 1));
      return;
    }
    const { sign, dir, nrm, arc, near, perFace } = ball(seg);
    const size = [width, height, depth];
    const box = size.map((s) => s * (1 / 2) - radius);
    const n = perFace * 6;
    const pos = new Float32Array(n * 3);
    const uvs = new Float32Array(n * 2);
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] = box[0] * sign[i] + dir[i] * radius;
      pos[i + 1] = box[1] * sign[i + 1] + dir[i + 1] * radius;
      pos[i + 2] = box[2] * sign[i + 2] + dir[i + 2] * radius;
    }
    const round = (2 * Math.PI * radius) / 4;
    for (let f = 0; f < 6; f++) {
      for (let j = 0; j < 2; j++) {
        const [along, , turned] = FACES[f][j === 0 ? 1 : 2];
        const middle = Math.max(size[along] - 2 * radius, 0);
        const share = (0.5 * round) / (round + middle);
        const flat = middle / (round + middle);
        for (let k = f * perFace, end = k + perFace; k < end; k++) {
          const a = arc[k * 2 + j];
          const t = near[k * 2 + j] ? a * share : flat + share + share * (1.0 - a);
          uvs[k * 2 + j] = turned ? 1.0 - t : t;
        }
      }
      this.addGroup(f * perFace, perFace, f);
    }
    this.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.setAttribute('normal', new THREE.BufferAttribute(nrm.slice(), 3));
    this.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
}
