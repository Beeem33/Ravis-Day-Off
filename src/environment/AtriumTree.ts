import * as THREE from 'three';

/**
 * The atrium's tree and its planter: a broad-leafed indoor fig up toward the
 * skylight, in a ring of stone capped with a slatted timber bench. Seen
 * mostly from the gallery, from above, so the crown is built to read from
 * there: thousands of leaf cards, most of them turned up to the light, over
 * a few dark fills so it never looks see-through.
 *
 * Origin at the middle of the planter, on the floor. One draw call for all
 * the leaves; the rest is a handful of tapered tubes.
 */

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  return c;
}

function leafTexture(): THREE.CanvasTexture {
  const c = canvas(64, 128, (g) => {
    g.clearRect(0, 0, 64, 128);
    const grad = g.createLinearGradient(0, 0, 64, 0);
    grad.addColorStop(0, '#9fbf86');
    grad.addColorStop(0.5, '#ffffff');
    grad.addColorStop(1, '#b6cf9c');
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(32, 126);
    g.bezierCurveTo(-6, 92, 2, 26, 32, 3);
    g.bezierCurveTo(62, 26, 70, 92, 32, 126);
    g.fill();
    // midrib and a few veins
    g.strokeStyle = 'rgba(70,95,55,0.55)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(32, 124);
    g.lineTo(32, 8);
    g.stroke();
    g.lineWidth = 1;
    for (let y = 30; y < 115; y += 14) {
      g.beginPath();
      g.moveTo(32, y);
      g.quadraticCurveTo(20, y - 4, 12, y - 12);
      g.moveTo(32, y);
      g.quadraticCurveTo(44, y - 4, 52, y - 12);
      g.stroke();
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function barkTexture(): THREE.CanvasTexture {
  const r = rng(77);
  const c = canvas(128, 256, (g) => {
    g.fillStyle = '#6b5644';
    g.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 90; i++) {
      const x = r() * 128;
      const w = 1 + r() * 3;
      g.fillStyle = r() < 0.5 ? 'rgba(40,30,22,0.35)' : 'rgba(150,130,105,0.25)';
      g.fillRect(x, 0, w, 256);
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(35,26,20,0.4)';
      g.fillRect(r() * 128, r() * 256, 6 + r() * 14, 1.5);
    }
  });
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A tube along a curve that narrows from r0 at its foot to r1 at its tip. */
function taperedTube(curve: THREE.Curve<THREE.Vector3>, r0: number, r1: number, segs: number, radial: number): THREE.BufferGeometry {
  const geo = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

interface Clump {
  at: THREE.Vector3;
  r: number;
  n: number;
  /** squash: <1 is a flatter clump */
  sy: number;
}

export function atriumTree(seed = 9): THREE.Group {
  const rand = rng(seed);
  const g = new THREE.Group();
  g.name = 'atriumTree';

  // ---------------------------------------------------------------- planter
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xbdb5a8, roughness: 0.75 });
  const stoneInner = new THREE.MeshStandardMaterial({ color: 0x8c857a, roughness: 0.9, side: THREE.BackSide });
  const H = 0.5;
  const outer = new THREE.Mesh(new THREE.CylinderGeometry(1.78, 1.8, H, 48, 1, true), stoneMat);
  outer.position.y = H / 2;
  g.add(outer);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, H, 48, 1, true), stoneInner);
  inner.position.y = H / 2;
  g.add(inner);
  // A plinth line round the foot, darker
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.82, 1.82, 0.08, 48, 1, true), new THREE.MeshStandardMaterial({ color: 0x55524d, roughness: 0.8 }));
  plinth.position.y = 0.04;
  g.add(plinth);
  // The slatted timber bench round the top: slats running radially, as a ring cap
  const slats = canvas(512, 512, (c) => {
    c.fillStyle = '#9a7048';
    c.fillRect(0, 0, 512, 512);
    c.translate(256, 256);
    for (let i = 0; i < 96; i++) {
      c.rotate((Math.PI * 2) / 96);
      c.fillStyle = i % 2 ? 'rgba(60,38,20,0.55)' : 'rgba(190,150,105,0.25)';
      c.fillRect(0, -1.4, 260, 2.8);
    }
  });
  const slatTex = new THREE.CanvasTexture(slats);
  slatTex.colorSpace = THREE.SRGBColorSpace;
  const cap = new THREE.Mesh(new THREE.RingGeometry(1.44, 1.9, 64, 1), new THREE.MeshStandardMaterial({ map: slatTex, roughness: 0.7 }));
  cap.rotation.x = -Math.PI / 2;
  cap.position.y = H + 0.05;
  g.add(cap);
  const capEdge = new THREE.Mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.05, 64, 1, true), new THREE.MeshStandardMaterial({ color: 0x6e4e32, roughness: 0.7 }));
  capEdge.position.y = H + 0.025;
  g.add(capEdge);
  const capIn = new THREE.Mesh(new THREE.CylinderGeometry(1.44, 1.44, 0.05, 64, 1, true), new THREE.MeshStandardMaterial({ color: 0x6e4e32, roughness: 0.7, side: THREE.BackSide }));
  capIn.position.y = H + 0.025;
  g.add(capIn);
  // Bark-chip mulch, a little below the lip
  const mulch = canvas(256, 256, (c) => {
    c.fillStyle = '#3a2a1e';
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = ['#5a4130', '#2a1d14', '#6e5038', '#45321f'][i % 4];
      c.save();
      c.translate(rand() * 256, rand() * 256);
      c.rotate(rand() * 6);
      c.fillRect(-3, -1.2, 6 + rand() * 4, 2.4);
      c.restore();
    }
  });
  const mulchTex = new THREE.CanvasTexture(mulch);
  mulchTex.colorSpace = THREE.SRGBColorSpace;
  mulchTex.wrapS = mulchTex.wrapT = THREE.RepeatWrapping;
  mulchTex.repeat.set(3, 3);
  const soil = new THREE.Mesh(new THREE.CircleGeometry(1.5, 48), new THREE.MeshLambertMaterial({ map: mulchTex }));
  soil.rotation.x = -Math.PI / 2;
  soil.position.y = H - 0.06;
  g.add(soil);
  // Three uplights sunk in the mulch, aimed at the trunk
  const lensMat = new THREE.MeshBasicMaterial({ color: 0xfff2d8 });
  const housing = new THREE.MeshStandardMaterial({ color: 0x2b2d30, roughness: 0.4, metalness: 0.6 });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const u = new THREE.Group();
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.1, 14), housing);
    u.add(can);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.055, 14), lensMat);
    lens.rotation.x = -Math.PI / 2;
    lens.position.y = 0.051;
    u.add(lens);
    u.position.set(Math.cos(a) * 0.75, H - 0.04, Math.sin(a) * 0.75);
    u.rotation.set(0, -a, 0, 'YXZ');
    u.rotateZ(0.35);
    g.add(u);
  }

  // ------------------------------------------------------------ the tree
  const bark = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 0.95 });
  const base = H - 0.06;
  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, base - 0.1, 0),
    new THREE.Vector3(0.06, base + 0.9, 0.02),
    new THREE.Vector3(-0.04, base + 1.9, 0.08),
    new THREE.Vector3(0.05, base + 2.7, 0.02)
  ]);
  const trunk = new THREE.Mesh(taperedTube(trunkCurve, 0.2, 0.12, 12, 10), bark);
  g.add(trunk);
  // A flare of roots at the foot, into the mulch
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rand();
    const root = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, base + 0.25, 0),
      new THREE.Vector3(Math.cos(a) * 0.22, base + 0.04, Math.sin(a) * 0.22),
      new THREE.Vector3(Math.cos(a) * 0.45, base - 0.04, Math.sin(a) * 0.45)
    ]);
    g.add(new THREE.Mesh(taperedTube(root, 0.09, 0.02, 4, 6), bark));
  }

  const clumps: Clump[] = [];
  const top = trunkCurve.getPointAt(1);
  // Main limbs, out and up from the top third of the trunk, each forking near its end
  const limbs = 5;
  for (let i = 0; i < limbs; i++) {
    const a = (i / limbs) * Math.PI * 2 + rand() * 0.6;
    const from = trunkCurve.getPointAt(0.72 + (i % 3) * 0.12);
    const reach = 1.3 + rand() * 0.6;
    const rise = 1.2 + rand() * 0.9;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const mid = from.clone().addScaledVector(dir, reach * 0.45).add(new THREE.Vector3(0, rise * 0.55, 0));
    const end = from.clone().addScaledVector(dir, reach).add(new THREE.Vector3(0, rise, 0));
    const limb = new THREE.CatmullRomCurve3([from, mid, end]);
    g.add(new THREE.Mesh(taperedTube(limb, 0.085, 0.035, 8, 7), bark));
    for (let k = 0; k < 2; k++) {
      const b = a + (k ? 0.55 : -0.55) + (rand() - 0.5) * 0.3;
      const d2 = new THREE.Vector3(Math.cos(b), 0, Math.sin(b));
      const start = limb.getPointAt(0.65 + k * 0.15);
      const tip = start.clone().addScaledVector(d2, 0.6 + rand() * 0.5).add(new THREE.Vector3(0, 0.5 + rand() * 0.5, 0));
      const twig = new THREE.CatmullRomCurve3([start, start.clone().lerp(tip, 0.5).add(new THREE.Vector3(0, 0.12, 0)), tip]);
      g.add(new THREE.Mesh(taperedTube(twig, 0.035, 0.012, 5, 5), bark));
      clumps.push({ at: tip, r: 0.75 + rand() * 0.25, n: 170, sy: 0.7 });
    }
    clumps.push({ at: end, r: 0.85 + rand() * 0.25, n: 190, sy: 0.72 });
    clumps.push({ at: mid.clone().addScaledVector(dir, 0.2).add(new THREE.Vector3(0, 0.3, 0)), r: 0.6, n: 90, sy: 0.8 });
  }
  // The leader, up the middle to the top of the crown
  const leader = new THREE.CatmullRomCurve3([top, top.clone().add(new THREE.Vector3(0.1, 1.0, -0.05)), top.clone().add(new THREE.Vector3(-0.05, 2.0, 0.1))]);
  g.add(new THREE.Mesh(taperedTube(leader, 0.08, 0.025, 8, 7), bark));
  clumps.push({ at: leader.getPointAt(1).add(new THREE.Vector3(0, 0.2, 0)), r: 1.0, n: 240, sy: 0.75 });
  clumps.push({ at: leader.getPointAt(0.55), r: 0.8, n: 150, sy: 0.8 });

  // Underplanting round the trunk: low, darker clumps
  const under: Clump[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.5;
    const r = 0.75 + rand() * 0.45;
    under.push({ at: new THREE.Vector3(Math.cos(a) * r, base + 0.2, Math.sin(a) * r), r: 0.32 + rand() * 0.12, n: 45, sy: 0.6 });
  }

  // Dark fills inside the crown so there's no seeing through it
  const fillMat = new THREE.MeshLambertMaterial({ color: 0x2c4d26 });
  for (const c of clumps) {
    const fill = new THREE.Mesh(new THREE.IcosahedronGeometry(c.r * 0.42, 1), fillMat);
    fill.position.copy(c.at);
    fill.scale.set(1, c.sy, 1);
    g.add(fill);
  }

  // The leaves: one instanced card each, pivoted at the stalk
  const all = [...clumps, ...under];
  const count = all.reduce((s, c) => s + c.n, 0);
  const leafGeo = new THREE.PlaneGeometry(0.17, 0.3);
  leafGeo.translate(0, 0.15, 0);
  const leafMat = new THREE.MeshLambertMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, count);
  leaves.name = 'atriumLeaves';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const col = new THREE.Color();
  const greens = [0x3f7034, 0x4c7f3a, 0x35622c, 0x5a8c44, 0x2f5a28, 0x67954c];
  let idx = 0;
  for (const c of all) {
    const low = under.includes(c);
    for (let i = 0; i < c.n; i++) {
      // A point in the clump, weighted toward its skin
      const u = rand() * Math.PI * 2;
      const v = Math.acos(2 * rand() - 1);
      const rr = c.r * (0.55 + 0.45 * Math.cbrt(rand()));
      p.set(Math.sin(v) * Math.cos(u) * rr, Math.cos(v) * rr * c.sy, Math.sin(v) * Math.sin(u) * rr).add(c.at);
      // Facing out of the clump and up to the light, with a droop
      const out = p.clone().sub(c.at).normalize();
      const yaw = Math.atan2(out.x, out.z) + (rand() - 0.5) * 1.2;
      const tilt = -0.5 - rand() * 0.9 + (out.y > 0 ? -0.3 : 0.4);
      e.set(tilt, yaw, (rand() - 0.5) * 0.8, 'YXZ');
      q.setFromEuler(e);
      const k = (low ? 0.7 : 0.85) + rand() * 0.4;
      s.set(k, k, k);
      m.compose(p, q, s);
      leaves.setMatrixAt(idx, m);
      col.setHex(greens[Math.floor(rand() * greens.length)]);
      // Lighter on top where the skylight gets it, darker underneath
      const lift = THREE.MathUtils.clamp(0.75 + (p.y - c.at.y) / (c.r * 2) + (low ? -0.15 : 0), 0.55, 1.15);
      col.multiplyScalar(lift);
      leaves.setColorAt(idx, col);
      idx++;
    }
  }
  leaves.instanceMatrix.needsUpdate = true;
  if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
  leaves.computeBoundingSphere();
  g.add(leaves);
  return g;
}

