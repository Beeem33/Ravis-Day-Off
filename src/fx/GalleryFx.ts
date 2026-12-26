import * as THREE from 'three';
import type { AudioManager } from '../core/AudioManager';
import { CameraFX } from '../core/CameraFX';
import type { BalconyData, GalleryLive, TouchKind } from '../environment/BalconyBuilder';
import { escalatorAt, escalatorLength } from '../environment/GalleryProps';
import { labTime } from '../environment/LabKit';
import { heliModel } from '../entities/Helicopter';
import { ElectricArcs } from './ElectricArcs';
import { Beams, Embers, Haze, Motes, Scraps, Sprinklers, pageMaterial, type Beam } from './GalleryBits';
import type { Lamp, LightBudget } from './LightBudget';
import type { ParticleManager } from './ParticleManager';
import { LensWet } from './Slobber';

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);
const smooth = (u: number): number => {
  const v = Math.max(0, Math.min(1, u));
  return v * v * (3 - 2 * v);
};
const ROOF = 9.6;
const RAIL_Z = -1.4;

/** Something letting go under pressure, for a while after it's been holed. */
interface Jet {
  kind: 'steam' | 'powder' | 'water' | 'fizz';
  at: THREE.Vector3;
  dir: THREE.Vector3;
  left: number;
  hiss: number;
}

export interface GalleryFxHost {
  scene: THREE.Scene;
  level: BalconyData;
  particles: ParticleManager;
  audio: AudioManager;
  lamps: LightBudget;
  /** Where Ravi is. */
  player: THREE.Vector3;
}

/**
 * GalleryFx — everything in the atrium that moves on its own, and everything
 * that goes wrong with it once the first of them is over the rail.
 *
 * Before the kick: sun down through the skylight and dust in it, the
 * escalator running with nobody on it, banners stirring, the beacons going
 * round in the haze, a lift that can't shut its doors. After it, down the
 * length of the gallery as he goes: the strip under the rail dying a length
 * at a time, a banner alight, a helicopter over the glass looking for him,
 * the glass coming in, an office across the way going up, a ring light
 * coming down over reception, the sprinklers. And whatever a round finds,
 * whoever's it was, does what it would do.
 */
export class GalleryFx {
  private readonly live: GalleryLive;
  private readonly L: number;
  private t = 0;
  /** Since the kick landed below (-1: it hasn't). */
  private chaos = -1;

  private readonly beams = new Beams(20);
  private readonly shafts: { beam: Beam; k: number; seed: number }[] = [];
  private readonly sweeps: Beam[][] = [];
  private readonly search: Beam;
  private readonly spot: THREE.Mesh;
  private readonly spotMat: THREE.MeshBasicMaterial;
  private readonly spotLamp: THREE.PointLight;
  private readonly spotAt = V(4, -5.4, -8);
  private readonly spotRec: Lamp;
  private readonly officeLamp = new THREE.PointLight(0xff8434, 0, 13, 1.5);

  private readonly motes: Motes;
  private readonly embers = new Embers(220);
  private readonly haze: Haze;
  private readonly pages: Scraps;
  private readonly leaves: Scraps;
  private readonly glass: Scraps;
  private readonly fluff: Scraps;
  private readonly rain: Sprinklers;
  private readonly arcs: ElectricArcs;
  readonly lens = new LensWet();
  private readonly crack: THREE.Mesh;
  private readonly burnt: THREE.Mesh;
  private readonly mats: THREE.Material[] = [];
  private readonly wind = V(0, 0, 0);
  private pageIn = 0.6;
  private leafIn = 2;

  private readonly led: number[] = [];
  private readonly ledDie: number[] = [];
  private readonly doorX: [number, number];
  private doorT = 0;
  private doorHit = false;

  private panelV = 0;
  private panelA = 0;
  private panelDead = 0;
  private neonLeft = 1;
  private neonDying = false;
  private burnT = -1;
  private holeT = -1;
  private officeT = -1;
  private ringT = -1;
  private ringShot = false;
  private ringDone = false;
  private wetT = -1;
  private brown = 0;
  private readonly bases = new Map<Lamp, number>();
  private glitch = 0;
  private deadN = 0;
  private readonly jets: Jet[] = [];
  private readonly spent = new Set<object>();
  private readonly stamp = new Map<object, number>();
  private gustK = 0;

  private readonly heli: ReturnType<typeof heliModel>;
  private heliT = -1;
  private heliSound: { setDistance(m: number): void; stop(): void } | null = null;
  private lensIn = 0;
  private crackle = 0;

  constructor(private readonly h: GalleryFxHost) {
    const { scene, level } = h;
    const live = (this.live = level.live);
    const L = (this.L = level.lowerY);
    const floorAt = (p: THREE.Vector3): number => (p.y > -0.35 && (p.z > RAIL_Z || p.z < -14) ? 0 : L);

    // The sun, in shafts down through the glazing bars, all the one way
    for (const [x, z, w, k] of [[-3.2, -9.2, 0.8, 0.11], [0.6, -5.0, 1.0, 0.13], [4.4, -10.6, 0.75, 0.12], [8.1, -6.6, 1.15, 0.16], [11.4, -4.4, 0.7, 0.1], [14.6, -9.8, 1.1, 0.14], [18.9, -7.4, 1.25, 0.16], [21.6, -11.2, 0.8, 0.1]]) {
      const beam = this.beams.add(V(x + 1.0, ROOF - 0.35, z - 0.4), V(x - 1.6, L + 0.1, z + 0.9), w * 0.8, w * 1.5, 0xffe9c0, k);
      this.shafts.push({ beam, k, seed: x * 1.7 });
    }
    // The beacons: two arms of red light each, going round
    for (const s of level.strobes) {
      const p = s.light.position;
      this.sweeps.push([0, 1].map(() => this.beams.add(p, p, 0.05, 0.9, 0xff2a14, 0)));
    }
    this.search = this.beams.add(V(0, 0, 0), V(0, 0, 0), 0.22, 1.7, 0xdcebff, 0);
    scene.add(this.beams.mesh);

    this.motes = new Motes(new THREE.Box3(V(-7, L, -13.5), V(24, 7.5, 1.6)), 760);
    this.haze = new Haze(-7, 24, -19, -1.6, [L + 2.3, L + 3.9]);
    level.fires.slice(0, 2).forEach((f, i) => this.haze.u.uHot.value[i].set(f.at.x, f.at.z, f.size > 0.6 ? 0.9 : 0.4));
    scene.add(this.motes.points, this.embers.points, this.haze.mesh);

    const page = pageMaterial();
    const leaf = new THREE.MeshLambertMaterial({ color: 0x4c8a34, side: THREE.DoubleSide });
    const shard = new THREE.MeshPhongMaterial({ color: 0x8fb6bc, specular: 0xffffff, shininess: 140, transparent: true, opacity: 0.58, side: THREE.DoubleSide, depthWrite: false });
    const wool = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
    this.mats.push(page, leaf, shard, wool);
    const pageGeo = new THREE.PlaneGeometry(0.2, 0.28, 2, 3);
    {
      // Never quite flat, a page
      const p = pageGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, 0.012 * Math.sin(p.getY(i) * 11) + p.getX(i) * p.getX(i) * 0.9);
      pageGeo.computeVertexNormals();
    }
    const leafGeo = new THREE.CircleGeometry(0.05, 6).scale(0.55, 1.3, 1);
    const tri = new THREE.CircleGeometry(0.075, 3).scale(0.8, 1.35, 1);
    this.pages = new Scraps(pageGeo, page, 110, 0.75, floorAt);
    this.leaves = new Scraps(leafGeo, leaf, 90, 0.9, floorAt);
    this.fluff = new Scraps(new THREE.IcosahedronGeometry(0.035, 0), wool, 60, 1.1, floorAt, 0);
    this.glass = new Scraps(tri, shard, 150, 0, floorAt, -Math.PI / 2, (p, v) => {
      if (Math.random() < 0.25 && v > 3) this.h.audio.canClatter(p.distanceTo(this.h.player) + 6);
    });
    this.glass.mesh.renderOrder = 4;
    scene.add(this.pages.mesh, this.leaves.mesh, this.fluff.mesh, this.glass.mesh);

