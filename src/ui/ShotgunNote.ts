import * as THREE from 'three';

/**
 * The QB-4's instructions: a sheet of paper folded into the crate's foam
 * beside the gun, a quick guide in pencil and ballpoint — stick figures
 * working the gun, what each mouse button does, and the floor-blast jump.
 *
 * The one drawing serves twice: as the texture on the sheet he picks up, and
 * full-screen while he reads it (until Space puts it away).
 */

/** The sheet's drawing space; drawn at any size by scaling. */
const W = 1000;
const H = 1300;

const INK = '#1d2a55';
const PENCIL = '#2b2b2e';
const RED = '#b8322a';
const HAND = '"Segoe Print", "Comic Sans MS", "Bradley Hand", "Chalkboard SE", cursive';

/** A wobbly line through points, as if drawn by hand. */
function line(g: CanvasRenderingContext2D, pts: [number, number][], w = 5, color = PENCIL): void {
  g.strokeStyle = color;
  g.lineWidth = w;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const mx = (x0 + x1) / 2 + Math.sin(x0 * 0.37 + y1 * 0.21) * 2.2;
    const my = (y0 + y1) / 2 + Math.cos(y0 * 0.29 + x1 * 0.17) * 2.2;
    g.quadraticCurveTo(mx, my, x1, y1);
  }
  g.stroke();
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color = INK, weight = 'bold', align: CanvasTextAlign = 'left'): void {
  g.fillStyle = color;
  g.font = `${weight} ${size}px ${HAND}`;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillText(s, x, y);
}

/** Lines of text, wrapped to `width`. */
function para(g: CanvasRenderingContext2D, s: string, x: number, y: number, width: number, size: number, color = INK): number {
  g.font = `bold ${size}px ${HAND}`;
  const words = s.split(' ');
  let ln = '';
  let yy = y;
  for (const w of words) {
    const t = ln ? ln + ' ' + w : w;
    if (g.measureText(t).width > width && ln) {
      text(g, ln, x, yy, size, color);
      ln = w;
      yy += size * 1.32;
    } else ln = t;
  }
  if (ln) text(g, ln, x, yy, size, color);
  return yy + size * 1.32;
}

/** The mouse, one button coloured in. */
function mouse(g: CanvasRenderingContext2D, x: number, y: number, which: 'L' | 'R'): void {
  const w = 74;
  const h = 108;
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.moveTo(0, 40);
  g.lineTo(0, h - 30);
  g.quadraticCurveTo(0, h, w / 2, h);
  g.quadraticCurveTo(w, h, w, h - 30);
  g.lineTo(w, 40);
  g.quadraticCurveTo(w, 0, w / 2, 0);
  g.quadraticCurveTo(0, 0, 0, 40);
  g.fillStyle = '#fbf8ef';
  g.fill();
  // The pressed button, coloured in hard
  g.beginPath();
  if (which === 'L') {
    g.moveTo(w / 2, 0);
    g.quadraticCurveTo(0, 0, 0, 40);
    g.lineTo(0, 44);
    g.lineTo(w / 2, 44);
  } else {
    g.moveTo(w / 2, 0);
    g.quadraticCurveTo(w, 0, w, 40);
    g.lineTo(w, 44);
    g.lineTo(w / 2, 44);
  }
  g.closePath();
  g.fillStyle = RED;
  g.fill();
  g.strokeStyle = PENCIL;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(0, 40);
  g.lineTo(0, h - 30);
  g.quadraticCurveTo(0, h, w / 2, h);
  g.quadraticCurveTo(w, h, w, h - 30);
  g.lineTo(w, 40);
  g.quadraticCurveTo(w, 0, w / 2, 0);
  g.quadraticCurveTo(0, 0, 0, 40);
  g.moveTo(0, 44);
  g.lineTo(w, 44);
  g.moveTo(w / 2, 0);
  g.lineTo(w / 2, 44);
  g.stroke();
  text(g, which, which === 'L' ? w * 0.25 : w * 0.75, 34, 26, '#fff', 'bold', 'center');
  g.restore();
}

