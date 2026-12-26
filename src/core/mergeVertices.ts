import * as THREE from 'three';
import { mergeVertices as slow } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * three's mergeVertices, by numbers in a table instead of a string for every
 * corner: the same corners made one, in the same order, in a tenth of the
 * time. (A planet's worth of rock was seconds of a level's loading.)
 */
export function mergeVertices(g: THREE.BufferGeometry, tolerance = 1e-4): THREE.BufferGeometry {
  const names = Object.keys(g.attributes);
  const atts = names.map((n) => g.attributes[n] as THREE.BufferAttribute);
  // Anything out of the ordinary goes the long way
  if (Object.keys(g.morphAttributes).length || atts.some((a) => !a.isBufferAttribute || a.normalized || !(a.array instanceof Float32Array))) return slow(g, tolerance);
  tolerance = Math.max(tolerance, Number.EPSILON);
  const by = Math.pow(10, Math.log10(1 / tolerance));
  const add = tolerance * 0.5 * by;
  const from = g.index;
  const n = from ? from.count : atts[0].count;
  const wide = atts.reduce((s, a) => s + a.itemSize, 0);
  const row = new Int32Array(n * wide); // each kept corner's, one after another
  let size = 16;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const first = new Uint32Array(n);
  const index: number[] = new Array(n);
  let count = 0;
  for (let i = 0; i < n; i++) {
    const v = from ? from.getX(i) : i;
    const at = count * wide;
    let c = at;
    let h = 7;
    for (const a of atts) {
      const src = a.array;
      const w = a.itemSize;
      for (let j = 0, p = v * w; j < w; j++, p++) {
        const k = (src[p] * by + add) | 0;
        row[c++] = k;
        h = Math.imul(h ^ k, 0x5bd1e995);
        h ^= h >>> 13;
      }
    }
    let slot = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const k = table[slot];
      if (k < 0) {
        table[slot] = count;
        first[count] = v;
        index[i] = count++;
        break;
      }
      let j = 0;
      for (const o = k * wide; j < wide && row[o + j] === row[at + j]; ) j++;
      if (j === wide) {
        index[i] = k;
        break;
      }
      slot = (slot + 1) & (size - 1);
    }
  }
  const out = g.clone();
  names.forEach((name, q) => {
    const a = atts[q];
    const w = a.itemSize;
    const to = new Float32Array(count * w);
    for (let i = 0, p = 0; i < count; i++) for (let j = 0, s = first[i] * w; j < w; j++) to[p++] = a.array[s++];
    out.setAttribute(name, new THREE.BufferAttribute(to, w));
  });
  out.setIndex(index);
  return out;
}
