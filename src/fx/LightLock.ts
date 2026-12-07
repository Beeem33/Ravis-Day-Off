import * as THREE from 'three';

/**
 * Every scene drawn with the same number of lights of each kind, all level
 * long, whatever is shown or hidden.
 *
 * three.js builds each lit material's shader for an exact count of point,
 * spot, directional and hemisphere lights in the scene. When that count
 * changes — a group with a lamp in it hidden or shown (the van on the runway
 * before it turns up, the cave's return room culled by distance), a light
 * taken out — every lit material in view is rebuilt for the new count on that
 * frame. On a fast GPU that's a stutter; on a machine where shader compiles
 * are slow (Windows' ANGLE, most laptops) it is a freeze of seconds, in the
 * middle of play, for no reason a player can see.
 *
 * So each scene keeps a count per kind of light: the most it has ever had in
 * its graph, hidden or not. Every time it's drawn (or compiled, for the
 * warm-up), any of those that aren't lit right now — hidden, inside a hidden
 * group, removed — are stood in for by a light of the same kind at zero
 * intensity, far away. The number the shaders see never moves, so nothing is
 * ever rebuilt for it, and the stand-ins light nothing.
 */
type Kind = 'PointLight' | 'SpotLight' | 'DirectionalLight' | 'HemisphereLight' | 'RectAreaLight';
const KINDS: readonly Kind[] = ['PointLight', 'SpotLight', 'DirectionalLight', 'HemisphereLight', 'RectAreaLight'];

interface Lock {
  /** The most of each kind (and shadow flag) the scene has had. */
  target: Map<string, number>;
  /** Its stand-ins, by kind. */
  pool: Map<string, THREE.Light[]>;
  group: THREE.Group;
}

const locks = new WeakMap<THREE.Scene, Lock>();
const seen = new Map<string, number>();
const lit = new Map<string, number>();

function keyOf(l: THREE.Light): string | null {
  if (!(KINDS as readonly string[]).includes(l.type)) return null;
  return l.type + (l.castShadow ? '*' : '');
}

function standIn(key: string): THREE.Light {
  const type = key.replace('*', '') as Kind;
  let l: THREE.Light;
  switch (type) {
    case 'PointLight':
      l = new THREE.PointLight(0x000000, 0, 1, 2);
      break;
    case 'SpotLight':
      l = new THREE.SpotLight(0x000000, 0, 1, 0.1, 0, 2);
      break;
    case 'DirectionalLight':
      l = new THREE.DirectionalLight(0x000000, 0);
      break;
    case 'HemisphereLight':
      l = new THREE.HemisphereLight(0x000000, 0x000000, 0);
      break;
    default:
      l = new THREE.RectAreaLight(0x000000, 0, 0.01, 0.01);
  }
  l.castShadow = key.endsWith('*');
  l.position.set(0, -10000, 0);
  l.name = 'LightLock stand-in';
  return l;
}

function count(o: THREE.Object3D, shown: boolean, group: THREE.Group): void {
  if (o === group) return;
  shown = shown && o.visible;
  if ((o as THREE.Light).isLight) {
    const k = keyOf(o as THREE.Light);
    if (k) {
      seen.set(k, (seen.get(k) ?? 0) + 1);
      if (shown) lit.set(k, (lit.get(k) ?? 0) + 1);
    }
  }
  const ch = o.children;
  for (let i = 0; i < ch.length; i++) count(ch[i], shown, group);
}

/** Top the scene's lights up to its count with stand-ins, just before it's drawn. */
export function holdLights(scene: THREE.Scene): void {
  let lock = locks.get(scene);
  if (!lock) {
    const group = new THREE.Group();
    group.name = 'LightLock';
    lock = { target: new Map(), pool: new Map(), group };
    locks.set(scene, lock);
  }
  if (lock.group.parent !== scene) scene.add(lock.group);
  seen.clear();
  lit.clear();
  count(scene, true, lock.group);
  for (const [k, n] of seen) if (n > (lock.target.get(k) ?? 0)) lock.target.set(k, n);
  for (const [k, n] of lock.target) {
    const need = n - (lit.get(k) ?? 0);
    let pool = lock.pool.get(k);
    if (!pool) lock.pool.set(k, (pool = []));
    while (pool.length < need) {
      const l = standIn(k);
      pool.push(l);
      lock.group.add(l);
    }
    for (let i = 0; i < pool.length; i++) pool[i].visible = i < need;
  }
}

/** Wrap the renderer once, so every draw and every warm-up compile holds the count. */
export function installLightLock(renderer: THREE.WebGLRenderer): void {
  const r = renderer as THREE.WebGLRenderer & { __lightLock?: boolean };
  if (r.__lightLock) return;
  r.__lightLock = true;
  const render = renderer.render.bind(renderer);
  renderer.render = (scene: THREE.Object3D, camera: THREE.Camera): void => {
    if ((scene as THREE.Scene).isScene) holdLights(scene as THREE.Scene);
    render(scene, camera);
  };
  const compile = renderer.compile.bind(renderer);
  renderer.compile = ((scene: THREE.Object3D, camera: THREE.Camera, target?: THREE.Scene | null) => {
    if ((scene as THREE.Scene).isScene) holdLights(scene as THREE.Scene);
    if (target && target.isScene) holdLights(target);
    return compile(scene, camera, target);
  }) as typeof renderer.compile;
}