interface Pose {
  /** Hip, on the page. */
  x: number;
  y: number;
  /** The upper body's lean (radians, + forward). */
  lean: number;
  /** The gun's angle from level (radians, + down). */
  gun: number;
  legs: 'stand' | 'brace' | 'run' | 'tuck';
  /** Arms up, gun held high (the happy landing). */
  cheer?: boolean;
}

/** A stick man facing right with the gun in both hands; returns where its muzzle is. */
function figure(g: CanvasRenderingContext2D, p: Pose): [number, number] {
  const { x, y } = p;
  // Legs, from the hip
  const legs: Record<Pose['legs'], [number, number][][]> = {
    stand: [
      [[0, 0], [-10, 48], [-24, 92]],
      [[0, 0], [12, 48], [26, 92]]
    ],
    brace: [
      [[0, 0], [-26, 44], [-52, 88]],
      [[0, 0], [18, 46], [30, 92]]
    ],
    run: [
      [[0, 0], [34, 34], [30, 84]],
      [[0, 0], [-22, 38], [-58, 60]]
    ],
    tuck: [
      [[0, 0], [30, 30], [12, 64]],
      [[0, 0], [10, 40], [-14, 70]]
    ]
  };
  for (const leg of legs[p.legs]) line(g, leg.map(([a, b]) => [x + a, y + b] as [number, number]), 6);
  // Body, head
  const s = Math.sin(p.lean);
  const c = Math.cos(p.lean);
  const up = (d: number): [number, number] => [x + s * d, y - c * d];
  const neck = up(74);
  const head = up(100);
  line(g, [[x, y], neck], 6);
  g.beginPath();
  g.arc(head[0], head[1], 22, 0, Math.PI * 2);
  g.fillStyle = '#f2ecdd';
  g.fill();
  g.strokeStyle = PENCIL;
  g.lineWidth = 5.5;
  g.stroke();
  // An eye, looking where the gun does
  g.beginPath();
  g.arc(head[0] + 9, head[1] - 3 + Math.sin(p.gun) * 6, 3.2, 0, Math.PI * 2);
  g.fillStyle = PENCIL;
  g.fill();
  // The gun: butt at the shoulder, out along its angle
  const ga = p.cheer ? -0.55 : p.gun;
  const sh = up(62);
  const dx = Math.cos(ga);
  const dy = Math.sin(ga);
  const L = 112;
  const butt: [number, number] = [sh[0] + dx * 6, sh[1] + dy * 6];
  const muzzle: [number, number] = [butt[0] + dx * L, butt[1] + dy * L];
  // (the stock, a fat wedge, then four barrels as two thick strokes, the pump under them)
  g.save();
  g.translate(butt[0], butt[1]);
  g.rotate(ga);
  g.fillStyle = '#3a3330';
  g.beginPath();
  g.moveTo(-14, -9);
  g.lineTo(34, -6);
  g.lineTo(34, 10);
  g.lineTo(-14, 16);
  g.closePath();
  g.fill();
  g.fillStyle = '#2a2a2e';
  g.fillRect(30, -8, L - 30, 7);
  g.fillRect(30, 1, L - 30, 7);
  g.fillStyle = RED;
  g.fillRect(52, 8, 30, 9);
  g.fillStyle = '#5a9fd4';
  g.fillRect(36, -15, 18, 8);
  g.restore();
  // Arms to it: the near hand on the grip, the far one out on the pump
  const at = (k: number): [number, number] => [butt[0] + dx * L * k - dy * 6, butt[1] + dy * L * k + dx * 6];
  for (const k of [0.32, 0.6]) {
    const h = at(k);
    const el: [number, number] = [(neck[0] + h[0]) / 2 - 4, Math.max(neck[1], h[1]) + 22];
    line(g, [neck, el, h], 5);
  }
  return muzzle;
}

