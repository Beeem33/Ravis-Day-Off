import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * MenuBathroom — the menu's room: a club's toilets at a party, under purple
 * and magenta neon. Ravi's in the big stall at the end of the row (the wide
 * one, with the rails), on the toilet where the crate was (the seat's at its
 * height, so he sits the same), the dead on the floor round him. Its door's
 * hanging open; the stalls either side are the ordinary narrow ones, doors in.
 * Tiles up the back wall with a band of mosaic through them, glowing panels
 * either side of the cistern, a mirror and basin in the corner lit the same,
 * a neon sign over it all; the floor black tile, wet. The night's left all
 * over: paper off the roll, cups, a bottle, confetti, the walls written on.
 *
 * World frame as the menu's: Y up, the floor at 0, him at the origin facing
 * +Z (the camera); the back wall behind him at BACK.
 */

const V3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The back wall, the stalls' fronts, his stall's sides, the narrow stalls' width. */
export const BACK = -0.62;
const FRONT = 1.15;
const XL = -1.72;
const XR = 1.66;
const NARROW = 1.2;
const PART_LOW = 0.28;
const PART_TOP = 2.05;
const CEIL = 3.9;

const PINK = 0xff3fc8;
const VIOLET = 0x9a4dff;

/** What the scene animates: the neon (it strikes up with the lamp, hums), and the lights it switches with it. */
export interface Bathroom {
  neon: { m: THREE.MeshBasicMaterial; base: THREE.Color }[];
  lights: { l: THREE.Light; base: number }[];
  /** The blood on the wall, still running down it (seconds since the menu opened). */
  update(t: number): void;
}

