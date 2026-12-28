import * as THREE from 'three';
import { BreakableGlass } from './BreakableGlass';
import { mergeStatic } from './mergeStatic';
import { FlickeringLight } from './FlickeringLight';
import { Collider, Waypoint, EnemySpawn, noiseCanvas, ceilingTileCanvas, spreadsheetCanvas, makeTex } from './OfficeLevelBuilder';
import { officeChair, trashCan, sodaCan, paperStack, fileCabinet, book, spilledCoffee, chipsBox, flowerPot, printer, wallArt, deskPhone } from './OfficeProps';
import { airDiffuser, lightTray, smokeDetector, sprinklerHead, trimWalls } from './Trim';
import { deskModel } from './OfficeModels';
import { doorLeaf, flatMonitor, keyboardSet, towerCase, waterCoolerDetailed } from './WorkstationProps';
import { blindWindow, wallBoard, wallClock, coatStand, fireExtinguisher, rug } from './Dressing';
import { shelfUnit, shelfTops, cleanerJug, sprayBottle, cardboardBox, rollPack, mopBucket, broom, paintCan } from './Level13Props';

export interface IntroLevelData {
  group: THREE.Group;
  colliders: Collider[];
  shootables: THREE.Object3D[];
  occluders: THREE.Object3D[];
  waypoints: Waypoint[];
  glassPanes: BreakableGlass[];
  flickering: FlickeringLight[];
  playerSpawn: THREE.Vector3;
  playerSpawnYaw: number;
  /** Camera pitch at the top of the cutscene: looking down at his monitor. */
  introPitch: number;
  /** Where Ravi looks during the cutscene — his coworker, out on the floor. */
  coworkerSpawn: EnemySpawn;
  /** The agent who does the shooting, and the one target of the level. */
  agentSpawn: EnemySpawn;
  /** Where he stops, two metres off her, before raising the rifle. */
  agentFiringPos: THREE.Vector3;
  /** Where the coworker ends up after standing from the desk. */
  coworkerStandPos: THREE.Vector3;
  /** Her swivel chair — turns with her while she is still sitting in it. */
  coworkerChair: THREE.Object3D;
  /** The pistol on Ravi's desk; hidden once he picks it up. */
  deskGun: THREE.Object3D;
  /**
   * The maintenance closet's door, origin at the middle of its foot, shut in
   * the frame: the scene kicks it off its hinges and down.
   */
  doorPivot: THREE.Group;
  /** The closet door's lever handle (world), for Ravi's hand. */
  closetHandle: THREE.Vector3;
  /** The strip of the closet's light on the floor under its door: gone once the door is. */
  closetSpill: THREE.Object3D;
  /** Walk in here (once the agent is down) to finish the level. */
  exitTrigger: THREE.Box3;
  /** The face of Ravi's own monitor (0.66 x 0.44, facing +Z): the Terms and Conditions go on it. */
  ravisScreen: THREE.Mesh;
  /** The leaf of the door out at the end of the corridor, and its handle (the prologue walks in through it). */
  exitDoor: THREE.Object3D[];
}

const WALL_H = 3.0;
const T = 0.22; // wall thickness

// ---- Footprint. Three spaces and nothing else: Ravi's office, the small
// floor out front where his coworker works, and the corridor to the exit.
// The office's north and south walls ARE the exterior walls, so there are
// no leftover strips of corridor around it.
const X0 = -9;
const X1 = 14;
const Z0 = -3; // north wall of the whole building
const Z1 = 3; // south wall
const OFFICE_X = -1; // glass wall between Ravi's office and the floor
const DOOR_Z0 = -0.4; // doorway gap in that glass wall
const DOOR_Z1 = 0.7;
const HALL_Z0 = -1.5; // corridor east to the exit
const HALL_Z1 = 1.5;
const HALL_X = 7;
// The maintenance closet in the north wall: the door the agent comes out of
const BURST_X0 = 2.75;
const BURST_X1 = 3.65;
const VEST_Z = -4.7; // back wall of the closet

/**
 * IntroOfficeBuilder — the opening level: Ravi's private office behind a
 * glass partition, the open floor where the police force come through, and a corridor
 * to the door that leads into the main call centre.
 *
 * Deliberately small and hand-placed. Same conventions as
 * OfficeLevelBuilder: `solid()` registers mesh + collider + raycast target,
 * and `y` is always the BASE of a box.
 */
export class IntroOfficeBuilder {
  private group = new THREE.Group();
  private colliders: Collider[] = [];
  /** Every wall as it was built, for the trim. */
  private walls: THREE.Box3[] = [];
  private shootables: THREE.Object3D[] = [];
  private occluders: THREE.Object3D[] = [];
  private glassPanes: BreakableGlass[] = [];
  private flickering: FlickeringLight[] = [];

  private carpetMat!: THREE.MeshLambertMaterial;
  private wallMat!: THREE.MeshLambertMaterial;
  private ceilMat!: THREE.MeshLambertMaterial;
  private deskMat!: THREE.MeshLambertMaterial;
  private darkMetalMat!: THREE.MeshLambertMaterial;
  private screenMat!: THREE.MeshBasicMaterial;
  private paperMat!: THREE.MeshLambertMaterial;
  private plasticMat!: THREE.MeshLambertMaterial;
  private coolerMat!: THREE.MeshLambertMaterial;
  private newsMat!: THREE.MeshBasicMaterial;
  private ravisScreen!: THREE.Mesh;
  private doorPivot!: THREE.Group;
  private closetHandle = new THREE.Vector3();
  private closetSpill!: THREE.Object3D;
  private deskGun!: THREE.Group;
  private coworkerChair!: THREE.Group;
  private exitDoor: THREE.Object3D[] = [];

