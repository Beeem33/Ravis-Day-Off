import * as THREE from 'three';

/** Little set pieces shared between levels' dressing passes. */

function canvasTex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Venetian blinds, down for the night: light slats, dark between, one bent where somebody peered out. */
export function blindsMaterial(): THREE.MeshLambertMaterial {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0e1622';
  g.fillRect(0, 0, 128, 256);
  for (let y = 0, i = 0; y < 256; y += 9, i++) {
    const s = 196 + Math.floor(Math.random() * 14);
    g.fillStyle = `rgb(${s},${s + 2},${s - 4})`;
    if (i === 11) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(40, y);
      g.lineTo(64, y + 4);
      g.lineTo(88, y);
      g.lineTo(128, y);
      g.lineTo(128, y + 7);
      g.lineTo(88, y + 7);
      g.lineTo(64, y + 10);
      g.lineTo(40, y + 7);
      g.lineTo(0, y + 7);
      g.fill();
    } else g.fillRect(0, y, 128, 7);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    g.fillRect(0, y + 6, 128, 1);
  }
  g.fillStyle = 'rgba(170,170,160,0.55)';
  g.fillRect(30, 0, 3, 256);
  g.fillRect(95, 0, 3, 256);
  return new THREE.MeshLambertMaterial({ map: canvasTex(c) });
}

/** A window in a wall, blinds down: frame, mullion, sill and the cord. Local +Z out of the wall; origin at the sill's middle. */
export function blindWindow(w = 1.6, h = 1.6, blinds = blindsMaterial()): THREE.Group {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x8c9096 });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), blinds);
  pane.position.set(0, h / 2, 0.012);
  g.add(pane);
  for (const [fw, fh, fx, fy] of [
    [w + 0.1, 0.06, 0, -0.03], [w + 0.1, 0.06, 0, h + 0.03],
    [0.06, h, -w / 2 - 0.02, h / 2], [0.06, h, w / 2 + 0.02, h / 2], [0.04, h, 0, h / 2]
  ] as const) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.05), frameMat);
    f.position.set(fx, fy, 0.025);
    g.add(f);
  }
  const sill = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.04, 0.16), frameMat);
  sill.position.set(0, -0.06, 0.08);
  g.add(sill);
  const cord = new THREE.Mesh(new THREE.BoxGeometry(0.008, h * 0.55, 0.008), new THREE.MeshLambertMaterial({ color: 0x2c2a27 }));
  cord.position.set(w / 2 - 0.12, h - h * 0.275, 0.03);
  g.add(cord);
  return g;
}

/** A board on the wall carrying a drawn canvas (whiteboard, notice board, TV): frame and face. Local +Z out of the wall; origin at its centre. */
export function wallBoard(c: HTMLCanvasElement, w: number, h: number, opts: { frame?: number; lit?: boolean; depth?: number } = {}): THREE.Group {
  const g = new THREE.Group();
  const depth = opts.depth ?? 0.03;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, h + 0.06, depth), new THREE.MeshLambertMaterial({ color: opts.frame ?? 0xa8adb3 }));
  frame.position.z = depth / 2;
  g.add(frame);
  const mat = opts.lit ? new THREE.MeshBasicMaterial({ map: canvasTex(c) }) : new THREE.MeshLambertMaterial({ map: canvasTex(c) });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  face.position.z = depth + 0.002;
  g.add(face);
  return g;
}

/** A plain office wall clock, stopped at ten to midnight. Local +Z out of the wall. */
export function wallClock(r = 0.17): THREE.Group {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f0ea';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#222';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    g.fillRect(64 + Math.sin(a) * 52 - 2, 64 - Math.cos(a) * 52 - 5, 4, 10);
  }
  g.strokeStyle = '#111';
  g.lineCap = 'round';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(64, 64);
  g.lineTo(64 + Math.sin(-0.09) * 30, 64 - Math.cos(-0.09) * 30); // hour, just short of twelve
  g.stroke();
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(64, 64);
  g.lineTo(64 + Math.sin(-Math.PI / 3) * 46, 64 - Math.cos(-Math.PI / 3) * 46); // ten to
  g.stroke();
  const grp = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.02, r + 0.02, 0.05, 28), new THREE.MeshLambertMaterial({ color: 0x1e1e20 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.z = 0.025;
  grp.add(rim);
  const face = new THREE.Mesh(new THREE.CircleGeometry(r, 28), new THREE.MeshLambertMaterial({ map: canvasTex(c) }));
  face.position.z = 0.052;
  grp.add(face);
  return grp;
}

/** A coat stand with a jacket hung on it. Origin at the floor. */
export function coatStand(jacket = 0x2a2f3a): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x4a3020 });
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 1.75, 10), wood);
  pole.position.y = 0.875;
  g.add(pole);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.34), wood);
    foot.position.set(Math.sin(a) * 0.15, 0.03, Math.cos(a) * 0.15);
    foot.rotation.y = a;
    g.add(foot);
    const hook = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 6), wood);
    hook.position.set(Math.sin(a + 0.5) * 0.07, 1.68, Math.cos(a + 0.5) * 0.07);
    hook.rotation.set(Math.cos(a + 0.5) * 0.9, 0, -Math.sin(a + 0.5) * 0.9);
    g.add(hook);
  }
  // The jacket: shoulders on the hook, hanging in folds
  const cloth = new THREE.MeshLambertMaterial({ color: jacket });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.16), cloth);
  body.position.set(0.1, 1.28, 0);
  body.rotation.z = 0.05;
  g.add(body);
  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.17), cloth);
  collar.position.set(0.04, 1.65, 0);
  g.add(collar);
  for (const s of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.6, 0.12), cloth);
    sleeve.position.set(0.1 + s * 0.22, 1.26, 0.02);
    sleeve.rotation.z = s * 0.06;
    g.add(sleeve);
  }
  return g;
}