    // The sprinklers at the far end of the gallery; what's left of the hanging light arcs in the water under it
    this.rain = new Sprinklers([V(13, 3.13, 0.9), V(17, 3.13, 0.9), V(21, 3.13, 0.9)], 0, { x0: 11.4, x1: 22.9, z0: -1.3, z1: 1.76 });
    scene.add(this.rain.pool, this.rain.rain, this.rain.splash);
    this.arcs = new ElectricArcs(scene, 4);
    scene.add(this.lens.mesh);

    // The searchlight: where it falls, and what it throws about where it does
    this.spotMat = new THREE.MeshBasicMaterial({ map: discTex(), color: 0xe4f0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    this.spot = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 5.2).rotateX(-Math.PI / 2), this.spotMat);
    this.spot.renderOrder = 3;
    this.spot.visible = false;
    scene.add(this.spot);
    this.spotLamp = new THREE.PointLight(0xe0ecff, 0, 11, 1.5);
    this.spotLamp.userData.priority = 30;
    this.spotRec = { src: this.spotLamp, pos: V(0, -5, 0), tag: 0 };
    h.lamps.lamps.push(this.spotRec);
    // (what flickers for its own reasons isn't on that circuit)
    const own = new Set<THREE.PointLight>([this.spotLamp, ...level.strobes.map((s) => s.light), ...level.fires.map((f) => f.light)]);
    for (const l of h.lamps.lamps) if (!own.has(l.src)) this.bases.set(l, l.src.intensity);
    this.officeLamp.userData.priority = 12;
    h.lamps.lamps.push({ src: this.officeLamp, pos: V(6, 1.7, -16.6), tag: 0 });