  /**
   * What is on Ravi's monitor when the level opens: a news story about the
   * police force raiding call centres. He is reading about it as it happens to him.
   */
  private static newsCanvas(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#f4f2ec';
    g.fillRect(0, 0, 320, 200);
    // Masthead
    g.fillStyle = '#8c1515';
    g.fillRect(0, 0, 320, 22);
    g.fillStyle = '#fff';
    g.font = 'bold 13px Georgia, serif';
    g.fillText('THE DAILY LEDGER', 8, 16);
    g.fillStyle = '#7a7a7a';
    g.font = '8px monospace';
    g.fillText('BREAKING', 258, 15);
    // Headline, shrunk to fit if a line would run off the page
    g.fillStyle = '#111';
    const headline = ['POLICE FORCE CRACKS DOWN', 'ON SCAM CALL CENTERS'];
    let size = 17;
    g.font = `bold ${size}px Georgia, serif`;
    const widest = Math.max(...headline.map((l) => g.measureText(l).width));
    if (widest > 300) size = Math.floor((size * 300) / widest);
    g.font = `bold ${size}px Georgia, serif`;
    g.fillText(headline[0], 10, 48);
    g.fillText(headline[1], 10, 68);
    g.fillStyle = '#444';
    g.font = 'italic 9px Georgia, serif';
    g.fillText('Nationwide raids target phone fraud rings', 10, 84);
    // Photo block: agents in a doorway
    g.fillStyle = '#2b3138';
    g.fillRect(10, 92, 120, 78);
    g.fillStyle = '#151a1f';
    for (let i = 0; i < 3; i++) {
      g.fillRect(24 + i * 32, 108, 18, 46);
      g.beginPath();
      g.arc(33 + i * 32, 102, 8, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#d8d4c8';
    g.font = '7px monospace';
    g.fillText('Agents enter a Tempe office', 12, 180);
    // Body text as ruled lines
    g.strokeStyle = '#b9b6ad';
    g.lineWidth = 3;
    for (let i = 0; i < 9; i++) {
      g.beginPath();
      g.moveTo(140, 100 + i * 9);
      g.lineTo(140 + (i === 8 ? 90 : 168), 100 + i * 9);
      g.stroke();
    }
    g.fillStyle = '#8c1515';
    g.font = 'bold 9px monospace';
    g.fillText('"WE KNOW WHERE THEY ARE."', 140, 186);
    return c;
  }

  build(): IntroLevelData {
    this.makeMaterials();
    this.buildShell();
    this.buildRavisOffice();
    this.buildFloor();
    this.buildCorridor();
    this.buildLighting();
    this.buildDressing();
    // Skirting, casings, switches and sockets, off the walls as built (the
    // closet's door has its own frame, and there's nothing painted in there)
    this.group.add(trimWalls(this.walls, { h: WALL_H, bare: (_, z) => z < Z0 + 0.1, skip: (w) => w.min.z < Z0 - T }));
    this.foldDressing();

    return {
      group: this.group,
      colliders: this.colliders,
      shootables: this.shootables,
      occluders: this.occluders,
      waypoints: this.makeWaypoints(),
      glassPanes: this.glassPanes,
      flickering: this.flickering,
      // Standing at his desk. `introPitch` aims him straight at the monitor
      // — the news story is what he's reading when the shooting starts.
      playerSpawn: new THREE.Vector3(-5, 0, -1.3),
      playerSpawnYaw: 0,
      // Aimed at the centre of the news on his monitor (see buildRavisOffice)
      introPitch: IntroOfficeBuilder.pitchTo(
        new THREE.Vector3(-5, 0, -1.3),
        new THREE.Vector3(-5, 0.995, Z0 + 0.72 - 0.4 + 0.16)
      ),
      // At her desk on the floor, her back to the closet
      coworkerSpawn: { pos: new THREE.Vector3(4.15, 0, 1.52), yaw: Math.PI },
      /** Where she waits, a step behind Ravi, while he goes for the closet door. */
      coworkerStandPos: new THREE.Vector3(3.05, 0, -0.5),
      // In the closet, waiting on the word, facing the door
      // (far enough back that the rifle up at his shoulder doesn't come through the door)
      agentSpawn: { pos: new THREE.Vector3(3.2, 0, -4.15), yaw: Math.PI },
      /** Where he stands once the door's down: in the doorway, on top of it. */
      agentFiringPos: new THREE.Vector3(3.2, 0, -2.55),
      doorPivot: this.doorPivot,
      closetHandle: this.closetHandle,
      closetSpill: this.closetSpill,
      deskGun: this.deskGun,
      ravisScreen: this.ravisScreen,
      coworkerChair: this.coworkerChair,
      exitDoor: this.exitDoor,
      exitTrigger: new THREE.Box3(
        new THREE.Vector3(12.2, 0, -0.9),
        new THREE.Vector3(13.9, 2.2, 0.9)
      )
    };
  }

  /**
   * Fold the static dressing into a mesh per material. The office was four
   * hundred little meshes, and the prologue and the call floor draw it too,
   * next door: five milliseconds a frame of draw calls. Anything that moves,
   * flickers, breaks, takes a bullet its own way or blocks a line of sight is
   * left as it is — the doors, the desk gun, his screen, her chair, the glass,
   * the walls, and every group with a light in it.
   */
  private foldDressing(): void {
    const keep = new Set<THREE.Object3D>([this.doorPivot, this.deskGun, this.ravisScreen, this.coworkerChair, this.closetSpill, ...this.exitDoor]);
    for (const o of [...this.shootables, ...this.occluders]) keep.add(o);
    for (const p of this.glassPanes) {
      keep.add(p.mesh);
      keep.add(p.group);
    }
    const fold: THREE.Object3D[] = [];
    for (const c of this.group.children) {
      let ok = true;
      c.traverse((o) => {
        const m = o as THREE.Mesh;
        if (keep.has(o) || (o as THREE.Light).isLight || (o as THREE.Sprite).isSprite || (m.isMesh && Array.isArray(m.material))) ok = false;
      });
      if (ok) fold.push(c);
    }
    const props = new THREE.Group();
    this.group.add(props);
    for (const c of fold) props.attach(c);
    this.shootables = mergeStatic(this.group, [props], this.shootables, { cell: 8 });
  }

  /**
   * The pistol as a world object, lying flat. Same proportions as the
   * viewmodel's so the hand-off doesn't change shape mid-grab.
   */
  private pistolProp(): THREE.Group {
    const g = new THREE.Group();
    // Built upright — butt down, slide on top, the way it would be held —
    // then tipped onto its flank as one piece and lifted so its lowest
    // point rests exactly on y = 0. Fudging the butt over by hand used to
    // leave a corner of it a few millimetres inside the desk.
    const lying = new THREE.Group();
    g.add(lying);
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.45, metalness: 0.7 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.6, metalness: 0.5 });
    const grip = new THREE.MeshStandardMaterial({ color: 0x3a3228, roughness: 0.9 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.05, 0.22), metal);
    frame.position.set(0, 0.075, -0.02);
    lying.add(frame);
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.24), dark);
    slide.position.set(0, 0.12, -0.03);
    lying.add(slide);
    const butt = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.115, 0.05), grip);
    butt.position.set(0, 0.005, 0.076);
    butt.rotation.x = -0.16; // the usual rake off vertical
    lying.add(butt);
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.009, 0.062), metal);
    guard.position.set(0, 0.036, 0.016);
    lying.add(guard);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.026, 0.01), metal);
    trigger.position.set(0, 0.05, 0.03);
    lying.add(trigger);

    // Onto its right flank, then set down flat on the surface
    lying.rotation.z = Math.PI / 2;
    lying.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(lying);
    lying.position.y -= box.min.y;
    return g;
  }

  /** Camera pitch that puts `target` in the middle of the view from `feet`. */
  private static pitchTo(feet: THREE.Vector3, target: THREE.Vector3): number {
    const eye = feet.clone();
    eye.y += 1.63; // standing eye height
    const flat = Math.hypot(target.x - eye.x, target.z - eye.z);
    return Math.atan2(target.y - eye.y, flat);
  }

  // ------------------------------------------------------------- materials

  private makeMaterials(): void {
    this.carpetMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([44, 48, 58], 14), 12, 6) });
    this.wallMat = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([196, 192, 182], 7), 4, 2) });
    this.ceilMat = new THREE.MeshLambertMaterial({ map: makeTex(ceilingTileCanvas(), 12, 6) });
    this.deskMat = new THREE.MeshLambertMaterial({ color: 0x8a7358 });
    this.darkMetalMat = new THREE.MeshLambertMaterial({ color: 0x3c4148 });
    this.screenMat = new THREE.MeshBasicMaterial({ map: makeTex(spreadsheetCanvas()) });
    this.paperMat = new THREE.MeshLambertMaterial({ color: 0xe9e7dd });
    this.plasticMat = new THREE.MeshLambertMaterial({ color: 0x24272c });
    this.coolerMat = new THREE.MeshLambertMaterial({ color: 0xd8dde2 });
    this.newsMat = new THREE.MeshBasicMaterial({ map: makeTex(IntroOfficeBuilder.newsCanvas()) });
  }

  // --------------------------------------------------------------- helpers

  private solid(
    w: number, h: number, d: number,
    x: number, y: number, z: number,
    mat: THREE.Material,
    opts: { occlude?: boolean; surface?: string; collide?: boolean; pierce?: boolean } = {}
  ): THREE.Mesh {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y + h / 2, z);
    mesh.userData.surface = opts.surface ?? 'concrete';
    if (mat === this.wallMat && w > 0.1) this.walls.push(new THREE.Box3(new THREE.Vector3(x - w / 2, y, z - d / 2), new THREE.Vector3(x + w / 2, y + h, z + d / 2)));
    if (opts.pierce) mesh.userData.pierce = true;
    this.group.add(mesh);
    this.shootables.push(mesh);
    if (opts.occlude !== false) this.occluders.push(mesh);
    if (opts.collide !== false) {
      const c: Collider = {
        box: new THREE.Box3(
          new THREE.Vector3(x - w / 2, y, z - d / 2),
          new THREE.Vector3(x + w / 2, y + h, z + d / 2)
        )
      };
      if (opts.pierce) c.pierceable = true;
      this.colliders.push(c);
    }
    return mesh;
  }

  /** Decorative prop: drawn, but no collider and not shot at. */
  private prop(
    parent: THREE.Object3D,
    w: number, h: number, d: number,
    x: number, y: number, z: number,
    mat: THREE.Material,
    yaw = 0
  ): void {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y + h / 2, z);
    m.rotation.y = yaw;
    parent.add(m);
  }

  private wallX(x0: number, x1: number, z: number, y = 0, h = WALL_H): void {
    this.solid(Math.abs(x1 - x0), h, T, (x0 + x1) / 2, y, z, this.wallMat);
  }

  private wallZ(z0: number, z1: number, x: number, y = 0, h = WALL_H): void {
    this.solid(T, h, Math.abs(z1 - z0), x, y, (z0 + z1) / 2, this.wallMat);
  }

  /** Breakable pane spanning [a0,a1] along one axis at a fixed cross position. */
  private glass(axis: 'x' | 'z', a0: number, a1: number, cross: number, yBase: number, h: number): void {
    const width = a1 - a0;
    const pane = new BreakableGlass(width, h, axis);
    if (axis === 'x') pane.group.position.set((a0 + a1) / 2, yBase + h / 2, cross);
    else pane.group.position.set(cross, yBase + h / 2, (a0 + a1) / 2);
    this.group.add(pane.group);
    this.shootables.push(pane.mesh);
    this.glassPanes.push(pane);
    const box =
      axis === 'x'
        ? new THREE.Box3(new THREE.Vector3(a0, yBase, cross - 0.06), new THREE.Vector3(a1, yBase + h, cross + 0.06))
        : new THREE.Box3(new THREE.Vector3(cross - 0.06, yBase, a0), new THREE.Vector3(cross + 0.06, yBase + h, a1));
    pane.colliderIndex = this.colliders.length;
    this.colliders.push({ box, glass: pane });
  }

  /** Monitor, its glowing face centred at x, y, z and its foot .055 below the bottom of it. Returns the face. */
  private screen(w: number, h: number, x: number, y: number, z: number, yaw: number, mat?: THREE.Material): THREE.Mesh {
    const look = mat ?? this.screenMat;
    const g = flatMonitor(look, w, h, h / 2 + 0.055);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.group.add(g);
    const face = g.children.find((o) => (o as THREE.Mesh).material === look) as THREE.Mesh;
    return face;
  }

  // --------------------------------------------------------------- shell

  private buildShell(): void {
    // Floor and ceiling cover the office + front floor; the corridor gets its own
    const w = HALL_X - X0;
    const cx = (X0 + HALL_X) / 2;
    const cz = (Z0 + Z1) / 2;
    this.solid(w, 0.3, Z1 - Z0, cx, -0.3, cz, this.carpetMat, { surface: 'concrete' });
    this.solid(w, 0.3, Z1 - Z0, cx, WALL_H, cz, this.ceilMat, { surface: 'concrete' });
    const hw = X1 - HALL_X;
    this.solid(hw, 0.3, HALL_Z1 - HALL_Z0, (HALL_X + X1) / 2, -0.3, 0, this.carpetMat, { surface: 'concrete' });
    this.solid(hw, 0.3, HALL_Z1 - HALL_Z0, (HALL_X + X1) / 2, WALL_H, 0, this.ceilMat, { surface: 'concrete' });

    // Outer walls of the office + front floor. The north wall carries the
    // side entrance the police force come through.
    this.wallX(X0, BURST_X0, Z0);
    this.wallX(BURST_X1, HALL_X, Z0);
    this.solid(BURST_X1 - BURST_X0, WALL_H - 2.25, T, (BURST_X0 + BURST_X1) / 2, 2.25, Z0, this.wallMat); // header
    this.wallX(X0, HALL_X, Z1);
    this.buildEntry();
    this.wallZ(Z0, Z1, X0);
    // East end of the front floor, either side of the corridor mouth
    this.wallZ(Z0, HALL_Z0, HALL_X);
    this.wallZ(HALL_Z1, Z1, HALL_X);
  }

  /**
   * The maintenance closet: a narrow steel door in the north wall with a
   * lever handle and a plate on it, and behind it a cupboard of a room —
   * shelving of cleaning stuff, the mop bucket, a broom, the fuse board, a
   * bare bulb. The agent waits in here. The door's built as one piece round
   * the middle of its foot so the scene can kick it off its hinges.
   */
  private buildEntry(): void {
    const cx = (BURST_X0 + BURST_X1) / 2;
    const w = BURST_X1 - BURST_X0 + 1.3;
    const d = Z0 - VEST_Z;
    const vinyl = new THREE.MeshLambertMaterial({ map: makeTex(noiseCanvas([112, 110, 104], 10), 2, 2) });
    this.solid(w, 0.3, d, cx, -0.3, (Z0 + VEST_Z) / 2, vinyl, { surface: 'concrete' });
    this.solid(w, 0.3, d, cx, WALL_H, (Z0 + VEST_Z) / 2, this.ceilMat, { surface: 'concrete' });
    this.wallZ(VEST_Z, Z0, cx - w / 2);
    this.wallZ(VEST_Z, Z0, cx + w / 2);
    this.wallX(cx - w / 2, cx + w / 2, VEST_Z);
    const inX0 = cx - w / 2 + T / 2; // inner faces
    const inX1 = cx + w / 2 - T / 2;
    const back = VEST_Z + T / 2;
    const room = Z0 + T / 2; // the office side of the north wall

    // ---- The door: steel, painted, on three hinges on the right (it opens out into the office)
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b949c, roughness: 0.55, metalness: 0.35 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.25, metalness: 0.9 });
    const leafW = BURST_X1 - BURST_X0 - 0.03;
    const leafH = 2.2;
    this.doorPivot = new THREE.Group();
    this.doorPivot.position.set(cx, 0, Z0);
    this.group.add(this.doorPivot);
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, 0.05), steel);
    leaf.position.y = leafH / 2 + 0.01;
    leaf.userData.surface = 'metal';
    this.doorPivot.add(leaf);
    this.shootables.push(leaf);
    const face = 0.026; // the office face of the leaf
    // Lever handle and its rose on the left, a keyhole under it
    const hx = -leafW / 2 + 0.1;
    const rose = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 16), chrome);
    rose.rotation.x = Math.PI / 2;
    rose.position.set(hx, 1.0, face + 0.006);
    const shank = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.05, 8), chrome);
    shank.rotation.x = Math.PI / 2;
    shank.position.set(hx, 1.0, face + 0.03);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.02, 0.022), chrome);
    lever.position.set(hx + 0.06, 1.0, face + 0.055);
    const key = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.07, 0.006), chrome);
    key.position.set(hx, 0.88, face + 0.003);
    this.doorPivot.add(rose, shank, lever, key);
    this.closetHandle.set(cx + hx + 0.05, 1.0, Z0 + face + 0.055);
    // Hinge knuckles on the right edge
    for (const y of [0.25, 1.1, 1.95]) {
      const k = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.11, 8), chrome);
      k.position.set(leafW / 2 - 0.004, y, face + 0.008);
      this.doorPivot.add(k);
    }
    // Kick plate, the plate with the name on, a STAFF ONLY sticker
    const plate = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.06, 0.22, 0.004), chrome);
    plate.position.set(0, 0.14, face + 0.002);
    this.doorPivot.add(plate);
    {
      const c = document.createElement('canvas');
      c.width = 320;
      c.height = 96;
      const g = c.getContext('2d')!;
      g.fillStyle = '#2c3138';
      g.fillRect(0, 0, 320, 96);
      g.strokeStyle = '#6f7780';
      g.lineWidth = 3;
      g.strokeRect(5, 5, 310, 86);
      g.fillStyle = '#e8e4d8';
      g.textAlign = 'center';
      g.font = 'bold 34px Arial, Helvetica, sans-serif';
      g.fillText('MAINTENANCE', 160, 48);
      g.font = '22px Arial, Helvetica, sans-serif';
      g.fillStyle = '#d9a23a';
      g.fillText('STAFF ONLY', 160, 78);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.008), [this.darkMetalMat, this.darkMetalMat, this.darkMetalMat, this.darkMetalMat, new THREE.MeshLambertMaterial({ map: tex }), this.darkMetalMat]);
      sign.position.set(0, 1.6, face + 0.004);
      this.doorPivot.add(sign);
    }
    // The closet side (what's on top once it's down): pressed panels, a push plate, and the boot print it was kicked with
    const seam = new THREE.MeshLambertMaterial({ color: 0x6d757c });
    for (const [py, ph] of [[0.62, 0.78], [1.6, 0.9]] as const) {
      for (const [w, h, x, y] of [[leafW - 0.24, 0.015, 0, py + ph / 2], [leafW - 0.24, 0.015, 0, py - ph / 2], [0.015, ph, -(leafW - 0.24) / 2, py], [0.015, ph, (leafW - 0.24) / 2, py]] as const) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.004), seam);
        m.position.set(x, y, -face - 0.002);
        this.doorPivot.add(m);
      }
    }
    const push = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.004), chrome);
    push.position.set(-leafW / 2 + 0.1, 1.05, -face - 0.003);
    this.doorPivot.add(push);
    {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = 'rgba(40,34,28,0.75)';
      // Sole, then the heel, a tread of bars across both
      g.beginPath();
      g.ellipse(32, 40, 22, 34, 0, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.ellipse(32, 104, 17, 20, 0, 0, Math.PI * 2);
      g.fill();
      g.globalCompositeOperation = 'destination-out';
      for (let y = 10; y < 124; y += 9) g.fillRect(8, y, 48, 3);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const print = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.27), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
      print.rotation.y = Math.PI;
      print.rotation.z = 0.25;
      print.position.set(0.12, 0.95, -face - 0.004);
      this.doorPivot.add(print);
    }

    // The frame round the opening, on the office side
    const frameMat = new THREE.MeshLambertMaterial({ color: 0x6f767d });
    this.solid(0.06, 2.25, 0.05, BURST_X0 - 0.03, 0, room + 0.01, frameMat, { surface: 'metal', collide: false });
    this.solid(0.06, 2.25, 0.05, BURST_X1 + 0.03, 0, room + 0.01, frameMat, { surface: 'metal', collide: false });
    this.solid(BURST_X1 - BURST_X0 + 0.12, 0.06, 0.05, cx, 2.25, room + 0.01, frameMat, { surface: 'metal', collide: false });

    // The bulb's light, a sliver of it on the carpet under the door
    const spill = new THREE.Mesh(
      new THREE.PlaneGeometry(leafW - 0.04, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0.22, depthWrite: false })
    );
    spill.rotation.x = -Math.PI / 2;
    spill.position.set(cx, 0.004, room + 0.07);
    this.group.add(spill);
    this.closetSpill = spill;

    // ---- What's in it
    const put = (o: THREE.Object3D, x: number, y: number, z: number, yaw = 0): THREE.Object3D => {
      o.position.set(x, y, z);
      o.rotation.y = yaw;
      this.group.add(o);
      return o;
    };
    // Shelving down the west wall, stocked
    const shH = 1.85;
    put(shelfUnit(1.1, 0.42, shH, 4), inX0 + 0.22, 0, (Z0 + VEST_Z) / 2 - 0.05, Math.PI / 2);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(inX0, 0, (Z0 + VEST_Z) / 2 - 0.6), new THREE.Vector3(inX0 + 0.44, shH, (Z0 + VEST_Z) / 2 + 0.5)) });
    const tops = shelfTops(shH, 4);
    const sx = inX0 + 0.22;
    const sz = (Z0 + VEST_Z) / 2 - 0.05;
    put(rollPack(), sx, tops[0], sz - 0.3, Math.PI / 2);
    put(cardboardBox(0.36, 0.26, 0.3), sx, tops[0], sz + 0.25, Math.PI / 2 + 0.1);
    [0x2f7fd0, 0xd0492f, 0x3fae5a].forEach((c, i) => put(cleanerJug(c), sx + 0.05, tops[1], sz - 0.38 + i * 0.17, -Math.PI / 2 + 0.2));
    [0x4fc3e8, 0xf1c232, 0xe85f9e, 0x4fc3e8].forEach((c, i) => put(sprayBottle(c), sx + 0.08, tops[1], sz + 0.18 + i * 0.09, -Math.PI / 2 + i * 0.4));
    put(paintCan(0xd0d0c8), sx, tops[2], sz - 0.3);
    put(paintCan(0x6a8fb0), sx + 0.02, tops[2], sz - 0.1);
    put(cardboardBox(0.4, 0.22, 0.34), sx, tops[2], sz + 0.27, Math.PI / 2 - 0.08);
    put(rollPack(), sx, tops[3], sz + 0.1, Math.PI / 2);
    // The mop bucket in the far corner, a broom stood against the east wall
    put(mopBucket(), inX1 - 0.32, 0, back + 0.3, -0.4);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(inX1 - 0.6, 0, back), new THREE.Vector3(inX1, 0.6, back + 0.55)) });
    const br = put(broom(), inX1 - 0.06, 0, Z0 - 0.5, Math.PI / 2);
    br.rotation.z = 0.12;
    // The fuse board on the back wall, a gas-meter-grey box with a warning label
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.12), new THREE.MeshLambertMaterial({ color: 0xb7bbb2 }));
    board.position.set(cx + 0.1, 1.55, back + 0.06);
    this.group.add(board);
    const warn = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.1), new THREE.MeshBasicMaterial({ color: 0xf2c414 }));
    warn.position.set(cx + 0.1, 1.72, back + 0.121);
    this.group.add(warn);
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.15, 8), this.darkMetalMat);
    conduit.position.set(cx + 0.24, 2.43, back + 0.04);
    this.group.add(conduit);

    // A bare bulb on a flex: the only light in here
    const flex = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 0.35, 5), this.plasticMat);
    flex.position.set(cx, WALL_H - 0.175, (Z0 + VEST_Z) / 2);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
    bulb.position.set(cx, WALL_H - 0.39, (Z0 + VEST_Z) / 2);
    this.group.add(flex, bulb);
    const l = new THREE.PointLight(0xffdcae, 4.2, 5.5, 1.6);
    l.position.copy(bulb.position).y -= 0.06;
    this.group.add(l);
  }

  // ------------------------------------------------------- Ravi's office

  private buildRavisOffice(): void {
    // Glass partition, wall to wall, with an open doorway in it. Ravi watches
    // it all happen through this.
    this.glass('z', Z0 + T / 2, DOOR_Z0, OFFICE_X, 0, 2.6);
    this.glass('z', DOOR_Z1, Z1 - T / 2, OFFICE_X, 0, 2.6);
    // Frame: mullions either side of the doorway plus a header over the lot
    this.solid(0.09, 2.6, 0.09, OFFICE_X, 0, DOOR_Z0, this.darkMetalMat, { surface: 'metal', collide: false });
    this.solid(0.09, 2.6, 0.09, OFFICE_X, 0, DOOR_Z1, this.darkMetalMat, { surface: 'metal', collide: false });
    this.solid(0.09, WALL_H - 2.6, Z1 - Z0, OFFICE_X, 2.6, 0, this.wallMat);

    // Ravi's desk against the north wall — he's reading the news on it when
    // it kicks off. The monitor is raised and tilted up so it fills his view.
    // Desk runs x[-6.3,-3.7], z[deskZ-0.4, deskZ+0.4]. Ravi stands to the
    // SOUTH of it (higher z), so everything he uses goes at the higher-z
    // side and the monitor sits at the back.
    const deskZ = Z0 + 0.72;
    const front = deskZ + 0.4; // edge nearest Ravi
    const back = deskZ - 0.4; // edge against the wall
    this.solid(2.6, 0.72, 0.8, -5, 0, deskZ, this.deskMat, { surface: 'wood', occlude: false }).visible = false;
    // Monitor stands ON the desk: screen() drops its base 0.055 below the
    // panel, so the panel centre has to sit that far above the desktop.
    this.ravisScreen = this.screen(0.66, 0.44, -5, 0.72 + 0.055 + 0.22, back + 0.16, 0, this.newsMat);
    const desk = new THREE.Group();
    this.group.add(desk);
    // Keyboard and mouse in front of the screen, between it and Ravi
    const top = deskModel(2.6, 0.8, 0.72);
    top.position.set(-5, 0, deskZ);
    const keys = keyboardSet();
    keys.position.set(-5, 0.72, front - 0.15);
    keys.rotation.y = Math.PI + 0.03;
    const pc = towerCase(); // under the desk
    pc.position.set(-5.95, 0, deskZ + 0.02);
    pc.rotation.y = -Math.PI / 2;
    desk.add(top, keys, pc);

    // The pistol itself, lying on the desk. Ravi reaches out and takes this
    // one — the viewmodel picks up from exactly where it sits.
    this.deskGun = this.pistolProp();
    // Out on the clear right-hand end of the desk, muzzle toward the wall.
    // It used to sit 3cm from the DEADBULL can and clip through it.
    this.deskGun.position.set(-4.02, 0.72, deskZ + 0.16);
    this.deskGun.rotation.y = -0.42;
    this.group.add(this.deskGun);

    // Paperwork, a can of DEADBULL, and a bin under the desk
    const pap = paperStack(8);
    pap.position.set(-5.85, 0.72, deskZ - 0.05);
    pap.rotation.y = 0.35;
    this.group.add(pap);
    const can = sodaCan();
    can.position.set(-4.46, 0.72, deskZ - 0.22);
    this.group.add(can);
    const bin = trashCan();
    bin.position.set(-3.42, 0, deskZ + 0.1); // at the end of the desk
    this.group.add(bin);

    // His chair, rolled aside — he's on his feet at the desk, not in it
    const chair = officeChair();
    chair.position.set(-6.15, 0, deskZ + 0.9);
    chair.rotation.y = 0.5;
    this.group.add(chair);

    // Filing cabinet with real drawer fronts
    const cab = fileCabinet(0.6, 1.4, 1.1, 3);
    cab.position.set(-8.57, 0, 1.6); // back flush to the wall face at -8.89
    cab.rotation.y = Math.PI; // drawers face into the room
    this.group.add(cab);
    // Invisible shell carries the collider and the bullet hits
    this.solid(0.6, 1.4, 1.1, -8.57, 0, 1.6, this.darkMetalMat, { surface: 'metal' }).visible = false;

    // The reading material of a man who ran a scam call centre. This one
    // sits ON the desk — the desk only reaches x = -6.3, so anything further
    // out at desktop height is hanging in mid air.
    const b1 = book('persuade');
    b1.position.set(-6.0, 0.72, deskZ + 0.12);
    b1.rotation.y = 0.6;
    this.group.add(b1);
    const b2 = book('scamming');
    b2.position.set(-7.4, 0, 0.4);
    b2.rotation.y = -1.1;
    this.group.add(b2);
    const c1 = book('comic');
    c1.position.set(-7.9, 0, -0.9);
    c1.rotation.y = 2.2;
    this.group.add(c1);
    const chips = chipsBox();
    chips.position.set(-3.92, 0.72, deskZ - 0.2);
    chips.rotation.y = 0.4;
    this.group.add(chips);
  }

  /**
   * Framed "Employee of the Month" photo of the coworker — same white shirt,
   * blue cap and worried little face as the figure out on the floor, so the
   * body is recognisable as someone Ravi knows.
   */
  private employeePhoto(x: number, y: number, z: number, faceZ: -1 | 1 = 1): void {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 160;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c8ced8'; // studio backdrop
    g.fillRect(0, 0, 128, 160);
    g.fillStyle = '#1d3f6e'; // banner
    g.fillRect(0, 0, 128, 26);
    g.fillStyle = '#f4f2ec';
    g.font = 'bold 13px monospace';
    g.textAlign = 'center';
    g.fillText('EMPLOYEE OF', 64, 12);
    g.fillText('THE MONTH', 64, 23);
    // Shoulders in the white shirt
    g.fillStyle = '#f4f2ec';
    g.beginPath();
    g.ellipse(64, 152, 42, 34, 0, 0, Math.PI * 2);
    g.fill();
    // Head
    g.fillStyle = '#8a5c3b';
    g.beginPath();
    g.ellipse(64, 96, 26, 30, 0, 0, Math.PI * 2);
    g.fill();
    // The blue cap
    g.fillStyle = '#1d3f6e';
    g.beginPath();
    g.ellipse(64, 76, 27, 20, 0, Math.PI, 0);
    g.fill();
    g.fillRect(37, 74, 54, 6);
    g.fillRect(30, 78, 68, 5); // peak
    // Face: same wide eyes, but smiling for the photo
    g.fillStyle = '#f6f4ef';
    g.beginPath();
    g.ellipse(54, 96, 6, 5, 0, 0, Math.PI * 2);
    g.ellipse(74, 96, 6, 5, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#17110c';
    g.beginPath();
    g.ellipse(54, 96, 2.6, 2.6, 0, 0, Math.PI * 2);
    g.ellipse(74, 96, 2.6, 2.6, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#3a2416';
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(64, 108, 11, 0.25 * Math.PI, 0.75 * Math.PI);
    g.stroke();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.64, 0.04), this.darkMetalMat);
    frame.position.set(x, y, z + faceZ * 0.015);
    this.group.add(frame);
    const pic = new THREE.Mesh(
      new THREE.PlaneGeometry(0.46, 0.58),
      new THREE.MeshLambertMaterial({ map: tex })
    );
    pic.position.set(x, y, z + faceZ * 0.036);
    pic.rotation.y = faceZ > 0 ? 0 : Math.PI;
    this.group.add(pic);
    // A little picture light so it reads in the gloom
    const lamp = new THREE.PointLight(0xffe9c4, 2.4, 2.8, 1.8);
    lamp.position.set(x, y + 0.45, z + faceZ * 0.35);
    this.group.add(lamp);
  }

  // ------------------------------------------------- the floor / bullpen

  /**
   * The small floor out front. Deliberately near-empty: the coworker's own
   * workstation against the south wall and nothing else, so the staging of
   * the shooting reads clearly from Ravi's desk.
   */
  private buildFloor(): void {
    // Her desk, against the south wall and clear of the sightline
    const dz = Z1 - 0.7;
    this.solid(2.2, 0.72, 0.8, 4.0, 0, dz, this.deskMat, { surface: 'wood', occlude: false }).visible = false;
    this.screen(0.55, 0.35, 4.0, 0.72 + 0.055 + 0.175, dz + 0.16, Math.PI); // back of her desk, facing north
    const d = new THREE.Group();
    this.group.add(d);
    const top = deskModel(2.2, 0.8, 0.72);
    top.position.set(4.0, 0, dz);
    top.rotation.y = Math.PI;
    const keys = keyboardSet();
    // (at the front of it, square to the chair: where the hands on it are)
    keys.position.set(4.15, 0.72, dz - 0.305);
    keys.rotation.y = -0.03;
    const pc = towerCase();
    pc.position.set(4.84, 0, dz);
    pc.rotation.y = Math.PI / 2;
    d.add(top, keys, pc);
    const pap = paperStack(6);
    pap.position.set(4.78, 0.72, dz - 0.08);
    pap.rotation.y = -0.4;
    this.group.add(pap);
    const bin = trashCan();
    bin.position.set(5.35, 0, dz - 0.2);
    this.group.add(bin);
    // Her own DEADBULL, and a couple more knocked over on the floor
    const herCan = sodaCan();
    herCan.position.set(3.15, 0.72, dz - 0.1);
    this.group.add(herCan);
    for (const [x, z] of [[1.4, -2.2], [6.0, 1.6], [-2.4, 1.9]] as const) {
      const c = sodaCan();
      c.position.set(x, 0.05, z);
      c.rotation.z = Math.PI / 2;
      c.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(c);
    }
    // Her chair, rolled back — she stood up when they came through the door
    const chair = officeChair(0.46, new THREE.MeshLambertMaterial({ color: 0x3a3340 }));
    this.coworkerChair = chair;
    chair.position.set(4.15, 0, dz - 0.78);
    chair.rotation.y = Math.PI; // squared up to the desk — she is sitting in it
    this.group.add(chair);

    // EMPLOYEE OF THE MONTH — her portrait, on the wall right above her own
    // desk, so the body on the floor is recognisable as the person in it.
    this.employeePhoto(4.0, 1.95, Z1 - T / 2, -1); // south wall, facing into the room

    // A filing cabinet in the north-east corner, the only bit of cover
    const cab = fileCabinet(0.6, 1.4, 1.0, 3);
    cab.position.set(6.57, 0, Z0 + 0.95); // back flush to the wall face at 6.89
    this.group.add(cab);
    this.solid(0.6, 1.4, 1.0, 6.57, 0, Z0 + 0.95, this.darkMetalMat, { surface: 'metal' }).visible = false;

    // Spilled coffee where she was standing when they came through
    const spill = spilledCoffee();
    spill.position.set(2.3, 0, 0.9);
    this.group.add(spill);
    const chips = chipsBox();
    chips.position.set(5.7, 0, dz - 0.9);
    chips.rotation.z = Math.PI / 2;
    chips.position.y = 0.085;
    this.group.add(chips);
  }

  // -------------------------------------------------------- exit corridor

  private buildCorridor(): void {
    // Corridor walls, leaving the mouth open at x = HALL_X
    this.wallX(HALL_X, X1, HALL_Z0);
    this.wallX(HALL_X, X1, HALL_Z1);
    // East end, either side of the exit doorway
    this.wallZ(HALL_Z0, -0.9, X1);
    this.wallZ(0.9, HALL_Z1, X1);
    this.solid(T, WALL_H - 2.2, 1.8, X1, 2.2, 0, this.wallMat, { collide: false }); // header

    this.waterCooler(9.4, HALL_Z0 + 0.42);

    // The door out — a real leaf in the opening, plus a lit EXIT sign
    const leaf = this.solid(0.1, 2.2, 1.7, X1 - 0.16, 0, 0, this.deskMat, {
      surface: 'wood', occlude: false, collide: false
    });
    leaf.userData.surface = 'wood';
    // (the plain slab is only its middle: the panels and levers are hung on it)
    leaf.geometry = new THREE.BoxGeometry(0.04, 2.19, 1.69);
    const panels = doorLeaf(1.7, 2.2, 0x8a7358);
    panels.position.y = -1.1;
    leaf.add(panels);
    const handle = this.solid(0.06, 0.26, 0.06, X1 - 0.26, 1.0, 0.6, this.darkMetalMat, {
      surface: 'metal', occlude: false, collide: false
    });
    handle.visible = false;
    this.exitDoor.push(leaf, handle);

    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.22, 0.62),
      new THREE.MeshStandardMaterial({ color: 0x1a2a1c, emissive: 0x35ff6a, emissiveIntensity: 1.5 })
    );
    sign.position.set(X1 - 0.4, 2.45, 0);
    this.group.add(sign);
    const signLight = new THREE.PointLight(0x5cff92, 3, 4, 1.8);
    signLight.position.set(X1 - 0.8, 2.3, 0);
    this.group.add(signLight);
  }

  /** Water cooler: base cabinet, spigots, and the blue bottle on top. */
  private waterCooler(x: number, z: number): void {
    this.solid(0.42, 1.02, 0.42, x, 0, z, this.coolerMat, { surface: 'metal', occlude: false }).visible = false;
    const cooler = waterCoolerDetailed();
    cooler.position.set(x, 0, z);
    this.group.add(cooler);
    // Collider covers the bottle too, so you can't walk through it
    this.colliders.push({
      box: new THREE.Box3(
        new THREE.Vector3(x - 0.21, 0, z - 0.21),
        new THREE.Vector3(x + 0.21, 1.51, z + 0.21)
      )
    });
  }

  // ------------------------------------------------------------- lighting

  private buildLighting(): void {
    const g = this.group;
    g.add(new THREE.AmbientLight(0x35404e, 0.9));
    g.add(new THREE.HemisphereLight(0x8794a3, 0x1c1a17, 0.55));

    const addLight = (x: number, z: number, intensity = 8, dist = 11): void => {
      const l = new THREE.PointLight(0xfff2dc, intensity, dist, 1.6);
      l.position.set(x, 2.8, z);
      g.add(l);
      const fix = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 0.07, 0.28),
        new THREE.MeshStandardMaterial({ color: 0x999999, emissive: 0xfff6e0, emissiveIntensity: 1.4 })
      );
      fix.position.set(x, 2.92, z);
      g.add(fix);
      const tray = lightTray(1.2, 0.28);
      tray.position.set(x, 2.92, z);
      g.add(tray);
      // Short canopy up to the tile, so nothing floats
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.045, 0.16), this.darkMetalMat);
      canopy.position.set(x, 2.9775, z);
      g.add(canopy);
    };

    addLight(-6.4, -1.0, 6); // Ravi's office
    addLight(-2.8, 1.0, 6);
    addLight(3.0, -1.4, 8); // over the floor, where it happens
    addLight(3.0, 1.6, 8);
    addLight(11.0, 0, 6, 9); // corridor
    const up = (o: THREE.Object3D, x: number, z: number): void => {
      o.position.set(x, WALL_H, z);
      g.add(o);
    };
    for (const [x, z] of [[-7.6, 1.4], [-4.4, 0.6], [-2.2, -1.6], [1.0, 0.2], [4.9, -0.4], [6.2, 1.9], [9.8, 0], [12.4, 0]] as const) up(sprinklerHead(), x, z);
    for (const [x, z] of [[-5.0, 1.9], [0.6, -1.7], [5.2, 1.2], [12.2, 0.7]] as const) up(smokeDetector(), x, z);
    for (const [x, z] of [[-4.2, -1.9], [1.2, 1.8], [5.4, -1.8], [9.7, -0.8]] as const) up(airDiffuser(), x, z);

    // One dying tube over the corridor, for mood on the walk out
    this.flickering.push(new FlickeringLight(g, new THREE.Vector3(8.6, 2.8, 0), 7, 8));
    const tubeCanopy = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.085, 0.16), this.darkMetalMat);
    tubeCanopy.position.set(8.6, 2.9575, 0); // bridges tube top (2.915) to tile (3.0)
    g.add(tubeCanopy);
  }

  // -------------------------------------------------------------- dressing

  /**
   * The first room anybody sees was white walls and carpet. Everything here
   * goes against a wall: the floor in front of Ravi's glass is kept clear on
   * purpose, so the shooting reads from his desk, and the agent's way in from
   * the side door and the paths he patrols stay as they were.
   */
  private buildDressing(): void {
    const N = Z0 + T / 2; // north wall's inner face
    const S = Z1 - T / 2;
    const W = X0 + T / 2;
    const add = (o: THREE.Object3D, x: number, y: number, z: number, yaw = 0): void => {
      o.position.set(x, y, z);
      o.rotation.y = yaw;
      this.group.add(o);
    };

    // ---- Ravi's office
    // The week's leaderboard on the west wall: his own name at the top of it
    {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 300;
      const g = c.getContext('2d')!;
      g.fillStyle = '#f4f5f2';
      g.fillRect(0, 0, 512, 300);
      g.fillStyle = '#1d3f6e';
      g.fillRect(0, 0, 512, 46);
      g.fillStyle = '#fff';
      g.font = 'bold 28px Arial';
      g.textAlign = 'center';
      g.fillText('TOP CLOSERS — WEEK 48', 256, 33);
      g.textAlign = 'left';
      const rows: [string, string, string][] = [
        ['1.', 'RAVI', '\u2605\u2605\u2605 212'],
        ['2.', 'DESMOND', '\u2605\u2605 140'],
        ['3.', 'PRIYA', '\u2605 131'],
        ['4.', 'GARETH', '97'],
        ['5.', 'NEW GUY', '4']
      ];
      rows.forEach(([n, name, score], i) => {
        const y = 86 + i * 42;
        g.fillStyle = i === 0 ? '#b4281e' : '#1c2a3c';
        g.font = (i === 0 ? 'bold ' : '') + '26px "Comic Sans MS", cursive';
        g.fillText(n, 30, y);
        g.fillText(name, 72, y);
        g.fillText(score, 330, y);
      });
      g.strokeStyle = '#1e7a3a';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(120, 78, 100, 24, -0.04, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#1e7a3a';
      g.font = '18px "Comic Sans MS", cursive';
      g.fillText('marks = sales!! keep them talking', 150, 286);
      add(wallBoard(c, 1.7, 1.0), W + 0.01, 1.55, -0.55, Math.PI / 2);
    }
    // A window behind the desk, blinds down, and the clock over his screen
    add(blindWindow(1.3, 1.25), -7.6, 1.25, N + 0.005, 0);
    add(wallClock(), -2.4, 2.35, N + 0.005, 0);
    // His jacket on the stand by the door, a rug under the desk, a plant in the corner
    add(coatStand(), -1.65, 0, 2.45, 0.4);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-1.85, 0, 2.25), new THREE.Vector3(-1.45, 1.8, 2.65)) });
    add(rug(3.4, 2.2, '#4a2a26', '#241614'), -5.2, 0, -1.4);
    const pot = flowerPot('tall');
    add(pot, W + 0.4, 0, N + 0.4, 1.2);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(W + 0.16, 0, N + 0.16), new THREE.Vector3(W + 0.64, 1.1, N + 0.64)) });
    add(wallArt('thumbsup'), -4.6, 1.75, S - 0.03, Math.PI);

    // ---- The floor out front, round its walls only
    // The copier by the side door, backed to the north wall
    add(printer(), 0.35, 0, N + 0.5, Math.PI);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(-0.05, 0, N), new THREE.Vector3(0.75, 1.2, N + 0.85)) });
    // The calls board over the floor: a wall TV of today's numbers
    {
      const c = document.createElement('canvas');
      c.width = 512;
      c.height = 288;
      const g = c.getContext('2d')!;
      g.fillStyle = '#0b1424';
      g.fillRect(0, 0, 512, 288);
      g.fillStyle = '#e8a33a';
      g.font = 'bold 24px Arial';
      g.fillText('DIAL CENTRAL  ·  FLOOR 1  ·  LIVE', 20, 36);
      g.fillStyle = '#9fb0c8';
      g.font = '18px Arial';
      g.fillText('CALLS TODAY', 20, 82);
      g.fillText('MARKS CONVERTED', 20, 152);
      g.fillText('COMPLAINTS', 290, 82);
      g.fillStyle = '#3aff7a';
      g.font = 'bold 46px Arial';
      g.fillText('1,204', 20, 128);
      g.fillText('37%', 20, 198);
      g.fillStyle = '#ff5941';
      g.fillText('0*', 290, 128);
      g.fillStyle = '#9fb0c8';
      g.font = '12px Arial';
      g.fillText('*none answered', 290, 148);
      // the day's bars
      for (let i = 0; i < 12; i++) {
        const h = 20 + ((i * 37) % 60);
        g.fillStyle = i === 11 ? '#e8a33a' : '#2f6f9e';
        g.fillRect(290 + i * 18, 270 - h, 12, h);
      }
      add(wallBoard(c, 1.2, 0.68, { frame: 0x111111, lit: true, depth: 0.05 }), 0.8, 1.95, S - 0.01, Math.PI);
    }
    // The notice board between the side door and the cabinet
    {
      const c = document.createElement('canvas');
      c.width = 384;
      c.height = 256;
      const g = c.getContext('2d')!;
      g.fillStyle = '#9a6a3e';
      g.fillRect(0, 0, 384, 256);
      for (let i = 0; i < 600; i++) {
        g.fillStyle = 'rgba(60,30,10,' + (Math.random() * 0.25) + ')';
        g.fillRect(Math.random() * 384, Math.random() * 256, 2, 2);
      }
      const notes: [number, number, number, number, string, string][] = [
        [14, 14, 120, 90, '#f4f2ec', 'ROTA'],
        [150, 20, 100, 70, '#f6e27a', 'WHO TOOK\nMY YOGURT'],
        [266, 12, 104, 110, '#f4f2ec', 'FIRE DRILL\nTHURSDAY'],
        [30, 122, 140, 110, '#cfe6f6', 'SCRIPT v9\n"your account\nhas been..."'],
        [196, 112, 80, 70, '#f6c6c6', 'NO\nPERSONAL\nCALLS'],
        [290, 140, 80, 96, '#f6e27a', 'RAVI —\nT&Cs!!']
      ];
      for (const [x, y, w, h, col, text] of notes) {
        g.save();
        g.translate(x + w / 2, y + h / 2);
        g.rotate((Math.random() - 0.5) * 0.12);
        g.fillStyle = col;
        g.fillRect(-w / 2, -h / 2, w, h);
        g.fillStyle = '#222';
        g.font = '13px "Comic Sans MS", cursive';
        text.split('\n').forEach((line, i) => g.fillText(line, -w / 2 + 8, -h / 2 + 22 + i * 17));
        g.fillStyle = '#c62828';
        g.beginPath();
        g.arc(0, -h / 2 + 6, 4, 0, Math.PI * 2);
        g.fill();
        g.restore();
      }
      add(wallBoard(c, 1.2, 0.8, { frame: 0x5a3a20 }), 5.2, 1.55, N + 0.005, 0);
    }
    // A phone on her desk, and a plant that's given up in the corner by the corridor
    const phone = deskPhone();
    add(phone, 3.42, 0.72, Z1 - 0.7 + 0.16, Math.PI + 0.2); // (behind the mouse)
    const dying = flowerPot('dying');
    add(dying, 6.45, 0, S - 0.4, 0.7);
    this.colliders.push({ box: new THREE.Box3(new THREE.Vector3(6.25, 0, S - 0.6), new THREE.Vector3(6.65, 1.0, S - 0.2)) });

    // ---- The corridor out: pictures, the extinguisher, a bin
    const hn = HALL_Z0 + T / 2;
    const hs = HALL_Z1 - T / 2;
    add(wallArt('peaks'), 10.9, 1.7, hn + 0.03, 0);
    add(wallArt('coast'), 12.1, 1.7, hs - 0.03, Math.PI);
    add(fireExtinguisher(), 8.0, 0, hs, Math.PI);
    const bin = trashCan();
    add(bin, 11.6, 0, hn + 0.3);
  }

  // ------------------------------------------------------------ waypoints

  private makeWaypoints(): Waypoint[] {
    const pts: [number, number, number][] = [
      [3.2, 0, 0.4], // 0 where she falls
      [1.4, 0, -1.8], // 1 north-west of the floor
      [1.4, 0, 1.8], // 2 south-west of the floor
      [5.6, 0, -1.8], // 3 north-east
      [5.6, 0, 1.8], // 4 south-east
      [0.2, 0, 0.2], // 5 outside Ravi's doorway
      [8.6, 0, 0], // 6 corridor mouth
      [-3.4, 0, 0.2] // 7 inside Ravi's office
    ];
    const links: [number, number][] = [
      [0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [1, 3], [2, 4], [3, 4],
      [1, 5], [2, 5], [5, 7], [3, 6], [4, 6]
    ];
    const wps: Waypoint[] = pts.map(([x, y, z]) => ({ pos: new THREE.Vector3(x, y, z), links: [] }));
    for (const [a, b] of links) {
      wps[a].links.push(b);
      wps[b].links.push(a);
    }
    return wps;
  }
}
