import * as THREE from 'three';
import { canPieces, drinkWrap, type DrinkKind } from './DrinkCans';

/**
 * The drinks machine: a tall cabinet with a lit header, a glass front onto
 * five shelves of cans on their coils, a control column (the display, the
 * keypad, the card reader, the coin slot), the bay the can drops into behind
 * its flap, and the machine's own graphics down both sides.
 *
 * Origin on the floor at the middle of its footprint, its front toward +Z.
 * Nothing in it is a light: the glow is all in the materials (a level's
 * lights are fixed when its shaders are built, and a lamp per machine would
 * mean building them again).
 */
export const VEND_W = 0.94;
export const VEND_H = 1.94;
export const VEND_D = 0.84;

export interface VendingMachine {
  group: THREE.Group;
  /** Where each column's front can sits (local), by kind: a bought one comes off one of these. */
  slots: Record<DrinkKind, THREE.Vector3[]>;
  /** The floor of the bay behind the flap (local): where a bought can lands. */
  bay: THREE.Vector3;
  /** The flap over the bay (it swings in when he reaches for a can). */
  flap: THREE.Object3D;
  /** The display: draw on its canvas, then mark the texture for upload. */
  screen: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture };
  /** The coils, by slot (they turn as a can is sold). */
  coils: { kind: DrinkKind; index: number; obj: THREE.Object3D }[];
}

const T = (c: HTMLCanvasElement): THREE.CanvasTexture => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};
const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
};

/** The big graphic down a side: one drink's art blown up, run vertically. */
function sideArt(kind: DrinkKind): THREE.CanvasTexture {
  const [c, g] = canvas(512, 1024);
  const src = drinkWrap(kind, 4).image as HTMLCanvasElement;
  if (kind === 'frenzy') {
    const bg = g.createLinearGradient(0, 0, 512, 1024);
    bg.addColorStop(0, '#6d070c');
    bg.addColorStop(0.45, '#d41c24');
    bg.addColorStop(1, '#5a0509');
    g.fillStyle = bg;
  } else {
    const bg = g.createLinearGradient(0, 0, 512, 1024);
    bg.addColorStop(0, '#0d1013');
    bg.addColorStop(0.5, '#1a1f25');
    bg.addColorStop(1, '#07090b');
    g.fillStyle = bg;
  }
  g.fillRect(0, 0, 512, 1024);
  // The front of the wrap, turned on its side and blown up the full height
  g.save();
  g.translate(256, 512);
  g.rotate(-Math.PI / 2);
  g.globalAlpha = 0.95;
  g.drawImage(src, 0, 0, src.width / 2, src.height, -560, -280, 1120, 560);
  g.restore();
  // A frame of the cabinet's paint round it
  g.strokeStyle = 'rgba(0,0,0,0.65)';
  g.lineWidth = 26;
  g.strokeRect(0, 0, 512, 1024);
  g.strokeStyle = kind === 'frenzy' ? 'rgba(255,214,120,0.5)' : 'rgba(39,227,255,0.55)';
  g.lineWidth = 3;
  g.strokeRect(22, 22, 468, 980);
  return T(c);
}

/** The lit header: both drinks' marks on a dark field. */
function headerArt(): THREE.CanvasTexture {
  const [c, g] = canvas(1024, 256);
  const bg = g.createLinearGradient(0, 0, 0, 256);
  bg.addColorStop(0, '#15181d');
  bg.addColorStop(0.5, '#262b33');
  bg.addColorStop(1, '#0e1013');
  g.fillStyle = bg;
  g.fillRect(0, 0, 1024, 256);
  // Each one's front, cut out of its wrap and set either side
  const fr = drinkWrap('frenzy', 4).image as HTMLCanvasElement;
  const am = drinkWrap('amped', 4).image as HTMLCanvasElement;
  g.drawImage(fr, 0, fr.height * 0.12, fr.width / 2, fr.height * 0.76, 18, 20, 480, 216);
  g.drawImage(am, 0, am.height * 0.12, am.width / 2, am.height * 0.76, 526, 20, 480, 216);
  // The seam between them, and a gloss across the top
  g.fillStyle = '#0a0b0d';
  g.fillRect(506, 0, 12, 256);
  const gl = g.createLinearGradient(0, 0, 0, 256);
  gl.addColorStop(0, 'rgba(255,255,255,0.28)');
  gl.addColorStop(0.35, 'rgba(255,255,255,0.05)');
  gl.addColorStop(1, 'rgba(0,0,0,0.2)');
  g.fillStyle = gl;
  g.fillRect(0, 0, 1024, 256);
  return T(c);
}

