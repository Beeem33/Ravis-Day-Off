import * as THREE from 'three';
import { makeCanvas } from './Level8Builder';
import { fold } from './AlienAir';

/**
 * AlienGate — the survey company's gate across the cave's mouth.
 *
 * Two steel leaves, toothed where they meet, running back into a heavy frame
 * set in the rock; four bolts and a lock wheel holding them; a card reader
 * and a button on the frame's right-hand post; floodlights and amber beacons
 * over it; and behind it a steel-lined way in to the dark. Part one ends at
 * its front and part two starts with its back shut behind him, so the two
 * are the same gate.
 *
 * Its own frame: the floor at y 0, its front looking along +Z.
 */
export const GATE = {
  /** Half the opening, and its height. */
  w: 2.7,
  h: 4.3,
  /** Half the frame, and its height. */
  fw: 4.7,
  fh: 5.8,
  /** How far the way in goes back. */
  deep: 9
};

export interface AlienGate {
  group: THREE.Group;
  /** The card's slot, the button, and which way they face (gate's frame). */
  reader: THREE.Vector3;
  slot: THREE.Object3D;
  button: THREE.Vector3;
  cap: THREE.Object3D;
  capMat: THREE.MeshStandardMaterial;
  /** The reader's little screen. */
  say(top: string, line: string, color: string): void;
  /** The beacons turning (0 off, 1 on). */
  alarm(k: number, t: number): void;
  /** The bolts drawn (0..1), the wheel turned, the leaves run back (0..1). */
  set(bolts: number, open: number): void;
  /** The red lamp in the way in. */
  light: THREE.PointLight | null;
}

