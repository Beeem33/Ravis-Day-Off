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
 *
 * And the count's the same in every scene that's lit at all, near enough
 * (ROOM): a shader one level has built is the very one the next asks for,
 * and the browser has it already. The stand-ins come last and end the loop
 * over the lights (see shaderPatches), so room for more costs nothing.
 */
type Kind = 'PointLight' | 'SpotLight' | 'DirectionalLight' | 'HemisphereLight' | 'RectAreaLight';
/** Counted up to a whole number of these. */
const ROOM: Record<string, number> = { PointLight: 24, SpotLight: 4, DirectionalLight: 2, HemisphereLight: 2 };
const KINDS: readonly Kind[] = ['PointLight', 'SpotLight', 'DirectionalLight', 'HemisphereLight', 'RectAreaLight'];

/** So many shaders are kept, and no more. */
const MOST = 900;

interface Lock {
  /** The most of each kind (`*`: casting shadows) the scene has had. */
  most: Map<string, number>;
  /** How many of each it's drawn with. */
  target: Map<string, number>;
  /** Its stand-ins, by kind. */
  pool: Map<string, THREE.Light[]>;
  group: THREE.Group;
}

const locks = new WeakMap<THREE.Scene, Lock>();
const seen = new Map<string, number>();
const lit = new Map<string, number>();

/** Whether shadows are drawn at all just now: a few levels have them on (and the menu). */
let shadows = false;
/** Lights that would cast one, if they were. */
const casters = new WeakSet<THREE.Light>();

function keyOf(l: THREE.Light): string | null {
  if (!(KINDS as readonly string[]).includes(l.type)) return null;
  // (with shadows off, a light that says it casts one still gets shaders of its own)
  if (l.castShadow && !(shadows && l.type !== 'PointLight')) {
    l.castShadow = false;
    casters.add(l);
  } else if (shadows && l.type !== 'PointLight' && casters.delete(l)) l.castShadow = true;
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
  if (key.endsWith('*')) l.castShadow = true;
  l.position.set(0, -10000, 0);
  // (below zero: nothing after it, the end of the lights)
  if (type === 'PointLight' || type === 'SpotLight') (l as THREE.PointLight).decay = -1;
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

/** Lights left out of the picture being drawn: put back straight after. */
const unlit: THREE.Light[] = [];
const view = new THREE.Frustum();
const viewAt = new THREE.Matrix4();
const reach = new THREE.Sphere();
/** (off, to compare the two) */
export const lightCull = { on: true };

/**
 * Lights that can't show in this picture: turned all the way down, or with
 * a range that ends before anything the camera can see. Every lit pixel used
 * to be worked out against those too. Hidden for the one draw, a stand-in
 * takes each one's place, and the stand-ins end the loop.
 */
function dropUnseen(scene: THREE.Scene, camera: THREE.Camera): void {
  putBack();
  if (!lightCull.on) return;
  camera.updateWorldMatrix(true, false);
  view.setFromProjectionMatrix(viewAt.multiplyMatrices(camera.projectionMatrix, viewAt.copy(camera.matrixWorld).invert()));
  const look = (o: THREE.Object3D): void => {
    if (!o.visible) return;
    const l = o as THREE.PointLight;
    if ((l.isPointLight || (l as unknown as THREE.SpotLight).isSpotLight) && !l.castShadow && !l.children.length) {
      let seen = l.intensity > 0;
      if (seen && l.distance > 0) {
        l.updateWorldMatrix(true, false);
        reach.center.setFromMatrixPosition(l.matrixWorld);
        // (a little over: smoke and sparks are lit by where their middles are)
        reach.radius = l.distance + 0.75;
        seen = view.intersectsSphere(reach);
      }
      if (!seen) {
        l.visible = false;
        unlit.push(l);
      }
      return;
    }
    const ch = o.children;
    for (let i = 0; i < ch.length; i++) look(ch[i]);
  };
  look(scene);
}

function putBack(): void {
  for (const l of unlit) l.visible = true;
  unlit.length = 0;
}

/** Top the scene's lights up to its count with stand-ins, just before it's drawn. */
export function holdLights(scene: THREE.Scene): void {
  let lock = locks.get(scene);
  if (!lock) {
    const group = new THREE.Group();
    group.name = 'LightLock';
    lock = { most: new Map(), target: new Map(), pool: new Map(), group };
    locks.set(scene, lock);
  }
  // (last, always: whatever's been added since goes in front)
  if (scene.children[scene.children.length - 1] !== lock.group) scene.add(lock.group);
  seen.clear();
  lit.clear();
  count(scene, true, lock.group);
  const { most } = lock;
  for (const [k, n] of seen) {
    if (n > (most.get(k) ?? 0)) most.set(k, n);
    lock.target.set(k, most.get(k)!);
  }
  if (most.size)
    for (const k in ROOM) {
      const cast = most.get(k + '*') ?? 0;
      lock.target.set(k, Math.max(1, Math.ceil(((most.get(k) ?? 0) + cast) / ROOM[k])) * ROOM[k] - cast);
    }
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

const plains = new WeakMap<THREE.FogExp2, THREE.Fog>();

/** Draw (or compile) with the thickening kind of fog put as the plain kind (see shaderPatches). */
function withFog<T>(scene: THREE.Object3D | null | undefined, go: () => T): T {
  const s = scene as THREE.Scene | null | undefined;
  const fog = s?.isScene ? s.fog : null;
  if (!fog || !(fog as THREE.FogExp2).isFogExp2) return go();
  const thick = fog as THREE.FogExp2;
  let f = plains.get(thick);
  if (!f) plains.set(thick, (f = new THREE.Fog(0)));
  f.color = thick.color;
  f.near = -1e6;
  f.far = thick.density;
  s!.fog = f;
  try {
    return go();
  } finally {
    s!.fog = fog;
  }
}

/**
 * Every picture in the scene up to the graphics card, on things that are shown
 * and things that aren't yet: otherwise each goes up on the frame it's first
 * seen, and a few big ones together (a man coming through a door) stop the game.
 */
function sendPictures(renderer: THREE.WebGLRenderer, scene: THREE.Object3D): void {
  const done = new Set<unknown>();
  const send = (v: unknown): void => {
    const t = v as (THREE.Texture & { isVideoTexture?: boolean; isFramebufferTexture?: boolean; isDepthTexture?: boolean }) | null;
    if (!t?.isTexture || done.has(t)) return;
    done.add(t);
    // (not one that's drawn on the card itself, or isn't here yet)
    const image = t.image as { width?: number; complete?: boolean } | null;
    if (!t.version || t.isRenderTargetTexture || t.isVideoTexture || t.isFramebufferTexture || t.isDepthTexture || !image?.width || image.complete === false) return;
    renderer.initTexture(t);
  };
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!m) return;
    for (const one of Array.isArray(m) ? m : [m]) {
      if (!one || done.has(one)) continue;
      done.add(one);
      for (const k in one) send((one as unknown as Record<string, unknown>)[k]);
      const u = (one as THREE.ShaderMaterial).uniforms;
      if (u) for (const k in u) send(u[k]?.value);
    }
  });
}

