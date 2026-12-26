import * as THREE from 'three';
import { FilmPost, FILM_ASPECT } from '../src/fx/FilmPost';

/**
 * Pictures taken inside the game's own levels: the poster Ravi stood in them, through Level 21's film camera.
 * In the game's page (?mute), after gallery.js has got a level up:
 *   const T = await import('/posters/stage.ts'); await T.load(); T.put(T.P.hero(...), V(..), yaw); T.look({...})
 */
if (!document.getElementById('log')) {
  const d = document.createElement('div');
  d.id = 'log';
  d.style.display = 'none';
  document.body.appendChild(d);
}
interface Level { scene: THREE.Scene; player?: { camera: THREE.PerspectiveCamera }; camera?: THREE.PerspectiveCamera; view?: THREE.PerspectiveCamera; fpCam?: THREE.PerspectiveCamera }
interface Engine { renderer: THREE.WebGLRenderer; currentScene: Level }
const engine = (window as unknown as { __game: { engine: Engine } }).__game.engine;
export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
export { THREE };
export let P: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
export async function load(): Promise<void> {
  if (P) return;
  await import('./studio');
  await import('./cast');
  await import('./hero');
  P = (window as unknown as { P: typeof P }).P;
  await P.ready;
}

const added: THREE.Object3D[] = [];
export function clear(): void { for (const o of added.splice(0)) o.removeFromParent(); }
export function add<T extends THREE.Object3D>(o: T): T { engine.currentScene.scene.add(o); added.push(o); return o; }
/** One of the cast stood at `at`, facing `yaw` degrees round from +Z. */
export function put(s: { g: THREE.Object3D; f: number }, at: THREE.Vector3, yaw = 0, ground = true, tilt?: THREE.Euler): THREE.Group {
  const h = new THREE.Group();
  const g = s.g.clone();
  if (s.f < 0) g.rotation.y = Math.PI;
  h.add(g);
  h.position.copy(at);
  h.rotation.y = THREE.MathUtils.degToRad(yaw);
  if (tilt) h.rotation.copy(tilt);
  h.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
  if (ground) {
    // What a foot keeps the light off, right where it's down
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    const r = x.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(0,0,0,0.75)');
    r.addColorStop(0.45, 'rgba(0,0,0,0.38)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = r;
    x.fillRect(0, 0, 128, 128);
    const m = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    for (const [fx, fz] of [[0.19, 0.27], [-0.17, -0.2]]) {
      const q = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), m);
      q.rotation.x = -Math.PI / 2;
      q.position.set(fx, 0.015, fz);
      h.add(q);
    }
  }
  return add(h);
}
/** A lamp that only reaches so far, aimed. */
export function lamp(colour: number, k: number, from: THREE.Vector3, to: THREE.Vector3, reach = 8, angle = 0.6): THREE.SpotLight {
  const l = new THREE.SpotLight(colour, k, reach, angle, 0.7, 1.6);
  l.position.copy(from);
  l.target.position.copy(to);
  add(l.target);
  return add(l);
}

export interface Look {
  at: THREE.Vector3; to: THREE.Vector3; fov?: number; roll?: number;
  w?: number; h?: number;
  exposure?: number; focus?: number; blur?: number; sun?: THREE.Vector3;
  /** Leave his first-person hands and gun in. */
  hands?: boolean;
  /** Drawn over the finished picture. */
  over?: (g: CanvasRenderingContext2D, w: number, h: number) => void;
}
let post: FilmPost | null = null;
export function look(o: Look): HTMLCanvasElement {
  const r = engine.renderer;
  const sc = engine.currentScene;
  if (!post) {
    post = new FilmPost(true);
    // (some of the levels' materials give the odd pixel that isn't a number, and the bloom spreads it over everything)
    const m = (post as unknown as { dof: { material: THREE.ShaderMaterial } }).dof.material;
    m.fragmentShader = m.fragmentShader
      .replace('uniform vec2 uTexel;', 'uniform vec2 uTexel;\nvec3 clean(vec3 c) { return vec3(c.r >= 0.0 && c.r < 4000.0 ? c.r : 0.0, c.g >= 0.0 && c.g < 4000.0 ? c.g : 0.0, c.b >= 0.0 && c.b < 4000.0 ? c.b : 0.0); }')
      .replace('texture2D(tMap, vUv).rgb', 'clean(texture2D(tMap, vUv).rgb)')
      .replace('texture2D(tMap, uv).rgb', 'clean(texture2D(tMap, uv).rgb)');
  }
  const w = o.w ?? 1280, h = o.h ?? 720;
  // (the film camera's frame is wider than this one: the sides come off)
  const W = Math.ceil((h * FILM_ASPECT) / 2) * 2;
  const c = post.camera;
  // `fov` is top to bottom, which the crop leaves alone
  c.fov = o.fov ?? 40;
  c.near = 0.05;
  c.far = 6000;
  c.up.set(0, 1, 0);
  c.position.copy(o.at);
  c.lookAt(o.to);
  c.rotateZ(o.roll ?? 0);
  c.updateMatrixWorld(true);
  const L = post.look;
  L.exposure = o.exposure ?? 1;
  L.focus = o.focus ?? o.at.distanceTo(o.to);
  L.blur = Math.max(o.blur ?? 0, 0.002);
  L.fade = 1;
  L.ghosts = 0;
  const his = [sc.player?.camera, sc.camera, sc.view, sc.fpCam].filter((q): q is THREE.PerspectiveCamera => !!q);
  const was = his.map((q) => q.visible);
  // (what hangs off his own camera: hands, guns, the visor; its lamps are left, or every shader's rebuilt)
  const hid: THREE.Object3D[] = [];
  if (!o.hands) for (const q of his) q.traverse((m) => { if (((m as THREE.Mesh).isMesh || (m as THREE.Sprite).isSprite) && m.visible) { m.visible = false; hid.push(m); } });
  r.setPixelRatio(1);
  r.setSize(W, h, false);
  post.render(r, sc.scene, o.sun ?? c.getWorldDirection(V(0, 0, 0)).negate(), 1);
  for (const m of hid) m.visible = true;
  his.forEach((q, i) => (q.visible = was[i]));
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d')!;
  g.drawImage(r.domElement, Math.round((W - w) / 2), 0, w, h, 0, 0, w, h);
  o.over?.(g, w, h);
  return cv;
}
