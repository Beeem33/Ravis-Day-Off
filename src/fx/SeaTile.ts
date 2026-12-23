import * as THREE from 'three';

/**
 * SeaTile — a square of real sea, that repeats: a wind-driven wave spectrum
 * (Phillips) turned into a surface by an inverse FFT, once, on load. R and G
 * hold its slope across and down the tile, B how high it is, A how nearly
 * its crests are folding over (where the white water is). Mipmapped, so far
 * off it goes smooth rather than shimmering; the shaders lay it over itself
 * at several sizes, turned and drifting different ways, and work the glitter
 * out from the slopes that are too fine to see.
 */
const N = 256;

/** Slopes are stored −4..4 times their own spread. */
export const SEA_TILE_RANGE = 4;

function fft(re: Float32Array, im: Float32Array, at: number, step: number): void {
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = at + i * step;
      const b = at + j * step;
      [re[a], re[b]] = [re[b], re[a]];
      [im[a], im[b]] = [im[b], im[a]];
    }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = (2 * Math.PI) / len;
    for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k);
      const wi = Math.sin(ang * k);
      for (let i = k; i < N; i += len) {
        const a = at + i * step;
        const b = at + (i + len / 2) * step;
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

let tile: THREE.DataTexture | null = null;

export function seaTile(): THREE.DataTexture {
  if (tile) return tile;
  // (the same sea every time)
  let seed = 90210;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gauss = (): number => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const n2 = N * N;
  const hr = new Float32Array(n2);
  const hi = new Float32Array(n2);
  const kx = new Float32Array(n2);
  const kz = new Float32Array(n2);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = i < N / 2 ? i : i - N;
      const z = j < N / 2 ? j : j - N;
      const at = j * N + i;
      kx[at] = x;
      kz[at] = z;
      const k = Math.hypot(x, z);
      if (k < 1.5 || k > N * 0.42) continue;
      // The longest waves about a sixth of the tile; along the wind mostly, a little of everything across it
      const along = Math.abs(x / k) ** 2 * 0.86 + 0.14;
      const p = (Math.exp(-1 / (k * 0.17) ** 2) / k ** 3.7) * along * Math.exp(-((k / 95) ** 2));
      const a = Math.sqrt(p / 2);
      hr[at] = gauss() * a;
      hi[at] = gauss() * a;
    }
  }
  /** The surface of the spectrum times (i if `turn`) f(kx, kz). */
  const field = (f: (x: number, z: number) => number, turn: boolean): Float32Array => {
    const re = new Float32Array(n2);
    const im = new Float32Array(n2);
    for (let a = 0; a < n2; a++) {
      const m = f(kx[a], kz[a]);
      re[a] = turn ? -hi[a] * m : hr[a] * m;
      im[a] = turn ? hr[a] * m : hi[a] * m;
    }
    for (let j = 0; j < N; j++) fft(re, im, j * N, 1);
    for (let i = 0; i < N; i++) fft(re, im, i, N);
    return re;
  };
  const len = (x: number, z: number): number => Math.hypot(x, z) || 1;
  const h = field(() => 1, false);
  const sx = field((x) => x, true);
  const sz = field((_, z) => z, true);
  // How the crests are squeezed together as the water goes round under them
  const jx = field((x, z) => (x * x) / len(x, z), false);
  const jz = field((x, z) => (z * z) / len(x, z), false);
  const jxz = field((x, z) => (x * z) / len(x, z), false);
  const spread = (f: Float32Array): number => Math.sqrt(f.reduce((s, v) => s + v * v, 0) / n2);
  const ss = Math.sqrt((spread(sx) ** 2 + spread(sz) ** 2) / 2);
  const sh = spread(h);
  const squeeze = 0.38 / spread(jx);
  const data = new Uint8Array(n2 * 4);
  const byte = (v: number): number => Math.max(0, Math.min(255, Math.round((v / (2 * SEA_TILE_RANGE) + 0.5) * 255)));
  for (let a = 0; a < n2; a++) {
    const J = (1 - squeeze * jx[a]) * (1 - squeeze * jz[a]) - (squeeze * jxz[a]) ** 2;
    data[a * 4] = byte(sx[a] / ss);
    data[a * 4 + 1] = byte(sz[a] / ss);
    data[a * 4 + 2] = byte(h[a] / sh);
    data[a * 4 + 3] = Math.max(0, Math.min(255, (1 - J) * 200));
  }
  tile = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.magFilter = THREE.LinearFilter;
  tile.generateMipmaps = true;
  tile.anisotropy = 8;
  tile.needsUpdate = true;
  return tile;
}