/** Painted steel that's been out here for years: chips, scratches, rust run down from every seam. */
function steel(base: string, rust: number, seed: number): THREE.CanvasTexture {
  const S = 512;
  const c = makeCanvas(S, S);
  const g = c.getContext('2d')!;
  let s = seed * 7919 + 17;
  const R = (): number => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);
  for (let k = 0; k < 900; k++) {
    const v = R() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${0.02 + R() * 0.05})`;
    g.fillRect(R() * S, R() * S, 4 + R() * 60, 2 + R() * 26);
  }
  for (let k = 0; k < 120; k++) {
    g.strokeStyle = `rgba(230,232,236,${0.05 + R() * 0.22})`;
    g.lineWidth = 0.6 + R();
    const x = R() * S;
    const y = R() * S;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (R() - 0.5) * 70, y + (R() - 0.5) * 70);
    g.stroke();
  }
  for (let k = 0; k < 46 * rust; k++) {
    const x = R() * S;
    const y = R() * S;
    const l = 20 + R() * 130;
    const w = 3 + R() * 12;
    const gr = g.createLinearGradient(0, y, 0, y + l);
    gr.addColorStop(0, `rgba(112,54,22,${0.35 + R() * 0.4})`);
    gr.addColorStop(1, 'rgba(112,54,22,0)');
    g.fillStyle = gr;
    g.fillRect(x, y, w, l);
    g.fillStyle = `rgba(66,30,14,${0.5 + R() * 0.4})`;
    g.beginPath();
    g.ellipse(x + w / 2, y, w * 0.8, w * 0.5, R() * 3, 0, 6.3);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function hazard(): THREE.CanvasTexture {
  const c = makeCanvas(256, 64);
  const g = c.getContext('2d')!;
  g.fillStyle = '#c99a1c';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#17150f';
  for (let x = -64; x < 300; x += 64) {
    g.beginPath();
    g.moveTo(x, 64);
    g.lineTo(x + 64, 0);
    g.lineTo(x + 96, 0);
    g.lineTo(x + 32, 64);
    g.fill();
  }
  for (let k = 0; k < 160; k++) {
    g.fillStyle = `rgba(60,48,34,${Math.random() * 0.55})`;
    g.fillRect(Math.random() * 256, Math.random() * 64, 1 + Math.random() * 9, 1 + Math.random() * 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function lettering(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d')!;
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** `inside`: only its back's ever seen (part two): no way in behind it, no lamp of its own. */
export function buildGate(inside = false): AlienGate {
  const { w, h, fw, fh, deep } = GATE;
  const root = new THREE.Group();
  const still = new THREE.Group();
  root.add(still);
  const M = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0.35, ...o });
  const frameM = M({ map: steel('#5b6066', 1, 3) });
  const leafM = M({ map: steel('#7b7466', 1.2, 5), roughness: 0.55 });
  const darkM = M({ color: 0x26282c, roughness: 0.7 });
  const bareM = M({ color: 0x8b9096, roughness: 0.36, metalness: 0.7 });
  const hazM = M({ map: hazard(), roughness: 0.6, metalness: 0.1 });
  const lampM = M({ color: 0x202020, emissive: 0xffe2b0, emissiveIntensity: 4 });
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material, to: THREE.Object3D = still, per = 1.6): THREE.Mesh => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    // Texture by the metre, wherever it is: no two boxes showing the same patch of it
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const [px, py, pz] = [p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z];
      if (Math.abs(n.getX(i)) > 0.5) uv.setXY(i, pz / per + 0.37, py / per);
      else if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, px / per, pz / per);
      else uv.setXY(i, px / per, py / per);
    }
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    to.add(mesh);
    return mesh;
  };
  /** A strip of hazard paint `sx` by `sy` on a front face. */
  const strip = (sx: number, sy: number, x: number, y: number, z: number, to: THREE.Object3D = still): void => {
    const g = new THREE.PlaneGeometry(sx, sy);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const up = sy > sx;
    for (let i = 0; i < uv.count; i++) {
      const [a, b] = [uv.getX(i) * sx, uv.getY(i) * sy];
      if (up) uv.setXY(i, b / 0.9, a / sx);
      else uv.setXY(i, a / 0.9, b / sy);
    }
    const m = new THREE.Mesh(g, hazM);
    m.position.set(x, y, z);
    to.add(m);
  };
  /** Hazard paint up the back of a post. */
  const strip2 = (x: number, y: number): void => {
    const g = new THREE.Group();
    g.rotation.y = Math.PI;
    still.add(g);
    strip(0.3, h, -x, y, 0.655, g);
  };
  const rivets: THREE.Vector3[] = [];

  // ---------------------------------------------------------------- the frame
  for (const s of [-1, 1]) {
    const px = s * (w + (fw - w) / 2);
    box(fw - w, fh, 1.3, px, fh / 2 - 0.2, 0, frameM);
    // Its edge to the opening, painted; ribs up its face; a foot bolted to the rock
    strip(0.24, h - 0.1, s * (w + 0.15), h / 2, 0.652);
    for (const x of [0.62, 1.86]) box(0.16, fh - 0.5, 0.16, s * (w + x), fh / 2 - 0.1, 0.7, frameM);
    box(fw - w + 0.5, 0.34, 1.75, px, 0.1, 0.1, darkM);
    for (let y = 0.55; y < fh - 0.4; y += 0.42) for (const x of [0.42, 0.86, 1.62]) rivets.push(new THREE.Vector3(s * (w + x), y, 0.65));
    // The pocket its leaf runs back into, let into the rock
    box(1.55, h + 0.5, 0.66, s * (fw + 0.72), h / 2 + 0.12, -0.32, darkM);
    for (const y of [0.9, 2.2, 3.5]) box(1.5, 0.14, 0.1, s * (fw + 0.72), y, 0.03, frameM);
    // Cross braces between the ribs
    for (const y of [2.55, 3.9]) box(1.1, 0.14, 0.1, s * (w + 1.24), y, 0.69, frameM);
  }
  // The lintel: a box girder with the leaves' drive in it
  box(fw * 2, fh - h + 0.1, 1.5, 0, h + (fh - h) / 2 - 0.2, 0.02, frameM);
  strip(w * 2, 0.2, 0, h + 0.14, 0.785);
  for (let x = -fw + 0.4; x < fw; x += 0.72) {
    box(0.1, fh - h - 0.45, 0.12, x, h + (fh - h) / 2 + 0.02, 0.8, frameM);
    rivets.push(new THREE.Vector3(x + 0.18, h + 0.42, 0.78), new THREE.Vector3(x + 0.18, fh - 0.42, 0.78));
  }
  box(fw * 2 + 0.3, 0.16, 1.8, 0, fh - 0.22, 0.05, darkM);
  // The sill: a grooved track in a steel plate
  box(w * 2 + 0.4, 0.14, 1.7, 0, -0.045, 0.05, darkM);
  for (const z of [-0.12, 0.2]) box(w * 2, 0.03, 0.05, 0, 0.035, z, bareM);
  // Drive housings and the pipes between them
  for (const s of [-1, 1]) {
    box(0.95, 0.62, 0.55, s * 3.5, h + 0.72, 1.02, darkM);
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.7, 20), bareM);
    drum.rotation.z = Math.PI / 2;
    drum.position.set(s * 2.66, h + 0.72, 1.02);
    still.add(drum);
  }
  const pipe = (pts: number[][], r: number, m: THREE.Material): void => {
    still.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...(p as [number, number, number]))), false, 'catmullrom', 0.15), 40, r, 8, false), m));
  };
  pipe([[-2.3, h + 0.6, 1.0], [-1.2, h + 0.6, 1.0], [1.2, h + 0.6, 1.0], [2.3, h + 0.6, 1.0]], 0.055, bareM);
  pipe([[-2.3, h + 0.85, 1.0], [0, h + 0.85, 1.04], [2.3, h + 0.85, 1.0]], 0.04, darkM);
  // Cable down to the reader, and off into the rock
  pipe([[3.6, h + 0.45, 1.0], [3.72, 3.4, 0.8], [3.56, 2.4, 0.76], [3.42, 1.75, 0.76]], 0.035, darkM);
  pipe([[4.3, 0.2, 0.75], [5.2, 0.12, 1.1], [6.4, 0.1, 0.9], [8, 0.05, 1.4]], 0.05, darkM);
  pipe([[-4.3, 0.2, 0.75], [-5.3, 0.14, 1.2], [-6.6, 0.1, 0.8]], 0.05, darkM);

  // The sign over it
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(3.5, 0.62),
    M({
      roughness: 0.6,
      metalness: 0.1,
      map: lettering(1024, 182, (g) => {
        g.fillStyle = '#d8d4c6';
        g.fillRect(0, 0, 1024, 182);
        g.fillStyle = '#20211f';
        g.fillRect(0, 0, 190, 182);
        g.fillStyle = '#d8a51e';
        g.beginPath();
        g.moveTo(95, 24);
        g.lineTo(168, 154);
        g.lineTo(22, 154);
        g.fill();
        g.fillStyle = '#20211f';
        g.font = 'bold 100px Arial';
        g.textAlign = 'center';
        g.fillText('!', 95, 146);
        g.textAlign = 'left';
        g.font = 'bold 74px Arial';
        g.fillText('CAVE SYSTEM 9', 222, 82);
        g.font = 'bold 40px Arial';
        g.fillStyle = '#8c1f16';
        g.fillText('SURVEY STAFF ONLY — KEYCARD REQUIRED', 224, 144);
        for (let k = 0; k < 220; k++) {
          g.fillStyle = `rgba(70,48,30,${Math.random() * 0.4})`;
          g.fillRect(Math.random() * 1024, Math.random() * 182, 1 + Math.random() * 14, 1 + Math.random() * 6);
        }
      })
    })
  );
  sign.position.set(0, fh - 0.62, 0.9);
  still.add(sign);
  box(3.6, 0.72, 0.05, 0, fh - 0.62, 0.865, darkM);

  // Floodlights on brackets, aimed down at the ground in front
  for (const s of [-1, 1]) {
    box(0.08, 0.08, 0.9, s * 2.1, fh + 0.02, 1.0, darkM);
    const f = new THREE.Group();
    f.position.set(s * 2.1, fh - 0.12, 1.5);
    f.rotation.x = 0.75;
    box(0.62, 0.4, 0.24, 0, 0, 0, darkM, f);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.3), lampM);
    face.position.z = 0.123;
    f.add(face);
    still.add(f);
  }
  // Beacons: an amber dome, a bright vane going round in it
  const beaconM = M({ color: 0x6a3a06, emissive: 0xff8a10, emissiveIntensity: 0, roughness: 0.25, metalness: 0 });
  const vanes: THREE.Mesh[] = [];
  const vaneM = new THREE.MeshBasicMaterial({ color: 0xffc060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  for (const s of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), beaconM);
    b.position.set(s * 3.9, fh - 0.12, 0.55);
    b.scale.y = 1.35;
    box(0.42, 0.1, 0.42, s * 3.9, fh - 0.12, 0.55, darkM);
    root.add(b);
    const v = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.42).translate(0.85, 0, 0), vaneM);
    v.position.set(s * 3.9, fh + 0.05, 0.55);
    const p = v.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) if (p.getX(i) < 0.1) p.setY(i, p.getY(i) * 0.12);
    // (fading out along it)
    v.geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: p.count }, (_, i) => (p.getX(i) < 0.1 ? [1, 1, 1] : [0, 0, 0])).flat(), 3));
    v.renderOrder = 6;
    v.visible = false;
    root.add(v);
    vanes.push(v);
  }
  vaneM.vertexColors = true;

  // ---------------------------------------------------------------- the leaves
  const leaves = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.z = -0.3;
    root.add(g);
    // Its plate, reaching a hand's width past the middle in teeth that lock into the other's gaps
    const T = 5;
    const shape = new THREE.Shape();
    const at = (x: number, y: number): [number, number] => [s * x, y];
    shape.moveTo(...at(w + 0.35, 0.02));
    const th = (h + 0.05) / T;
    for (let k = 0; k < T; k++) {
      const out = (k % 2 === 0) === s > 0;
      const e = out ? -0.16 : 0.17;
      const y0 = 0.02 + k * th;
      shape.lineTo(...at(e, y0 + (k ? 0.06 : 0)));
      shape.lineTo(...at(e, y0 + th - 0.06));
    }
    shape.lineTo(...at(w + 0.35, h + 0.07));
    shape.closePath();
    const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 1 });
    const uv = plate.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 1.6 + (s > 0 ? 0.4 : 0), uv.getY(i) / 1.6);
    plate.translate(0, 0, -0.1);
    g.add(new THREE.Mesh(plate, leafM));
    // Beams across it, front and back; a frame round its panels
    for (const z of [0.16, -0.16]) {
      for (const y of [0.32, 1.55, 2.75, 3.95]) box(w - 0.5, 0.2, 0.14, s * (w / 2 + 0.38), y, z, leafM, g);
      for (const x of [0.42, 1.48, 2.5]) box(0.15, h - 0.55, 0.1, s * x, h / 2, z, leafM, g);
    }
    strip(w - 0.5, 0.2, s * (w / 2 + 0.38), 1.55, 0.236, g);
    // (and on the side he'll see when it's shut behind him)
    const backStrip = new THREE.Group();
    backStrip.rotation.y = Math.PI;
    strip(w - 0.5, 0.2, -s * (w / 2 + 0.38), 1.55, 0.236, backStrip);
    g.add(backStrip);
    fold(g);
    return g;
  });
  // Big stencilled number, half on each leaf
  leaves.forEach((g, i) => {
    const t = lettering(256, 512, (c) => {
      c.clearRect(0, 0, 256, 512);
      c.fillStyle = 'rgba(226,222,206,0.82)';
      c.font = 'bold 470px Arial';
      c.textAlign = 'center';
      c.fillText(i ? '9' : '0', 128, 420);
      c.globalCompositeOperation = 'destination-out';
      for (let k = 0; k < 240; k++) c.fillRect(Math.random() * 256, Math.random() * 512, 1 + Math.random() * 16, 1 + Math.random() * 5);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.78, 1.1), M({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, roughness: 0.8, metalness: 0 }));
    m.position.set((i ? 1 : -1) * 0.95, 3.35, 0.13);
    g.add(m);
  });
  // The lock: a wheel on a boss where they meet (it rides on the left leaf)
  const wheel = new THREE.Group();
  wheel.position.set(0, 2.16, 0.26);
  leaves[0].add(wheel);
  {
    const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.66, 0.16, 40), bareM);
    boss.rotation.x = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.045, 12, 40), darkM);
    rim.position.z = 0.17;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.2, 24), darkM);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.13;
    wheel.add(boss, rim, hub);
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.055, 0.05), darkM);
      sp.position.set(Math.cos(a) * 0.29, Math.sin(a) * 0.29, 0.17);
      sp.rotation.z = a;
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 6), darkM);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(Math.cos(a + 0.5) * 0.555, Math.sin(a + 0.5) * 0.555, 0.1);
      wheel.add(sp, bolt);
    }
    fold(wheel);
  }
  // The bolts: thick bars out of the frame's posts into the leaves, top and bottom
  const bolts: { m: THREE.Mesh; x: number; s: number }[] = [];
  for (const s of [-1, 1])
    for (const y of [0.92, 3.36]) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.15, 20), bareM);
      m.rotation.z = Math.PI / 2;
      m.position.set(s * 2.45, y, 0.02);
      root.add(m);
      bolts.push({ m, x: s * 2.45, s });
      box(0.5, 0.42, 0.4, s * (w + 0.22), y, 0.66, darkM);
    }

  // ---------------------------------------------------------------- the reader and the button
  const rx = 3.38;
  box(0.44, 0.92, 0.2, rx, 1.28, 0.86, darkM);
  box(0.5, 0.05, 0.3, rx, 1.76, 0.9, bareM);
  const sc = makeCanvas(256, 128);
  const sg = sc.getContext('2d')!;
  const st = new THREE.CanvasTexture(sc);
  st.colorSpace = THREE.SRGBColorSpace;
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), new THREE.MeshBasicMaterial({ map: st, toneMapped: false }));
  screen.position.set(rx, 1.6, 0.963);
  root.add(screen);
  const say = (top: string, line: string, color: string): void => {
    sg.fillStyle = '#050a08';
    sg.fillRect(0, 0, 256, 128);
    sg.strokeStyle = color;
    sg.lineWidth = 5;
    sg.strokeRect(6, 6, 244, 116);
    sg.fillStyle = color;
    sg.textAlign = 'center';
    sg.font = 'bold 44px "Courier New", monospace';
    sg.fillText(top, 128, 58);
    sg.font = 'bold 23px "Courier New", monospace';
    sg.fillText(line, 128, 98);
    st.needsUpdate = true;
  };
  say('LOCKED', 'INSERT KEYCARD', '#ff4a38');
  const slot = new THREE.Object3D();
  slot.position.set(rx, 1.4, 0.98);
  root.add(slot);
  box(0.3, 0.085, 0.06, rx, 1.4, 0.975, bareM);
  box(0.24, 0.016, 0.07, rx, 1.4, 0.982, new THREE.MeshBasicMaterial({ color: 0x020202 }));
  box(0.3, 0.3, 0.05, rx, 1.08, 0.965, M({ color: 0xc99a1c, roughness: 0.55, metalness: 0.1 }));
  const capMat = M({ color: 0x7a1a12, emissive: 0xff2a14, emissiveIntensity: 0.12, roughness: 0.35, metalness: 0 });
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.086, 0.07, 24), capMat);
  cap.rotation.x = Math.PI / 2;
  cap.position.set(rx, 1.08, 1.02);
  root.add(cap);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 28), darkM);
  collar.position.set(rx, 1.08, 0.995);
  still.add(collar);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.26, 0.06),
    new THREE.MeshBasicMaterial({
      map: lettering(256, 60, (g) => {
        g.fillStyle = '#17150f';
        g.fillRect(0, 0, 256, 60);
        g.fillStyle = '#f0c648';
        g.font = 'bold 40px Arial';
        g.textAlign = 'center';
        g.fillText('OPEN GATE', 128, 44);
      })
    })
  );
  label.position.set(rx, 0.89, 0.968);
  still.add(label);

  // ---------------------------------------------------------------- the way in
  let light: THREE.PointLight | null = null;
  if (!inside) {
    const wallM = M({ map: steel('#474b50', 1.1, 9), roughness: 0.7, side: THREE.DoubleSide });
    const z0 = -0.65;
    const zc = z0 - deep / 2;
    box(0.2, h + 0.1, deep, -w - 0.1, h / 2, zc, wallM);
    box(0.2, h + 0.1, deep, w + 0.1, h / 2, zc, wallM);
    box(w * 2 + 0.4, 0.2, deep, 0, h + 0.1, zc, wallM);
    box(w * 2 + 0.4, 0.14, deep, 0, -0.05, zc, darkM);
    const redM = M({ color: 0x200404, emissive: 0xff2a18, emissiveIntensity: 2.4 });
    for (let k = 0; k < 5; k++) {
      const z = z0 - 0.9 - k * 1.8;
      // Ribs round it, a red lamp to every other one, floor bars between
      for (const s of [-1, 1]) box(0.22, h, 0.26, s * (w - 0.1), h / 2, z, frameM);
      box(w * 2, 0.26, 0.26, 0, h - 0.12, z, frameM);
      for (const s of [-1, 1]) if (k % 2 === 0) box(0.08, 0.34, 0.12, s * (w - 0.24), 2.5, z, redM);
    }
    for (let z = z0 - 0.2; z > z0 - deep; z -= 0.24) box(w * 2 - 0.5, 0.03, 0.045, 0, 0.032, z, bareM);
    for (const s of [-1, 1]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, deep, 10), bareM);
      c.rotation.x = Math.PI / 2;
      c.position.set(s * (w - 0.42), h - 0.42, zc);
      still.add(c);
    }
    // Its far end: open, on to rock and the dark
    const end = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, h), new THREE.MeshBasicMaterial({ color: 0x010102, fog: false }));
    end.position.set(0, h / 2, z0 - deep + 0.02);
    still.add(end);
    light = new THREE.PointLight(0xff4a2a, 0, 9, 1.4);
    light.position.set(0, 3, z0 - 2.6);
    root.add(light);
  }
  if (inside) {
    // Its back, all there is of it in here: the frame's ribs, a caged lamp either side, what it says on the lintel
    for (const s of [-1, 1]) {
      for (const x of [0.12, 0.95]) box(0.16, fh - 0.5, 0.16, s * (w + x), fh / 2 - 0.1, -0.72, frameM);
      strip2(s * (w + 0.52), h / 2);
      box(0.26, 0.34, 0.14, s * 1.7, h + 0.42, -0.8, darkM);
      const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.1, 6, 14), M({ color: 0x3a2008, emissive: 0xffb060, emissiveIntensity: 3 }));
      l.position.set(s * 1.7, h + 0.42, -0.9);
      still.add(l);
      for (const x of [-0.07, 0, 0.07]) box(0.012, 0.3, 0.02, s * 1.7 + x, h + 0.42, -1.0, bareM);
    }
    const t = new THREE.Mesh(
      new THREE.PlaneGeometry(1.9, 0.34),
      M({
        roughness: 0.7,
        metalness: 0.1,
        map: lettering(512, 92, (g) => {
          g.fillStyle = '#c9a02a';
          g.fillRect(0, 0, 512, 92);
          g.fillStyle = '#17150f';
          g.font = 'bold 50px Arial';
          g.textAlign = 'center';
          g.fillText('GATE 09 — SEALED', 256, 64);
          for (let k = 0; k < 90; k++) {
            g.fillStyle = `rgba(60,40,24,${Math.random() * 0.45})`;
            g.fillRect(Math.random() * 512, Math.random() * 92, 1 + Math.random() * 10, 1 + Math.random() * 4);
          }
        })
      })
    );
    t.position.set(0, h + 0.42, -0.76);
    t.rotation.y = Math.PI;
    still.add(t);
  }
  // Rivets, all of them one draw
  {
    const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.032, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), bareM, rivets.length);
    const m4 = new THREE.Matrix4();
    rivets.forEach((p, i) => im.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
    im.computeBoundingSphere();
    root.add(im);
  }
  fold(still);

  const set = (k: number, open: number): void => {
    for (const b of bolts) b.m.position.x = b.x + b.s * k * 0.72;
    wheel.rotation.z = -k * Math.PI * 1.5;
    // (both leaves run right back into the frame)
    leaves[0].position.x = -open * (w + 0.22);
    leaves[1].position.x = open * (w + 0.22);
    // What's run back is inside the post: the wheel goes in with it
    wheel.visible = open < 0.985;
  };
  set(0, 0);
  return {
    group: root,
    reader: new THREE.Vector3(rx, 1.42, 0.98),
    slot,
    button: new THREE.Vector3(rx, 1.08, 1.05),
    cap,
    capMat,
    say,
    alarm: (k, t) => {
      beaconM.emissiveIntensity = k * (1.4 + 1.2 * Math.sin(t * 9));
      vaneM.opacity = k * 0.4;
      vanes.forEach((v, i) => {
        v.visible = k > 0.01;
        v.rotation.y = t * 5 * (i ? 1 : -1);
      });
    },
    set: (k, open) => {
      set(k, open);
      // (it'd show through the leaves)
      if (light) light.intensity = 9 * Math.min(1, open * 5);
    },
    light
  };
}

/** The keycard: a white card in a clear holder, the company's stripe on it, a chip that blinks. */
export function keycard(): { obj: THREE.Group; led: THREE.MeshStandardMaterial } {
  const g = new THREE.Group();
  const face = lettering(256, 400, (c) => {
    c.fillStyle = '#e9ebe6';
    c.fillRect(0, 0, 256, 400);
    c.fillStyle = '#d2601a';
    c.fillRect(0, 0, 256, 74);
    c.fillStyle = '#fff';
    c.font = 'bold 40px Arial';
    c.textAlign = 'center';
    c.fillText('SURVEY 2', 128, 52);
    c.fillStyle = '#6d737a';
    c.fillRect(66, 96, 124, 140);
    c.fillStyle = '#c9ced2';
    c.beginPath();
    c.arc(128, 148, 32, 0, 6.3);
    c.fill();
    c.fillRect(82, 188, 92, 48);
    c.fillStyle = '#1c1e20';
    c.font = 'bold 27px Arial';
    c.fillText('O. HALLORAN', 128, 278);
    c.font = '22px Arial';
    c.fillText('CAVE ACCESS', 128, 308);
    for (let x = 30; x < 226; x += 7) c.fillRect(x, 330, 1 + ((x * 13) % 5), 46);
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.0875, 0.0025), new THREE.MeshStandardMaterial({ color: 0xe9ebe6, roughness: 0.4 }));
  const front = new THREE.Mesh(new THREE.PlaneGeometry(0.054, 0.0855), new THREE.MeshStandardMaterial({ map: face, roughness: 0.35, emissive: 0xffffff, emissiveMap: face, emissiveIntensity: 0.25 }));
  front.position.z = 0.0014;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(0.054, 0.0855), new THREE.MeshStandardMaterial({ color: 0xd8dad6, roughness: 0.4 }));
  back.rotation.y = Math.PI;
  back.position.z = -0.0014;
  const led = new THREE.MeshStandardMaterial({ color: 0x062010, emissive: 0x30ff7a, emissiveIntensity: 2 });
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.003), led);
  chip.position.set(0.02, 0.018, 0.002);
  g.add(body, front, back, chip);
  return { obj: g, led };
}
