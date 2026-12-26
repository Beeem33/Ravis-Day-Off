// Everything the gallery needs on window, in the game's own page.
export async function boot() {
  for (let i = 0; i < 150 && !window.__game; i++) await new Promise((r) => setTimeout(r, 200));
  const G = (window.G = await import('/posters/gallery.js'));
  const T = (window.T = await import('/posters/stage.ts'));
  await T.load();
  const V = (window.V = T.V);
  window.CARRY = (pose) => ({ at: V(-0.2, 1.27, 0.2), aim: V(-0.03, 0.62, -0.78), up: V(0, 0.8, 0.6), elbow: V(-0.8, -1, 0), pose });
  window.HERO = T.P.hero(window.CARRY());
  window.view = async (c, name, crop) => {
    const [x, y, w, h] = crop ?? [0, 0, c.width, c.height];
    const d = document.createElement('canvas');
    d.width = 1600;
    d.height = Math.round((1600 * h) / w);
    const g = d.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, x, y, w, h, 0, 0, d.width, d.height);
    return (await G.post(d, name)).ok;
  };
  window.sheet = async (name, looks, cols = 3) => {
    const w = 800, h = 450, rows = Math.ceil(looks.length / cols);
    const c = document.createElement('canvas');
    c.width = w * cols;
    c.height = h * rows;
    const g = c.getContext('2d');
    looks.forEach((l, i) => { l.pre?.(); g.drawImage(T.look({ ...l, ...l.later?.(), w, h }), (i % cols) * w, Math.floor(i / cols) * h); });
    return (await G.post(c, name)).ok;
  };
  return true;
}