/** The lit back wall behind the shelves. */
function backlight(): THREE.CanvasTexture {
  const [c, g] = canvas(256, 512);
  const bg = g.createRadialGradient(128, 120, 10, 128, 220, 420);
  bg.addColorStop(0, '#ffffff');
  bg.addColorStop(0.35, '#e4f1ff');
  bg.addColorStop(1, '#7d93ad');
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 512);
  // The perforations of the rear panel
  g.fillStyle = 'rgba(40,60,90,0.16)';
  for (let y = 6; y < 512; y += 9) for (let x = (y / 9) % 2 ? 4 : 8.5; x < 256; x += 9) g.fillRect(x, y, 2.5, 2.5);
  return T(c);
}

/** Strips on the shelf fronts: each column's code and its price. */
function shelfLabels(row: number): THREE.CanvasTexture {
  const [c, g] = canvas(512, 32);
  g.fillStyle = '#e9ecef';
  g.fillRect(0, 0, 512, 32);
  g.fillStyle = '#c9ced4';
  g.fillRect(0, 28, 512, 4);
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    g.fillStyle = '#111';
    g.fillRect(x + 8, 6, 34, 20);
    g.fillStyle = '#fff';
    g.font = 'bold 16px monospace';
    g.textAlign = 'center';
    g.fillText(`${'ABCDE'[row]}${i + 1}`, x + 25, 22);
    g.fillStyle = '#1b1f24';
    g.font = 'bold 18px monospace';
    g.textAlign = 'right';
    g.fillText('3', x + 112, 23);
    g.fillStyle = '#d8a43a';
    g.beginPath();
    g.arc(x + 90, 16, 6, 0, Math.PI * 2);
    g.fill();
  }
  return T(c);
}

/** The keypad's face: twelve keys and their legends. */
function keypadArt(): THREE.CanvasTexture {
  const [c, g] = canvas(128, 160);
  g.fillStyle = '#1a1d22';
  g.fillRect(0, 0, 128, 160);
  const keys = ['A', 'B', 'C', 'D', 'E', '1', '2', '3', '4', 'CLR', '0', 'OK'];
  keys.forEach((k, i) => {
    const x = 8 + (i % 3) * 40;
    const y = 8 + Math.floor(i / 3) * 38;
    const kg = g.createLinearGradient(0, y, 0, y + 32);
    kg.addColorStop(0, '#c9ced4');
    kg.addColorStop(1, '#8e959e');
    g.fillStyle = kg;
    g.fillRect(x, y, 32, 30);
    g.fillStyle = '#16191d';
    g.font = `bold ${k.length > 1 ? 10 : 15}px sans-serif`;
    g.textAlign = 'center';
    g.fillText(k, x + 16, y + 20);
  });
  return T(c);
}