/** A burst: spokes out from a point. */
function burst(g: CanvasRenderingContext2D, x: number, y: number, r: number, n: number, color = RED): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.2;
    const r0 = r * 0.35;
    const r1 = r * (i % 2 ? 0.75 : 1);
    line(g, [[x + Math.cos(a) * r0, y + Math.sin(a) * r0], [x + Math.cos(a) * r1, y + Math.sin(a) * r1]], 4, color);
  }
}

function arrow(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color = INK): void {
  line(g, [[x0, y0], [x1, y1]], 4, color);
  const a = Math.atan2(y1 - y0, x1 - x0);
  line(g, [[x1 - Math.cos(a - 0.45) * 18, y1 - Math.sin(a - 0.45) * 18], [x1, y1], [x1 - Math.cos(a + 0.45) * 18, y1 - Math.sin(a + 0.45) * 18]], 4, color);
}

/** The whole sheet, into a 2D context at any scale (it fills `w` × `w`·1.3). */
export function drawShotgunNote(g: CanvasRenderingContext2D, w: number): void {
  g.save();
  g.scale(w / W, w / W);
  // The paper: off-white, ruled, a red margin, folded in four (and handled)
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#f5f0e2');
  bg.addColorStop(0.5, '#efe8d6');
  bg.addColorStop(1, '#e6dcc4');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = 'rgba(90,130,190,0.22)';
  g.lineWidth = 2;
  for (let y = 150; y < H - 20; y += 46) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(W, y);
    g.stroke();
  }
  g.strokeStyle = 'rgba(200,70,70,0.35)';
  g.beginPath();
  g.moveTo(84, 0);
  g.lineTo(84, H);
  g.stroke();
  // The folds: a crease each way, darker on one side of it
  for (const [x0, y0, x1, y1] of [[0, H / 2, W, H / 2], [W / 2, 0, W / 2, H]] as const) {
    const gr = x0 === x1 ? g.createLinearGradient(x0 - 14, 0, x0 + 14, 0) : g.createLinearGradient(0, y0 - 14, 0, y0 + 14);
    gr.addColorStop(0, 'rgba(0,0,0,0)');
    gr.addColorStop(0.5, 'rgba(70,55,30,0.16)');
    gr.addColorStop(0.52, 'rgba(255,255,255,0.25)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    if (x0 === x1) g.fillRect(x0 - 14, 0, 28, H);
    else g.fillRect(0, y0 - 14, W, 28);
    void x1;
    void y1;
  }
  // A coffee ring in the corner
  g.strokeStyle = 'rgba(120,80,40,0.18)';
  g.lineWidth = 9;
  g.beginPath();
  g.arc(890, 1190, 62, 0.3, Math.PI * 1.85);
  g.stroke();
  // Edges darkened with handling
  const eg = g.createRadialGradient(W / 2, H / 2, H * 0.42, W / 2, H / 2, H * 0.72);
  eg.addColorStop(0, 'rgba(0,0,0,0)');
  eg.addColorStop(1, 'rgba(80,60,30,0.22)');
  g.fillStyle = eg;
  g.fillRect(0, 0, W, H);

  // The heading
  text(g, 'QB-4 PRESSURE SHOTGUN', 110, 82, 54, INK);
  text(g, 'how to use it  (read it before you point it at anything!)', 112, 126, 25, PENCIL, 'normal');
  line(g, [[110, 98], [880, 94]], 4, RED);

  // ---- 1. LEFT CLICK: a shell, all four barrels
  {
    const top = 150;
    text(g, '1', 110, top + 46, 44, RED);
    const m = figure(g, { x: 250, y: top + 200, lean: 0.08, gun: -0.02, legs: 'stand' });
    burst(g, m[0] + 12, m[1], 30, 10);
    // The pellets: a spread of dashes, wider the further out
    for (let i = 0; i < 9; i++) {
      const a = -0.22 + (i / 8) * 0.44;
      for (let d = 60; d < 230; d += 42) line(g, [[m[0] + Math.cos(a) * d, m[1] + Math.sin(a) * d], [m[0] + Math.cos(a) * (d + 16), m[1] + Math.sin(a) * (d + 16)]], 4.5);
    }
    mouse(g, 620, top + 20, 'L');
    text(g, 'LEFT CLICK', 712, top + 62, 40, INK);
    para(g, 'Fires a SHELL — all four barrels at once. Big spread, best up close.', 620, top + 170, 330, 26);
  }
  line(g, [[110, 452], [900, 448]], 3, 'rgba(40,40,45,0.45)');

  // ---- 2. RIGHT CLICK: the pressure shot
  {
    const top = 460;
    text(g, '2', 110, top + 46, 44, RED);
    const m = figure(g, { x: 230, y: top + 200, lean: -0.2, gun: -0.04, legs: 'brace' });
    // The blast: rings of air out from the muzzle
    for (let i = 0; i < 4; i++) {
      const r = 34 + i * 30;
      g.strokeStyle = i % 2 ? INK : '#4a86c4';
      g.lineWidth = 5;
      g.beginPath();
      g.arc(m[0] - 10, m[1], r, -0.55, 0.55);
      g.stroke();
    }
    // A crate knocked flying off its feet
    g.save();
    g.translate(520, top + 190);
    g.rotate(0.35);
    g.strokeStyle = PENCIL;
    g.lineWidth = 5;
    g.strokeRect(-34, -34, 68, 68);
    line(g, [[-34, -34], [34, 34]], 4);
    g.restore();
    for (let i = 0; i < 3; i++) line(g, [[430, top + 160 + i * 26], [470, top + 160 + i * 26]], 3.5);
    // (and him shoved back)
    arrow(g, 186, top + 140, 112, top + 140, RED);
    text(g, 'kicks you', 100, top + 170, 20, RED, 'normal');
    text(g, 'back', 100, top + 194, 20, RED, 'normal');
    mouse(g, 620, top + 20, 'R');
    text(g, 'RIGHT CLICK', 712, top + 62, 40, INK);
    para(g, 'PRESSURE SHOT — a blast of air. Knocks back whatever is in front of you.', 620, top + 170, 330, 26);
  }
  line(g, [[110, 762], [900, 758]], 3, 'rgba(40,40,45,0.45)');

  // ---- 3. The jump: run, aim at the floor, right click
  {
    const top = 770;
    text(g, '3', 110, top + 46, 44, RED);
    text(g, 'THE JUMP', 160, top + 46, 40, INK);
    para(g, 'RUN FORWARD (W), aim at the FLOOR, RIGHT CLICK — it launches you UP and FORWARD!', 160, top + 92, 760, 27, INK);
    const floor = top + 455;
    line(g, [[110, floor], [930, floor - 2]], 5);
    for (let x = 130; x < 920; x += 46) line(g, [[x, floor + 4], [x - 16, floor + 20]], 2.5, 'rgba(40,40,45,0.5)');
    // Running, the gun pointed down at the floor in front of him
    const runX = 220;
    const m = figure(g, { x: runX, y: floor - 88, lean: 0.25, gun: 0.75, legs: 'run' });
    for (let i = 0; i < 3; i++) line(g, [[runX - 120, floor - 150 + i * 30], [runX - 70, floor - 150 + i * 30]], 3.5);
    // The blast where the gun points, on the floor
    const hit = m[0] + ((floor - 10 - m[1]) / Math.sin(0.75)) * Math.cos(0.75);
    burst(g, hit, floor - 12, 44, 12);
    text(g, 'FOOM!', hit + 30, floor - 44, 28, RED);
    // His arc: up and forward, dashed
    g.setLineDash([16, 14]);
    g.strokeStyle = INK;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(runX + 30, floor - 190);
    g.quadraticCurveTo(runX + 250, floor - 265, runX + 470, floor - 236);
    g.stroke();
    g.setLineDash([]);
    arrow(g, runX + 446, floor - 244, runX + 482, floor - 232, INK);
    // Airborne, legs tucked, whooping
    figure(g, { x: runX + 560, y: floor - 210, lean: 0.1, gun: 0.4, legs: 'tuck', cheer: true });
    text(g, 'WHEEE!', runX + 608, floor - 112, 24, PENCIL, 'normal');
    // The steps, lettered along it
    text(g, 'a) run', 110, floor - 200, 24, RED);
    text(g, 'b) aim down', runX + 112, floor - 122, 24, RED);
    mouse(g, runX + 290, floor - 128, 'R');
    text(g, 'c) right click', runX + 380, floor - 60, 24, RED);
  }
  // The gauge, along the bottom
  text(g, 'Gauge: 1 charge  ·  refills in 3 sec', 110, H - 22, 24, PENCIL, 'normal');
  g.restore();
}