/** Wrap the renderer once, so every draw and every warm-up compile holds the count. */
export function installLightLock(renderer: THREE.WebGLRenderer): void {
  const r = renderer as THREE.WebGLRenderer & { __lightLock?: boolean };
  if (r.__lightLock) return;
  r.__lightLock = true;
  // A shader's thrown away with the last material that used it, which is when a level's left: the
  // next level, or the same one again, would have to build it over. They're kept instead.
  type Program = { usedTimes: number };
  const kept = new WeakSet<Program>();
  const met = new WeakSet<THREE.Object3D>();
  let many = 0;
  const keep = (): void => {
    const all = renderer.info.programs as unknown as Program[] | null;
    if (!all || all.length === many || all.length > MOST) return;
    for (const p of all) {
      if (kept.has(p)) continue;
      kept.add(p);
      p.usedTimes++;
    }
    many = all.length;
  };
  // One written by hand is known by its number, and three gives out a new number once the last material
  // with it is thrown away: kept or not, it would be built again. So the first of each to go isn't
  // counted as gone.
  const written = new Set<string>();
  const dispose = THREE.Material.prototype.dispose;
  THREE.ShaderMaterial.prototype.dispose = function (this: Omit<THREE.ShaderMaterial, 'isShaderMaterial'> & { isShaderMaterial: boolean }): void {
    const code = this.vertexShader + this.fragmentShader;
    const first = !written.has(code) && written.size < MOST;
    if (first) {
      written.add(code);
      this.isShaderMaterial = false;
    }
    dispose.call(this);
    if (first) this.isShaderMaterial = true;
  };
  const render = renderer.render.bind(renderer);
  const compile = renderer.compile.bind(renderer);
  renderer.render = (scene: THREE.Object3D, camera: THREE.Camera): void => {
    shadows = renderer.shadowMap.enabled;
    if ((scene as THREE.Scene).isScene) {
      dropUnseen(scene as THREE.Scene, camera);
      holdLights(scene as THREE.Scene);
    }
    withFog(scene, () => {
      // The first time a scene's drawn, everything in it is asked for at once, shown or not: the
      // browser builds them side by side. Drawn straight off, each was only asked for when it was
      // come to, and waited for before the next.
      if ((scene as THREE.Scene).isScene && !met.has(scene)) {
        met.add(scene);
        compile(scene, camera);
        sendPictures(renderer, scene);
      }
      render(scene, camera);
    });
    putBack();
    keep();
  };
  renderer.compile = ((scene: THREE.Object3D, camera: THREE.Camera, target?: THREE.Scene | null) => {
    shadows = renderer.shadowMap.enabled;
    if ((scene as THREE.Scene).isScene) holdLights(scene as THREE.Scene);
    if (target && target.isScene) holdLights(target);
    const made = withFog(target ?? scene, () => compile(scene, camera, target));
    keep();
    return made;
  }) as typeof renderer.compile;
}