export function buildBathroom(scene: THREE.Scene, fx: THREE.Object3D): Bathroom {
  const out: Bathroom = { neon: [], lights: [], update: () => {} };
  const add = (m: THREE.Object3D, shadows = true): THREE.Object3D => {
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
    });
    scene.add(m);
    return m;
  };
  const glow = (hex: number, k: number): THREE.MeshBasicMaterial => {
    const base = new THREE.Color(hex).multiplyScalar(k);
    const m = new THREE.MeshBasicMaterial({ color: base.clone(), toneMapped: false });
    out.neon.push({ m, base });
    return m;
  };
  const light = (l: THREE.Light): void => {
    scene.add(l);
    out.lights.push({ l, base: l.intensity });
  };

  const porcelain = new THREE.MeshStandardMaterial({ color: 0xf4f2f8, roughness: 0.12, metalness: 0.05 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xd8d8e6, roughness: 0.16, metalness: 0.9 });
  // (satin, not gloss: glossy, the neon came off them in hot pink blots)
  const laminate = new THREE.MeshStandardMaterial({ color: 0x8a5cb8, roughness: 0.6, metalness: 0.15 });
  // (the partitions' fittings brushed, not polished: polished, the neon came off them in hot pink points)
  const brushed = new THREE.MeshStandardMaterial({ color: 0xb8b8c8, roughness: 0.55, metalness: 0.6 });

  // ---- the back wall: big pale tiles, a band of violet mosaic through them, dark grout
  const tiles = tileTexture();
  tiles.repeat.set(14 / 1.2, CEIL / 1.2);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(14, CEIL), new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.22, metalness: 0.05 }));
  wall.position.set(0, CEIL / 2, BACK);
  add(wall);
  const mosaic = mosaicTexture();
  mosaic.repeat.set(14 / 1.2, 1);
  const band = new THREE.Mesh(new THREE.PlaneGeometry(14, 0.3), new THREE.MeshStandardMaterial({ map: mosaic, roughness: 0.15, metalness: 0.2 }));
  band.position.set(0, 1.28, BACK + 0.004);
  add(band);
  // The side walls and the ceiling, off in the dark
  for (const s of [-1, 1]) {
    const t = tiles.clone();
    t.repeat.set(9 / 1.2, CEIL / 1.2);
    t.needsUpdate = true;
    const w = new THREE.Mesh(new THREE.PlaneGeometry(9, CEIL), new THREE.MeshStandardMaterial({ map: t, color: 0x8a80a0, roughness: 0.3 }));
    w.position.set(s * 5.4, CEIL / 2, 3.9);
    w.rotation.y = (-s * Math.PI) / 2;
    add(w);
  }
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(14, 9), new THREE.MeshStandardMaterial({ color: 0x0e0a16, roughness: 0.8 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, CEIL, 3.9);
  add(ceil, false);

  // ---- the partitions: his stall's two sides, the narrow stalls' beyond them, each on a chrome foot at the front
  const depth = FRONT - BACK;
  const partH = PART_TOP - PART_LOW;
  const writing = graffitiTextures();
  // (and on the stall doors: paint pen, so it shows on the purple)
  const doorTags = graffitiTextures([
    [['OUT OF', 'ORDER'], '#f4f0ff', 34, -0.08],
    [['SMILE :)'], '#ffe14a', 40, 0.1],
    [['TRUST', 'NO ONE'], '#ff4f9a', 34, 0.06],
    [['HR IS', 'WATCHING'], '#7ff0ff', 30, -0.1],
    [['R.I.P.', 'TEAM BUILDING'], '#f4f0ff', 26, 0.05],
    [['KAREN', 'WAS HERE TOO'], '#ff4f9a', 28, -0.05],
    [['ALL WORK', 'NO PLAY'], '#ffe14a', 30, 0.07],
    [['NO EXIT'], '#7ff0ff', 40, -0.06]
  ]);
  let wi = 0;
  const partitionsAt = [XL - 2 * NARROW, XL - NARROW, XL, XR, XR + NARROW, XR + 2 * NARROW];
  for (const x of partitionsAt) {
    const g = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.03, partH, depth), laminate);
    panel.position.set(0, PART_LOW + partH / 2, BACK + depth / 2);
    g.add(panel);
    const edge = new THREE.Mesh(new THREE.BoxGeometry(0.036, partH, 0.02), brushed);
    edge.position.set(0, PART_LOW + partH / 2, FRONT);
    g.add(edge);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.02, PART_LOW, 10), brushed);
    foot.position.set(0, PART_LOW / 2, FRONT - 0.05);
    g.add(foot);
    for (const y of [PART_LOW + 0.35, PART_TOP - 0.35]) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.05), brushed);
      bracket.position.set(0, y, BACK + 0.025);
      g.add(bracket);
    }
    // Written on, the sides that face into his stall
    if (x === XL || x === XR) {
      const s = x === XL ? 1 : -1;
      for (let k = 0; k < 3; k++) {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(0.55, 0.4),
          new THREE.MeshStandardMaterial({ map: writing[wi++ % writing.length], transparent: true, roughness: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
        );
        m.position.set(s * 0.017, 0.95 + ((k * 37) % 5) * 0.16, BACK + 0.35 + k * 0.48);
        m.rotation.y = (s * Math.PI) / 2;
        g.add(m);
      }
    }
    g.position.x = x;
    add(g);
  }
  // The rail along the tops of the fronts
  const x0 = partitionsAt[0];
  const x1 = partitionsAt[partitionsAt.length - 1];
  const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, x1 - x0, 8), chrome);
  rail.rotation.z = Math.PI / 2;
  rail.position.set((x0 + x1) / 2, PART_TOP, FRONT);
  add(rail, false);

  // ---- the narrow stalls: a toilet each, the door swung in against the partition on its left
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x7a4ea8, roughness: 0.24, metalness: 0.15 });
  [XL - NARROW * 1.5, XL - NARROW * 0.5, XR + NARROW * 0.5, XR + NARROW * 1.5].forEach((cx, n) => {
    const t = toilet(porcelain, chrome, cx > 0 ? 'up' : 'down');
    t.position.set(cx, 0, 0);
    add(t);
    add(door(cx - NARROW / 2 + 0.03, NARROW - 0.08, Math.PI / 2 - 0.35, doorMat, chrome, false, [doorTags[n], doorTags[n + 4]]));
  });
  // His door: the wide one, hung on the right-hand side (as you look in), wrenched round open, out into the room
  add(door(XR - 0.03, 0.95, Math.PI / 2 + 0.3, doorMat, chrome, true, [doorTags[1], doorTags[3]]));

  // ---- his stall's own things
  add(toilet(porcelain, chrome, 'down'));
  // The rails: along the back wall over the cistern, and down the side on his left
  const bar = (len: number): THREE.Mesh => new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, len, 12), chrome);
  const backRail = bar(1.1);
  backRail.rotation.z = Math.PI / 2;
  backRail.position.set(0, 0.98, BACK + 0.07);
  add(backRail);
  const sideRail = bar(0.9);
  sideRail.rotation.x = Math.PI / 2;
  sideRail.position.set(XL + 0.07, 0.78, -0.05);
  add(sideRail);
  for (const [x, y, z, ax] of [
    [-0.55, 0.98, BACK + 0.035, 'z'],
    [0.55, 0.98, BACK + 0.035, 'z'],
    [XL + 0.035, 0.78, -0.5, 'x'],
    [XL + 0.035, 0.78, 0.4, 'x']
  ] as [number, number, number, 'x' | 'z'][]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.07, 8), chrome);
    if (ax === 'z') post.rotation.x = Math.PI / 2;
    else post.rotation.z = Math.PI / 2;
    post.position.set(x, y, z);
    add(post);
  }
  // The paper, on the wall to his right, run out across the floor
  const holder = new THREE.Group();
  holder.add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.05), chrome));
  const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.1, 18), new THREE.MeshStandardMaterial({ color: 0xf2f0ee, roughness: 0.9 }));
  roll.rotation.z = Math.PI / 2;
  roll.position.set(0, -0.06, 0.05);
  holder.add(roll);
  holder.position.set(0.62, 0.66, BACK + 0.03);
  add(holder);
  scene.add(paperTrail());
  // The basin and the mirror, in the corner on his left: lit either side, as all of them out there are
  // The basin's smashed: a man's face put through the front corner of it. He's sat dead under it.
  brokenBasin(add);
  const tap = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.14, 10), chrome);
  tap.position.set(-1.2, 0.95, BACK + 0.05);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.1, 10), chrome);
  spout.rotation.x = Math.PI / 2;
  spout.position.set(-1.2, 1.01, BACK + 0.1);
  add(tap);
  add(spout);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.8), new THREE.MeshBasicMaterial({ map: mirrorTexture() }));
  glass.position.set(-1.2, 1.55, BACK + 0.01);
  add(glass, false);
  for (const s of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.86, 0.02), glow(VIOLET, 2.6));
    strip.position.set(-1.2 + s * 0.29, 1.55, BACK + 0.012);
    fx.add(strip);
  }
  const basinLight = new THREE.PointLight(VIOLET, 1.4, 2.2, 1.5);
  basinLight.position.set(-1.2, 1.55, BACK + 0.35);
  light(basinLight);
  // The glowing panels either side of the cistern, his light from behind
  for (const s of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.8, 0.03), glow(PINK, 3.0));
    panel.position.set(s * 0.66, 1.86, BACK + 0.016);
    fx.add(panel);
    const pl = new THREE.PointLight(PINK, 1.3, 2.4, 1.5);
    pl.position.set(s * 0.66, 1.95, BACK + 0.3);
    light(pl);
  }
  // The sign over it all
  const signMat = new THREE.MeshBasicMaterial({ map: neonSign('good vibes only'), transparent: true, depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.29), signMat);
  sign.position.set(0, 1.96, BACK + 0.03);
  fx.add(sign);
  out.neon.push({ m: signMat, base: new THREE.Color(1.6, 1.6, 1.6) });
  const signLight = new THREE.PointLight(PINK, 1.6, 3.0, 1.5);
  signLight.position.set(0, 1.98, BACK + 0.45);
  light(signLight);
  // Neon in the stalls next door, spilling over the partitions and under them
  for (const [x, c] of [
    [XL - NARROW * 0.5, VIOLET],
    [XR + NARROW * 0.5, PINK]
  ] as [number, number][]) {
    const tube = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.6, 0.025), glow(c, 2.8));
    tube.position.set(x, 1.85, BACK + 0.016);
    fx.add(tube);
    const pl = new THREE.PointLight(c, 2.4, 3.0, 1.4);
    pl.position.set(x, 1.8, BACK + 0.35);
    light(pl);
  }
  // And a low wash across the front of the room, the far side's mirrors and lights
  const wash = new THREE.PointLight(0x6a3cff, 2.6, 8, 1.3);
  wash.position.set(-2.4, 1.1, 2.8);
  light(wash);
  const wash2 = new THREE.PointLight(0xff4fb0, 1.6, 7, 1.3);
  wash2.position.set(2.6, 0.7, 2.6);
  light(wash2);
  // And low over the floor, so the dead are there in the dark
  const low = new THREE.PointLight(0xc070ff, 1.3, 2.6, 1.6);
  low.position.set(-1.0, 0.55, 1.6);
  light(low);
  const low2 = new THREE.PointLight(0xff70d0, 1.0, 2.4, 1.6);
  low2.position.set(1.3, 0.5, 1.3);
  light(low2);

  // ---- the night, left on the floor
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xc8182a, roughness: 0.4 });
  const cupIn = new THREE.MeshStandardMaterial({ color: 0xf2eeea, roughness: 0.6, side: THREE.BackSide });
  for (const [x, y, z, lying, yaw] of [
    [-0.55, 0, 1.35, 1, 0.6],
    [-1.5, 0, -0.35, 0, 0],
    [1.45, 0, -0.4, 1, -1.9],
    [-1.4, 0.88, BACK + 0.075, 0, 0]
  ] as [number, number, number, number, number][]) {
    const cup = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.033, 0.12, 16, 1, true), cupMat);
    const inside = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.032, 0.119, 16, 1, true), cupIn);
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.033, 16), cupMat);
    bottom.rotation.x = Math.PI / 2;
    bottom.position.y = -0.06;
    cup.add(body, inside, bottom);
    if (lying) {
      cup.rotation.set(0, yaw, Math.PI / 2, 'YXZ');
      cup.position.set(x, 0.042, z);
    } else cup.position.set(x, y + 0.06, z);
    add(cup);
  }
  // A bottle on its side
  const bottleMat = new THREE.MeshStandardMaterial({ color: 0x1f5a2a, roughness: 0.06, metalness: 0.2, transparent: true, opacity: 0.88 });
  const btl = new THREE.Group();
  btl.add(new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.22, 14), bottleMat));
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.032, 0.11, 12), bottleMat);
  neck.position.y = 0.165;
  btl.add(neck);
  btl.rotation.set(0, 2.2, Math.PI / 2, 'YXZ');
  btl.position.set(1.3, 0.036, 1.0);
  add(btl);
  // Confetti: everywhere, some of it shining
  const N = 320;
  const confetti = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.016, 0.01), new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.5, side: THREE.DoubleSide }), N);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const cols = [0xff4fd8, 0xffd23f, 0x3ff0ff, 0xb048ff, 0xffffff, 0x47ff7a];
  const c = new THREE.Color();
  let r = 99;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < N; i++) {
    e.set(-Math.PI / 2 + (rnd() - 0.5) * 0.3, rnd() * 6.3, 0, 'YXZ');
    q.setFromEuler(e);
    m4.compose(V3((rnd() - 0.5) * 6.5, 0.0035 + rnd() * 0.002, BACK + 0.1 + rnd() * 3.6), q, V3(1, 1, 1));
    confetti.setMatrixAt(i, m4);
    confetti.setColorAt(i, c.setHex(cols[i % cols.length]));
  }
  confetti.receiveShadow = true;
  scene.add(confetti);
  out.update = wallBlood(scene);
  return out;
}