/** Something dropped where they ran: a briefcase flat, a backpack on its side, or a tote. */
export function droppedBag(kind: number, color: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color });
  const dark = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.5, metalness: 0.4 });
  if (kind === 0) {
    // Briefcase, lying flat, its handle up
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.1, 0.32), mat);
    body.position.y = 0.05;
    g.add(body);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.445, 0.012, 0.325), dark);
    seam.position.y = 0.07;
    g.add(seam);
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 14, Math.PI), dark);
    handle.rotation.set(-Math.PI / 2, 0, 0);
    handle.position.set(0, 0.105, 0.17);
    g.add(handle);
    for (const dx of [-0.13, 0.13]) {
      const latch = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.02, 0.012), dark);
      latch.position.set(dx, 0.07, 0.163);
      g.add(latch);
    }
  } else if (kind === 1) {
    // Backpack, over on its back, straps out
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.44), mat);
    body.position.y = 0.08;
    g.add(body);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.32, 12, 1, false, 0, Math.PI), mat);
    top.position.set(0, 0.08, -0.22);
    top.rotation.set(0, 0, Math.PI / 2);
    g.add(top);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.2), mat);
    pocket.position.set(0, 0.17, 0.08);
    g.add(pocket);
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.008, 0.01), dark);
    zip.position.set(0, 0.196, 0.0);
    g.add(zip);
    for (const dx of [-0.09, 0.09]) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.42), dark);
      strap.position.set(dx * 1.5, 0.006, 0.05);
      strap.rotation.y = dx * 2;
      g.add(strap);
    }
  } else {
    // Tote, on its side, a folder half out of it
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.34), mat);
    body.position.y = 0.06;
    g.add(body);
    const folder = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.01, 0.3), new THREE.MeshLambertMaterial({ color: 0xd8c26a }));
    folder.position.set(0.24, 0.006, 0.02);
    folder.rotation.y = 0.3;
    g.add(folder);
    for (const dz of [-0.08, 0.08]) {
      const h = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.01, 5, 12, Math.PI), mat);
      h.rotation.set(0, 0, -Math.PI / 2);
      h.position.set(-0.19, 0.06, dz);
      g.add(h);
    }
  }
  return g;
}