/** A red extinguisher on its wall bracket, with the sign above. Local +Z out of the wall; origin on the wall at the floor. */
export function fireExtinguisher(): THREE.Group {
  const g = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: 0xb8201a });
  const black = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  // Hung off a backplate screwed to the wall, standing proud of a dado rail
  // (3cm): the plate fills the gap, so the bottle sits on it, not in the air
  const Z = 0.04 + 0.08;
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.5, 14), red);
  bottle.position.set(0, 0.7, Z);
  g.add(bottle);
  const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.08, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), red);
  shoulder.scale.y = 0.45;
  shoulder.position.set(0, 0.95, Z);
  g.add(shoulder);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.1), black);
  head.position.set(0, 1.01, Z);
  g.add(head);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.13), black);
  lever.position.set(0, 1.05, Z + 0.02);
  lever.rotation.x = -0.18;
  g.add(lever);
  const hose = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 6), black);
  hose.position.set(0.083, 0.8, Z + 0.025);
  hose.rotation.z = 0.12;
  g.add(hose);
  const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.02, 0.06, 6), black);
  nozzle.position.set(0.108, 0.57, Z + 0.025);
  g.add(nozzle);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.3, 0.04), black);
  plate.position.set(0, 0.82, 0.02);
  g.add(plate);
  // the strap round the bottle, and the hook it hangs off at the neck
  const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.03, 14, 1, true), black);
  strap.position.set(0, 0.74, Z);
  g.add(strap);
  const hook = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 0.05), black);
  hook.position.set(0, 0.93, 0.045);
  g.add(hook);
  // The sign over it, portrait, each line sized to fit its width
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 176;
  const x = c.getContext('2d')!;
  x.fillStyle = '#b8201a';
  x.fillRect(0, 0, 128, 176);
  x.strokeStyle = '#fff';
  x.lineWidth = 3;
  x.strokeRect(6, 6, 116, 164);
  x.fillStyle = '#fff';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const line = (s: string, y: number, px: number): void => {
    x.font = `bold ${px}px Arial`;
    const w = x.measureText(s).width;
    if (w > 104) x.font = `bold ${Math.floor((px * 104) / w)}px Arial`;
    x.fillText(s, 64, y);
  };
  // a little extinguisher pictogram
  x.fillRect(54, 26, 20, 46);
  x.beginPath();
  x.arc(64, 26, 10, Math.PI, 0);
  x.fill();
  x.fillRect(60, 12, 8, 8);
  x.fillRect(66, 14, 18, 4);
  line('FIRE', 100, 24);
  line('EXTINGUISHER', 130, 24);
  line('CAUTION: PRESSURISED', 156, 12);
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(0.18, 0.2475),
    new THREE.MeshLambertMaterial({ map: canvasTex(c), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  sign.position.set(0, 1.36, 0.004);
  g.add(sign);
  return g;
}

/** A rug flat on the floor, a border round it. Origin at its centre, on the floor. */
export function rug(w: number, d: number, field: string, border: string): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = Math.max(16, Math.round((256 * d) / w));
  const g = c.getContext('2d')!;
  g.fillStyle = border;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = field;
  g.fillRect(14, 14, c.width - 28, c.height - 28);
  g.strokeStyle = border;
  g.lineWidth = 3;
  g.strokeRect(26, 26, c.width - 52, c.height - 52);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
    g.fillRect(Math.random() * c.width, Math.random() * c.height, 2, 2);
  }
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshLambertMaterial({ map: canvasTex(c), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.005;
  return m;
}