/**
 * Blood up the back wall behind him, off to his left: a burst of spatter
 * where it hit, fine spray round it, and runs coming down from the heaviest
 * of it, a bead at each tip, already halfway down when the menu opens and
 * creeping on from there, slower and slower. Returns the frame update.
 */
function wallBlood(scene: THREE.Scene): (t: number) => void {
  const at = V3(0.98, 1.2, BACK + 0.007);
  const SIZE = 0.95;
  const wet = { color: 0x6a0610, roughness: 0.14, metalness: 0.1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 };
  const splat = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE), new THREE.MeshStandardMaterial({ ...wet, color: 0xffffff, map: spatterTexture() }));
  splat.position.copy(at);
  splat.receiveShadow = true;
  splat.renderOrder = 5;
  scene.add(splat);
  // The runs: from where the spatter's thickest, down
  const runTex = runTexture();
  const runs: { m: THREE.Mesh; bead: THREE.Mesh; top: number; len: number; delay: number; tau: number }[] = [];
  let r = 31;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  const starts: [number, number][] = [
    [-0.1, 0.04],
    [0.04, 0.0],
    [0.17, 0.05]
  ];
  starts.forEach(([dx, dy], i) => {
    const w = 0.005 + rnd() * 0.004;
    const geo = new THREE.PlaneGeometry(w, 1);
    geo.translate(0, -0.5, 0);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ ...wet, color: 0xffffff, map: runTex, polygonOffsetFactor: -4 }));
    const top = at.y + dy;
    m.position.set(at.x + dx, top, at.z + 0.0005);
    m.scale.y = 0.001;
    m.renderOrder = 6;
    scene.add(m);
    const bead = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshStandardMaterial({ color: 0x5a0410, roughness: 0.08, metalness: 0.1 }));
    bead.scale.set(w * 0.85, w * 1.2, w * 0.45);
    bead.position.copy(m.position);
    scene.add(bead);
    runs.push({ m, bead, top, len: 0.85 + rnd() * 0.4, delay: 0, tau: 70 + rnd() * 60 });
  });
  return (t: number) => {
    for (const d of runs) {
      const k = Math.max(0, t - d.delay);
      // (halfway down already; from there a creep, slowing as it thins)
      const l = d.len * (0.5 + 0.5 * (1 - Math.exp(-k / d.tau)));
      d.m.scale.y = l;
      d.bead.position.y = d.top - l;
    }
  };
}