/**
 * The layers put together. `seaAt(p, fp, wind)`: the sea's slope at p (metres), its height
 * (spreads), the fold of its crests and the spread of the slopes finer than
 * a pixel `fp` metres across; `wind` scales the lot. Needs uTile and uTime.
 */
export const SEA_GLSL = /* glsl */ `
  uniform sampler2D uTile;
  struct Sea { vec2 g; float h; float fold; float rough; };
  // One layer: size m across, turned by (c, s), drifting; its slopes' spread
  void seaLayer(inout Sea o, vec2 p, float fp, float size, vec2 cs, vec2 drift, float slope, float hw, float fw) {
    vec2 q = vec2(cs.x * p.x - cs.y * p.y, cs.y * p.x + cs.x * p.y);
    vec4 t = texture2D(uTile, q / size + drift * uTime / size);
    vec2 g = (t.xy - 0.5) * ${(SEA_TILE_RANGE * 2).toFixed(1)} * slope;
    o.g += vec2(cs.x * g.x + cs.y * g.y, -cs.y * g.x + cs.x * g.y);
    o.h += (t.z - 0.5) * ${(SEA_TILE_RANGE * 2).toFixed(1)} * hw;
    o.fold += t.w * fw;
    // What the mipmaps have smoothed away is still there: it's in the glitter
    float lost = smoothstep(size / 170.0, size / 9.0, fp);
    o.rough += slope * slope * lost;
  }
  Sea seaAt(vec2 p, float fp, float wind) {
    Sea o = Sea(vec2(0.0), 0.0, 0.0, 0.0009);
    seaLayer(o, p, fp, 760.0, vec2(0.951, 0.309), vec2(9.0, 1.5), 0.030 * wind, 0.55, 0.22);
    seaLayer(o, p, fp, 233.0, vec2(0.819, -0.574), vec2(6.1, -1.0), 0.052 * wind, 0.35, 0.4);
    seaLayer(o, p, fp, 71.0, vec2(0.988, 0.156), vec2(3.6, 0.8), 0.066 * wind, 0.18, 0.38);
    seaLayer(o, p, fp, 19.0, vec2(0.743, 0.669), vec2(1.9, -0.6), 0.062 * wind, 0.06, 0.0);
    seaLayer(o, p, fp, 5.3, vec2(0.485, -0.875), vec2(0.8, 0.5), 0.05 * wind, 0.0, 0.0);
    return o;
  }
  // How much sky is in rough water, seen this steeply (the backs of the waves hide the glancing part of it)
  float seaFresnel(float c, float rough) {
    float s = sqrt(rough);
    return 0.02 + 0.98 * pow(1.0 - clamp(c, 0.0, 1.0), 5.0 * exp(-2.69 * s)) / (1.0 + 22.7 * pow(s, 1.5));
  }
  // The sun in it: how many of the facets too small to see are turned to throw it at the eye
  float seaGlitter(vec2 g, vec3 v, vec3 sun, float rough) {
    vec3 h = normalize(v + sun);
    vec2 m = -h.xz / max(h.y, 0.05) - g;
    float r2 = rough + 0.0011;
    float d = exp(-dot(m, m) / (2.0 * r2)) / (6.2832 * r2);
    float f = 0.02 + 0.98 * pow(1.0 - max(dot(h, v), 0.0), 5.0);
    return d * f / (4.0 * pow(h.y, 4.0) * max(v.y, 0.12));
  }
`;