    this.crack = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: crackTex(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -5 })
    );
    this.crack.visible = false;
    this.crack.renderOrder = 2;
    this.burnt = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 2.7), new THREE.MeshBasicMaterial({ map: burntTex(), transparent: true, depthWrite: false }));
    this.burnt.position.set(6, 1.28, -19.62);
    this.burnt.visible = false;
    scene.add(this.crack, this.burnt);

    this.heli = heliModel();
    this.heli.group.visible = false;
    this.heli.group.rotation.order = 'YXZ';
    scene.add(this.heli.group);

    this.doorX = [live.liftDoors[0].position.x, live.liftDoors[1].position.x];
    for (let i = 0; i < live.led.count; i++) {
      this.led.push(1);
      this.ledDie.push(-1);
    }
    // One length of it was never right
    this.led[8] = 0.55;
    this.placeSteps();
  }

  // -------------------------------------------------------------- set pieces

  /** Both boots in his back: the glass and the rail over it go, and the light in it. */
  kick(at: THREE.Vector3, fwd: THREE.Vector3): void {
    this.killLed(3, 0.02);
    for (const i of [2, 4]) this.ledDie[i] = 0.9;
    const c = V(at.x, 0.8, RAIL_Z - 0.05);
    for (let i = 0; i < 54; i++) this.glass.spawn(c.x + rnd(-0.9, 0.9), rnd(0.15, 1.05), c.z, fwd.x * 4 + rnd(-1.8, 1.8), rnd(-0.4, 2.8), fwd.z * rnd(2.2, 6.4), rnd(0.5, 1.5));
    for (let i = 0; i < 9; i++) this.pages.spawn(c.x + rnd(-0.8, 0.8), 0.2, -0.7 + rnd(-0.4, 0.6), rnd(-1.2, 1.2), rnd(1, 2.4), rnd(-3.2, -1));
    this.h.particles.electricSparks(V(-0.95, 1.06, RAIL_Z), 12);
    this.h.particles.electricSparks(V(0.95, 1.06, RAIL_Z), 12);
    this.h.audio.electricCrackle(2);
    this.gustK = Math.max(this.gustK, 0.6);
  }

  /** On the stone, at the bottom of it. */
  landed(at: THREE.Vector3): void {
    const p = V(at.x, this.L, at.z);
    this.chaos = 0;
    this.crack.position.set(p.x, this.L + 0.007, p.z);
    this.crack.rotation.y = Math.random() * 6;
    this.crack.visible = true;
    this.h.particles.dust(p.clone().setY(this.L + 0.05), 3.4, 1.5);
    this.pages.gust(p, 5, 4);
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * 6.28;
      const s = rnd(1.2, 4);
      this.pages.spawn(p.x + Math.cos(a) * 0.5, this.L + 0.15, p.z + Math.sin(a) * 0.5, Math.cos(a) * s, rnd(2.4, 6), Math.sin(a) * s);
    }
    this.glass.gust(p, 3, 3);
    this.brownOut(0.5);
    this.glitch = 1;
    CameraFX.jolt(0.45);
  }

  /** The lights all over the place going down and coming back. */
  private brownOut(s: number): void {
    this.brown = Math.max(this.brown, s);
  }

  private killLed(i: number, after = 0): void {
    if (this.led[i] <= 0 || this.ledDie[i] >= 0) return;
    this.ledDie[i] = after;
  }

  /** The pane over the middle of the place comes in, all of it. */
  private breakSkylight(): void {
    this.holeT = 0;
    const { hole, holeAt } = this.live;
    for (const c of hole.children) c.visible = c.name !== 'whole';
    for (let i = 0; i < 76; i++) this.glass.spawn(holeAt.x + rnd(-1.1, 1.1), holeAt.y - rnd(0, 0.9), holeAt.z + rnd(-1.4, 1.4), rnd(-1.4, 1.4), rnd(-3, 0.6), rnd(-1.2, 2.2), rnd(0.9, 3.2));
    this.h.particles.glassShards(holeAt.clone().setY(ROOF - 0.4), V(0, -1, 0), this.L);
    this.h.audio.glassShatter(holeAt.distanceTo(this.h.player) * 0.5);
    this.gustK = 1;
    CameraFX.jolt(0.3);
  }

  /** Across the way: one of the offices goes up. */
  private blowOffice(): void {
    this.officeT = 0;
    const at = V(6, 1.3, -19.2);
    this.h.particles.blast(at, V(0, 0.12, 1), 3.4, 0, 3.1);
    this.h.particles.explosion(V(6, 1.2, -18.2), 2.2);
    this.burnt.visible = true;
    for (let i = 0; i < 40; i++) this.glass.spawn(6 + rnd(-2, 2), rnd(0.3, 2.4), -18.9, rnd(-3, 3), rnd(0, 3.4), rnd(3, 7.4), rnd(0.8, 2));
    for (let i = 0; i < 24; i++) this.pages.spawn(6 + rnd(-1.6, 1.6), rnd(0.5, 2.2), -18, rnd(-4, 4), rnd(1, 5), rnd(3, 9));
    for (let i = 0; i < 70; i++) this.embers.spawn(6 + rnd(-1.8, 1.8), rnd(0.3, 2.4), rnd(-18.4, -15), rnd(0.5, 2.4), 5);
    this.haze.u.uHot.value[2].set(6, -16.5, 0.7);
    this.h.audio.explosion(19);
    this.brownOut(1.1);
    this.glitch = 1;
    this.gustK = 1;
    CameraFX.jolt(0.8);
    this.live.banners.uniforms.uT.value += 0.4;
  }

  /** One of the cables lets go of the big ring over reception. */
  private dropRing(): void {
    if (this.ringT >= 0) return;
    this.ringT = 0;
    const p = this.ringPoint(0);
    this.h.particles.sparks(p, V(0.2, 0.6, 1), 26, this.L);
    this.h.particles.electricSparks(p, 14);
    this.h.audio.ricochet(8);
    this.h.audio.electricCrackle(8);
  }

  private ringPoint(a: number): THREE.Vector3 {
    this.live.ringBody.updateWorldMatrix(true, false);
    return this.live.ringBody.localToWorld(V(Math.cos(a) * this.live.ringR, 0.05, Math.sin(a) * this.live.ringR));
  }

  // ------------------------------------------------------------ what's hit

  /**
   * A round into something of the gallery's: it does what it would do. True
   * if that's all there is to see of it (no hole, no chips).
   */
  hit(point: THREE.Vector3, normal: THREE.Vector3, dir: THREE.Vector3): boolean {
    const S = this.live.screenAt;
    if (Math.abs(point.z - S.z) < 0.1 && Math.abs(point.x - S.x) < 3.6 && Math.abs(point.y - S.y) < 1.35) {
      this.live.screen.uDead.value[this.deadN++ % 10].set(point.x - S.x + 3.6, point.y - S.y + 1.35, rnd(0.3, 0.62));
      this.glitch = 1;
      this.h.particles.electricSparks(point, 14);
      this.h.particles.sparks(point, normal, 10, this.L);
      this.h.audio.electricCrackle(point.distanceTo(this.h.player));
      return true;
    }
    for (const f of this.live.touch) {
      if (f.box.distanceToPoint(point) > 0.07) continue;
      return this.touched(f.kind, f, point, normal, dir);
    }
    return false;
  }

  private touched(kind: TouchKind, f: { at: THREE.Vector3; box: THREE.Box3 }, p: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3): boolean {
    const { particles, audio } = this.h;
    const dist = p.distanceTo(this.h.player);
    const floor = p.y > -0.2 ? 0 : this.L;
    const first = !this.spent.has(f);
    // (a burst into the one thing: it answers, but not every round of it)
    const since = this.t - (this.stamp.get(f) ?? -9);
    this.stamp.set(f, this.t);
    const zap = (k: number): void => {
      particles.electricSparks(p, k);
      if (since > 0.12) audio.electricCrackle(dist);
    };
    const jet = (kind2: Jet['kind'], secs: number, d = n.clone().addScaledVector(V(0, 1, 0), 0.35)): void => {
      if (this.jets.length > 7) this.jets.shift();
      this.jets.push({ kind: kind2, at: p.clone().addScaledVector(n, 0.03), dir: d.normalize(), left: secs, hiss: 0 });
    };
    switch (kind) {
      case 'espresso':
        if (first) jet('steam', 4.5);
        zap(8);
        particles.sparks(p, n, 8, floor);
        this.spent.add(f);
        return false;
      case 'fridge':
        jet('fizz', 1.1, n.clone().add(V(rnd(-0.5, 0.5), rnd(-0.1, 0.6), rnd(-0.5, 0.5))));
        this.burstGlass(p, n, 8);
        if (since > 0.2) audio.glassPunch(dist);
        audio.canClatter(dist);
        return false;
      case 'extinguisher':
        if (first) {
          jet('powder', 3.4, V(rnd(-0.4, 0.4), 0.45, n.z < 0 ? -1 : 1));
          audio.steamHiss(dist);
        }
        this.spent.add(f);
        particles.sparks(p, n, 8, floor);
        return false;
      case 'hose':
      case 'riser':
        jet('water', kind === 'hose' ? 6 : 9, n.clone().add(V(rnd(-0.25, 0.25), 0.15, 0)));
        audio.steamHiss(dist);
        return false;
      case 'screen':
      case 'tablet':
        zap(12);
        this.burstGlass(p, n, 5);
        if (since > 0.2) audio.glassPunch(dist);
        return false;
      case 'ring':
        particles.sparks(p, V(0, -0.3, 1), 14, this.L);
        zap(8);
        if (p.x > 10) this.ringShot = true;
        this.brownOut(0.15);
        return true;
      case 'lamp':
        if (first) {
          this.burstGlass(p, n, 9);
          audio.glassPunch(dist);
        }
        this.spent.add(f);
        zap(9);
        return true;
      case 'neon':
        this.neonDying = true;
        zap(16);
        this.burstGlass(p, n, 8);
        audio.glassPunch(dist);
        return true;
      case 'panel':
        this.panelV += 2.6 * (dir.z > 0 ? 1 : -1);
        this.panelDead = Math.min(3, this.panelDead + 1);
        particles.sparks(p, V(0, -1, 0), 16, 0);
        zap(14);
        return true;
      case 'led': {
        const i = Math.round((p.x + 6) / 2);
        if (i >= 0 && i < this.led.length) this.killLed(i);
        particles.sparks(p, n, 10, 0);
        zap(6);
        return false;
      }
      case 'tree':
      case 'plant': {
        const c = new THREE.Color();
        for (let i = 0; i < (kind === 'tree' ? 11 : 7); i++)
          this.leaves.spawn(p.x + rnd(-0.3, 0.3), p.y + rnd(-0.2, 0.2), p.z + rnd(-0.3, 0.3), dir.x * 1.6 + rnd(-1.4, 1.4), rnd(0, 2), dir.z * 1.6 + rnd(-1.4, 1.4), rnd(0.8, 1.7), c.setHSL(rnd(0.24, 0.33), 0.5, rnd(0.45, 0.8)));
        this.live.leaves.uGust.value = 1;
        return true;
      }
      case 'sofa': {
        const c = new THREE.Color();
        for (let i = 0; i < 8; i++) this.fluff.spawn(p.x, p.y, p.z, n.x * 1.5 + rnd(-1, 1), rnd(1, 2.8), n.z * 1.5 + rnd(-1, 1), rnd(0.6, 1.7), c.setScalar(rnd(0.75, 1)));
        particles.bulletDust(p, n, 0xd8cdb8);
        return true;
      }
      case 'pastry': {
        const c = new THREE.Color();
        for (let i = 0; i < 9; i++) this.fluff.spawn(p.x, p.y, p.z, n.x * 1.4 + rnd(-1.2, 1.2), rnd(0.8, 2.6), n.z * 1.4 + rnd(-1.2, 1.2), rnd(0.35, 0.9), c.setHSL(rnd(0.07, 0.11), 0.6, rnd(0.4, 0.62)));
        this.burstGlass(p, n, 6);
        if (since > 0.2) audio.glassPunch(dist);
        return true;
      }
      default:
        return false;
    }
  }

  /** A mug, a plate: thrown, and where it got to. */
  smash(p: THREE.Vector3): void {
    const c = new THREE.Color();
    for (let i = 0; i < 8; i++) this.fluff.spawn(p.x, p.y, p.z, rnd(-2, 2), rnd(0.5, 3), rnd(-2, 2), rnd(0.5, 1.1), c.setScalar(rnd(0.85, 1)));
    this.h.audio.glassPunch(p.distanceTo(this.h.player));
  }

  private burstGlass(p: THREE.Vector3, n: THREE.Vector3, k: number): void {
    for (let i = 0; i < k; i++) this.glass.spawn(p.x, p.y, p.z, n.x * 2 + rnd(-1.4, 1.4), rnd(0, 2.2), n.z * 2 + rnd(-1.4, 1.4), rnd(0.35, 0.8));
  }

  // ------------------------------------------------------------------ frame

  /** `dt` on the level's clock; `real` on his own (the lens is his eyes). */
  update(dt: number, real: number): void {
    this.t += dt;
    labTime.value += dt;
    const t = this.t;
    const p = this.h.player;
    const { live, L } = this;
    if (this.chaos >= 0) this.chaos += dt;
    const c = this.chaos;

    // What sets off what: how far along he's got, or how long he's stood about
    if (c >= 0) {
      if (this.burnT < 0 && c > 0.7) this.burnT = 0;
      if (this.heliT < 0 && c > 0.9) this.arrive();
      if (this.holeT < 0 && c > 2.2 && (p.x > 2.6 || c > 6)) this.breakSkylight();
      if (this.officeT < 0 && c > 3 && (p.x > 5.6 || c > 9.5)) this.blowOffice();
      if (this.ringT < 0 && (this.ringShot || (c > 3.6 && (p.x > 9.2 || c > 13)))) this.dropRing();
      if (this.wetT < 0 && c > 4 && (p.x > 10.6 || c > 16)) {
        this.wetT = 0;
        this.rain.on = true;
        this.h.audio.steamHiss(4);
      }
    }

    // Air: a stir of it always, a push now and then from whatever's just gone off or come over
    this.gustK = Math.max(0, this.gustK - dt * 0.45);
    const over = this.heliNear();
    this.wind.set(Math.sin(t * 0.31) * 0.25 + over * Math.sin(t * 1.9) * 1.1, 0, Math.cos(t * 0.23) * 0.2 + this.gustK * 1.6 + over * Math.cos(t * 1.4) * 0.9);

    this.updateLight(dt, over);
    this.updateHeli(dt, p);
    this.updateThings(dt);
    this.updateFalls(dt);

    // Pages off the floors above, leaves off the tree
    if ((this.pageIn -= dt) <= 0) {
      this.pageIn = c >= 0 ? rnd(0.18, 0.7) : rnd(0.9, 2.2);
      this.pages.spawn(rnd(-5, 22), rnd(4, 8.4), rnd(-12.5, -3), rnd(-0.5, 0.5), 0, rnd(-0.5, 0.5));
    }
    if ((this.leafIn -= dt) <= 0) {
      this.leafIn = c >= 0 ? rnd(0.3, 1.2) : rnd(1.5, 4);
      const q = live.treeAt;
      this.leaves.spawn(q.x + rnd(-1.6, 1.6), q.y + rnd(-0.6, 0.6), q.z + rnd(-1.6, 1.6), 0, 0, 0, rnd(0.8, 1.5));
    }
    if (over > 0.4 && Math.random() < dt * 2.5) this.pages.gust(V(this.spotAt.x + rnd(-3, 3), L, this.spotAt.z + rnd(-2, 2)), 3.2, 1.8);
    for (const s of [this.pages, this.leaves, this.fluff, this.glass]) s.update(dt, this.wind);

    // Off the fires
    for (const f of this.h.level.fires) if (Math.random() < dt * 9 * f.size) this.embers.spawn(f.at.x + rnd(-0.4, 0.4), f.at.y + 0.4, f.at.z + rnd(-0.3, 0.3), 1.5);
    this.embers.update(dt, this.wind);
    this.motes.u.uT.value += dt;
    this.motes.u.uWind.value.addScaledVector(this.wind, dt * 0.25);
    this.haze.u.uT.value += dt * (1 + over * 4);
    this.haze.u.uK.value += ((c >= 0 ? 0.5 : 0.26) - this.haze.u.uK.value) * Math.min(1, dt * 0.35);

    this.updateJets(dt);
    this.updateWater(dt, real);
    this.beams.update(dt);
  }

  private updateLight(dt: number, over: number): void {
    const { live } = this;
    const t = this.t;
    // Cloud going over: the sun comes and goes, and something with a rotor on it chops it up
    live.sky.offset.set(t * 0.0035, t * 0.0016);
    const cloud = 0.62 + 0.38 * Math.sin(t * 0.21 + Math.sin(t * 0.083) * 2);
    const chop = 1 - over * (0.3 + 0.18 * Math.sin(t * 52));
    live.sunlight.opacity = 0.24 * cloud * chop;
    for (const s of this.shafts) s.beam.k = 2.1 * s.k * (0.45 + 0.55 * cloud) * (0.8 + 0.2 * Math.sin(t * 0.4 + s.seed)) * chop;

    // The beacons: their lamps come up as an arm of the light comes by
    this.h.level.strobes.forEach((s, i) => {
      const a = t * 3.6 + s.phase * 6.28;
      const at = s.light.position;
      const [b0, b1] = this.sweeps[i];
      [b0, b1].forEach((b, j) => {
        const q = a + j * Math.PI;
        const x = Math.cos(q);
        const z = Math.sin(q);
        // Not into the wall it's on
        const into = at.x < -6 ? -x : at.x > 23 ? x : at.z > RAIL_Z - 0.2 ? z : at.z < -13 ? -z : -1;
        b.k = 0.3 * smooth((0.25 - into) / 0.4);
        b.a.copy(at);
        b.b.set(at.x + x * 5.4, at.y - 0.25, at.z + z * 5.4);
      });
      const facing = Math.max(0, Math.cos(2 * (a - Math.PI / 4)));
      s.light.intensity = 1.2 + 7.5 * facing ** 5;
      s.mat.color.setRGB(0.3 + facing ** 5 * 1.4, 0.02 + facing ** 5 * 0.25, 0.015 + facing ** 5 * 0.14);
    });

    // The strip under the rail, dying a length at a time
    const col = new THREE.Color();
    for (let i = 0; i < this.led.length; i++) {
      if (this.ledDie[i] >= 0) {
        this.ledDie[i] -= dt;
        if (this.ledDie[i] < 0) {
          this.led[i] = 0;
          this.ledDie[i] = -1;
          const x = -6 + i * 2 + rnd(-0.8, 0.8);
          this.h.particles.electricSparks(V(x, 1.06, RAIL_Z), 9);
          this.h.audio.electricCrackle(V(x, 1, RAIL_Z).distanceTo(this.h.player));
          // It takes the next one with it, sometimes
          if (this.chaos >= 0 && i + 1 < this.led.length && Math.random() < 0.6) this.killLed(i + 1, rnd(0.4, 2.4));
        }
      }
      const dying = this.ledDie[i] >= 0 && this.ledDie[i] < 0.7 ? (Math.random() < 0.5 ? 0.1 : 0.9) : 1;
      const bad = i === 8 ? (Math.sin(t * 31) * Math.sin(t * 7.3) > -0.2 ? 1 : 0.25) : 1;
      const k = this.led[i] * dying * bad * (this.brown > 0 ? 0.5 + 0.5 * Math.random() : 1);
      live.led.setColorAt(i, col.setRGB(0.02 + 0.98 * k, 0.018 + 0.72 * k, 0.016 + 0.4 * k));
    }
    if (live.led.instanceColor) live.led.instanceColor.needsUpdate = true;

    // Everything on the ceiling, when the supply dips
    if (this.brown > 0) {
      this.brown -= dt;
      const k = this.brown <= 0 ? 1 : Math.sin(t * 41) * Math.sin(t * 17) > 0.1 ? 0.95 : 0.22;
      for (const [l, v] of this.bases) l.src.intensity = v * k;
    }

    // The screen, tearing worse the worse things get
    this.glitch = Math.max(this.chaos >= 0 ? 0.22 : 0.05, this.glitch - dt * 0.7);
    live.screen.uScr.value += dt;
    live.screen.uGlitch.value = Math.min(1, this.glitch + (Math.sin(t * 0.7) * Math.sin(t * 2.9) > 0.72 ? 0.5 : 0));

    // The neon
    if (this.neonDying) this.neonLeft = Math.max(0, this.neonLeft - dt * 0.55);
    const buzz = Math.sin(t * 23) * Math.sin(t * 3.1) * Math.sin(t * 0.9) > 0.42 ? 0.45 : 1;
    const n = this.neonDying ? (this.neonLeft > 0 && Math.random() < 0.55 * this.neonLeft ? 1.1 : 0.05) : buzz;
    live.neon.color.setRGB(n, 0.2 * n * n, 0.045 * n);
  }

  private placeSteps(): void {
    const { steps, stepShape, stepFoot } = this.live;
    const len = escalatorLength(stepShape);
    const m = new THREE.Matrix4();
    for (let i = 0; i < steps.count; i++) {
      const [a, y] = escalatorAt(stepShape, (((i * 0.4 + this.t * 0.5) % len) + len) % len);
      steps.setMatrixAt(i, m.makeTranslation(stepFoot.x, stepFoot.y + y, stepFoot.z - a));
    }
    steps.instanceMatrix.needsUpdate = true;
  }

  private updateThings(dt: number): void {
    const { live } = this;
    const { particles, audio } = this.h;
    const t = this.t;
    this.placeSteps();
    live.banners.uniforms.uT.value += dt * (1 + this.gustK * 2.5 + this.heliNear() * 1.6);
    live.leaves.uT.value += dt * (1 + this.gustK * 2);
    live.leaves.uGust.value = Math.max(this.gustK, this.heliNear() * 0.8, live.leaves.uGust.value - dt * 0.9);

    // The lift: it tries, it meets the suitcase, it thinks better of it
    this.doorT = (this.doorT + dt) % 5.2;
    const d = this.doorT;
    const wide = 0.6;
    const tight = 0.33;
    let open = wide;
    if (d < 1.9) open = wide;
    else if (d < 3.1) open = wide - (wide - tight) * smooth((d - 1.9) / 1.2);
    else if (d < 3.7) open = tight + Math.abs(Math.sin((d - 3.1) * 26)) * 0.028 * (1 - (d - 3.1) / 0.6);
    else open = tight + (wide - tight) * smooth((d - 3.7) / 0.9);
    if (d > 3.1 && d < 3.7 && !this.doorHit) {
      this.doorHit = true;
      if (live.liftAt.distanceTo(this.h.player) < 26) audio.canClatter(20);
    } else if (d < 1) this.doorHit = false;
    live.liftDoors[0].position.x = this.doorX[0] - open;
    live.liftDoors[1].position.x = this.doorX[1] + open;

    // The light that's come out of the ceiling, on its last wire
    this.panelV += (-this.panelA * 11 - this.panelV * 0.7) * dt + this.gustK * Math.sin(t * 3) * dt * 1.4;
    this.panelA = THREE.MathUtils.clamp(this.panelA + this.panelV * dt, -0.55, 0.55);
    live.panel.rotation.set(this.panelA * 0.8, 0, Math.sin(t * 1.15) * 0.03 + this.panelA * 0.35);
    const alive = this.panelDead >= 3 ? 0 : Math.sin(t * 19) * Math.sin(t * 5.7) > 0.55 - this.panelDead * 0.4 ? 0.12 : 1;
    live.panelGlow.color.setRGB(alive, alive * 0.95, alive * 0.84);
    if (this.panelDead < 3 && Math.random() < dt * (this.wetT >= 0 ? 2.2 : 0.8)) {
      particles.electricSparks(this.h.level.sparkAt, this.wetT >= 0 ? 14 : 8);
      if (this.wetT >= 0) particles.sparks(this.h.level.sparkAt, V(0, -1, 0), 12, 0);
    }

    // The banner that's caught: from the foot of it up
    if (this.burnT >= 0 && this.burnT < 1.25) {
      this.burnT += dt / 15;
      const u = live.banners.uniforms;
      u.uBurn.value = Math.min(1, this.burnT);
      const b = live.banners.at[u.uWho.value];
      const y = b.foot.y + b.h * Math.min(1, this.burnT * 1.3 - 0.1);
      if (this.burnT < 0.9) {
        for (let i = 0; i < 2; i++) if (Math.random() < dt * 34) this.embers.spawn(b.foot.x + rnd(-0.6, 0.6), y, b.foot.z + rnd(-0.1, 0.2), 1.1);
        if (y > b.foot.y) for (const s of [-0.42, 0, 0.42]) if (Math.random() < 0.55) particles.fire(V(b.foot.x + s + rnd(-0.12, 0.12), y - 0.08, b.foot.z + 0.05), 0.34, 0.7);
        if (Math.random() < dt * 2.4) particles.smokeColumn(V(b.foot.x, y + 0.5, b.foot.z), 0.5, 0.8);
      }
    }
    // The office across the way, still going
    if (this.officeT >= 0) {
      this.officeT += dt;
      const k = Math.max(0.35, 1 - this.officeT * 0.05);
      this.officeLamp.intensity = (this.officeT < 0.35 ? 60 * (1 - this.officeT / 0.35) : 0) + 13 * k * (0.8 + 0.25 * Math.sin(t * 13) * Math.sin(t * 7.1));
      for (const [x, y] of [[4.6, 0.4], [6.2, 0.3], [7.5, 0.5]]) if (Math.random() < 0.6) particles.fire(V(x + rnd(-0.3, 0.3), y, -19.2), 0.95 * k, 0.8);
      if (Math.random() < dt * 2.5) particles.smokeColumn(V(6, 2.3, -18.2), 0.75, 1);
      if (Math.random() < dt * 14) this.embers.spawn(6 + rnd(-2, 2), rnd(0.8, 2.4), -18.6, 1.4);
    }
    if (this.crackle > 0) this.crackle -= dt;
    else if (this.officeT >= 0 || this.burnT >= 0) {
      this.crackle = rnd(0.25, 0.7);
      audio.fireCrackle(14);
    }
  }

  /** The ring, on its way down. */
  private updateFalls(dt: number): void {
    const { live, L } = this;
    const { particles, audio } = this.h;
    const t = this.t;
    if (this.ringT < 0) {
      live.ring.rotation.set(Math.sin(t * 0.53) * 0.012 + this.gustK * Math.sin(t * 1.7) * 0.03, 0, Math.cos(t * 0.47) * 0.012);
      live.ringCables.rotation.copy(live.ring.rotation);
      return;
    }
    this.ringT += dt;
    const HANG = 1.15;
    const r = this.ringT;
    const body = live.ringBody;
    if (r < HANG) {
      // One cable gone: it drops on that side, swings on the other two, spitting
      const k = 1 - Math.exp(-r * 7) * Math.cos(r * 12);
      body.rotation.set(-0.12 * k, 0, -0.52 * k, 'YXZ');
      live.ring.rotation.set(Math.sin(r * 4.6) * 0.07, 0, Math.sin(r * 3.8) * 0.13);
      live.ringCables.rotation.copy(live.ring.rotation);
      const f = Math.random() < 0.6 ? 1 : 0.12;
      live.ringGlow.color.setRGB(f, f * 0.94, f * 0.8);
      if (Math.random() < dt * 14) particles.electricSparks(this.ringPoint(rnd(-0.5, 0.5)), 8);
      return;
    }
    // Then all of it
    live.ringCables.rotation.set(Math.sin(r * 2.6) * 0.16 * Math.exp(-(r - HANG) * 0.4), 0, Math.cos(r * 2.2) * 0.2 * Math.exp(-(r - HANG) * 0.4));
    if (this.ringDone) return;
    const from = live.ring.position.y - live.ringDrop;
    const u = r - HANG;
    // Across the front of the desk: its back edge up on the top, its front on the stone among the ropes
    const rest = V(live.ring2At.x + 10, L + 0.65, -6.2);
    const y = from - 0.5 * 10.5 * u * u;
    const k = Math.min(1, u / Math.sqrt((2 * (from - rest.y)) / 10.5));
    if (y > rest.y) {
      live.ring.rotation.set(0, 0, 0);
      live.ring.position.set(rest.x, live.ring.position.y, THREE.MathUtils.lerp(-7.8, rest.z, k));
      body.position.y = y - live.ring.position.y;
      body.rotation.set(-0.12 + 0.61 * k, 0, -0.52 * (1 - k), 'YXZ');
      live.ringGlow.color.setRGB(0.8, 0.7, 0.55);
      return;
    }
    this.ringDone = true;
    live.ring.rotation.set(0, 0, 0);
    live.ring.position.set(rest.x, live.ring.position.y, rest.z);
    body.position.y = rest.y - live.ring.position.y;
    body.rotation.set(0.49, 0, 0.03, 'YXZ');
    live.ringGlow.color.setRGB(0.02, 0.02, 0.02);
    for (const f of live.touch) if (f.kind === 'ring' && f.at.x > 10) f.box.makeEmpty();
    for (let i = 0; i < 9; i++) {
      const q = this.ringPoint((i / 9) * 6.28);
      particles.sparks(q, V(rnd(-0.6, 0.6), 0.9, rnd(-0.2, 1)), 12, L);
      if (i % 3 === 0) particles.electricSparks(q, 14);
    }
    particles.dust(V(rest.x, L + 0.05, rest.z), 2.8, 1.2);
    for (let i = 0; i < 40; i++) {
      const q = this.ringPoint(Math.random() * 6.28);
      this.glass.spawn(q.x, q.y + 0.1, q.z, rnd(-3, 3), rnd(1, 4.5), rnd(-2, 4), rnd(0.4, 1.3));
    }
    for (let i = 0; i < 16; i++) this.pages.spawn(rest.x + rnd(-1.6, 1.6), L + 1.2, -7.2 + rnd(-0.4, 0.6), rnd(-2, 2), rnd(1.5, 4.5), rnd(-1, 3));
    const far = rest.distanceTo(this.h.player);
    audio.towerCollapse(far * 2.2);
    audio.glassShatter(far * 0.7);
    this.brownOut(0.7);
    CameraFX.jolt(0.55);
  }

  // ----------------------------------------------------------- the helicopter

  private arrive(): void {
    this.heliT = 0;
    this.heli.group.visible = true;
    this.spot.visible = true;
    this.heliSound = this.h.audio.heliLoop();
    this.heliSound.setDistance(120);
  }

  /** How much of it is right overhead, 0..1. */
  private heliNear(): number {
    if (this.heliT < 0) return 0;
    const g = this.heli.group.position;
    return smooth((this.heliT - 0.4) / 2) * smooth(1 - (Math.hypot(g.x - 9, g.z + 9) - 9) / 14);
  }

  private updateHeli(dt: number, p: THREE.Vector3): void {
    if (this.heliT < 0) return;
    this.heliT += dt;
    const h = this.heliT;
    const { group, rotor, tail, beacon } = this.heli;
    // In low over the glass from the far side, then it goes about its own business: a slow racetrack over the roof, end to
    // end and back, nose round to whichever way it's looking, whatever he does
    const come = smooth(h / 3.4);
    const lap = h * 0.21;
    const x = 9 + Math.sin(lap) * 10.5;
    group.position.set(THREE.MathUtils.lerp(-26, x, come), ROOF + 4.7 + (1 - come) * 7 + Math.sin(h * 0.9) * 0.35, THREE.MathUtils.lerp(-40, -16.6, come) + Math.cos(lap) * 2.6 + Math.sin(h * 0.53) * 0.6);
    // Looking down into the middle of the place, leaning into each turn of the lap
    const face = Math.atan2(-(9 + Math.sin(h * 0.13) * 5 - group.position.x), -(-4 - group.position.z));
    group.rotation.set(0.1 * (1 - come) - 0.05 + Math.sin(h * 0.7) * 0.03, face * 0.8 + (1 - come) * -0.6, Math.sin(h * 0.61) * 0.04 - Math.cos(lap) * 0.09 * come - (1 - come) * 0.22);
    rotor.rotation.y += dt * 34;
    tail.rotation.x += dt * 50;
    beacon.emissiveIntensity = (h * 1.3) % 1 < 0.12 ? 5 : 0.4;
    this.heliSound?.setDistance(group.position.distanceTo(p) * 0.9);

    // The light: over the floor, in among them; then up along the gallery from one end toward the other, and off it
    // again. It crosses him if he's stood where it goes: it isn't after him
    const on = smooth((h - 1.6) / 0.9);
    const hunt = (h - 2.6) % 9;
    const onWalk = h > 2.6 && hunt > 2.2 && hunt < 6.4;
    const sweep = Math.floor((h - 2.6) / 9) % 2 ? 1 - (hunt - 2.2) / 4.2 : (hunt - 2.2) / 4.2;
    const want = onWalk
      ? V(THREE.MathUtils.lerp(-4, 21, sweep) + Math.sin(h * 2.1) * 0.5, 0, -0.75 + Math.sin(h * 1.7) * 0.25)
      : V(9 + Math.sin(h * 0.9) * 9, this.L, -7.5 + Math.cos(h * 1.37) * 3.4);
    const q = Math.min(1, dt * (onWalk ? 3.4 : 2.2));
    this.spotAt.x += (want.x - this.spotAt.x) * q;
    this.spotAt.z += (want.z - this.spotAt.z) * q;
    const up = this.spotAt.z > RAIL_Z;
    this.spotAt.y = up ? 0 : this.L;
    // (it slips off the edge of the gallery rather than cutting across it)
    const edge = smooth((Math.abs(this.spotAt.z - RAIL_Z) - 0.05) / 0.5);
    this.search.k = 0.62 * on * (0.92 + 0.08 * Math.sin(h * 40));
    this.search.a.set(group.position.x - 0.4, group.position.y + 0.7, group.position.z + 2.2);
    this.search.b.copy(this.spotAt).y -= up ? 0.4 : 0;
    this.spot.position.set(this.spotAt.x, this.spotAt.y + 0.012, this.spotAt.z);
    this.spotMat.opacity = 0.62 * on * edge;
    this.spotLamp.intensity = 15 * on;
    this.spotRec.pos.set(this.spotAt.x, this.spotAt.y + 2.3, this.spotAt.z - (up ? 0.8 : 0));
  }

  // ------------------------------------------------------------------- water

  private updateJets(dt: number): void {
    const { particles, audio } = this.h;
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i];
      j.left -= dt;
      const floor = j.at.y > -0.2 ? 0 : this.L;
      const n = Math.floor(dt * 30 + Math.random());
      const k = Math.min(1, j.left * 1.5);
      for (let m = 0; m < n; m++) {
        if (j.kind === 'steam') particles.vapour(j.at, j.dir, 0.85, 0.92, 0.3 * k, 4.4, 0.9, floor);
        else if (j.kind === 'powder') particles.vapour(j.at, j.dir, 1.7, 0.94, 0.55 * k, 5.2, -0.1, floor);
        else if (j.kind === 'fizz') particles.squirt(j.at, j.dir, 3, 4.2 * k, floor, 0x8a5a34);
        else {
          particles.squirt(j.at, j.dir, 5, 5.4 * k, floor);
          if (m === 0 && Math.random() < 0.3) particles.vapour(j.at, j.dir, 0.4, 0.8, 0.14, 4.4, -0.3, floor);
        }
      }
      if ((j.hiss -= dt) <= 0 && j.kind !== 'fizz') {
        j.hiss = 0.8;
        audio.steamHiss(j.at.distanceTo(this.h.player) + 3);
      }
      if (j.left <= 0) this.jets.splice(i, 1);
    }
  }

  private updateWater(dt: number, real: number): void {
    this.rain.update(dt);
    const p = this.h.player;
    if (this.wetT >= 0) {
      this.wetT += dt;
      // On him: it's in his eyes
      const under = this.rain.u.uOn.value > 0.3 && this.rain.heads.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 2.3);
      if (under && (this.lensIn -= real) <= 0) {
        this.lensIn = rnd(0.16, 0.5);
        this.lens.hit(Math.random(), Math.random() ** 1.3, rnd(0.3, 1.0));
        if (Math.random() < 0.4) this.h.audio.drip(1);
      }
      // What's still live in the ceiling finds the water
      if (this.panelDead < 3 && this.rain.u.uWet.value > 0.35 && Math.random() < dt * 5) {
        const at = V(18.1 + rnd(-0.6, 0.6), 0.03, -0.35 + rnd(-0.3, 0.5));
        if (this.arcs.strike(at) && Math.random() < 0.5) {
          this.h.audio.electricCrackle(at.distanceTo(p));
          this.h.particles.electricSparks(at, 6);
        }
      }
    }
    this.arcs.update(dt);
    this.lens.update(real);
  }

  // --------------------------------------------------------------------- end

  /** He's through the door: the noise stops, and what the scene's own clearing up doesn't know about goes. */
  dispose(): void {
    this.heliSound?.stop();
    this.heliSound = null;
    this.lens.dispose();
    for (const m of [this.crack, this.burnt, this.spot]) {
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
    for (const m of this.mats) {
      (m as THREE.MeshLambertMaterial).map?.dispose();
      m.dispose();
    }
    for (const o of [this.beams.mesh, this.motes.points, this.embers.points, this.haze.mesh, this.rain.rain, this.rain.splash, this.rain.pool]) (o.material as THREE.Material).dispose();
  }
}