/** The spatter: a burst out from where it hit, the drops strung out the way they flew, a mist of fine spray round it. */
function spatterTexture(): THREE.Texture {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  let r = 17;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  const cx = N * 0.47;
  const cy = N * 0.48;
  const blob = (x: number, y: number, rad: number, ang: number, stretch: number, a: number): void => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.scale(stretch, 1);
    g.beginPath();
    g.arc(0, 0, rad, 0, Math.PI * 2);
    g.fillStyle = `rgba(255,255,255,${a})`;
    g.fill();
    g.restore();
  };
  // The heart of it: a few big lumps run together
  for (let i = 0; i < 14; i++) blob(cx + (rnd() - 0.5) * 50, cy + (rnd() - 0.5) * 40, 9 + rnd() * 13, rnd() * 6, 1 + rnd() * 0.6, 0.95);
  // Drops thrown out from it, smaller and longer the further they went
  for (let i = 0; i < 45; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = 30 + Math.pow(rnd(), 1.6) * 220;
    const rad = Math.max(1, 8 * (1 - dist / 260) * (0.4 + rnd()));
    blob(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist * 0.85, rad, ang, 1 + (dist / 260) * 2.2, 0.85 + rnd() * 0.15);
  }
  // The fine mist
  for (let i = 0; i < 220; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = Math.pow(rnd(), 0.8) * 240;
    blob(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist * 0.85, 0.6 + rnd() * 1.4, 0, 1, 0.35 + rnd() * 0.5);
  }
  // Colour it: the white is where there's blood, darker where it's thick
  g.globalCompositeOperation = 'source-in';
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, 260);
  gr.addColorStop(0, '#8a0d18');
  gr.addColorStop(0.4, '#b0141f');
  gr.addColorStop(1, '#c41a26');
  g.fillStyle = gr;
  g.fillRect(0, 0, N, N);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A run of blood down the wall: full at its top, thinning down its length. */
function runTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 256;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 256; y++) {
    const u = y / 256;
    const w = 15 * (1 - u * 0.45) + Math.sin(y * 0.21) * 0.8;
    g.fillStyle = `rgba(160,18,30,${0.95 - u * 0.25})`;
    g.fillRect(16 - w, y, w * 2, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The basin with its front right corner smashed off where his face went into
 * it: the back of it and the left still on the wall, a jagged stub hanging
 * where the rest was, the bowl's edge bloodied, the bits of it across the
 * floor, and the smear down the wall where he slid down it to the floor.
 */
function brokenBasin(add: (m: THREE.Object3D, shadows?: boolean) => THREE.Object3D): void {
  // (its own, duller glaze: the basin light right over it made a hot blot on the toilets' gloss)
  const china = new THREE.MeshStandardMaterial({ color: 0xf4f2f8, roughness: 0.55, metalness: 0.05 });
  // Where his face went into it: the front corner on the right, nearest where he sits
  const hit = new THREE.Vector3(-1.095, 0.86, BACK + 0.36);
  const bloodyChina = bloodied(china.clone(), hit);
  // It's laid out in plan: x across from its middle, y out from the wall; and dropped from its rim downwards
  const P = (pts: number[][]): THREE.Shape => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const corner = (cx: number, cy: number, r: number, a0: number, a1: number, n = 6): number[][] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const a = a0 + ((a1 - a0) * i) / n;
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    });
  // The bowl in it, an oval
  const bowl = (a: number): number[] => [-0.02 + Math.cos(a) * 0.17, 0.21 + Math.sin(a) * 0.13];
  const arc = (a0: number, a1: number, n: number): number[][] => Array.from({ length: n + 1 }, (_, i) => bowl(a0 + ((a1 - a0) * i) / n));
  // The rim: round the back, down the right side to where it's broken, in jagged to the bowl, round the bowl, out jagged to the front, and back round the left
  const rim = P([
    [-0.26, 0], [0.26, 0], [0.26, 0.15], [0.215, 0.165], [0.2, 0.135], [0.16, 0.15],
    ...arc(-0.62, -Math.PI * 2 + 0.95, 40),
    [0.12, 0.345], [0.095, 0.37], [0.11, 0.395], [0.075, 0.42],
    ...corner(-0.18, 0.34, 0.08, Math.PI / 2, Math.PI, 5),
    [-0.26, 0.02]
  ]);
  // The underside, the bowl's floor: broken further in than the rim was, where it took the weight of him
  const floor = P([
    [-0.26, 0], [0.26, 0], [0.26, 0.14], [0.2, 0.16], [0.17, 0.2], [0.12, 0.215], [0.135, 0.26], [0.09, 0.29], [0.1, 0.335], [0.06, 0.36], [0.065, 0.42],
    ...corner(-0.18, 0.34, 0.08, Math.PI / 2, Math.PI, 5),
    [-0.26, 0.02]
  ]);
  const RIM = 0.11;
  const DEEP = 0.15;
  // Narrower and shallower towards the bottom, as basins are: against the wall it stays put
  const slab = (shape: THREE.Shape, from: number, depth: number): THREE.BufferGeometry => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, steps: 4, bevelEnabled: false, curveSegments: 6 });
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const z = p.getZ(i) + from;
      const k = 1 - 0.24 * Math.pow(z / DEEP, 1.6);
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * (1 - 0.3 * Math.pow(z / DEEP, 1.6)), z);
    }
    // (round where it's round, sharp at its edges and where it broke)
    return toCreasedNormals(geo, 0.6);
  };
  for (const [shape, from, depth] of [[rim, 0, RIM], [floor, RIM, DEEP - RIM]] as [THREE.Shape, number, number][]) {
    const m = new THREE.Mesh(slab(shape, from, depth), bloodyChina);
    // (plan y out from the wall, extruded downwards)
    m.rotation.x = Math.PI / 2;
    m.position.set(-1.2, 0.88, BACK);
    add(m);
  }
  // The pipe underneath, open now
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0xc8c8d6, roughness: 0.2, metalness: 0.9 }));
  pipe.position.set(-1.22, 0.62, BACK + 0.1);
  add(pipe);
  // What came off it, on the floor: the corner in a few big pieces straight down under where it broke, round his hand there, and chips of it out round him
  let r = 23;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  const piece = (size: number, thick: number, x: number, z: number, tilt: number): void => {
    const n = 5 + Math.floor(rnd() * 3);
    const pts = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + rnd() * 0.5;
      const d = size * (0.55 + rnd() * 0.45);
      return [Math.cos(a) * d, Math.sin(a) * d * (0.6 + rnd() * 0.4)];
    });
    const geo = new THREE.ExtrudeGeometry(P(pts), { depth: thick, bevelEnabled: false });
    // (a bit of the basin's curve to the bigger ones)
    if (size > 0.05) {
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + (p.getX(i) / size) ** 2 * size * 0.25);
    }
    const s = new THREE.Mesh(toCreasedNormals(geo, 0.6), china);
    // Lying flat, or near enough, on whichever face it landed
    s.rotation.set(-Math.PI / 2 + tilt * (rnd() - 0.5), rnd() * 6.3, tilt * (rnd() - 0.5), 'YXZ');
    s.position.set(x, 0, z);
    s.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(s);
    s.position.y = -box.min.y - 0.002;
    add(s);
  };
  // The corner itself, broken in three
  piece(0.075, 0.022, -1.21, -0.25, 0.1);
  piece(0.065, 0.02, -1.25, -0.43, 0.12);
  piece(0.05, 0.022, -1.2, -0.55, 0.08);
  // Bits of it
  for (const [x, z, size] of [
    [-1.07, -0.23, 0.02], [-0.94, -0.46, 0.018], [-1.14, -0.12, 0.016], [-1.32, -0.33, 0.024], [-1.31, -0.52, 0.02],
    [-1.12, -0.31, 0.012], [-0.42, 0.38, 0.014], [-0.38, -0.12, 0.018], [-1.3, 0.3, 0.016], [-1.05, 0.5, 0.013]
  ]) piece(size, size * 0.5, x, z, 0.5);
}

