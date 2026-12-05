import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Ravi's Glock and his shotgun, loaded and parsed once for the whole game —
 * the way the AK is (AkModel).
 *
 * Every level builds its own viewmodels, and each of them used to load its
 * glb for itself. The bytes came out of the browser's cache, but every copy
 * was parsed again, its textures decoded again, and it arrived whenever it
 * arrived: on the deployed game usually after the level's shader warm-up had
 * already run. So the first time the gun came up — the first switch to it —
 * its materials compiled and its textures went up to the GPU on that frame,
 * and the game hitched. Now main holds the first level behind its loading
 * card until both have arrived, and every copy shares the one set of
 * geometry, materials and textures: uploaded once, compiled once, warmed up
 * with everything else.
 */
const templates = new Map<string, THREE.Group>();
const loading = new Map<string, Promise<THREE.Group>>();

function load(name: string): Promise<THREE.Group> {
  let p = loading.get(name);
  if (!p) {
    p = new GLTFLoader().loadAsync(`${import.meta.env.BASE_URL}models/${name}.glb`).then((gltf) => {
      templates.set(name, gltf.scene);
      return gltf.scene;
    });
    loading.set(name, p);
  }
  return p;
}

/** Both guns, for main to wait on before the first level is built. */
export function loadGunModels(): Promise<unknown> {
  return Promise.all([load('glock'), load('shotgun')]);
}

/** A copy for `fn`: straight away if it has arrived, or as soon as it does. Shares the original's geometry and materials. */
function withModel(name: string, fn: (copy: THREE.Group) => void): void {
  const t = templates.get(name);
  if (t) {
    fn(t.clone(true));
    return;
  }
  void load(name).then((g) => fn(g.clone(true)));
}

export const withGlock = (fn: (copy: THREE.Group) => void): void => withModel('glock', fn);
export const withShotgun = (fn: (copy: THREE.Group) => void): void => withModel('shotgun', fn);
