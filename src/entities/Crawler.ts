import * as THREE from 'three';
import { Hound, wetFlesh } from './AlienCreatures';
import { CRAWLER, chitinTexture, crawlerAbdomen, crawlerClaw, crawlerEyes, crawlerFemur, crawlerForearm, crawlerHand, crawlerHead, crawlerJaw, crawlerPalp, crawlerThorax, crawlerTibia, crawlerUpperArm } from './CrawlerHide';

/**
 * A cave crawler: what lives in the cave instead of the hounds. A spider's
 * body — eight long jointed legs arched high over it, a plated thorax, a
 * swollen pale mottled abdomen behind — and, under its head, a pair of thin
 * human-length arms, all bone and tendon, ending in three long hooked claws
 * that it reaches out with and takes hold of you. Its head is a long wedge
 * angled down, a cluster of wet black eyes, and an ant's mouth: two curved
 * serrated mandibles either side that scissor open and shut, small palps
 * twitching between them, the wet red mouth behind.
 *
 * It's a Hound to the scene (the same grabbing, throwing, slamming, shooting,
 * ragdolls and blood); the scene runs its own AI for it — across the roof,
 * dropping on him, the arms out, the grab, the eating.
 *
 * Local frame as the hound's: +Z forward, the feet at y 0, the body at 0.72.
 */

let chitin: THREE.MeshStandardMaterial | null = null;
let pale: THREE.MeshPhysicalMaterial | null = null;
let eyeMat: THREE.MeshStandardMaterial | null = null;

export type CrawlerMode = 'ceiling' | 'drop' | 'floor' | 'reach' | 'grab' | 'recoil';

export class Crawler extends Hound {
  /** Across the roof, falling from it, on the floor, arms out for him, holding him, knocked off him. */
  mode: CrawlerMode = 'floor';
  modeT = 0;
  /** Falling: its vertical speed; its roll (π upside down on the roof, 0 the right way up). */
  vy = 0;
  roll = 0;
  /** The roof over it (cached, with where it was found). */
  roofY = 0;
  readonly roofAt = new THREE.Vector3(1e9, 0, 0);
  /** Its arms: 0 folded, 1 out reaching, 2 closed round something. */
  armTarget = 0;
  private armK = 0;
  /** Reared up on its back legs (reaching for him, holding him): its face up level with his. */
  private rearK = 0;
  /** Chewing (its mandibles going). */
  chewing = false;
  private gait = Math.random() * 6;
  private twitchT = 0;
  private twitch = new THREE.Euler();
  private twitchTo = new THREE.Euler();
  private head = new THREE.Group();
  private mandibles: THREE.Group[] = [];
  private palps: THREE.Group[] = [];
  private abdomen = new THREE.Group();
  readonly arms: { shoulder: THREE.Group; elbow: THREE.Group; hand: THREE.Group; claws: THREE.Group[]; side: number }[] = [];
  private legRest: { hy: number; hz: number; kz: number }[] = [];
  private mouthPt = new THREE.Object3D();