/**
 * Blood on whatever this is laid on, by where it is: thick and run together
 * where he hit (`hit`), the runs off it down every face, and the spray of drops
 * round it. Wet: glossier than what it's on.
 */
function bloodied(mat: THREE.MeshStandardMaterial, hit: THREE.Vector3): THREE.MeshStandardMaterial {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uHit = { value: hit };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBloodP;\nvarying vec3 vBloodN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvBloodP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvBloodN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uHit;
varying vec3 vBloodP;
varying vec3 vBloodN;
float bH(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float bN(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bH(i), bH(i + vec3(1, 0, 0)), f.x), mix(bH(i + vec3(0, 1, 0)), bH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(bH(i + vec3(0, 0, 1)), bH(i + vec3(1, 0, 1)), f.x), mix(bH(i + vec3(0, 1, 1)), bH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float bloodAt(vec3 p, vec3 nrm) {
  vec3 q = p - uHit;
  float n = bN(p * 34.0) * 0.6 + bN(p * 95.0) * 0.4;
  float n2 = bN(p * 14.0 + 3.1);
  float d = length(q * vec3(1.0, 1.25, 1.0));
  // Where he hit: run together, ragged at its edge, and a thinner stain out round that
  float pool = smoothstep(0.075, 0.045, d + (n - 0.5) * 0.1);
  float stain = 0.45 * smoothstep(0.14, 0.07, d + (n2 - 0.5) * 0.14) * (0.6 + 0.4 * n);
  // Runs off it, straight down the upright faces: each its own length, thinning as it goes, a bead where it stopped
  float upright = smoothstep(0.55, 0.25, abs(nrm.y));
  float u = (p.x + p.z) * 70.0;
  float h = bH(vec3(floor(u), 7.0, 3.0));
  float len = 0.02 + 0.12 * h * h;
  float t = clamp(-q.y / len, 0.0, 1.2);
  float w = (0.06 + 0.12 * h) * (1.0 - 0.55 * t) + 0.1 * smoothstep(0.85, 1.0, t) * step(t, 1.04);
  float runs = upright * step(0.35, h) * step(abs(fract(u) - 0.5), w) * step(q.y, 0.0) * step(t, 1.04) * step(length(q.xz), 0.07 + 0.04 * h);
  // The spray round it: fine drops, fewer the further out
  vec3 c = floor(p * 70.0);
  float s = bH(c + 0.5);
  vec3 j = vec3(bH(c + 1.7), bH(c + 2.9), bH(c + 4.1)) - 0.5;
  float drop = step(1.0 - 0.42 * smoothstep(0.24, 0.06, d), s) * step(length(fract(p * 70.0) - 0.5 - j * 0.4), 0.1 + 0.2 * bH(c + 6.3));
  return clamp(max(max(pool, stain), max(runs, drop)), 0.0, 1.0);
}`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
float bl = bloodAt(vBloodP, normalize(vBloodN));
float bThick = smoothstep(0.05, 0.0, length((vBloodP - uHit) * vec3(1.0, 1.3, 1.0)));
diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.15, 0.004, 0.012), vec3(0.06, 0.0, 0.004), bThick), bl);`
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.32, bl);');
  };
  mat.customProgramCacheKey = () => 'bloodied';
  return mat;
}

/** A stall door: hinged at (x, FRONT), `w` wide, swung `turn` about its hinge (0: shut across the front, leaf running +X; `hangs`: −X). */
function door(x: number, w: number, turn: number, mat: THREE.Material, chrome: THREE.Material, hangs = false, tags: THREE.Texture[] = []): THREE.Group {
  const g = new THREE.Group();
  const partH = PART_TOP - PART_LOW;
  const sign = hangs ? -1 : 1;
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(w, partH, 0.03), mat);
  leaf.position.set((sign * w) / 2, PART_LOW + partH / 2, 0);
  g.add(leaf);
  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.03, 0.05), chrome);
  latch.position.set(sign * (w - 0.08), PART_LOW + partH * 0.5, 0);
  g.add(latch);
  // Scrawled on both faces of the leaf
  tags.forEach((tex, i) => {
    const ink = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2 });
    const tw = Math.min(0.58, w * 0.62);
    for (const side of [1, -1]) {
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(tw, tw * 0.72), ink);
      const k = i + (side < 0 ? 1 : 0);
      tag.position.set(sign * w * (0.5 + (k % 2 ? 0.12 : -0.12)), PART_LOW + partH * (k % 2 ? 0.4 : 0.66), side * 0.0165);
      if (side < 0) tag.rotation.y = Math.PI;
      g.add(tag);
    }
  });
  g.rotation.set(hangs ? 0.04 : 0, turn, 0, 'YXZ');
  g.position.set(x, 0, FRONT);
  return g;
}