/** The sheet as a texture, for the paper in the crate and in his hand. */
export function shotgunNoteTexture(px = 512): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = px;
  c.height = Math.round((px * H) / W);
  drawShotgunNote(c.getContext('2d')!, px);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** The sheet's size in metres (a small one: a quarter of a page). */
export const NOTE_W = 0.19;
export const NOTE_H = (NOTE_W * H) / W;

/**
 * The sheet in the world: its face +Z, the hand's hold at the origin (its
 * lower right corner, a little in), so it can be gripped like the shell was.
 */
export function shotgunNoteMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'shotgun-note';
  const face = new THREE.Mesh(new THREE.PlaneGeometry(NOTE_W, NOTE_H), new THREE.MeshStandardMaterial({ map: shotgunNoteTexture(), roughness: 0.92 }));
  face.position.set(-NOTE_W / 2 + 0.025, NOTE_H / 2 - 0.03, 0);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(NOTE_W, NOTE_H), new THREE.MeshStandardMaterial({ color: 0xe8e0cc, roughness: 0.95 }));
  back.position.copy(face.position);
  back.position.z = -0.0005;
  back.rotation.y = Math.PI;
  g.add(face, back);
  return g;
}

/**
 * The sheet read full-screen: over everything, until Space (or a click, or a
 * tap) puts it away.
 */