  constructor() {
    super(true);
    if (!chitin) {
      const shell = chitinTexture();
      chitin = new THREE.MeshStandardMaterial({ vertexColors: true, map: shell.map, bumpMap: shell.bump, bumpScale: 1.6, roughness: 0.34, metalness: 0.04 });
      // (the cave's dark: its shell has to give back what light there is, or it's a hole in the picture)
      chitin.color.setScalar(1.6);
      pale = wetFlesh(1, { clearcoat: 0.9, rough: 0.36 });
      pale.sheen = 0;
      pale.side = THREE.FrontSide;
      eyeMat = new THREE.MeshStandardMaterial({ color: 0x08040a, roughness: 0.06, metalness: 0.2, emissive: 0x5a0808, emissiveIntensity: 0.55 });
    }
    this.legHalf = 0.3;
    this.tibiaHalf = 0.7;
    this.hp = 4;
    const g = this.group;
    g.add(this.body);
    this.body.position.y = 0.72;
    // (all of it out of CrawlerHide: a mesh a joint, shared by every one of them)
    this.body.add(new THREE.Mesh(crawlerThorax(), chitin));
    this.abdomen.position.set(0, 0.05, -0.2);
    this.abdomen.add(new THREE.Mesh(crawlerAbdomen(), pale!));
    this.body.add(this.abdomen);
    // ---- The head: on the neck at the thorax's front, a long wedge angled down
    this.neck.position.set(0, 0.06, 0.36);
    this.body.add(this.neck);
    this.neck.add(this.head);
    this.head.rotation.x = 0.55;
    this.head.add(new THREE.Mesh(crawlerHead(), chitin), new THREE.Mesh(crawlerEyes(), eyeMat!));
    this.mouthPt.position.set(0, -0.03, 0.33);
    this.head.add(this.mouthPt);
    for (const s of [-1, 1]) {
      const m = new THREE.Group();
      m.position.set(s * 0.06, -0.035, 0.25);
      m.add(new THREE.Mesh(crawlerJaw(s), chitin));
      this.head.add(m);
      this.mandibles.push(m);
      const pg = new THREE.Group();
      pg.position.set(s * 0.025, -0.05, 0.26);
      pg.add(new THREE.Mesh(crawlerPalp(), chitin));
      this.head.add(pg);
      this.palps.push(pg);
    }
    // ---- Eight legs: up and out of the thorax's sides in a high arch, down to a hooked tip
    for (const s of [-1, 1]) {
      CRAWLER.hips.forEach((z, i) => {
        const hip = new THREE.Group();
        hip.position.set(s * 0.13, 0.0, z);
        this.body.add(hip);
        const rest = { hy: CRAWLER.splay[i] * s, hz: s * 2.45, kz: -s * 1.93 };
        hip.rotation.set(0, rest.hy, rest.hz);
        this.legRest.push(rest);
        hip.add(new THREE.Mesh(crawlerFemur(s), chitin!));
        const knee = new THREE.Group();
        knee.position.y = -CRAWLER.femur;
        knee.rotation.z = rest.kz;
        hip.add(knee);
        knee.add(new THREE.Mesh(crawlerTibia(s), chitin!));
        const paw = new THREE.Group();
        paw.position.y = -CRAWLER.tibia;
        knee.add(paw);
        this.legs.push({ hip, knee, paw, front: i < 2, side: s });
      });
    }
    // ---- Two arms under its head: thin as bones, long, three hooked claws on each
    for (const s of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.09, -0.08, 0.3);
      this.body.add(shoulder);
      shoulder.add(new THREE.Mesh(crawlerUpperArm(), pale!));
      const elbow = new THREE.Group();
      elbow.position.z = CRAWLER.upper;
      shoulder.add(elbow);
      elbow.add(new THREE.Mesh(crawlerForearm(), pale!));
      const hand = new THREE.Group();
      hand.position.z = CRAWLER.fore;
      elbow.add(hand);
      hand.add(new THREE.Mesh(crawlerHand(), pale!));
      const claws: THREE.Group[] = [];
      for (let k = 0; k < 3; k++) {
        const cg = new THREE.Group();
        const a = (k - 1) * 0.5;
        cg.rotation.set(0, a * s * 0.6, a);
        cg.add(new THREE.Mesh(crawlerClaw(), chitin));
        hand.add(cg);
        claws.push(cg);
      }
      this.arms.push({ shoulder, elbow, hand, claws, side: s });
    }