/** The floor in front, lit by the glass: a soft pool. */
let poolTex: THREE.CanvasTexture | null = null;
function pool(): THREE.CanvasTexture {
  if (poolTex) return poolTex;
  const [c, g] = canvas(128, 128);
  const r = g.createRadialGradient(64, 40, 4, 64, 54, 70);
  r.addColorStop(0, 'rgba(210,232,255,0.55)');
  r.addColorStop(0.5, 'rgba(160,200,255,0.18)');
  r.addColorStop(1, 'rgba(120,170,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  poolTex = T(c);
  return poolTex;
}

/** One coil's spiral (shared by them all). */
let coilGeo: THREE.TubeGeometry | null = null;
function coil(): THREE.TubeGeometry {
  if (coilGeo) return coilGeo;
  class Helix extends THREE.Curve<THREE.Vector3> {
    constructor() {
      super();
    }
    getPoint(t: number, out = new THREE.Vector3()): THREE.Vector3 {
      const a = t * Math.PI * 2 * 5;
      return out.set(Math.cos(a) * 0.04, Math.sin(a) * 0.04 + 0.045, -t * 0.5);
    }
  }
  coilGeo = new THREE.TubeGeometry(new Helix(), 160, 0.0021, 5, false);
  return coilGeo;
}

export function buildVendingMachine(): VendingMachine {
  const g = new THREE.Group();
  const W = VEND_W;
  const H = VEND_H;
  const D = VEND_D;
  const paint = new THREE.MeshStandardMaterial({ color: 0x1c2027, roughness: 0.45, metalness: 0.55 });
  const paintDark = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.6, metalness: 0.4 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xdfe4ea, roughness: 0.16, metalness: 1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa1aa, roughness: 0.35, metalness: 0.85 });
  const black = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.8 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material | THREE.Material[], x: number, y: number, z: number, ry = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    g.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number): THREE.BoxGeometry => new THREE.BoxGeometry(w, h, d);

  // ---- The cabinet. The sides carry the drinks' graphics on their outer faces (+X is the Amped side)
  const sideT = 0.035;
  const plinth = 0.09;
  const left = [paint, new THREE.MeshStandardMaterial({ map: sideArt('frenzy'), roughness: 0.38, metalness: 0.25 }), paint, paint, paint, paint];
  const right = [new THREE.MeshStandardMaterial({ map: sideArt('amped'), roughness: 0.5, metalness: 0.2 }), paint, paint, paint, paint, paint];
  // (up to the underside of the top, not into it)
  const sideH = H - 0.04 - plinth;
  add(box(sideT, sideH, D), left, -W / 2 + sideT / 2, plinth + sideH / 2, 0);
  add(box(sideT, sideH, D), right, W / 2 - sideT / 2, plinth + sideH / 2, 0);
  add(box(W, 0.04, D), paint, 0, H - 0.02, 0); // the top
  add(box(W - 2 * sideT, sideH, 0.03), paintDark, 0, plinth + sideH / 2, -D / 2 + 0.015); // the back
  // The plinth: set back, its vents, and the feet under it
  add(box(W - 0.04, plinth, D - 0.06), paintDark, 0, plinth / 2, -0.02);
  {
    const [c, vg] = canvas(256, 32);
    vg.fillStyle = '#0c0d10';
    vg.fillRect(0, 0, 256, 32);
    vg.fillStyle = '#2b3038';
    for (let x = 10; x < 246; x += 9) vg.fillRect(x, 7, 5, 18);
    const vent = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.12, plinth - 0.03), new THREE.MeshStandardMaterial({ map: T(c), roughness: 0.7, metalness: 0.4 }));
    vent.position.set(0, plinth / 2, D / 2 - 0.05 + 0.001);
    g.add(vent);
  }
  for (const [fx, fz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    add(new THREE.CylinderGeometry(0.022, 0.026, 0.02, 10), steel, fx * (W / 2 - 0.07), 0.01, fz * (D / 2 - 0.08));
  }
  // The power lead, out of the back and down to the floor
  {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0.3, 0.35, -D / 2), new THREE.Vector3(0.32, 0.2, -D / 2 - 0.05), new THREE.Vector3(0.36, 0.012, -D / 2 - 0.06), new THREE.Vector3(0.5, 0.012, -D / 2 - 0.04)]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.006, 5, false), black));
  }

  // ---- The front: the glass on the left two thirds, the control column on the right
  const fz = D / 2;
  const colW = 0.25;
  const glassX0 = -W / 2 + sideT;
  const glassX1 = W / 2 - sideT - colW;
  const gw = glassX1 - glassX0;
  const gcx = (glassX0 + glassX1) / 2;
  const headerH = 0.26;
  const bayTop = plinth + 0.34;
  const glassY0 = bayTop + 0.04;
  const glassY1 = H - 0.04 - headerH - 0.02;
  const gh = glassY1 - glassY0;
  const gcy = (glassY0 + glassY1) / 2;

  // The lit header right across the top, behind a lip
  const header = new THREE.Mesh(new THREE.PlaneGeometry(W - 2 * sideT - 0.02, headerH), new THREE.MeshBasicMaterial({ map: headerArt(), toneMapped: false }));
  header.position.set(0, H - 0.04 - headerH / 2, fz - 0.012);
  g.add(header);
  add(box(W - 0.006, 0.025, 0.05), chrome, 0, H - 0.04 - headerH - 0.0125, fz - 0.02);
  add(box(W - 0.006, 0.02, 0.05), paint, 0, H - 0.05, fz - 0.02);

  // The interior: the lit back wall, the side walls, five shelves, the cans on their coils
  const inner = new THREE.Group();
  g.add(inner);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), new THREE.MeshBasicMaterial({ map: backlight(), toneMapped: true, color: 0xdfe9f5 }));
  back.position.set(gcx, gcy, -D / 2 + 0.05);
  inner.add(back);
  const innerWall = new THREE.MeshStandardMaterial({ color: 0xc8d2de, roughness: 0.5, metalness: 0.3, emissive: 0x2a3644 });
  for (const sx of [glassX0 + 0.004, glassX1 - 0.004]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(D - 0.12, gh), innerWall);
    w.rotation.y = sx < gcx ? Math.PI / 2 : -Math.PI / 2;
    w.position.set(sx, gcy, 0.01);
    inner.add(w);
  }
  // A strip light across the top inside, behind the header's lip
  const strip = new THREE.Mesh(new THREE.BoxGeometry(gw - 0.02, 0.012, 0.03), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  strip.position.set(gcx, glassY1 - 0.02, fz - 0.1);
  inner.add(strip);

  const slots: Record<DrinkKind, THREE.Vector3[]> = { frenzy: [], amped: [] };
  const coils: VendingMachine['coils'] = [];
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0xb5bcc5, roughness: 0.3, metalness: 0.9 });
  const rows = 5;
  const cols = 4;
  const rowH = gh / rows;
  const colWd = gw / cols;
  // The cans, instanced: two deep on every coil (the second just shows behind the first)
  const kindAt = (r: number, c: number): DrinkKind => ((r % 2 === 0) === c < 2 ? 'frenzy' : 'amped');
  const counts: Record<DrinkKind, number> = { frenzy: 0, amped: 0 };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) counts[kindAt(r, c)] += 3;
  const inst: Record<DrinkKind, THREE.InstancedMesh[]> = { frenzy: [], amped: [] };
  for (const k of ['frenzy', 'amped'] as DrinkKind[]) {
    for (const p of canPieces(k)) {
      const im = new THREE.InstancedMesh(p.geometry, p.material, counts[k]);
      im.userData.rotY = p.rotY;
      inst[k].push(im);
      inner.add(im);
    }
  }
  const used: Record<DrinkKind, number> = { frenzy: 0, amped: 0 };
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const coilG = coil();
  for (let r = 0; r < rows; r++) {
    const y = glassY0 + r * rowH + 0.02;
    // The shelf, its lip and its labels
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(gw, 0.012, D - 0.22), shelfMat);
    shelf.position.set(gcx, y - 0.006, -0.06);
    inner.add(shelf);
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(gw, 0.026), new THREE.MeshStandardMaterial({ map: shelfLabels(rows - 1 - r), roughness: 0.5 }));
    lab.position.set(gcx, y - 0.016, fz - 0.163);
    inner.add(lab);
    for (let c = 0; c < cols; c++) {
      const k = kindAt(r, c);
      const x = glassX0 + (c + 0.5) * colWd;
      const front = fz - 0.2;
      // The coil the cans sit in
      const cl = new THREE.Mesh(coilG, chrome);
      cl.position.set(x, y, front + 0.035);
      inner.add(cl);
      coils.push({ kind: k, index: slots[k].length, obj: cl });
      slots[k].push(new THREE.Vector3(x, y, front));
      // Three deep, each turned a little differently so they don't read as copies
      for (let d = 0; d < 3; d++) {
        const zz = front - d * 0.12;
        for (const im of inst[k]) {
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), im.userData.rotY + (d ? (((r * 7 + c * 3 + d) % 5) - 2) * 0.18 : 0));
          m4.compose(new THREE.Vector3(x, y, zz), q, one);
          im.setMatrixAt(used[k], m4);
        }
        used[k]++;
      }
    }
  }
  for (const k of ['frenzy', 'amped'] as DrinkKind[]) for (const im of inst[k]) im.instanceMatrix.needsUpdate = true;

  // The glass, its reflections, and the chrome frame round it
  const glass = new THREE.Mesh(
    new THREE.PlaneGeometry(gw, gh),
    new THREE.MeshStandardMaterial({ color: 0xbfd8e6, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.16, depthWrite: false })
  );
  glass.position.set(gcx, gcy, fz - 0.03);
  g.add(glass);
  {
    const [c, rg] = canvas(128, 256);
    rg.clearRect(0, 0, 128, 256);
    const streak = (x: number, w: number, a: number): void => {
      rg.save();
      rg.translate(x, 0);
      rg.transform(1, 0, -0.45, 1, 0, 0);
      const lg = rg.createLinearGradient(0, 0, w, 0);
      lg.addColorStop(0, 'rgba(255,255,255,0)');
      lg.addColorStop(0.5, `rgba(255,255,255,${a})`);
      lg.addColorStop(1, 'rgba(255,255,255,0)');
      rg.fillStyle = lg;
      rg.fillRect(0, 0, w, 256);
      rg.restore();
    };
    streak(70, 26, 0.22);
    streak(110, 10, 0.16);
    streak(170, 40, 0.1);
    const refl = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh), new THREE.MeshBasicMaterial({ map: T(c), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    refl.position.set(gcx, gcy, fz - 0.028);
    g.add(refl);
  }
  const bar = (w: number, h: number, x: number, y: number): void => {
    add(box(w, h, 0.03), chrome, x, y, fz - 0.025);
  };
  bar(gw + 0.03, 0.022, gcx, glassY1 + 0.011);
  bar(gw + 0.03, 0.022, gcx, glassY0 - 0.011);
  bar(0.022, gh + 0.04, glassX0 + 0.004, gcy);
  bar(0.022, gh + 0.04, glassX1 + 0.006, gcy);

  // ---- The bay under the glass, and its flap
  const bayY = plinth + 0.085;
  add(box(gw, 0.05, 0.04), paint, gcx, bayTop + 0.01, fz - 0.02);
  add(box(gw, bayTop - plinth, 0.04), paint, gcx, plinth + (bayTop - plinth) / 2, fz - 0.17).scale.set(1, 1, 1);
  {
    const recess = new THREE.Mesh(new THREE.BoxGeometry(gw - 0.1, 0.2, 0.16), new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.9, side: THREE.BackSide }));
    recess.position.set(gcx, plinth + 0.17, fz - 0.08);
    g.add(recess);
    // The frame round the opening
    add(box(gw, 0.05, 0.035), paint, gcx, plinth + 0.04, fz - 0.018);
    add(box(0.05, 0.22, 0.035), paint, glassX0 + 0.025, plinth + 0.17, fz - 0.018);
    add(box(0.05, 0.22, 0.035), paint, glassX1 - 0.025, plinth + 0.17, fz - 0.018);
    add(box(gw, 0.08, 0.035), paint, gcx, plinth + 0.3, fz - 0.018);
  }
  const flap = new THREE.Group();
  flap.position.set(gcx, plinth + 0.27, fz - 0.01);
  {
    const smoke = new THREE.Mesh(
      new THREE.PlaneGeometry(gw - 0.1, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.82, side: THREE.DoubleSide })
    );
    smoke.position.y = -0.1;
    flap.add(smoke);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(gw - 0.24, 0.016, 0.012), chrome);
    handle.position.set(0, -0.185, 0.006);
    flap.add(handle);
  }
  g.add(flap);

  // ---- The control column
  const cx = glassX1 + colW / 2 + 0.008;
  add(box(colW, H - plinth - headerH - 0.06, 0.04), paint, cx, plinth + (H - plinth - headerH - 0.06) / 2, fz - 0.02);
  // The display: a small backlit panel in a bezel
  const [scr] = canvas(256, 128);
  const screenTex = T(scr);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.085), new THREE.MeshBasicMaterial({ map: screenTex, toneMapped: false }));
  const sy = glassY1 - 0.09;
  screen.position.set(cx, sy, fz + 0.0035);
  g.add(screen);
  add(box(0.19, 0.105, 0.012), black, cx, sy, fz - 0.004);
  // The keypad: its face, and the keys standing proud of it
  const kpY = sy - 0.2;
  const kp = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.165), new THREE.MeshStandardMaterial({ map: keypadArt(), roughness: 0.5, metalness: 0.3 }));
  kp.position.set(cx, kpY, fz + 0.002);
  g.add(kp);
  add(box(0.15, 0.185, 0.01), steel, cx, kpY, fz - 0.004);
  // The card reader: a slot in a chrome lip and its light
  const crY = kpY - 0.17;
  add(box(0.13, 0.05, 0.03), black, cx, crY, fz + 0.006);
  add(box(0.1, 0.006, 0.032), chrome, cx, crY + 0.008, fz + 0.007);
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.005, 8, 6), new THREE.MeshBasicMaterial({ color: 0x41ff7a, toneMapped: false }));
  led.position.set(cx + 0.052, crY - 0.012, fz + 0.022);
  g.add(led);
  // The coin slot, the return button and the return cup
  const coinY = crY - 0.1;
  add(box(0.06, 0.08, 0.02), chrome, cx - 0.03, coinY, fz + 0.002);
  add(box(0.006, 0.04, 0.022), black, cx - 0.03, coinY, fz + 0.004);
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 16), chrome);
  btn.rotation.x = Math.PI / 2;
  btn.position.set(cx + 0.05, coinY, fz + 0.006);
  g.add(btn);
  add(box(0.08, 0.06, 0.05), black, cx, plinth + 0.2, fz + 0.005);
  add(box(0.085, 0.012, 0.055), chrome, cx, plinth + 0.235, fz + 0.005);
  // A maker's plate low on the column
  {
    const [c, pg] = canvas(128, 48);
    const pgr = pg.createLinearGradient(0, 0, 0, 48);
    pgr.addColorStop(0, '#e6e9ed');
    pgr.addColorStop(1, '#a2a9b2');
    pg.fillStyle = pgr;
    pg.fillRect(0, 0, 128, 48);
    pg.fillStyle = '#2a2f36';
    pg.font = 'bold 20px "Bebas Neue", Impact, sans-serif';
    pg.textAlign = 'center';
    pg.fillText('COLDLINE 500', 64, 31);
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.04), new THREE.MeshStandardMaterial({ map: T(c), roughness: 0.3, metalness: 0.8 }));
    plate.position.set(cx, plinth + 0.33, fz + 0.001);
    g.add(plate);
  }

  // ---- The light it throws on the floor in front of it
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 1.2),
    new THREE.MeshBasicMaterial({ map: pool(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, toneMapped: false })
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(0, 0.012, fz + 0.5);
  glow.renderOrder = 2;
  g.add(glow);

  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.userData.vending = true;
  });
  return { group: g, slots, bay: new THREE.Vector3(gcx, bayY, fz - 0.1), flap, screen: { canvas: scr, tex: screenTex }, coils };
}
