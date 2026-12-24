import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * A model file, fetched until it's here.
 *
 * It used to be asked for once. On a phone, where a connection drops for a
 * second between one mast and the next, that once was often enough to miss —
 * and with no model, everybody in the game was the box figure underneath for
 * the rest of the visit. So a try that fails, stalls or comes back cut short
 * is made again: quickly at first, then every so often for as long as it
 * takes.
 */
const WAITS = [0.4, 1, 2, 4, 6];
/** No bytes for this long (s) and the try's called off: a dead connection can otherwise hang for good. */
const STALL = 15;

let noted: () => void = () => {};
/** Settles once some file has failed every quick try: time to let the game start without it (it's still being tried for). */
export const modelsLate = new Promise<void>((done) => (noted = done));

async function attempt(url: string, again: boolean): Promise<GLTF> {
  const cut = new AbortController();
  let watch = 0;
  const alive = (): void => {
    window.clearTimeout(watch);
    watch = window.setTimeout(() => cut.abort(), STALL * 1000);
  };
  alive();
  try {
    // (past the browser's cache the second time: what's in there may be the half of it that arrived)
    const r = await fetch(url, { signal: cut.signal, cache: again ? 'reload' : 'default' });
    if (!r.ok) throw new Error(`${r.status} for ${url}`);
    let bytes: ArrayBuffer;
    if (r.body) {
      const parts: Uint8Array[] = [];
      let size = 0;
      const from = r.body.getReader();
      for (;;) {
        const { done, value } = await from.read();
        if (done) break;
        alive();
        parts.push(value);
        size += value.length;
      }
      const all = new Uint8Array(size);
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        at += p.length;
      }
      bytes = all.buffer;
    } else {
      bytes = await r.arrayBuffer();
    }
    return await new GLTFLoader().parseAsync(bytes, '');
  } finally {
    window.clearTimeout(watch);
  }
}

export async function loadGlb(url: string): Promise<GLTF> {
  for (let n = 0; ; n++) {
    try {
      return await attempt(url, n > 0);
    } catch (err) {
      console.warn(`model try ${n + 1} failed`, url, err);
      if (n === WAITS.length) noted();
      await new Promise((go) => window.setTimeout(go, (WAITS[n] ?? 15) * 1000));
    }
  }
}