    // ---- Hit boxes: its body, and its head
    const hm = new THREE.MeshBasicMaterial({ visible: false });
    const hb = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 1.25), hm);
    hb.position.set(0, 0.74, -0.15);
    const hh = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.32, 0.42), hm);
    hh.position.set(0, 0.72, 0.62);
    hb.userData.hound = this;
    hh.userData.hound = this;
    hh.userData.head = true;
    g.add(hb, hh);
    this.hitboxes.push(hb, hh);
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
  }

  mouthWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.mouthPt.getWorldPosition(out);
  }

  /** A point of its head (its own frame, metres), in the world. */
  headPoint(p: THREE.Vector3): THREE.Vector3 {
    return this.head.localToWorld(p);
  }

  /** How its head's turned, in the world. */
  headTurn(out: THREE.Quaternion): THREE.Quaternion {
    return this.head.getWorldQuaternion(out);
  }

  ragdollRest(): void {
    // Its arms dropping (its legs are the physics' now, hip and knee)
    for (const a of this.arms) {
      a.shoulder.rotation.set(0.9, 0, 0);
      a.elbow.rotation.set(0.8, 0, 0);
    }
  }

  animate(dt: number, t: number): void {
    if (this.ragdoll) return;
    const run = Math.min(1, this.speed / 5);
    this.gait += dt * (3 + this.speed * 2.6);
    const ph = this.gait;
    // ---- Legs: two sets of four alternating, each lifted and swung forward in its turn
    this.legs.forEach((l, i) => {
      const r = this.legRest[i];
      const set = (Math.floor(i % 4) + (l.side > 0 ? 1 : 0)) % 2;
      const c = Math.sin(ph + set * Math.PI);
      const lift = Math.max(0, c) * (0.12 + 0.3 * run);
      const swing = Math.cos(ph + set * Math.PI) * (0.06 + 0.28 * run);
      if (this.held) {
        // Picked up, it curls: the legs drawn up over it and folded in under, kicking
        l.hip.rotation.set(Math.sin(t * 17 + i) * 0.15, r.hy * 0.55 + Math.sin(t * 13 + i * 2) * 0.2, r.hz + l.side * (0.42 + Math.sin(t * 21 + i) * 0.12));
        l.knee.rotation.z = -l.side * (3.3 + Math.sin(t * 19 + i) * 0.25);
        return;
      }
      l.hip.rotation.set(0, r.hy + swing * l.side, r.hz - lift * l.side);
      l.knee.rotation.z = r.kz + lift * 0.6 * l.side;
    });
    // ---- The body: a low skitter's bob; the abdomen swelling and easing, slow
    this.rearK += ((this.mode === 'grab' ? 1 : this.mode === 'reach' ? 0.7 : 0) - this.rearK) * Math.min(1, dt * 6);
    const rear = this.rearK;
    this.body.position.y = 0.72 + Math.abs(Math.sin(ph)) * 0.03 * run + rear * 0.42;
    this.body.position.z = -rear * 0.15;
    this.body.rotation.x = -rear * 0.78;
    this.body.rotation.z = Math.sin(ph) * 0.03 * run;
    const br = 1 + Math.sin(t * 2.2) * 0.04;
    this.abdomen.scale.set(br, br, 1 + Math.sin(t * 2.2) * 0.02);
    this.abdomen.rotation.x = Math.sin(t * 1.3) * 0.05 - 0.05;
    // ---- The head: still, then jerked to a new angle — never smoothly
    this.twitchT -= dt;
    if (this.twitchT <= 0) {
      this.twitchT = 0.15 + Math.random() * (this.mode === 'grab' ? 0.3 : 0.9);
      this.twitchTo.set((Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.6);
    }
    const k = Math.min(1, dt * 22);
    this.twitch.set(this.twitch.x + (this.twitchTo.x - this.twitch.x) * k, this.twitch.y + (this.twitchTo.y - this.twitch.y) * k, this.twitch.z + (this.twitchTo.z - this.twitch.z) * k);
    this.neck.rotation.copy(this.twitch);
    // Reared, its head tipped down again to look at what's in front of it
    this.neck.rotation.x += this.rearK * 0.55;
    // ---- Mandibles: twitching, wide when it reaches, scissoring when it eats
    const open = this.chewing ? 0.25 + Math.abs(Math.sin(t * 11)) * 0.7 : this.armTarget > 0 ? 0.65 + Math.sin(t * 18) * 0.08 : 0.15 + Math.max(0, Math.sin(t * 3.3)) * 0.25;
    this.mandibles.forEach((m, i) => {
      const s = i === 0 ? -1 : 1;
      m.rotation.y = s * open;
    });
    this.palps.forEach((p, i) => {
      p.rotation.set(Math.sin(t * 14 + i * 2) * 0.4, Math.sin(t * 9 + i) * 0.3, 0);
    });
    // ---- Arms: folded up under its head like a mantis's; out for him; closed round him
    this.armK += (this.armTarget - this.armK) * Math.min(1, dt * (this.armTarget > this.armK ? 9 : 5));
    const reach = Math.min(1, this.armK);
    const close = Math.max(0, this.armK - 1);
    for (const a of this.arms) {
      const s = a.side;
      // folded: upper arm forward and up, forearm folded back down along it
      const sx = THREE.MathUtils.lerp(-0.7, -0.15, reach) + Math.sin(t * 2 + s) * 0.04;
      const sy = THREE.MathUtils.lerp(0.25 * s, 0.22 * s, reach) - close * 0.35 * s;
      a.shoulder.rotation.set(sx, sy, 0);
      a.elbow.rotation.set(THREE.MathUtils.lerp(2.5, 0.3, reach) + close * 0.5, -close * 0.5 * s, 0);
      a.hand.rotation.set(THREE.MathUtils.lerp(0.4, -0.2, reach), 0, 0);
      a.claws.forEach((c, i) => {
        const spread = (i - 1) * THREE.MathUtils.lerp(0.25, 0.6, reach) * (1 - close * 0.8);
        c.rotation.set(close * 0.9 + Math.sin(t * 16 + i) * 0.05 * reach, spread * s * 0.6, spread);
      });
    }
  }
}