/** A toilet: white bowl, black seat (down, or up), the cistern behind against the wall, a chrome lever. */
function toilet(porcelain: THREE.Material, chrome: THREE.Material, seat: 'down' | 'up'): THREE.Group {
  const g = new THREE.Group();
  const black = new THREE.MeshStandardMaterial({ color: 0x0e0d12, roughness: 0.25, metalness: 0.1 });
  // The bowl: narrow at its foot, out to its rim, long front to back
  const prof: THREE.Vector2[] = [];
  for (let i = 0; i <= 14; i++) {
    const u = i / 14;
    prof.push(new THREE.Vector2(0.1 + 0.09 * Math.pow(u, 0.65), u * 0.4));
  }
  prof.push(new THREE.Vector2(0.15, 0.4));
  const bowl = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), porcelain);
  bowl.scale.set(1, 1, 1.3);
  bowl.position.set(0, 0, -0.08);
  g.add(bowl);
  // Dark water down in it
  const water = new THREE.Mesh(new THREE.CircleGeometry(0.13, 24), new THREE.MeshStandardMaterial({ color: 0x0c1020, roughness: 0.02, metalness: 0.5 }));
  water.rotation.x = -Math.PI / 2;
  water.scale.set(1, 1.3, 1);
  water.position.set(0, 0.3, -0.08);
  g.add(water);
  // The seat and the lid (up, against the cistern)
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.028, 10, 32), black);
  ring.scale.set(1, 1.28, 0.55);
  if (seat === 'down') {
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, 0.415, -0.08);
  } else {
    ring.rotation.x = -0.1;
    ring.position.set(0, 0.62, -0.38);
  }
  g.add(ring);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.022, 32), black);
  lid.scale.set(1, 1, 1.25);
  lid.rotation.x = Math.PI / 2 - 0.12;
  lid.position.set(0, 0.66, -0.41);
  g.add(lid);
  // The cistern against the wall, its lid, the lever; the pipe down the back to the bowl
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.17), porcelain);
  tank.position.set(0, 0.63, BACK + 0.095);
  g.add(tank);
  const tlid = new THREE.Mesh(new THREE.BoxGeometry(0.49, 0.035, 0.2), porcelain);
  tlid.position.set(0, 0.835, BACK + 0.1);
  g.add(tlid);
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.018, 0.02), chrome);
  lever.position.set(-0.17, 0.76, BACK + 0.19);
  g.add(lever);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 12), porcelain);
  pipe.position.set(0, 0.3, BACK + 0.12);
  g.add(pipe);
  return g;
}