export class ShotgunNote {
  private el: HTMLElement;
  private closed = false;

  constructor(root: HTMLElement, private onClose: () => void) {
    const el = document.createElement('div');
    el.className = 'shotgun-note';
    el.style.cssText =
      'position:absolute;inset:0;z-index:35;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(ellipse at center,rgba(0,0,0,.35),rgba(0,0,0,.78));opacity:0;transition:opacity .3s;cursor:pointer';
    const sheet = document.createElement('div');
    sheet.style.cssText = 'transform:rotate(-1.4deg) translateY(18px);transition:transform .35s cubic-bezier(.2,.8,.3,1);box-shadow:0 18px 50px rgba(0,0,0,.65),0 2px 6px rgba(0,0,0,.4);line-height:0';
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 1300;
    c.style.cssText = 'height:min(82vh,1040px);width:auto;display:block';
    drawShotgunNote(c.getContext('2d')!, 1000);
    sheet.appendChild(c);
    const prompt = document.createElement('div');
    prompt.style.cssText = 'font:700 15px/1 "Segoe UI",Arial,sans-serif;letter-spacing:.22em;color:#f3ead2;text-shadow:0 2px 6px #000';
    prompt.innerHTML = '<span style="display:inline-block;padding:5px 12px;margin-right:10px;border:2px solid #f3ead2;border-radius:4px">SPACE</span>PUT IT AWAY';
    el.append(sheet, prompt);
    el.addEventListener('click', () => this.close());
    root.appendChild(el);
    this.el = el;
    void el.offsetWidth;
    el.style.opacity = '1';
    sheet.style.transform = 'rotate(-1.4deg) translateY(0)';
  }

  get isOpen(): boolean {
    return !this.closed;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.el.style.opacity = '0';
    this.el.style.pointerEvents = 'none';
    const el = this.el;
    window.setTimeout(() => el.remove(), 350);
    this.onClose();
  }

  dispose(): void {
    this.closed = true;
    this.el.remove();
  }
}
