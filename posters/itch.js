// The itch.io set: Ravi in ten places in the game. In the game's page (?mute), after gallery-boot's boot():
//   const I = await import('/posters/itch.js'); await I.preview('portal'); await I.final('portal', 3)
const { G, T, V } = window;
const heroes = {};
/** Him with the pump gun: over his shoulder ('front'), or out wide so it shows from behind ('back'). */
const him = (k) => (heroes[k] ??= T.P.hero(k === 'back' ? { ...window.CARRY(), aim: V(-0.5, 0.62, -0.55), at: V(-0.22, 1.27, 0.2) } : window.CARRY(), true, false, false, undefined, 'work'));
const steps = (n, dt = 1 / 30) => G.step(n, dt);

export const SHOTS = {
  gate: async () => {
    await G.go('hq');
    steps(0.5);
    const s = G.scene();
    s.updateArrival = () => {};
    const c = s.player.camera;
    c.position.set(-0.4, 0.9, 17.5);
    c.lookAt(0, 3, 0);
    T.put(him('back'), V(0.8, 0, 14.4), 178);
    T.lamp(0xff3a20, 9, V(2.8, 2.6, 12.4), V(0.9, 1.5, 14.4), 4, 0.3);
    T.lamp(0xbfd4ff, 12, V(-1.4, 3.0, 12.2), V(0.8, 1.4, 14.4), 5, 0.35);
    steps(1.6);
    const cam = { at: V(-0.5, 0.42, 17.4), to: V(-0.25, 3.3, 8), fov: 58 };
    // the flash, for the light of it: held at so much of it
    const flash = (k) => () => {
      s.storm.strike(V(-120, 300, -420));
      for (let i = 0; i < 90 && !(s.storm.flash < k && s.storm.flash > k * 0.4); i++) steps(1 / 60, 1 / 60);
    };
    return [
      { ...cam, pre: flash(0.2), exposure: 1.15 },
      { ...cam, at: V(1.9, 0.42, 17.2), to: V(0.1, 3.3, 8), exposure: 1.15 },
      { ...cam, at: V(-0.2, 0.36, 16.9), to: V(-0.2, 3.7, 8), fov: 62, exposure: 1.15 }
    ];
  },
  portal: async () => {
    await G.go('level15');
    const s = G.scene();
    steps(4);
    s.startWarp();
    steps(5.2);
    T.put(him('back'), V(0.1, 0, 9.7), 180);
    return [
      { at: V(0.35, 0.55, 14.4), to: V(0.0, 2.75, 5), fov: 52, exposure: 0.95 },
      { at: V(-1.0, 0.45, 13.6), to: V(0.0, 2.6, 5), fov: 58, exposure: 0.95 },
      { at: V(1.4, 1.1, 13.2), to: V(0.0, 2.3, 5), fov: 58, exposure: 0.8 }
    ];
  },
  runway: async () => {
    await G.go('level18b');
    steps(7);
    const sun = V(-0.9214, 0.087, 0.3788);
    T.put(him('back'), V(56, 0, 21), -105);
    return [
      { at: V(59.6, 0.45, 20.6), to: V(46, 2.9, 19), fov: 54, exposure: 0.6, sun }
    ];
  },
  farside: async () => {
    await G.go('level16');
    const s = G.scene();
    s.openDoor(true);
    const gy = (a, b) => s.player.ground(a, b);
    const e = (a, b, u) => V(a, gy(a, b) + u, b);
    const spot = (x, z, haze) => () => {
      s.player.position.set(x, gy(x, z), z);
      steps(1, 1 / 20);
      s.scene.fog.density *= haze;
      T.clear();
      T.put(him('back'), e(x, z, 0), 180);
      T.lamp(0x59f0ff, 14, e(x - 2, z - 2.4, 2.6), e(x, z, 1.3), 5, 0.4);
      T.lamp(0xff4fd8, 14, e(x + 2, z - 2.4, 2.6), e(x, z, 1.3), 5, 0.4);
    };
    return [
      { pre: spot(-6.4, -94, 0.3), at: e(-9, -90.6, 0.75), to: e(-6.43, -100, 3.4), fov: 56, exposure: 1.1 },
      { pre: spot(0, -66, 0.22), at: e(1, -62.2, 0.7), to: e(-2, -72, 3.4), fov: 62, exposure: 1.0 }
    ];
  },
  sewer: async () => {
    await G.go('level13');
    steps(8);
    const y = 29.25;
    T.put(him('front'), V(-122.2, y, 0), -90);
    T.lamp(0xe8ffd0, 7, V(-124.8, y + 1.5, 1.8), V(-122.2, y + 1.45, 0), 6, 0.4);
    T.lamp(0xc8ff80, 40, V(-118.5, y + 2.6, -1.0), V(-122.2, y + 1.4, 0), 8, 0.4);
    return [
      { at: V(-126.4, y + 0.55, 0.35), to: V(-122, y + 1.45, -0.1), fov: 44, exposure: 1.1 },
      { at: V(-125.4, y + 0.5, -0.9), to: V(-122, y + 1.4, 0.2), fov: 52, exposure: 1.1 },
      { at: V(-127.5, y + 0.9, 0), to: V(-122, y + 1.7, 0), fov: 48, exposure: 1.3 }
    ];
  },
  lightsout: async () => {
    await G.go('level4');
    const s = G.scene();
    steps(2);
    s.setLights(false);
    steps(0.5);
    const ray = new T.THREE.Raycaster(V(-27, 1.2, 0), V(1, 0, 0));
    ray.camera = s.player.camera;
    const door = ray.intersectObjects(s.scene.children, true).find((h) => h.distance > 0.5)?.point.x ?? -22;
    window.DOOR = door;
    T.put(him('front'), V(-27, 0, 0), -90);
    // the door at the end's open on somewhere bright
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 320;
    const cx = cv.getContext('2d');
    const gr = cx.createRadialGradient(128, 130, 10, 128, 150, 230);
    gr.addColorStop(0, '#fff2d0'); gr.addColorStop(0.4, '#f2c883'); gr.addColorStop(1, '#8a4c1c');
    cx.fillStyle = gr; cx.fillRect(0, 0, 256, 320);
    const tx = new T.THREE.CanvasTexture(cv);
    tx.colorSpace = T.THREE.SRGBColorSpace;
    const m = new T.THREE.Mesh(new T.THREE.PlaneGeometry(1.66, 2.12), new T.THREE.MeshBasicMaterial({ map: tx, color: new T.THREE.Color(1.25, 1.2, 1.1), side: 2, fog: false }));
    m.rotation.y = -Math.PI / 2;
    m.position.set(door - 0.1, 1.06, 0);
    T.add(m);
    const l = T.lamp(0xffdca8, 13, V(door - 0.15, 1.3, 0), V(-31, 1.0, 0), 16, 1.5);
    l.penumbra = 1;
    T.lamp(0xff3018, 1.2, V(-30, 2.5, -1.4), V(-27, 1.3, 0), 6, 0.45);
    return [
      { at: V(-34.6, 1.0, 0.1), to: V(-27, 1.25, 0), fov: 32, exposure: 1.3 },
      { at: V(-36, 0.9, 0), to: V(-27, 1.3, 0), fov: 26, exposure: 1.4 },
      { at: V(-36, 0.9, 0), to: V(-27, 1.3, 0), fov: 30, exposure: 1.3 }
    ];
  },
  callfloor: async () => {
    await G.go('return');
    steps(1.5);
    const s = G.scene();
    // nobody stood in the aisle with him
    const w = V(0, 0, 0);
    for (const o of s.scene.children) if (o.isGroup && o.getWorldPosition(w) && w.x > 18 && w.x < 32 && Math.abs(w.z) < 1.9 && w.y < 1) o.visible = false;
    T.put(him('front'), V(23.5, 0, -0.1), -90);
    T.lamp(0xfff0dc, 9, V(20.6, 2.5, 1.6), V(23.5, 1.35, -0.1), 6, 0.4);
    return [
      { at: V(19.8, 1.0, 0.7), to: V(24, 1.32, 0.15), fov: 46, exposure: 0.95 },
      { at: V(20.2, 0.6, -0.8), to: V(24, 1.3, 0.3), fov: 52, exposure: 0.95 },
      { at: V(19.9, 1.75, 0.75), to: V(24, 1.02, 0.25), fov: 48, exposure: 0.85 }
    ];
  },
  boss: async () => {
    await G.go('level6');
    steps(1.5);
    // the wallpaper's drawn small: smooth it, this near
    G.scene().scene.traverse((o) => {
      for (const m of [].concat(o.material ?? [])) for (const k of ['map', 'bumpMap', 'normalMap', 'roughnessMap']) if (m[k]?.isTexture && m[k].magFilter === T.THREE.NearestFilter) {
        m[k].magFilter = T.THREE.LinearFilter;
        m[k].needsUpdate = true;
      }
    });
    T.put(him('back'), V(1.12, 0, 0.3), 200);
    T.lamp(0xffb060, 5, V(2.3, 2.4, -1.0), V(1.12, 1.3, 0.3), 5, 0.5);
    return [
      { at: V(-0.35, 1.3, 2.0), to: V(0.36, 1.38, -3), fov: 60, exposure: 1.8 },
      { at: V(-0.45, 1.15, 2.05), to: V(0.4, 1.42, -3), fov: 60, exposure: 1.8 },
      { at: V(-0.2, 1.2, 2.1), to: V(0.3, 1.42, -3), fov: 62, exposure: 1.8 }
    ];
  },
  beach: async () => {
    await G.go('level20');
    const s = G.scene();
    steps(16.4);
    const now = (dt) => () => steps(dt);
    const eye = () => {
      const c = s.view;
      return { at: c.position.clone(), to: c.position.clone().add(c.getWorldDirection(V(0, 0, 0)).multiplyScalar(4)), fov: c.fov, exposure: 0.95 };
    };
    return Array.from({ length: 3 }, () => ({ later: eye, pre: now(0.2) }));
  }
};
export async function preview(name) {
  T.clear();
  const looks = await SHOTS[name]();
  return window.sheet('i_' + name, looks, 3);
}
/** The one chosen, at 4K, straight to .shots as a png. */
export async function set(name, i) {
  T.clear();
  const l = (await SHOTS[name]())[i];
  l.pre?.();
  return { ...l, ...l.later?.() };
}
export async function final(name, i) {
  const c = T.look({ ...(await set(name, i)), w: 3840, h: 2160 });
  window.LAST = c;
  await window.view(c, 'v_' + name);
  return (await G.post(c, 'f_' + name, 'image/png')).bytes;
}
/** Off on its own, one after another: window.Q says how it's going. */
export function run(jobs) {
  const Q = (window.Q = { done: {} });
  (async () => {
    for (const j of jobs) {
      const [n, i] = [].concat(j);
      try { Q.done[n] = i === undefined ? await preview(n) : await final(n, i); } catch (e) { Q.done[n] = String(e.stack).slice(0, 300); }
    }
    Q.all = 1;
  })();
}
export async function until(secs = 38) {
  for (let i = 0; i < secs && !window.Q.all; i++) await new Promise((r) => setTimeout(r, 1000));
  return window.Q;
}