/** Paper off the roll: a long strip run down from the wall to his right and out across the floor, crumpled as it lies. */
function paperTrail(): THREE.Mesh {
  const pts: THREE.Vector3[] = [V3(0.62, 0.6, BACK + 0.09), V3(0.63, 0.3, BACK + 0.1), V3(0.64, 0.02, BACK + 0.14)];
  for (let i = 1; i <= 40; i++) {
    const u = i / 40;
    pts.push(V3(0.64 + u * 0.55 + Math.sin(u * 6) * 0.12, 0.004, BACK + 0.14 + u * 2.1 + Math.sin(u * 9) * 0.08));
  }
  const pos: number[] = [];
  const idx: number[] = [];
  const W = 0.05;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const up = i < 3;
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const dir = b.clone().sub(a).setY(0);
    const side = up || dir.lengthSq() < 1e-6 ? V3(1, 0, 0) : V3(-dir.z, 0, dir.x).normalize();
    const crumple = up ? 0 : (Math.sin(i * 2.7) + Math.sin(i * 5.3)) * 0.005;
    pos.push(p.x + side.x * W, p.y + Math.max(0, crumple), p.z + side.z * W);
    pos.push(p.x - side.x * W, p.y + Math.max(0, -crumple), p.z - side.z * W);
    if (i > 0) {
      const k = i * 2;
      idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf2f0ee, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.receiveShadow = true;
  return m;
}

/** The floor: black tiles, grout between, wet (see-through to the mirror under it) in patches. */
export function floorTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const N = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const r = document.createElement('canvas');
  r.width = r.height = N;
  const rg = r.getContext('2d')!;
  const T = 8;
  const s = N / T;
  let k = 5;
  const rnd = (): number => ((k = (k * 16807) % 2147483647) - 1) / 2147483646;
  g.fillStyle = 'rgba(58,50,66,1)';
  g.fillRect(0, 0, N, N);
  rg.fillStyle = '#e0e0e0';
  rg.fillRect(0, 0, N, N);
  for (let i = 0; i < T; i++) {
    for (let j = 0; j < T; j++) {
      const v = 14 + Math.floor(rnd() * 10);
      g.clearRect(i * s + 3, j * s + 3, s - 6, s - 6);
      g.fillStyle = `rgba(${v},${v - 2},${v + 4},0.82)`;
      g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      const rv = 60 + Math.floor(rnd() * 40);
      rg.fillStyle = `rgb(${rv},${rv},${rv})`;
      rg.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
    }
  }
  // Wet: where it's pooled, see-through to the mirror and glossy
  for (let i = 0; i < 26; i++) {
    const x = rnd() * N;
    const y = rnd() * N;
    const rad = 40 + rnd() * 160;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(0,0,0,0.35)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    g.globalCompositeOperation = 'source-over';
    const gr2 = rg.createRadialGradient(x, y, 0, x, y, rad);
    gr2.addColorStop(0, 'rgba(10,10,10,0.9)');
    gr2.addColorStop(1, 'rgba(10,10,10,0)');
    rg.fillStyle = gr2;
    rg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(14 / 4.8, 14 / 4.8);
  map.anisotropy = 8;
  const rough = new THREE.CanvasTexture(r);
  rough.wrapS = rough.wrapT = THREE.RepeatWrapping;
  rough.repeat.copy(map.repeat);
  return { map, rough };
}

/** Big pale tiles, a little uneven in tone, dark grout between. */
function tileTexture(): THREE.Texture {
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2a2530';
  g.fillRect(0, 0, N, N);
  const T = 4;
  const s = N / T;
  let r = 7;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  for (let i = 0; i < T; i++) {
    for (let j = 0; j < T; j++) {
      const v = 150 + Math.floor(rnd() * 22);
      g.fillStyle = `rgb(${v},${v - 4},${v + 6})`;
      g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
      const gr = g.createLinearGradient(i * s, j * s, i * s + s, j * s + s);
      gr.addColorStop(0, 'rgba(255,255,255,0.10)');
      gr.addColorStop(1, 'rgba(0,0,0,0.10)');
      g.fillStyle = gr;
      g.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** Glass mosaic: little squares in violets, lilacs and greys, some catching the light. */
function mosaicTexture(): THREE.Texture {
  const W = 512;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#1c1624';
  g.fillRect(0, 0, W, H);
  const cols = ['#7a5ad8', '#b89cf0', '#4b3a7c', '#d8d0ea', '#6b6880', '#a37cf2', '#2f2a44', '#c9b8ff', '#3a4fb0'];
  let r = 3;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) - 1) / 2147483646;
  const s = 16;
  for (let x = 0; x < W; x += s) {
    for (let y = 0; y < H; y += s) {
      g.fillStyle = cols[Math.floor(rnd() * cols.length)];
      g.fillRect(x + 1.5, y + 1.5, s - 3, s - 3);
      if (rnd() < 0.2) {
        g.fillStyle = 'rgba(255,255,255,0.35)';
        g.fillRect(x + 2, y + 2, s - 9, 3);
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** The mirror: no room behind it worth the cost of a real one, just the dark of it and the neon's smear across the glass. */
function mirrorTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 224;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 128, 224);
  gr.addColorStop(0, '#3a2a52');
  gr.addColorStop(0.45, '#1c1428');
  gr.addColorStop(1, '#2a1838');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 224);
  // The far wall's lights in it, soft, and a streak of shine down the glass
  for (const [x, y, r, col] of [
    [30, 60, 40, 'rgba(255,80,210,0.35)'],
    [100, 150, 50, 'rgba(150,90,255,0.3)']
  ] as [number, number, number, string][]) {
    const rg = g.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, col);
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, 128, 224);
  }
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.beginPath();
  g.moveTo(20, 0);
  g.lineTo(60, 0);
  g.lineTo(10, 224);
  g.lineTo(-30, 224);
  g.fill();
  g.strokeStyle = 'rgba(200,190,220,0.6)';
  g.lineWidth = 4;
  g.strokeRect(2, 2, 124, 220);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A neon sign's words: a hot core, the glow round it. */
function neonSign(text: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 700 118px "Segoe Script", "Brush Script MT", cursive';
  for (const [blur, col, w] of [
    [40, 'rgba(255,40,190,0.9)', 14],
    [18, 'rgba(255,90,210,1)', 8],
    [4, 'rgba(255,220,250,1)', 3]
  ] as [number, string, number][]) {
    g.shadowColor = col;
    g.shadowBlur = blur;
    g.strokeStyle = col;
    g.lineWidth = w;
    g.strokeText(text, 512, 128);
  }
  g.shadowBlur = 0;
  g.fillStyle = 'rgba(255,235,252,1)';
  g.fillText(text, 512, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** What's written on the partitions: marker and lipstick. */
function graffitiTextures(lines: [string[], string, number, number][] = [
    [['FOR A GOOD TIME', 'CALL 555-0199'], '#141414', 24, 0.08],
    [['KAREN WAS HERE'], '#d0185a', 30, -0.12],
    [['THE BOSS', 'IS A FRAUD'], '#1a1a1a', 28, 0.05],
    [['♥ J + M ♥'], '#e0207a', 36, -0.06],
    [['WHO ATE', 'MY YOGHURT'], '#121212', 26, 0.1],
    [['NO PARTY', 'LIKE A WORK PARTY'], '#2a1060', 22, -0.04]
  ]): THREE.Texture[] {
  return lines.map(([text, col, size, tilt]) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 184;
    const g = c.getContext('2d')!;
    g.translate(128, 92);
    g.rotate(tilt);
    g.fillStyle = col;
    g.font = `bold ${size}px "Comic Sans MS", "Segoe Print", cursive`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    text.forEach((t, i) => g.fillText(t, 0, (i - (text.length - 1) / 2) * (size + 8)));
    const tx = new THREE.CanvasTexture(c);
    tx.colorSpace = THREE.SRGBColorSpace;
    return tx;
  });
}
