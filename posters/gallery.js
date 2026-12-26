// Stills out of the running game: played by hand (no clock, no sound), looked over as contact sheets, then taken big.
// In the game's page: const G = await import('/posters/gallery.js')
const { engine, bus, audio, input } = window.__game;
const r = engine.renderer;
export const S = { time: 0 };
const wait = (ms) => new Promise((k) => setTimeout(k, ms));
export const scene = () => engine.currentScene;
export const cam = () => { const s = scene(); return s.__cam ?? s.post?.camera ?? s.player?.camera ?? s.camera; };
export function size(w, h) {
  r.setPixelRatio(1);
  r.setSize(w, h, false);
  const c = cam();
  if (c) { c.aspect = w / h; c.updateProjectionMatrix(); }
}
/** Into a level, with its clock ours from the off (the page's own stops whenever the window's behind another). */
export async function go(level) {
  audio.setMasterVolume(0);
  const was = scene();
  r.setAnimationLoop(null);
  r.setPixelRatio(1);
  r.setSize(960, 540, false);
  bus.emit('select-level', { level });
  for (let i = 0; i < 300 && (scene() === was || engine.pendingScene); i++) await wait(100);
  engine.loadingCard?.remove();
  engine.loadingCard = null;
  S.time = 0;
  size(960, 540);
  // (whatever it warms up under its card)
  for (let i = 0; i < (scene().warmFrames ?? 2) + 2; i++) { scene().update(1 / 60, 0); scene().render(r); await wait(0); }
  return scene().constructor.name;
}
export function step(secs, dt = 1 / 30) {
  const s = scene();
  for (let t = 0; t < secs; t += dt) {
    if (scene() !== s || engine.pendingScene) return false;
    S.time += dt;
    s.update(dt, S.time);
    s.afterUpdate?.(dt);
  }
  return true;
}
export const draw = () => { size(r.domElement.width, r.domElement.height); scene().render(r); };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; return [c, g]; };
export async function post(c, name, type = 'image/jpeg', q = 0.9) {
  const b = await new Promise((k) => c.toBlob(k, type, q));
  const f = await new Promise((k) => { const x = new FileReader(); x.onload = () => k(x.result.split(',')[1]); x.readAsDataURL(b); });
  return (await fetch('/__shot', { method: 'POST', headers: { 'x-shot-name': name }, body: f })).json();
}
/** Play on, taking one every `every` seconds: `cols`×`rows` of them on a sheet. */
export async function sheet(name, every, cols = 4, rows = 5, before) {
  const w = 480, h = 270, [c, g] = canvas(w * cols, h * rows);
  size(960, 540);
  const log = [];
  for (let i = 0; i < cols * rows; i++) {
    if (!step(every)) break;
    before?.(i);
    draw();
    const x = (i % cols) * w, y = Math.floor(i / cols) * h;
    g.drawImage(r.domElement, x, y, w, h);
    g.fillStyle = '#ff0';
    g.font = 'bold 15px monospace';
    g.fillText(S.time.toFixed(1), x + 6, y + 18);
    const p = scene().player?.position;
    log.push([+S.time.toFixed(1), p && [+p.x.toFixed(1), +p.y.toFixed(1), +p.z.toFixed(1)]]);
    if (i % 4 === 3) await wait(0);
  }
  await post(c, name);
  return log.map(([t, p]) => t + (p ? '@' + p.join(',') : '')).join(' ');
}
/** The real thing: drawn at twice the size and brought down, so there's not a rough edge on it. */
export async function take(name, w = 3840, h = 2160, over = 1) {
  size(w * over, h * over);
  scene().render(r);
  const [c, g] = canvas(w, h);
  g.drawImage(r.domElement, 0, 0, w, h);
  size(960, 540);
  return post(c, name, 'image/png');
}
export { engine, bus, audio, input };

/** Several levels one after another, off on their own: window.J says how it's going. */
export function scout(list, every = 2, cols = 5, rows = 5) {
  const J = (window.J = { done: [], at: '', log: {}, err: {} });
  (async () => {
    for (const l of list) {
      J.at = l;
      try { await go(l); J.log[l] = await sheet('g_' + l, every, cols, rows); } catch (e) { J.err[l] = String(e?.stack ?? e).slice(0, 300); }
      J.done.push(l);
    }
    J.at = 'finished';
  })();
}