// ----------------------------------------------------------------- textures

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A searchlight's pool: hard at the rim, a hot middle, the rings its glass throws. */
function discTex(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    const l = g.createRadialGradient(128, 128, 0, 128, 128, 126);
    for (const [k, a] of [[0, 1], [0.25, 0.8], [0.45, 0.6], [0.52, 0.66], [0.66, 0.5], [0.72, 0.56], [0.8, 0.42], [0.9, 0.1], [1, 0]]) l.addColorStop(k, `rgba(255,255,255,${a})`);
    g.fillStyle = l;
    g.fillRect(0, 0, 256, 256);
  });
}

/** Stone where something heavy came down on it: a crushed middle, cracks out of it, forking. */
function crackTex(): THREE.CanvasTexture {
  return canvasTex(512, 512, (g) => {
    const run = (x: number, y: number, a: number, w: number, left: number): void => {
      while (left > 0 && w > 0.4) {
        const s = 10 + Math.random() * 22;
        const nx = x + Math.cos(a) * s;
        const ny = y + Math.sin(a) * s;
        g.strokeStyle = 'rgba(24,21,18,0.88)';
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(nx, ny);
        g.stroke();
        g.strokeStyle = 'rgba(240,234,222,0.5)';
        g.lineWidth = Math.max(0.6, w * 0.4);
        g.beginPath();
        g.moveTo(x + w * 0.6, y + w * 0.6);
        g.lineTo(nx + w * 0.6, ny + w * 0.6);
        g.stroke();
        x = nx;
        y = ny;
        left -= s;
        w *= 0.9;
        a += (Math.random() - 0.5) * 0.8;
        if (Math.random() < 0.3) run(x, y, a + (Math.random() < 0.5 ? 0.8 : -0.8), w * 0.7, left * 0.6);
      }
    };
    const grd = g.createRadialGradient(256, 256, 0, 256, 256, 110);
    grd.addColorStop(0, 'rgba(40,34,28,0.7)');
    grd.addColorStop(0.5, 'rgba(60,52,44,0.32)');
    grd.addColorStop(1, 'rgba(60,52,44,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 11; i++) run(256 + Math.random() * 20 - 10, 256 + Math.random() * 20 - 10, (i / 11) * 6.28 + Math.random() * 0.4, 5 + Math.random() * 3, 150 + Math.random() * 90);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * 6.28;
      const r = 14 + Math.random() * 60;
      const x = 256 + Math.cos(a) * r;
      const y = 256 + Math.sin(a) * r;
      const s = 4 + Math.random() * 12;
      g.fillStyle = `rgba(${150 + Math.random() * 70},${140 + Math.random() * 64},${124 + Math.random() * 60},0.85)`;
      g.beginPath();
      for (let k = 0; k < 5; k++) g.lineTo(x + Math.cos(k * 1.25 + a) * s * (0.6 + Math.random() * 0.5), y + Math.sin(k * 1.25 + a) * s * (0.6 + Math.random() * 0.5));
      g.closePath();
      g.fill();
    }
  });
}

