import * as THREE from 'three';
import { Enemy } from '../entities/Enemy';
import { HitmanVisual } from '../entities/HitmanVisual';
import { Hound, alienCannon } from '../entities/AlienCreatures';

/**
 * The pictures on the Extraterrestrial Weaponry Branch's page of Calamity
 * Company's intranet, taken with the game's own models: what they keep down
 * there, and what they do with it. Dark, grainy, nobody posing, and nothing
 * written on or under any of them to say what they're of. Each is set up in
 * a little black studio of its own, rendered, copied off the canvas and
 * graded like bad film, and taken down again.
 */

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const W = 720;
const H = 480;

let cache: HTMLCanvasElement[] | null = null;

/** The photos (taken the first time they're asked for; the models have to have loaded). */
export function ecPhotos(renderer: THREE.WebGLRenderer): HTMLCanvasElement[] {
  if (cache) return cache;
  if (!HitmanVisual.ready) return [];
  cache = shoot(renderer);
  return cache;
}

let seed = 1;
const rnd = (): number => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** Bare concrete, stained and streaked. */
function concrete(repX: number, repY: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = '#77777a';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    const r = 8 + rnd() * 60;
    const x = rnd() * 512;
    const y = rnd() * 512;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const d = rnd() < 0.6 ? '20,20,22' : '150,150,150';
    gr.addColorStop(0, `rgba(${d},${0.05 + rnd() * 0.12})`);
    gr.addColorStop(1, `rgba(${d},0)`);
    g.fillStyle = gr;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(18,16,14,${0.08 + rnd() * 0.2})`;
    g.fillRect(rnd() * 512, 0, 2 + rnd() * 8, 80 + rnd() * 420);
  }
  g.fillStyle = 'rgba(12,12,12,.55)';
  g.fillRect(0, 254, 512, 3);
  g.fillRect(254, 0, 3, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX, repY);
  return t;
}

/** A dark stain laid on a surface: a dragged smear, or the burnt outline of a man. */
function stain(kind: 'drag' | 'man', w: number, h: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 512;
  const g = c.getContext('2d')!;
  if (kind === 'drag') {
    for (let i = 0; i < 70; i++) {
      const x = 128 + (rnd() - 0.5) * 120;
      g.strokeStyle = `rgba(38,5,4,${0.12 + rnd() * 0.35})`;
      g.lineWidth = 2 + rnd() * 13;
      g.beginPath();
      g.moveTo(x, 20 + rnd() * 150);
      g.bezierCurveTo(x + (rnd() - 0.5) * 50, 200, x + (rnd() - 0.5) * 50, 330, x + (rnd() - 0.5) * 30, 380 + rnd() * 125);
      g.stroke();
    }
  } else {
    // Him, hands up in front of him, burnt on to the wall
    g.filter = 'blur(5px)';
    g.fillStyle = 'rgba(4,3,3,.96)';
    g.strokeStyle = 'rgba(4,3,3,.96)';
    g.lineCap = 'round';
    g.beginPath();
    g.ellipse(128, 86, 27, 34, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.roundRect(84, 122, 88, 172, 26);
    g.fill();
    const limb = (lw: number, ...p: number[]): void => {
      g.lineWidth = lw;
      g.beginPath();
      g.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
      g.stroke();
    };
    limb(27, 94, 142, 52, 176, 64, 92);
    limb(27, 162, 142, 206, 172, 192, 84);
    limb(36, 108, 280, 98, 390, 92, 492);
    limb(36, 148, 280, 162, 388, 170, 492);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, transparent: true, roughness: 0.35, depthWrite: false }));
}

function hound(x: number, z: number, yaw: number, s = 1): Hound {
  const h = new Hound();
  h.group.position.set(x, 0, z);
  h.group.rotation.y = yaw;
  h.yaw = yaw;
  h.group.scale.setScalar(s);
  h.state = 'lurk';
  h.stateT = -1e9;
  return h;
}

/** Copy the frame off the renderer's canvas, and make it look like something nobody was meant to keep (`keep`: how much of its own colour is left). */
function snap(renderer: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, tint: [number, number, number], grain: number, cctv = false, keep = cctv ? 0 : 0.5):  HTMLCanvasElement {
  const src = renderer.domElement;
  cam.aspect = src.width / src.height;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);
  scene.updateMatrixWorld(true);
  renderer.render(scene, cam);
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const g = out.getContext('2d', { willReadFrequently: true })!;
  let sw = src.width;
  let sh = (sw * H) / W;
  if (sh > src.height) {
    sh = src.height;
    sw = (sh * W) / H;
  }
  g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, W, H);
  const im = g.getImageData(0, 0, W, H);
  const d = im.data;
  for (let y = 0; y < H; y++) {
    const line = cctv && y % 3 === 0 ? 0.8 : 1;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const l = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2];
      const u = (x / W) * 2 - 1;
      const v = (y / H) * 2 - 1;
      const vig = Math.max(0, 1 - 0.42 * (u * u + v * v)) * line;
      const n = (rnd() - 0.5) * grain;
      for (let k = 0; k < 3; k++) d[i + k] = (l + (d[i + k] - l) * keep) * tint[k] * vig + n;
    }
  }
  g.putImageData(im, 0, 0);
  return out;
}

function shoot(renderer: THREE.WebGLRenderer): HTMLCanvasElement[] {
  const photos: HTMLCanvasElement[] = [];
  seed = 7;
  const wallMap = concrete(3, 1.5);
  const floorMap = concrete(4, 4);
  const steel = new THREE.MeshStandardMaterial({ color: 0x3c4044, roughness: 0.45, metalness: 0.6 });
  const made: THREE.Material[] = [steel];

  /** One picture: a room, one hard lamp and a little of a second, whatever `set` puts in it. */
  const take = (o: {
    key: [THREE.ColorRepresentation, number, THREE.Vector3, THREE.Vector3, number];
    back: [THREE.ColorRepresentation, number, THREE.Vector3];
    amb: number;
    fog: [number, number];
    wallZ: number;
    cam: [THREE.Vector3, THREE.Vector3, number];
    tint: [number, number, number];
    keep?: number;
    grain?: number;
    cctv?: boolean;
    set: (add: <T extends THREE.Object3D>(x: T) => T, man: (x: number, z: number, yaw: number, seed: number) => Enemy, dog: (h: Hound) => Hound) => void;
  }): void => {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(o.fog[0]);
    scene.fog = new THREE.FogExp2(o.fog[0], o.fog[1]);
    scene.add(new THREE.HemisphereLight(0x9fb0c0, 0x14120f, o.amb));
    const key = new THREE.SpotLight(o.key[0], o.key[1], 0, o.key[4], 0.55, 1.6);
    key.position.copy(o.key[2]);
    key.target.position.copy(o.key[3]);
    scene.add(key, key.target);
    const back = new THREE.PointLight(o.back[0], o.back[1], 0, 1.7);
    back.position.copy(o.back[2]);
    scene.add(back);
    const wm = new THREE.MeshStandardMaterial({ map: wallMap, roughness: 0.9 });
    const fm = new THREE.MeshStandardMaterial({ map: floorMap, roughness: 0.55 });
    made.push(wm, fm);
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(18, 5), wm);
    wall.position.set(0, 2.5, o.wallZ);
    wall.rotation.y = Math.PI;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(18, 24), fm);
    floor.rotation.x = -Math.PI / 2;
    scene.add(wall, floor);
    const people: Enemy[] = [];
    const dogs: Hound[] = [];
    o.set(
      (x) => (scene.add(x), x),
      (x, z, yaw, s) => {
        const e = new Enemy(V(x, 0, z), yaw, s, { name: 'CALAMITY STAFF', civilian: true });
        e.setCalm();
        scene.add(e.root);
        people.push(e);
        return e;
      },
      (h) => (scene.add(h.group), dogs.push(h), h)
    );
    for (let i = 0; i < 14; i++) {
      for (const p of people) p.update(1 / 30);
      for (const d of dogs) d.animate(1 / 30, i / 30);
    }
    const cam = new THREE.PerspectiveCamera(o.cam[2], 1.5, 0.05, 60);
    cam.position.copy(o.cam[0]);
    cam.lookAt(o.cam[1]);
    photos.push(snap(renderer, scene, cam, o.tint, o.grain ?? 26, o.cctv, o.keep));
    scene.clear();
  };
  const bars = (z: number, x0: number, x1: number, step: number): THREE.InstancedMesh => {
    const n = Math.floor((x1 - x0) / step) + 1;
    const m = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.022, 4, 10), steel, n);
    for (let i = 0; i < n; i++) m.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x0 + i * step, 2, z));
    m.frustumCulled = false;
    return m;
  };

  // ---- 1. Through the bars, by the flash: it's looking back, and there's something of somebody's on the floor
  take({
    key: [0xf2f6ff, 60, V(0.5, 1.5, -3.2), V(0, 0.7, 1), 0.5],
    back: [0x5a1010, 3, V(-1.6, 2.4, 2.4)],
    amb: 0.05, fog: [0x020203, 0.16], wallZ: 3.4,
    cam: [V(0.35, 1.35, -2.7), V(-0.02, 0.85, 0.6), 46],
    tint: [0.98, 1, 0.94],
    set: (add, _man, dog) => {
      add(bars(-0.95, -2.4, 2.4, 0.24));
      dog(hound(0.02, 0.75, Math.PI + 0.12, 1.25)).howl = 0;
      const s = add(stain('drag', 1.3, 2.6));
      s.rotation.set(-Math.PI / 2, 0, 0.5);
      s.position.set(-0.5, 0.004, -0.1);
    }
  });
  // ---- 2. From a camera up in a corner: a corridor, a trail down it, and what's at the end of the trail
  take({
    key: [0xffffff, 95, V(0, 4.4, 0.5), V(0, 0, 0.9), 0.52],
    back: [0xffffff, 48, V(0.5, 2.9, 7.6)],
    amb: 0.28, fog: [0x040504, 0.05], wallZ: 9,
    cam: [V(-1.9, 3.5, -3.6), V(0.15, 0.4, 2.6), 58],
    tint: [0.82, 1.06, 0.86], grain: 40, cctv: true,
    set: (add, _man, dog) => {
      for (const s of [-1, 1]) {
        const w = add(new THREE.Mesh(new THREE.PlaneGeometry(24, 5), new THREE.MeshStandardMaterial({ map: wallMap, roughness: 0.9 })));
        made.push(w.material as THREE.Material);
        w.rotation.y = -s * Math.PI / 2;
        w.position.set(s * 2.2, 2.5, 0);
      }
      for (const [z, l] of [[-0.4, 2.6], [1.8, 2.8], [4, 3]] as const) {
        const s = add(stain('drag', 1, l));
        s.rotation.x = -Math.PI / 2;
        s.position.set(0.1 + z * 0.08, 0.004 + z * 0.0004, z);
      }
      dog(hound(0.4, 4.7, Math.PI + 0.35, 1.15));
      dog(hound(-0.95, 6.1, Math.PI - 0.3, 1.05));
    }
  });
  // ---- 3. Five of them in a line in the smoke with the light behind them, and two of the hounds stood to heel
  take({
    key: [0xcfe0ff, 300, V(0, 3.4, 5.6), V(0, 0.9, 0), 0.9],
    back: [0xcfe0ff, 45, V(0, 1.7, 5.2)],
    amb: 0.02, fog: [0x232a31, 0.13], wallZ: 9,
    cam: [V(0, 0.62, -3.7), V(0, 1.18, 0.8), 50],
    tint: [0.92, 1, 1.06],
    set: (add, man, dog) => {
      for (const [x, z, s] of [[-2.2, 1.3, 913], [-1.1, 0.9, 927], [0, 0.7, 941], [1.1, 0.9, 951], [2.2, 1.3, 963]]) man(x, z, 0, s).hideWeapon();
      dog(hound(-0.58, -0.05, Math.PI, 0.95));
      dog(hound(0.62, 0, Math.PI, 0.95));
    }
  });
  // ---- 4. The range: what they've got out of the hounds' world, on its stand, and what's left of whoever stood at the wall
  take({
    key: [0xffe2b8, 85, V(0.4, 4.3, 0.6), V(0.35, 0.8, 2.8), 0.62],
    back: [0x3ab0ff, 5, V(-0.75, 1.35, 0.3)],
    amb: 0.05, fog: [0x050506, 0.05], wallZ: 3.3,
    cam: [V(-2.1, 1.55, -1.35), V(0.25, 1.0, 2.4), 50],
    tint: [1.04, 0.98, 0.88],
    set: (add) => {
      const m = add(stain('man', 1.05, 2.05));
      m.rotation.y = Math.PI;
      m.position.set(0.75, 1.0, 3.28);
      const s = add(stain('drag', 0.9, 2.2));
      s.rotation.set(-Math.PI / 2, 0, -0.3);
      s.position.set(1.05, 0.004, 2.3);
      const gun = add(alienCannon('acid').root);
      gun.rotation.y = 0.32;
      gun.position.set(-0.95, 1.12, 0.05);
      const top = add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 1.3), steel));
      top.position.set(-0.9, 0.93, 0.15);
      top.rotation.y = 0.32;
      for (const [x, z] of [[-0.98, -0.12], [-0.6, -0.24], [-0.82, 0.88], [-0.42, 0.8]]) add(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.92, 8), steel)).position.set(x - 0.2, 0.46, z - 0.2);
    }
  });
  // ---- 5. On the slab under the lamp, strapped down; two of them stood over it, and it isn't dead
  take({
    key: [0xeaf6ff, 80, V(0, 3.1, 0.75), V(0, 0.9, 0.8), 0.6],
    back: [0x9fc4d8, 3, V(0, 2.6, 3)],
    amb: 0.03, fog: [0x030405, 0.08], wallZ: 4.4,
    cam: [V(0.55, 1.95, -2.1), V(0, 1.12, 0.8), 48],
    tint: [0.92, 1.04, 1], keep: 0.22,
    set: (add, man, dog) => {
      add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 0.95), steel)).position.set(0, 0.8, 0.7);
      add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.78, 0.5), steel)).position.set(0, 0.39, 0.7);
      const d = dog(hound(0, 0.4, Math.PI / 2, 1.05));
      d.group.rotation.set(0, Math.PI / 2, 0);
      d.group.rotateZ(Math.PI / 2 - 0.1);
      d.group.position.set(-0.1, 1.06, 0.02);
      for (const x of [-0.42, 0.24]) {
        const strap = add(new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.028, 8, 24, Math.PI), steel));
        strap.position.set(x, 0.84, 0.72);
        strap.rotation.y = Math.PI / 2;
      }
      for (const [x, s] of [[-0.75, 977], [0.62, 989]]) {
        const m = man(x, 1.65, 0, s);
        m.restyleCrew({ shirt: 0xc9d0cf });
        m.hideWeapon();
        m.pose = { head: new THREE.Euler(-0.45, 0, 0) };
      }
    }
  });
  // ---- 6. Taken on the way out, by somebody who didn't get out
  take({
    key: [0xfff4e0, 14, V(0.2, 1.4, -1.9), V(-0.05, 1.3, 0.5), 0.75],
    back: [0x601010, 1.5, V(1.5, 2, 2)],
    amb: 0.01, fog: [0x020202, 0.2], wallZ: 6,
    cam: [V(0.12, 0.95, -1.55), V(-0.05, 1.42, 0.5), 62],
    tint: [1.02, 0.97, 0.9], grain: 38,
    set: (_add, _man, dog) => {
      const d = dog(hound(-0.05, 0.75, Math.PI + 0.06, 1.2));
      d.state = 'lunge';
      d.group.rotation.z = 0.12;
    }
  });
  for (const m of made) m.dispose();
  wallMap.dispose();
  floorMap.dispose();
  return photos;
}
