import * as THREE from 'three';
import { foldRig } from './mergeStatic';

/**
 * Heavy armour for out on the street: a main battle tank and a covered troop
 * truck. Built from simple solids but with the parts a tank is read by — the
 * sloped glacis, road wheels behind skirts, a faceted turret with a long gun
 * and a fume extractor, the cupola, smoke dischargers, stowage. Original
 * designs; dark grey-green, stencilled numbers.
 *
 * Both face -X in their own frame (the gun points down -X at zero traverse),
 * sit with their tracks/tyres on y = 0, and are centred on their footprint.
 */

export interface TankRig {
  root: THREE.Group;
  /** Turns about y (0: gun down -X). */
  turret: THREE.Group;
  /** Tips about z: positive lowers the gun (it points down -X). */
  gun: THREE.Group;
  /** At the muzzle, on the gun's axis. */
  muzzle: THREE.Object3D;
  /** The barrel itself, for the recoil. */
  barrel: THREE.Group;
}

export interface TruckRig {
  root: THREE.Group;
  /** Headlights and the roof beacon, to flash. */
  beacon: THREE.MeshBasicMaterial;
}

const std = (color: number, roughness = 0.75, metalness = 0.25): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Armour plate: the base colour mottled and streaked, grime gathered low. */
function armourTex(base: string): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '20,22,18' : '150,150,130'},${0.04 + Math.random() * 0.06})`;
      g.beginPath();
      g.arc(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 16, 0, Math.PI * 2);
      g.fill();
    }
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `rgba(30,28,22,${0.08 + Math.random() * 0.1})`;
      g.lineWidth = 1 + Math.random() * 2;
      const x = Math.random() * 256;
      g.beginPath();
      g.moveTo(x, Math.random() * 120);
      g.lineTo(x + (Math.random() - 0.5) * 6, 140 + Math.random() * 116);
      g.stroke();
    }
    const grime = g.createLinearGradient(0, 150, 0, 256);
    grime.addColorStop(0, 'rgba(60,50,38,0)');
    grime.addColorStop(1, 'rgba(60,50,38,0.45)');
    g.fillStyle = grime;
    g.fillRect(0, 0, 256, 256);
  });
}

function stencil(text: string): THREE.MeshBasicMaterial {
  const t = canvasTex(256, 96, (g) => {
    g.fillStyle = 'rgba(0,0,0,0)';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = 'rgba(226,224,212,0.85)';
    g.font = 'bold 70px Impact, Arial Black, sans-serif';
    g.textAlign = 'center';
    g.fillText(text, 128, 74);
  });
  return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
}

/** A profile in the XY plane extruded `depth` along Z, centred on z = 0. */
function extrude(pts: [number, number][], depth: number, bevel = 0.03): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  g.computeVertexNormals();
  return g;
}

/** A plan in the XZ plane (x, z) raised from y0 to y1. */
function plan(pts: [number, number][], y0: number, y1: number, bevel = 0.04): THREE.BufferGeometry {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0 - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  g.computeVertexNormals();
  return g;
}

function mesh(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D): THREE.Mesh {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  parent?.add(o);
  return o;
}

/**
 * A main battle tank: 9.6 m over the gun, 3.7 m wide, 2.6 m to the turret
 * roof. Low and long, seven road wheels a side.
 */
export function battleTank(number = '214'): TankRig {
  const root = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ map: armourTex('#6a705f'), roughness: 0.75, metalness: 0.25 });
  const paintDark = std(0x474d42, 0.8, 0.3);
  const steel = std(0x2a2c2c, 0.55, 0.7);
  const rubber = std(0x161616, 0.95, 0.05);
  const glass = new THREE.MeshStandardMaterial({ color: 0x24343a, roughness: 0.1, metalness: 0.6 });
  const L = 7.4;
  const W = 3.6;

  // ---- Hull: the lower box between the tracks, the glacis sloping up at the front, the engine deck behind
  const hullProfile: [number, number][] = [
    [-L / 2, 0.55], [-L / 2 + 0.35, 0.42], [L / 2 - 0.3, 0.42], [L / 2, 0.7],
    [L / 2, 1.55], [L / 2 - 0.2, 1.62], [-L / 2 + 1.7, 1.62], [-L / 2, 1.18]
  ];
  mesh(extrude(hullProfile, 2.3, 0.04), paint, 0, 0, 0, root);
  // Sponsons over the tracks, out to the full width
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(L - 0.5, 0.12, (W - 2.3) / 2), paint, 0.15, 1.5, s * (2.3 / 2 + (W - 2.3) / 4), root);
    // The skirts: armoured panels down over the top run of the wheels, bolted
    for (let i = 0; i < 6; i++) {
      const pw = (L - 0.9) / 6;
      const panel = mesh(new THREE.BoxGeometry(pw - 0.04, 0.62, 0.06), paint, -L / 2 + 0.75 + pw * (i + 0.5), 1.18, s * (W / 2 + 0.01), root);
      panel.rotation.x = s * 0.03;
      for (const dx of [-0.3, 0.3]) mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 6), steel, panel.position.x + dx * pw, 1.4, s * (W / 2 + 0.05), root).rotation.x = Math.PI / 2;
    }
    // Front mudguard flap
    mesh(new THREE.BoxGeometry(0.5, 0.05, (W - 2.3) / 2), paintDark, -L / 2 + 0.05, 1.16, s * (2.3 / 2 + (W - 2.3) / 4), root).rotation.z = -0.5;
  }
  // Engine deck grilles, the driver's hatch and periscopes, the towing eyes, the headlamp guards
  for (let i = 0; i < 6; i++) mesh(new THREE.BoxGeometry(0.06, 0.03, 1.7), steel, L / 2 - 0.4 - i * 0.18, 1.63, 0, root);
  mesh(new THREE.BoxGeometry(0.9, 0.04, 2.0), paintDark, L / 2 - 1.5, 1.63, 0, root);
  mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.06, 18), paint, -L / 2 + 1.35, 1.6, 0.0, root);
  for (const dz of [-0.2, 0, 0.2]) mesh(new THREE.BoxGeometry(0.08, 0.07, 0.12), glass, -L / 2 + 1.0, 1.55, dz, root).rotation.z = 0.5;
  for (const s of [-1, 1]) {
    const eye = mesh(new THREE.TorusGeometry(0.1, 0.035, 6, 12), steel, -L / 2 - 0.02, 0.75, s * 0.8, root);
    eye.rotation.y = Math.PI / 2;
    mesh(new THREE.BoxGeometry(0.16, 0.14, 0.18), steel, -L / 2 + 0.55, 1.32, s * 1.35, root);
    mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.04, 12), new THREE.MeshBasicMaterial({ color: 0xfff2c8 }), -L / 2 + 0.45, 1.32, s * 1.35, root).rotation.z = Math.PI / 2;
  }
  // Spare track links across the glacis, fuel drums on the back
  for (let i = 0; i < 5; i++) mesh(new THREE.BoxGeometry(0.16, 0.05, 0.62), steel, -L / 2 + 0.6 + i * 0.17, 1.3 - i * 0.03, -0.55, root).rotation.z = -0.38;
  for (const s of [-1, 1]) {
    const drum = mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.0, 16), paintDark, L / 2 + 0.25, 1.15, s * 0.75, root);
    drum.rotation.x = Math.PI / 2;
  }
  // Number on the hull sides
  for (const s of [-1, 1]) {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), stencil(number));
    n.position.set(-1.4, 1.22, s * (W / 2 + 0.05));
    n.rotation.y = s > 0 ? 0 : Math.PI;
    root.add(n);
  }

  // ---- Running gear: seven road wheels, the sprocket at the back, the idler at the front, the track round them all
  for (const s of [-1, 1]) {
    const zc = s * (W / 2 - 0.35);
    for (let i = 0; i < 7; i++) {
      const x = -L / 2 + 1.0 + i * ((L - 1.9) / 6);
      const wheel = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.5, 20), paintDark, x, 0.42, zc, root);
      wheel.rotation.x = Math.PI / 2;
      const hub = mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.54, 10), steel, x, 0.42, zc, root);
      hub.rotation.x = Math.PI / 2;
      const tyre = mesh(new THREE.TorusGeometry(0.35, 0.05, 6, 20), rubber, x, 0.42, zc + s * 0.25, root);
      void tyre;
    }
    const sprocket = mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.45, 14), steel, L / 2 - 0.35, 0.72, zc, root);
    sprocket.rotation.x = Math.PI / 2;
    const idler = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.45, 16), steel, -L / 2 + 0.3, 0.68, zc, root);
    idler.rotation.x = Math.PI / 2;
    // The track: a flat band under, one over (hidden by the skirts mostly), and round each end
    const tw = 0.66;
    const band = (x0: number, y0: number, x1: number, y1: number): void => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const b = mesh(new THREE.BoxGeometry(len, 0.09, tw), rubber, (x0 + x1) / 2, (y0 + y1) / 2 - 0.045, zc, root);
      b.rotation.z = Math.atan2(y1 - y0, x1 - x0);
      // Track grousers: a ridge every 18 cm
      const n = Math.floor(len / 0.18);
      for (let i = 0; i < n; i++) {
        const k = (i + 0.5) / n;
        const g = mesh(new THREE.BoxGeometry(0.05, 0.04, tw + 0.02), steel, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - 0.11, zc, root);
        g.rotation.z = b.rotation.z;
      }
    };
    band(-L / 2 + 0.7, 0.06, L / 2 - 0.5, 0.06);
    band(-L / 2 + 0.3, 1.04, L / 2 - 0.35, 1.14);
    band(-L / 2 - 0.05, 0.68, -L / 2 + 0.7, 0.06);
    band(L / 2 - 0.5, 0.06, L / 2 + 0.07, 0.72);
    band(-L / 2 + 0.3, 1.04, -L / 2 - 0.05, 0.68);
    band(L / 2 + 0.07, 0.72, L / 2 - 0.35, 1.14);
  }

  // ---- Turret: a faceted wedge, wider at the back, the bustle overhanging the engine deck
  const turret = new THREE.Group();
  turret.position.set(-0.2, 1.64, 0);
  root.add(turret);
  const tp: [number, number][] = [[-1.6, -0.55], [-1.25, -1.35], [0.9, -1.5], [2.3, -1.25], [2.4, 1.25], [0.9, 1.5], [-1.25, 1.35], [-1.6, 0.55]];
  mesh(plan(tp, 0, 0.82, 0.05), paint, 0, 0, 0, turret);
  // Roof plate slightly inset, the bustle rack round the back, the stowage boxes on it
  mesh(plan(tp.map(([x, z]) => [x * 0.94, z * 0.92] as [number, number]), 0.82, 0.9, 0.02), paintDark, 0, 0, 0, turret);
  for (const s of [-1, 1]) {
    mesh(new THREE.BoxGeometry(1.2, 0.45, 0.4), paintDark, 1.2, 0.2, s * 1.62, turret);
    for (let i = 0; i < 4; i++) mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6), steel, 2.0 + i * 0.12, 0.6, s * 1.45, turret);
    // Smoke dischargers: four tubes either side of the mantlet, angled up and out
    for (let i = 0; i < 4; i++) {
      const tube = mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.3, 8), steel, -0.9 + i * 0.05, 0.62 + i * 0.06, s * (1.3 + i * 0.04), turret);
      tube.rotation.set(s * -0.6, 0, 1.0);
    }
  }
  mesh(new THREE.BoxGeometry(0.9, 0.38, 2.4), paintDark, 2.55, 0.32, 0, turret);
  for (let i = 0; i < 6; i++) mesh(new THREE.BoxGeometry(0.03, 0.42, 0.03), steel, 3.0, 0.3, -1.1 + i * 0.44, turret);
  // Commander's cupola with vision blocks, the loader's hatch, a machine gun on its ring
  mesh(new THREE.CylinderGeometry(0.42, 0.46, 0.32, 16), paint, 0.6, 0.9, -0.62, turret);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    mesh(new THREE.BoxGeometry(0.12, 0.08, 0.1), glass, 0.6 + Math.cos(a) * 0.43, 1.06, -0.62 + Math.sin(a) * 0.43, turret).rotation.y = -a;
  }
  mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.06, 16), paintDark, 0.6, 1.22, -0.62, turret);
  mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 16), paintDark, 0.75, 0.92, 0.7, turret);
  const mg = new THREE.Group();
  mg.position.set(0.75, 1.1, 0.7);
  turret.add(mg);
  mesh(new THREE.BoxGeometry(0.6, 0.12, 0.12), steel, -0.05, 0, 0, mg);
  mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8), steel, -0.6, 0.02, 0, mg).rotation.z = Math.PI / 2;
  mesh(new THREE.BoxGeometry(0.16, 0.14, 0.1), steel, 0.05, -0.08, 0.1, mg);
  mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 6), steel, 0.1, -0.12, 0, mg);
  // Sights: the gunner's box on the roof, the commander's panoramic head
  mesh(new THREE.BoxGeometry(0.45, 0.32, 0.4), paint, -0.6, 0.9, 0.85, turret);
  mesh(new THREE.BoxGeometry(0.06, 0.2, 0.3), glass, -0.83, 1.05, 0.85, turret);
  mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.32, 12), paint, 0.1, 0.9, -1.05, turret);
  mesh(new THREE.BoxGeometry(0.2, 0.14, 0.24), glass, 0.0, 1.18, -1.05, turret);
  // Antennas, whipping a little
  for (const [x, z] of [[2.2, -1.0], [2.2, 1.0]]) {
    const a = mesh(new THREE.CylinderGeometry(0.008, 0.015, 2.6, 5), steel, x, 2.1, z, turret);
    a.rotation.z = 0.12;
  }
  // Turret number
  for (const s of [-1, 1]) {
    const n = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.28), stencil(number));
    n.position.set(0.6, 0.45, s * 1.47);
    n.rotation.y = s > 0 ? -0.12 : Math.PI + 0.12;
    turret.add(n);
  }

  // ---- The gun: mantlet, the long tube with its fume extractor and thermal sleeve, the muzzle reference
  const gun = new THREE.Group();
  gun.position.set(-1.6, 0.45, 0);
  turret.add(gun);
  mesh(new THREE.BoxGeometry(0.5, 0.62, 0.95), paint, 0.05, 0, 0, gun);
  mesh(new THREE.BoxGeometry(0.12, 0.5, 0.82), paintDark, -0.22, 0, 0, gun);
  const barrel = new THREE.Group();
  gun.add(barrel);
  const tube = mesh(new THREE.CylinderGeometry(0.095, 0.13, 5.4, 14), paint, -2.9, 0, 0, barrel);
  tube.rotation.z = Math.PI / 2;
  for (const [x, r, l] of [[-0.6, 0.165, 0.9], [-2.4, 0.19, 0.7], [-4.2, 0.15, 0.5]] as [number, number, number][]) {
    const sleeve = mesh(new THREE.CylinderGeometry(r, r, l, 16), paintDark, x, 0, 0, barrel);
    sleeve.rotation.z = Math.PI / 2;
  }
  const brake = mesh(new THREE.CylinderGeometry(0.13, 0.12, 0.3, 12), steel, -5.65, 0, 0, barrel);
  brake.rotation.z = Math.PI / 2;
  const bore = mesh(new THREE.CircleGeometry(0.075, 12), new THREE.MeshBasicMaterial({ color: 0x050505 }), -5.81, 0, 0, barrel);
  bore.rotation.y = -Math.PI / 2;
  const muzzle = new THREE.Object3D();
  muzzle.position.set(-5.9, 0, 0);
  barrel.add(muzzle);

  root.traverse((o) => {
    o.castShadow = false;
    o.receiveShadow = false;
  });
  // Some three hundred little meshes: folded per moving part, so it still turns, elevates and recoils
  foldRig([root, turret, gun, barrel]);
  return { root, turret, gun, muzzle, barrel };
}

/**
 * A covered troop truck: a squared cab, a canvas tilt over the bed on its
 * hoops, three axles. 8 m long.
 */
export function troopTruck(): TruckRig {
  const root = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ map: armourTex('#3f463c'), roughness: 0.85, metalness: 0.2 });
  const dark = std(0x23261f, 0.85, 0.2);
  const steel = std(0x2a2c2c, 0.55, 0.7);
  const rubber = std(0x151515, 0.95, 0.05);
  const glass = new THREE.MeshStandardMaterial({ color: 0x1c2428, roughness: 0.08, metalness: 0.7 });
  const canvas = new THREE.MeshStandardMaterial({ map: armourTex('#585c45'), roughness: 1, metalness: 0 });
  const beacon = new THREE.MeshBasicMaterial({ color: 0x3a0a08 });

  // Chassis rails and the bumper
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(7.6, 0.25, 0.18), dark, 0.2, 0.85, s * 0.55, root);
  mesh(new THREE.BoxGeometry(0.22, 0.32, 2.5), steel, -3.75, 0.78, 0, root);
  // Cab: a box with a raked screen, a grille, the mirrors on arms
  const cab: [number, number][] = [[-3.6, 1.0], [-1.6, 1.0], [-1.6, 3.0], [-2.95, 3.0], [-3.35, 2.25], [-3.6, 2.15]];
  mesh(extrude(cab, 2.45, 0.05), paint, 0, 0, 0, root);
  const screen = mesh(new THREE.PlaneGeometry(2.2, 0.72), glass, -3.16, 2.62, 0, root);
  screen.rotation.set(0, -Math.PI / 2, 0);
  screen.rotateX(-0.43);
  for (const s of [-1, 1]) {
    mesh(new THREE.PlaneGeometry(0.9, 0.6), glass, -2.4, 2.45, s * 1.24, root).rotation.y = s > 0 ? 0 : Math.PI;
    mesh(new THREE.BoxGeometry(0.06, 0.4, 0.22), dark, -3.2, 2.4, s * 1.45, root);
    mesh(new THREE.BoxGeometry(0.3, 0.03, 0.03), steel, -3.3, 2.4, s * 1.33, root);
    // Headlamps in their guards
    mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }), -3.63, 1.55, s * 0.85, root).rotation.z = Math.PI / 2;
    // Steps up to the door
    mesh(new THREE.BoxGeometry(0.5, 0.05, 0.25), steel, -2.5, 0.75, s * 1.3, root);
  }
  for (let i = 0; i < 7; i++) mesh(new THREE.BoxGeometry(0.04, 0.55, 0.06), steel, -3.62, 1.35, -0.75 + i * 0.25, root);
  mesh(new THREE.BoxGeometry(0.5, 0.18, 0.4), dark, -2.2, 3.09, 0, root);
  mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.14, 12), beacon, -2.2, 3.25, 0, root);
  // The bed and its tilt: sides, the hoops, the canvas over them
  mesh(new THREE.BoxGeometry(5.6, 0.15, 2.5), paint, 1.35, 1.05, 0, root);
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(5.6, 0.6, 0.06), paint, 1.35, 1.2, s * 1.22, root);
  const tilt = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 5.5, 18, 1, true, 0, Math.PI), canvas);
  tilt.rotation.set(0, 0, Math.PI / 2);
  tilt.rotation.order = 'ZYX';
  tilt.rotateY(Math.PI / 2);
  tilt.position.set(1.4, 1.8, 0);
  tilt.scale.set(1, 1, 0.85);
  root.add(tilt);
  for (const s of [-1, 1]) mesh(new THREE.BoxGeometry(5.5, 0.6, 0.04), canvas, 1.4, 1.5, s * 1.24, root);
  const back = mesh(new THREE.CircleGeometry(1.25, 18, 0, Math.PI), canvas, 4.15, 1.8, 0, root);
  back.rotation.y = Math.PI / 2;
  back.scale.set(1, 0.85, 1);
  // Six tyres, chunky treads
  for (const x of [-2.6, 1.4, 2.9])
    for (const s of [-1, 1]) {
      const t = mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.42, 20), rubber, x, 0.58, s * 1.05, root);
      t.rotation.x = Math.PI / 2;
      const hub = mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.44, 10), paint, x, 0.58, s * 1.05, root);
      hub.rotation.x = Math.PI / 2;
    }
  // Jerrycans and a spare on the side
  for (let i = 0; i < 3; i++) mesh(new THREE.BoxGeometry(0.34, 0.46, 0.16), dark, -1.1 + i * 0.36, 0.95, 1.3, root);
  const spare = mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.36, 18), rubber, -0.9, 1.0, -1.3, root);
  spare.rotation.x = Math.PI / 2;
  return { root, beacon };
}