/** An office with the front blown out of it: black, the frames of things in it, still burning along the edges. */
function burntTex(): THREE.CanvasTexture {
  return canvasTex(512, 308, (g) => {
    const l = g.createRadialGradient(256, 170, 30, 256, 160, 290);
    l.addColorStop(0, 'rgba(52,20,6,1)');
    l.addColorStop(0.35, 'rgba(20,10,7,1)');
    l.addColorStop(0.75, 'rgba(8,7,7,0.97)');
    l.addColorStop(1, 'rgba(6,6,6,0)');
    g.fillStyle = l;
    g.fillRect(0, 0, 512, 308);
    g.strokeStyle = 'rgba(0,0,0,0.9)';
    g.lineWidth = 7;
    for (const x of [90, 200, 330, 420]) {
      g.beginPath();
      g.moveTo(x, 308);
      g.lineTo(x + Math.random() * 40 - 20, 120 + Math.random() * 60);
      g.lineTo(x + 60, 150 + Math.random() * 50);
      g.stroke();
    }
    for (let i = 0; i < 130; i++) {
      const x = 256 + (Math.random() - 0.5) * 430;
      const y = 300 - Math.random() ** 2 * 230;
      const s = 1 + Math.random() * 4;
      g.fillStyle = `rgba(255,${90 + Math.random() * 110},${20 + Math.random() * 40},${0.4 + Math.random() * 0.6})`;
      g.fillRect(x, y, s * 2.4, s * 0.8);
    }
  });
}
