import * as THREE from 'three';
import type { Enemy } from './Enemy';
import type { FPSPlayer } from './FPSPlayer';
import type { Waypoint, Collider } from '../environment/OfficeLevelBuilder';
import { EventBus, Events } from '../core/EventBus';
import type { AudioManager } from '../core/AudioManager';
import { LevelGunman } from './LevelGunman';

export type AIState = 'patrol' | 'suspicious' | 'attack';

const VISION_RADIUS = 18;
const VISION_HALF_ANGLE = THREE.MathUtils.degToRad(55); // 110° cone
const PATROL_SPEED = 1.7;
const INVESTIGATE_SPEED = 2.9;
const REACTION_TIME = 0.5; // seconds between acquiring and the first shot
/** Off to kneel behind something: how fast, and how far he'll go for it. */
const DASH = 3.4;
const DASH_FAR = 7.5;
/** Knelt behind it: how far in from its edge, and back from it; and how tall it has to be. */
const IN = 0.24;
const BEHIND = 0.44;
const COVER_H = 0.95;

/** Somewhere to kneel: behind `box`, with its edge on his left (1) or his right (−1), and where that has him lean out to. */
interface Slot {
  box: THREE.Box3;
  side: 1 | -1;
  at: THREE.Vector3;
  out: THREE.Vector3;
}

/**
 * Somewhere to fight from out in the open: crouched behind `box` (a parked
 * car, a barrier, sandbags), on the side `pos` is on. One man to a spot.
 */
export interface CoverSpot {
  pos: THREE.Vector3;
  box: THREE.Box3;
  taken: Enemy | null;
}

export interface AIDeps {
  player: FPSPlayer;
  waypoints: Waypoint[];
  occluders: THREE.Object3D[];
  /** Level movement colliders — enemies slide along walls like the player does. */
  colliders: Collider[];
  bus: EventBus;
  audio: AudioManager;
  /** Scene-level ballistics: the enemy pulls the trigger. */
  enemyFire: (enemy: Enemy) => void;
  /**
   * Cover out in the open (Level 12's lot). With it, the cover fighters run
   * from one spot to the next one nearer the player, get down behind it and
   * come up over it to shoot; without it, cover is whatever's a step away.
   */
  coverSpots?: CoverSpot[];
}

/**
 * EnemyAI — three-state machine (Patrol → Suspicious → Attack) with a 3D
 * vision cone verified by raycasts against level occluders, plus hearing
 * driven by EventBus sound events (gunshots, sprinting footsteps, glass).
 */
export class EnemyAI {
  state: AIState = 'patrol';
  private readonly gun: LevelGunman | null;
  private awareness = 0; // 0..1 — fills while the player is in the cone
  private targetWp: number;
  /** Remaining waypoints of the current patrol route. */
  private path: number[] = [];
  /** True while Suspicious is walking a stair route to a sound on the other floor. */
  private routing = false;
  private pauseTimer = 0;
  private investigatePos: THREE.Vector3 | null = null;
  private investigateTimer = 0;
  private reactionTimer = 0;
  private fireTimer = 0;
  private lostSightTimer = 0;
  private lastKnownPlayerPos = new THREE.Vector3();
  private stepTimer = 0;
  private strafePhase = Math.random() * 10;
  private unsub: () => void;
  private raycaster = new THREE.Raycaster();
  private hasShouted = false;
  /** Which way they committed to going round the last obstacle, and for how long. */
  private avoidSide = 0;
  private avoidHold = 0;
  /** The patch of floor this one is responsible for, if it has been given one. */
  private home: THREE.Vector3 | null = null;
  private homeRadius = 0;
  private zone: number[] | null = null;
  /** The heading actually being walked, turned towards the one we want. */
  private steerDir = new THREE.Vector3();
  /** Shuffling-on-the-spot detector, and the random way out of it. */
  private stuckAnchor = new THREE.Vector3();
  private stuckTimer = 0;
  private escapeTimer = 0;
  private escapeAngle = 0;

  private static tmpA = new THREE.Vector3();
  private static tmpB = new THREE.Vector3();
  private static tmpC = new THREE.Vector3();
  private static tmpD = new THREE.Vector3();

  constructor(
    private enemy: Enemy,
    private deps: AIDeps
  ) {
    // The testing range's moves, and what being shot in the arm does for his temper
    this.gun = LevelGunman.give(enemy);
    if (this.gun) {
      this.gun.mobile = true;
      this.gun.onHurt = () => {
        if (this.state !== 'attack') this.alert(deps.player.position);
      };
    }
    this.targetWp = this.nearestWaypoint();
    this.unsub = deps.bus.on<{ position: THREE.Vector3; radius: number; kind: string }>(
      Events.Sound,
      (s) => this.onSound(s)
    );
  }

  dispose(): void {
    this.unsub();
    this.releaseSpot();
    this.leaveSlot();
  }

  /**
   * Straight into the fight with the player, last seen at `at` — for an
   * agent who was busy with somebody else until now and has just been
   * shown where the real problem is.
   */
  alert(at: THREE.Vector3): void {
    this.lastKnownPlayerPos.copy(at);
    this.awareness = 1;
    this.enterAttack();
  }

  /**
   * Fight from where he stands: no going looking for cover. For a man on a
   * stair landing, where a step to one side for cover is a step off the edge.
   */
  holdGround(): void {
    this.usesCover = false;
    if (this.gun) this.gun.mobile = false;
  }

  /**
   * Hunting him from now until one of them is dead: he always knows where Ravi
   * is, sees him whichever way he's facing (a wall still hides him), never
   * stands down to look around or wander off, and keeps pushing in to get a
   * line on him whenever he's out of sight. `fireGap` the seconds between shots.
   */
  hunt(at: THREE.Vector3, fireGap: [number, number] = [0.7, 1.1], chase: (() => boolean) | null = null): void {
    this.relentless = true;
    this.fireGap = fireGap;
    this.chase = chase;
    this.alert(at);
    this.reactionTimer = REACTION_TIME * (0.4 + Math.random() * 0.5);
  }
  private relentless = false;
  /** Whether a hunter can go after him from here (he's in the same room): if not, he holds, gun on the way he went. */
  private chase: (() => boolean) | null = null;
  private fireGap: [number, number] = [1.05, 1.65];
  private nextShot(): number {
    return this.fireGap[0] + Math.random() * (this.fireGap[1] - this.fireGap[0]);
  }

  // ---------------------------------------------------------------- senses

  private nearestWaypoint(): number {
    const { waypoints } = this.deps;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < waypoints.length; i++) {
      // Stay on our own floor
      if (Math.abs(waypoints[i].pos.y - this.enemy.position.y) > 1.5) continue;
      // A node with every link cut (something parked across it) goes nowhere
      if (waypoints[i].links.length === 0) continue;
      const d = waypoints[i].pos.distanceToSquared(this.enemy.position);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  private onSound(s: { position: THREE.Vector3; radius: number; kind: string }): void {
    if (!this.enemy.alive) return;
    const dist = s.position.distanceTo(this.enemy.position);
    if (dist > s.radius) return;
    // Same-floor sounds only (muffled through the slab), except loud gunshots
    const sameFloor = Math.abs(s.position.y - this.enemy.position.y) < 2;
    if (!sameFloor && s.kind !== 'gunshot' && s.kind !== 'glass') return;

    if (this.state === 'attack') return;
    if (sameFloor) {
      this.investigatePos = s.position.clone();
      this.investigatePos.y = this.enemy.position.y;
      this.investigateTimer = 5;
      // (silently: going to look used to ring a bell-like radio beep, which told the player more than the agent would)
      if (this.state !== 'suspicious') this.state = 'suspicious';
    } else {
      // Heard trouble on the other floor — head for the stairs and go look
      // (Suspicious routes via the waypoint graph when the target is off-floor)
      this.state = 'suspicious';
      this.investigateTimer = Math.max(this.investigateTimer, 12);
      this.investigatePos = s.position.clone();
      this.routing = false;
      this.path = [];
    }
    this.awareness = Math.min(1, this.awareness + (s.kind === 'gunshot' ? 0.5 : 0.25));
  }

  private playerDistance(): number {
    return this.deps.player.position.distanceTo(this.enemy.position);
  }

  /** 3D cone + raycast line-of-sight check. */
  private canSeePlayer(): boolean {
    const { player, occluders } = this.deps;
    if (!player.alive) return false;
    const eye = this.enemy.eyePosition(EnemyAI.tmpA);
    const target = player.eyePosition(EnemyAI.tmpB);
    const toPlayer = target.clone().sub(eye);
    const dist = toPlayer.length();
    if (dist > VISION_RADIUS) return false;
    toPlayer.normalize();

    // Horizontal cone check against facing (a hunter has eyes in the back of his head)
    if (!this.relentless) {
      const fwd = this.enemy.forwardDir(new THREE.Vector3());
      const flat = new THREE.Vector3(toPlayer.x, 0, toPlayer.z).normalize();
      if (fwd.angleTo(flat) > VISION_HALF_ANGLE) return false;
    }

    // Raycast against occluding geometry (glass intentionally excluded)
    this.raycaster.set(eye, toPlayer);
    this.raycaster.far = dist - 0.1;
    if (this.raycaster.intersectObjects(occluders, false).length > 0) return false;
    // …and back the other way. Meshes are single-sided, so a ray that starts
    // inside a wall sails straight out of it; the reverse ray from the
    // player's side always meets the wall's front face. Both must be clear.
    this.raycaster.set(target, toPlayer.clone().negate());
    this.raycaster.far = dist - 0.1;
    return this.raycaster.intersectObjects(occluders, false).length === 0;
  }

  // ---------------------------------------------------------------- update

  update(dt: number): void {
    const enemy = this.enemy;
    // Dead, in Ravi's arms with a knife coming, or in the air off his fist
    if (!enemy.alive || enemy.beingExecuted || enemy.hold) {
      // Grabbed while down behind something: up out of the crouch for the knife
      if (enemy.alive && this.posed) {
        this.posed = false;
        this.crouch = 0;
        enemy.pose = null;
      }
      this.releaseSpot();
      this.leaveSlot();
      return;
    }
    // Hit in the arm, or throwing himself out of the way: nothing else till he's done
    if (this.gun?.busy) {
      enemy.setWalk(0);
      this.resolveCollisions();
      return;
    }
    const player = this.deps.player;

    const seen = this.canSeePlayer();
    if (seen) {
      this.lastKnownPlayerPos.copy(player.position);
      // Awareness builds faster the closer the player is
      const d = this.playerDistance();
      const rate = d < 6 ? 4 : d < 12 ? 1.8 : 1.0;
      this.awareness = Math.min(1, this.awareness + dt * rate);
    } else {
      this.awareness = Math.max(0, this.awareness - dt * 0.25);
    }

    // Hunting: always in the fight, always knowing where he is
    if (this.relentless) {
      if (this.state !== 'attack') this.enterAttack();
      this.lastKnownPlayerPos.copy(player.position);
    }

    switch (this.state) {
      case 'patrol':
        this.updatePatrol(dt, seen);
        break;
      case 'suspicious':
        this.updateSuspicious(dt, seen);
        break;
      case 'attack':
        this.updateAttack(dt, seen);
        break;
    }
  }

  private enterAttack(): void {
    if (this.state !== 'attack') {
      this.state = 'attack';
      this.reactionTimer = REACTION_TIME;
      this.fireTimer = 0;
      if (!this.hasShouted) {
        this.hasShouted = true;
        this.deps.audio.enemyShout(this.playerDistance());
      }
      // Yell alerts nearby buddies
      this.deps.bus.emit(Events.Sound, {
        position: this.enemy.position.clone(),
        radius: 12,
        kind: 'shout'
      });
    }
  }

  private updatePatrol(dt: number, seen: boolean): void {
    const enemy = this.enemy;
    enemy.setAiming(false);

    if (seen && this.awareness >= 1) {
      this.enterAttack();
      return;
    }
    if (seen && this.awareness >= 0.35) {
      // A glimpse — stop and stare
      this.state = 'suspicious';
      this.investigatePos = this.deps.player.position.clone();
      this.investigatePos.y = enemy.position.y;
      this.investigateTimer = 4;
      return;
    }

    if (this.pauseTimer > 0) {
      this.pauseTimer -= dt;
      enemy.setWalk(0);
      return;
    }

    const wp = this.deps.waypoints[this.targetWp];
    const arrived = this.moveToward(wp.pos, PATROL_SPEED, dt, 0.35, true);
    if (arrived) {
      if (this.path.length > 0) {
        // Next leg of the route — only a short breather at corners
        this.targetWp = this.path.shift()!;
        this.pauseTimer = Math.random() < 0.3 ? 0.4 + Math.random() * 1.2 : 0;
      } else {
        // Reached the destination: look around a while, then pick somewhere
        // else in the building (either floor — the stairs are on the graph).
        this.pauseTimer = 1.2 + Math.random() * 3;
        this.planRoute();
      }
    }
  }

  /**
   * Put this one in charge of a sector. Without it every agent picks its next
   * destination uniformly at random from the whole graph, which is a random
   * walk — and a random walk settles in proportion to how well connected a
   * node is, so over a couple of minutes the entire team drifts out of the
   * rooms and pools in the open middle corridors. A sector keeps them where
   * they were posted, and they still return to it after a chase.
   */
  setPatrolZone(centre: THREE.Vector3, radius: number): void {
    this.home = centre.clone();
    this.homeRadius = radius;
    this.zone = null;
  }

  /** The waypoints this one patrols: its sector, or everywhere if unassigned. */
  private patrolPool(): number[] {
    const wps = this.deps.waypoints;
    if (!this.home) return this.allLinked();
    if (!this.zone) {
      const z: number[] = [];
      for (let i = 0; i < wps.length; i++) {
        if (wps[i].links.length > 0 && wps[i].pos.distanceTo(this.home) <= this.homeRadius) z.push(i);
      }
      // Too small a sector would have them pacing the same two metres
      this.zone = z.length >= 6 ? z : this.allLinked();
    }
    return this.zone;
  }

  private allLinked(): number[] {
    const out: number[] = [];
    this.deps.waypoints.forEach((w, i) => {
      if (w.links.length > 0) out.push(i);
    });
    // A graph of lone posts (no links anywhere) patrols as it always did
    return out.length > 0 ? out : this.deps.waypoints.map((_, i) => i);
  }

  /** Breadth-first route across the waypoint graph to a random far-off node. */
  private planRoute(): void {
    const wps = this.deps.waypoints;
    const start = this.targetWp;
    const pool = this.patrolPool();
    let dest = pool[Math.floor(Math.random() * pool.length)];
    for (let tries = 0; tries < 8 && wps[dest].pos.distanceTo(wps[start].pos) < 6; tries++) {
      dest = pool[Math.floor(Math.random() * pool.length)];
    }
    const prev = new Map<number, number>([[start, -1]]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === dest) break;
      for (const n of wps[cur].links) {
        if (!prev.has(n)) {
          prev.set(n, cur);
          queue.push(n);
        }
      }
    }
    if (!prev.has(dest)) return;
    const route: number[] = [];
    for (let n = dest; n !== start && n !== -1; n = prev.get(n)!) route.unshift(n);
    this.path = route;
    if (this.path.length > 0) this.targetWp = this.path.shift()!;
  }

  private updateSuspicious(dt: number, seen: boolean): void {
    const enemy = this.enemy;
    enemy.setAiming(true);

    if (seen && this.awareness >= 1) {
      this.enterAttack();
      return;
    }

    if (this.investigatePos && Math.abs(this.investigatePos.y - enemy.position.y) > 1.2) {
      // Sound came from the other floor: take the stairs toward it
      if (this.path.length === 0 && !this.routing) {
        this.routing = this.routeTo(this.investigatePos);
        if (!this.routing) this.investigatePos.y = enemy.position.y; // no route — just listen from here
      }
      if (this.routing && this.followRoute(INVESTIGATE_SPEED, dt)) {
        this.routing = false;
        this.investigatePos.y = enemy.position.y;
      }
    } else if (this.investigatePos) {
      const arrived = this.moveToward(this.investigatePos, INVESTIGATE_SPEED, dt, 1.1);
      if (arrived) {
        enemy.setWalk(0);
        // Look around: sweep facing left and right
        enemy.yaw += Math.sin(this.investigateTimer * 2.2) * dt * 1.4;
        enemy.root.rotation.y = enemy.yaw;
      }
    } else {
      enemy.setWalk(0);
    }

    this.investigateTimer -= dt;
    if (this.investigateTimer <= 0 && this.awareness < 0.3) {
      this.state = 'patrol';
      this.investigatePos = null;
      this.routing = false;
      this.path = [];
      this.targetWp = this.nearestWaypoint();
    }
  }

  private updateAttack(dt: number, seen: boolean): void {
    const enemy = this.enemy;
    const player = this.deps.player;
    enemy.setAiming(true);

    if (!player.alive) {
      // Job done. Stand down slowly.
      enemy.setWalk(0);
      return;
    }

    // Out in the open with real cover about: from spot to spot, up to shoot, down again
    if (this.usesCover && this.deps.coverSpots && this.updateSpotFight(dt)) return;
    this.crouchTo(0, dt);

    if (seen || this.coverPhase === 'inCover' || this.coverPhase === 'toCover' || this.slot) {
      if (seen) this.lostSightTimer = 0;

      // Cover fighters cycle: shoot exposed → duck behind something → pop
      // back out. The rest stand and slug it out like before.
      if (this.usesCover) {
        this.updateCoverFight(dt, seen);
        return;
      }

      enemy.faceToward(seen ? player.position : this.lastKnownPlayerPos, dt, 9);
      // Micro-strafe so he's not a statue
      this.strafePhase += dt;
      const strafe = Math.sin(this.strafePhase * 1.7);
      const side = EnemyAI.tmpA.set(Math.cos(enemy.yaw), 0, -Math.sin(enemy.yaw));
      side.multiplyScalar(strafe);
      // Never micro-strafe INTO a wall. On its own this sidestep just pressed
      // into whatever was beside them and let collision resolve undo it, once
      // a second, forever — which is scraping, and it is most of the wall
      // contact left during a firefight. Lean off the wall instead.
      const shove = this.wallPush(EnemyAI.tmpD);
      if (shove.lengthSq() > 1e-6) side.addScaledVector(shove, 1.4);
      enemy.position.addScaledVector(side, dt * 0.6);
      this.resolveCollisions();
      enemy.setWalk(0.3);

      if (this.reactionTimer > 0) {
        this.reactionTimer -= dt;
        return;
      }
      this.fireTimer -= dt;
      if (this.fireTimer <= 0 && this.canShoot) {
        this.fireTimer = this.nextShot();
        this.deps.enemyFire(enemy);
      }
    } else if (this.relentless) {
      // Out of sight: straight in after him, to wherever he is now, gun up (or, if he's
      // left the room, holding on the way he went)
      this.lostSightTimer += dt;
      enemy.setAiming(true);
      if (!this.chase || this.chase()) this.chaseDown(dt);
      else {
        enemy.setWalk(0);
        enemy.faceToward(player.position, dt, 5);
      }
    } else {
      this.lostSightTimer += dt;
      const otherFloor = Math.abs(this.lastKnownPlayerPos.y - enemy.position.y) > 1.2;
      // Push toward the last known position — same floor only; if Ravi was
      // seen on the other floor, hand off to Suspicious, which takes the stairs.
      const arrived = otherFloor ? true : this.moveToward(this.lastKnownPlayerPos, INVESTIGATE_SPEED, dt, 1.4);
      if (arrived || this.lostSightTimer > 4) {
        this.state = 'suspicious';
        this.investigatePos = this.lastKnownPlayerPos.clone();
        this.routing = false;
        this.path = [];
        this.investigateTimer = otherFloor ? 12 : 5;
        this.reactionTimer = REACTION_TIME * 0.6; // faster the second time
      }
    }
  }

  private chaseT = 0;
  private chaseRouting = false;
  private chaseDest = -1;

  /**
   * A hunter going after a player he can't see. Straight at him when the way
   * is open; when it isn't, round by the waypoint graph. Steering alone can't
   * get round anything long — a parked truck, a run of desks — and had him
   * pacing the near side of it, out of the fight, for as long as Ravi waited.
   */
  private chaseDown(dt: number): void {
    const target = this.deps.player.position;
    const p = this.enemy.position;
    this.chaseT -= dt;
    if (this.chaseT <= 0) {
      this.chaseT = 0.6;
      const to = EnemyAI.tmpE.set(target.x - p.x, 0, target.z - p.z);
      const dist = to.length();
      if (dist < 1.6 || this.pathClear(to.divideScalar(dist), dist - 0.8)) {
        this.chaseRouting = false;
        this.chaseDest = -1;
      } else {
        // Re-plan only when he has moved on to a different part of the
        // graph: re-planning from scratch every check turns them back to
        // whichever node they have just passed.
        const dest = this.nearestTo(target);
        if (!this.chaseRouting || dest !== this.chaseDest) {
          this.chaseRouting = this.routeTo(target);
          this.chaseDest = this.chaseRouting ? dest : -1;
        }
      }
    }
    if (this.chaseRouting) {
      if (this.followRoute(INVESTIGATE_SPEED * 1.25, dt)) {
        this.chaseRouting = false;
        this.chaseT = 0;
      }
    } else {
      this.moveToward(target, INVESTIGATE_SPEED * 1.25, dt, 1.2);
    }
  }

  /** The linked waypoint nearest a point on its floor. */
  private nearestTo(at: THREE.Vector3): number {
    const wps = this.deps.waypoints;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < wps.length; i++) {
      if (Math.abs(wps[i].pos.y - at.y) > 1.5 || wps[i].links.length === 0) continue;
      const d = wps[i].pos.distanceToSquared(at);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  }

  // ------------------------------------------------------------ cover fight

  /** Roughly half the squad fights from cover; the rest stand in the open. */
  private usesCover = Math.random() < 0.55;
  private coverPhase: 'expose' | 'toCover' | 'inCover' | 'toPeek' | 'toSlot' | 'knelt' = 'expose';
  private coverTimer = 1.2 + Math.random();
  private coverPos: THREE.Vector3 | null = null;
  private peekPos: THREE.Vector3 | null = null;

  /** Would an eye at `pos` have line-of-sight to the player? (both-way ray, no cone) */
  private visibleFrom(pos: THREE.Vector3): boolean {
    const { player, occluders } = this.deps;
    const eye = EnemyAI.tmpA.set(pos.x, pos.y + this.enemy.eyeHeight, pos.z);
    const target = player.eyePosition(EnemyAI.tmpB);
    const to = target.clone().sub(eye);
    const dist = to.length();
    to.normalize();
    this.raycaster.set(eye, to);
    this.raycaster.far = dist - 0.1;
    if (this.raycaster.intersectObjects(occluders, false).length > 0) return false;
    this.raycaster.set(target, to.clone().negate());
    this.raycaster.far = dist - 0.1;
    return this.raycaster.intersectObjects(occluders, false).length === 0;
  }

  /**
   * Nearby spot that breaks line-of-sight — behind a wall, pillar or cubicle.
   *
   * It has to be somewhere he can actually get to and stand: a straight, clear
   * run with room around the end of it. Any random point used to do, and one
   * hard up against a desk can never be reached (he keeps his distance from
   * furniture) — so he circled it for good, out of the fight, never firing.
   */
  private findCover(): THREE.Vector3 | null {
    const p = this.enemy.position;
    const dir = EnemyAI.tmpE;
    for (const d of [1.2, 2, 2.8]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
        dir.set(Math.cos(a), 0, Math.sin(a));
        if (!this.pathClear(dir, d)) continue;
        const cand = new THREE.Vector3(p.x + dir.x * d, p.y, p.z + dir.z * d);
        if (!this.visibleFrom(cand)) return cand;
      }
    }
    return null;
  }

  private updateCoverFight(dt: number, seen: boolean): void {
    const enemy = this.enemy;
    const player = this.deps.player;
    this.coverTimer -= dt;
    switch (this.coverPhase) {
      case 'expose': {
        // Out in the open: face them, get shots off, then look for cover.
        // Only the LIVE position when they can actually be seen — turning to
        // follow someone through a wall is how an agent ends up sweeping his
        // arms through it, tracking a player he has no business knowing about.
        enemy.faceToward(seen ? player.position : this.lastKnownPlayerPos, dt, 9);
        enemy.setWalk(0.2);
        if (this.reactionTimer > 0) {
          this.reactionTimer -= dt;
          break;
        }
        this.fireTimer -= dt;
        if (seen && this.fireTimer <= 0 && this.canShoot) {
          this.fireTimer = this.relentless ? this.nextShot() : 0.95 + Math.random() * 0.5;
          this.deps.enemyFire(enemy);
        }
        if (this.coverTimer <= 0 && !this.gun?.reloading) {
          // Something to get down behind and lean out from, for choice
          const slot = Math.random() < 0.8 ? this.findSlot() : null;
          const cover = slot ? null : this.findCover();
          if (slot) this.takeSlot(slot);
          else if (cover) {
            this.coverPos = cover;
            this.peekPos = enemy.position.clone();
            this.coverPhase = 'toCover';
            // A few metres is a second's dash; if it is taking longer than
            // that, something is in the way and he gives it up
            this.coverTimer = 1.2 + enemy.position.distanceTo(cover) / INVESTIGATE_SPEED;
          } else {
            this.coverTimer = 1.5 + Math.random(); // nothing to hide behind here
          }
        }
        break;
      }
      case 'toSlot':
        this.runToSlot(dt);
        break;
      case 'knelt':
        this.kneltFight(dt, seen);
        break;
      case 'toCover':
        if (this.moveToward(this.coverPos!, INVESTIGATE_SPEED * 1.15, dt, 0.3)) {
          this.coverPhase = 'inCover';
          this.coverTimer = 0.8 + Math.random() * 1.4;
        } else if (this.coverTimer <= 0) {
          // Couldn't get there: back to shooting from wherever he's got to
          this.coverPhase = 'expose';
          this.coverTimer = 1.5 + Math.random();
          this.fireTimer = Math.min(this.fireTimer, 0.3);
        }
        break;
      case 'inCover':
        // Tucked away, weapon up, waiting a beat before the peek
        enemy.faceToward(this.peekPos ?? this.lastKnownPlayerPos, dt, 7);
        enemy.setWalk(0);
        if (this.coverTimer <= 0) {
          this.coverPhase = 'toPeek';
          this.coverTimer = 1.2 + enemy.position.distanceTo(this.peekPos!) / INVESTIGATE_SPEED;
        }
        break;
      case 'toPeek':
        if (this.moveToward(this.peekPos!, INVESTIGATE_SPEED * 1.25, dt, 0.3) || seen || this.coverTimer <= 0) {
          // Out again: a short, aggressive exposure
          this.coverPhase = 'expose';
          this.coverTimer = 1.1 + Math.random() * 0.9;
          this.fireTimer = 0.25 + Math.random() * 0.3; // snap shot right out of the peek
        }
        break;
    }
  }

  // ------------------------------------------------- down behind something, leaning out of it

  private slot: Slot | null = null;
  /** What's left of this lean: rounds (bursts) to fire, and how long till the next. */
  private shots = 0;
  private wait = 0;
  /** Out of his cover's shelter this long, and with nobody to shoot at this long. */
  private bare = 0;
  private blind = 0;
  private lookT = 0;
  private open = false;

  private get canShoot(): boolean {
    return this.gun?.canShoot ?? true;
  }

  /** Something solid within `r` of a point, that a man would be stood in. */
  private solidAt(p: THREE.Vector3, r: number): boolean {
    return this.deps.colliders.some(({ box: b, disabled }) => !disabled && b.max.y > p.y + 0.3 && b.min.y < p.y + 1.6 && p.x > b.min.x - r && p.x < b.max.x + r && p.z > b.min.z - r && p.z < b.max.z + r);
  }

  /** Whether there's a clear line from there to Ravi's eyes. */
  private lineFrom(from: THREE.Vector3): boolean {
    const { player, occluders } = this.deps;
    const target = player.eyePosition(EnemyAI.tmpB);
    const to = target.clone().sub(from);
    const dist = to.length();
    to.normalize();
    this.raycaster.set(from, to);
    this.raycaster.far = dist - 0.1;
    if (this.raycaster.intersectObjects(occluders, false).length > 0) return false;
    this.raycaster.set(target, to.negate());
    this.raycaster.far = dist - 0.1;
    return this.raycaster.intersectObjects(occluders, false).length === 0;
  }

  /** The two places to kneel behind a box as things stand, one by each edge of it as he'd face Ravi. */
  private slotsOf(box: THREE.Box3): Slot[] {
    const eye = this.deps.player.position;
    const y = this.enemy.position.y;
    const d = box.getCenter(new THREE.Vector3()).sub(eye).setY(0);
    if (d.length() < 3) return [];
    d.normalize();
    const across = new THREE.Vector3(-d.z, 0, d.x); // to Ravi's right, so to the left of a man facing him
    const corners = [box.min.x, box.max.x].flatMap((x) => [box.min.z, box.max.z].map((z) => new THREE.Vector3(x, y, z)));
    const out: Slot[] = [];
    for (const side of [1, -1] as const) {
      const edge = corners.reduce((a, c) => (c.dot(across) * side > a.dot(across) * side ? c : a));
      const at = edge.clone().addScaledVector(across, -side * IN);
      // Straight back from there till he's clear of it
      const within = (): boolean => at.x > box.min.x - BEHIND && at.x < box.max.x + BEHIND && at.z > box.min.z - BEHIND && at.z < box.max.z + BEHIND;
      let k = 0;
      while (k < 4 && within()) {
        at.addScaledVector(d, 0.06);
        k += 0.06;
      }
      // Room for him, and for him to lean out past the edge
      const lean = at.clone().addScaledVector(across, side * 0.75);
      if (k >= 4 || this.solidAt(at, 0.4) || this.solidAt(lean, 0.05)) continue;
      out.push({ box, side, at, out: at.clone().addScaledVector(across, side * 0.5).setY(y + 0.98) });
    }
    return out;
  }

  /** The closest place to kneel that nobody's in, that he can run straight to, and shoot from once he's there. */
  private findSlot(): Slot | null {
    if (!this.gun?.on) return null;
    const me = this.enemy.position;
    const pp = this.deps.player.position;
    if (Math.abs(pp.y - me.y) > 1.2) return null;
    const list: { s: Slot; d: number }[] = [];
    for (const { box: b, disabled, glass } of this.deps.colliders) {
      if (disabled || glass || b.min.y > me.y + 0.25 || b.max.y < me.y + COVER_H || b.max.x - b.min.x > 8 || b.max.z - b.min.z > 8) continue;
      if (Math.max(b.min.x - me.x, me.x - b.max.x, b.min.z - me.z, me.z - b.max.z) > DASH_FAR) continue;
      for (const s of this.slotsOf(b)) {
        const d = Math.hypot(s.at.x - me.x, s.at.z - me.z);
        if (d < DASH_FAR && s.at.distanceTo(pp) > 3.2) list.push({ s, d });
      }
    }
    list.sort((a, b) => a.d - b.d);
    for (const { s, d } of list.slice(0, 6)) {
      if (LevelGunman.taken(s.at, this.enemy)) continue;
      const dir = s.at.clone().sub(me).setY(0);
      if (d > 0.05) dir.divideScalar(d);
      if (d > 0.9 && !this.pathClear(dir, d - 0.7)) continue;
      if (!this.gun.canStep(me, s.at) || !this.lineFrom(s.out)) continue;
      return s;
    }
    return null;
  }

  private takeSlot(slot: Slot): void {
    this.slot = slot;
    this.gun!.claim = slot.at;
    this.coverPhase = 'toSlot';
    this.coverTimer = 1.2 + this.enemy.position.distanceTo(slot.at) / DASH;
  }

  /** Up off his knee, wherever he's got to, and back to the ordinary fight. */
  private leaveSlot(): void {
    if (!this.slot) return;
    this.slot = null;
    if (this.gun) {
      this.gun.claim = null;
      this.gun.kneel(null);
    }
    this.coverPhase = 'expose';
    this.coverTimer = 2.2 + Math.random() * 1.5;
    this.fireTimer = 0.6 + Math.random() * 0.4;
  }

  /** Flat out to it, bent low, and down on his knee over the last of it. */
  private runToSlot(dt: number): void {
    const enemy = this.enemy;
    const to = this.slot!.at;
    const p = enemy.position;
    const left = Math.hypot(to.x - p.x, to.z - p.z);
    const go = Math.min(left, DASH * Math.min(1, 0.4 + left * 0.8) * dt);
    if (left > 1e-3) {
      if (left > 0.4) enemy.faceToward(EnemyAI.tmpC.copy(p).add(EnemyAI.tmpD.set((to.x - p.x) / left, 0, (to.z - p.z) / left).multiplyScalar(4)), dt, 11);
      p.x += ((to.x - p.x) / left) * go;
      p.z += ((to.z - p.z) / left) * go;
      this.resolveCollisions();
    }
    enemy.setWalk(1);
    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      this.stepTimer = 0.28;
      this.deps.audio.enemyFootstep(this.playerDistance());
    }
    if (left < 0.3) {
      this.coverPhase = 'knelt';
      this.gun!.kneel(this.slot!.side);
      this.shots = 0;
      this.bare = this.blind = 0;
      this.coverTimer = 0.9 + Math.random() * 0.8;
    } else if (this.coverTimer <= 0) this.leaveSlot(); // (couldn't get there)
  }

  /** Behind it: sit tight, lean out and fire a few, back in; reload in there when he's nearly dry. */
  private kneltFight(dt: number, seen: boolean): void {
    const enemy = this.enemy;
    const g = this.gun!;
    const a = g.anim;
    const p = enemy.position;
    enemy.setWalk(0);
    if (!g.on) return this.leaveSlot();
    const player = this.deps.player;
    if ((this.lookT -= dt) <= 0) {
      this.lookT = 0.2;
      // (Ravi's moved round a little: shuffled along to stay behind it)
      if (!a.leaning) {
        const now = this.slotsOf(this.slot!.box).find((s) => s.side === this.slot!.side);
        if (now && now.at.distanceTo(p) < 0.9) {
          this.slot = now;
          g.claim = now.at;
        }
      }
      this.open = this.lineFrom(this.slot!.out);
    }
    const s = this.slot!;
    enemy.faceToward(seen || this.open || this.relentless ? player.position : this.lastKnownPlayerPos, dt, 9);
    if (!a.leaning) {
      const off = Math.hypot(s.at.x - p.x, s.at.z - p.z);
      if (off > 0.02) {
        const k = Math.min(1, (dt * (a.down ? 1.1 : 2.6)) / off);
        p.x += (s.at.x - p.x) * k;
        p.z += (s.at.z - p.z) * k;
      }
    }
    // Got round the side of him, or right on top of him, or gone: up and at it
    const from = player.eyePosition(EnemyAI.tmpB);
    const chest = EnemyAI.tmpC.set(p.x, p.y + 0.45, p.z).sub(from).normalize();
    this.spotRay.set(from, chest);
    this.bare = a.leaning || this.spotRay.intersectBox(s.box, EnemyAI.tmpD) ? 0 : this.bare + dt;
    this.blind = this.open ? 0 : this.blind + dt;
    if ((this.bare > 0.7 || this.blind > 3 || this.playerDistance() < 2.4 || Math.abs(player.position.y - p.y) > 1.4) && a.tucked && !a.reloading) return this.leaveSlot();
    if (a.reloading) return;
    this.wait -= dt;
    if (a.leaning) {
      if ((this.shots <= 0 || this.blind > 0.5) && this.canShoot) {
        a.leaning = false;
        this.coverTimer = 1.1 + Math.random() * 1.7;
      } else if (a.out && this.wait <= 0 && this.canShoot && this.shots > 0 && this.open) {
        this.shots--;
        this.wait = 0.6 + Math.random() * 0.35;
        this.deps.enemyFire(enemy);
      }
      return;
    }
    if (!a.tucked) return;
    if (g.dry && !g.limp) {
      g.reload();
      this.coverTimer = a.reloadTime + 0.3 + Math.random() * 0.6;
    } else if (this.coverTimer <= 0 && this.open) {
      a.leaning = true;
      this.shots = 2 + Math.floor(Math.random() * 3);
      this.wait = 0;
    }
  }

  // ------------------------------------------------- cover in the open

  private spot: CoverSpot | null = null;
  private spotPhase: 'toCover' | 'down' | 'up' = 'toCover';
  private spotT = 0;
  /** Seconds since he set off for the spot he's running to. */
  private runT = 0;
  /** How many more times he comes up from this spot before moving on. */
  private pops = 0;
  private crouch = 0;
  private posed = false;
  private spotRay = new THREE.Ray();
  private static tmpE = new THREE.Vector3();

  /** Down into a crouch (or back up out of one), eased. */
  private crouchTo(want: number, dt: number): void {
    if (this.gun) {
      // Down on a knee, turned in behind it, on whichever side its nearer edge is
      if (want === 0) {
        if (!this.slot) this.gun.kneel(null);
      } else if (!this.gun.anim.cover && this.spot) {
        const c = this.spot.box.getCenter(EnemyAI.tmpC).sub(this.enemy.position);
        const left = -c.x * Math.cos(this.enemy.yaw) + c.z * Math.sin(this.enemy.yaw);
        this.gun.kneel(left > 0 ? -1 : 1);
      }
      return;
    }
    if (!this.posed && want === 0) return;
    this.crouch += (want - this.crouch) * Math.min(1, dt * 8);
    if (this.crouch > 0.02) {
      this.enemy.pose = { crouch: this.crouch };
      this.posed = true;
    } else {
      this.crouch = 0;
      this.enemy.pose = null;
      this.posed = false;
    }
  }

  private releaseSpot(): void {
    if (this.spot && this.spot.taken === this.enemy) this.spot.taken = null;
    this.spot = null;
  }

  /** Is `spot`'s cover between it and the player: a crouched man's chest behind it, the player's past it? */
  private spotCovers(spot: CoverSpot): boolean {
    const player = this.deps.player;
    const from = EnemyAI.tmpE.set(spot.pos.x, 0.7, spot.pos.z);
    const to = player.eyePosition(EnemyAI.tmpB);
    to.y -= 0.45;
    const d = to.sub(from);
    const len = d.length();
    if (len < 0.5) return false;
    this.spotRay.set(from, d.divideScalar(len));
    const hit = this.spotRay.intersectBox(spot.box, EnemyAI.tmpC);
    return hit !== null && hit.distanceTo(from) < len - 0.5;
  }

  /**
   * The best free spot to go to next: a short run, ending up nearer the
   * player than he is now (but not on top of him), with its cover between
   * them. Null if there's nowhere worth it.
   */
  private pickSpot(): CoverSpot | null {
    const spots = this.deps.coverSpots!;
    const me = this.enemy.position;
    const pp = this.deps.player.position;
    const now = me.distanceTo(pp);
    // A bound of ten metres or so toward him, settling at 12 to 30 out
    const want = THREE.MathUtils.clamp(now - 10, 12, 30);
    let best: CoverSpot | null = null;
    let bestScore = Infinity;
    for (const s of spots) {
      if (s === this.spot) continue;
      if (s.taken && s.taken !== this.enemy && s.taken.alive) continue;
      const run = s.pos.distanceTo(me);
      if (run > 24) continue;
      const toP = s.pos.distanceTo(pp);
      if (toP < 9 || toP > 45) continue;
      // Only ever toward him: never a spot further off than where he is
      if (toP > now + 2) continue;
      const score = Math.abs(toP - want) + run * 0.35 + Math.random() * 3;
      if (score >= bestScore) continue;
      if (!this.spotCovers(s)) continue;
      best = s;
      bestScore = score;
    }
    return best;
  }

  /** Off to a new spot, if there is one; true if he's going. */
  private moveOn(): boolean {
    const next = this.pickSpot();
    if (!next) return false;
    this.releaseSpot();
    this.spot = next;
    next.taken = this.enemy;
    this.spotPhase = 'toCover';
    this.runT = 0;
    return true;
  }

  /**
   * One fight from cover in the open. Returns false when he has no spot and
   * found none either: the ordinary fight has him for now, and every couple
   * of seconds he looks again.
   */
  private updateSpotFight(dt: number): boolean {
    const enemy = this.enemy;
    const player = this.deps.player;
    this.spotT -= dt;
    if (!this.spot) {
      if (this.spotT > 0 || !this.moveOn()) {
        if (this.spotT <= 0) this.spotT = 1.6 + Math.random() * 1.4;
        return false;
      }
    }
    const spot = this.spot!;
    const dist = this.playerDistance();
    switch (this.spotPhase) {
      case 'toCover': {
        this.crouchTo(0, dt);
        enemy.setRun(true);
        this.runT += dt;
        if (this.moveToward(spot.pos, INVESTIGATE_SPEED * 1.45, dt, 0.45)) {
          enemy.setRun(false);
          this.spotPhase = 'down';
          this.spotT = 0.5 + Math.random() * 1.0;
          this.pops = 1 + Math.floor(Math.random() * 3);
        } else if (this.runT > 7 + spot.pos.distanceTo(enemy.position) * 0.5) {
          // Not getting there (boxed in somewhere): give it up, fight where he is a while
          enemy.setRun(false);
          this.releaseSpot();
          this.spotT = 2.5;
          return false;
        }
        return true;
      }
      case 'down': {
        this.crouchTo(0.85, dt);
        enemy.setWalk(0);
        enemy.faceToward(player.position, dt, 6);
        // Round the side of it, or right on top of him: this one's no good any more
        if (dist < 7 || !this.spotCovers(spot)) {
          if (this.moveOn()) return true;
          if (dist < 7) {
            // Nowhere to go: stand and fight it out
            this.releaseSpot();
            this.spotT = 3;
            return false;
          }
        }
        if (this.spotT <= 0) {
          this.spotPhase = 'up';
          this.spotT = 1.4 + Math.random() * 1.3;
          this.fireTimer = 0.3 + Math.random() * 0.3;
        }
        return true;
      }
      case 'up': {
        this.crouchTo(0, dt);
        enemy.setWalk(0);
        enemy.faceToward(player.position, dt, 9);
        this.fireTimer -= dt;
        if (this.fireTimer <= 0) {
          this.fireTimer = 0.5 + Math.random() * 0.45;
          if (dist < 50 && !this.gun?.down && this.visibleFrom(enemy.position)) this.deps.enemyFire(enemy);
        }
        if (this.spotT <= 0) {
          this.pops--;
          // Done here: on to the next one nearer him, or back down if there isn't one
          if (this.pops > 0 || !this.moveOn()) {
            this.spotPhase = 'down';
            this.spotT = 1 + Math.random() * 1.6;
            if (this.pops <= 0) this.pops = 2;
          }
        }
        return true;
      }
    }
    return true;
  }

  /**
   * Push the enemy out of any level collider it overlaps (walls, cubicles,
   * desks, unbroken glass) along the axis of least penetration, so they
   * slide along surfaces instead of walking into them.
   */
  /**
   * Is a body-sized probe clear along `dir` for `dist` metres?
   *
   * Uses a wider radius than the collision resolve, so a path counted as
   * clear leaves room to walk it rather than scraping down it.
   */
  private pathClear(dir: THREE.Vector3, dist: number): boolean {
    const p = this.enemy.position;
    const R = 0.55;
    const steps = Math.max(2, Math.ceil(dist / 0.3));
    for (let i = 1; i <= steps; i++) {
      const t = (i / steps) * dist;
      const x = p.x + dir.x * t;
      const z = p.z + dir.z * t;
      for (const c of this.deps.colliders) {
        if (c.disabled) continue;
        const b = c.box;
        if (b.max.y <= p.y + 0.5 || b.min.y >= p.y + 1.6) continue;
        if (x > b.min.x - R && x < b.max.x + R && z > b.min.z - R && z < b.max.z + R) return false;
      }
    }
    return true;
  }

  /**
   * A shove away from anything they are too close to, strongest when nearly
   * touching and nothing at all past MARGIN.
   *
   * The deflection search gets them AROUND a corner; this is what keeps them
   * off the wall while they do it. Being continuous, it cannot oscillate the
   * way a left/right decision can — and in a corridor or a doorway the two
   * sides cancel, so it quietly centres them instead of steering them at all.
   */
  private wallPush(out: THREE.Vector3): THREE.Vector3 {
    const p = this.enemy.position;
    const MARGIN = 0.85;
    out.set(0, 0, 0);
    for (const c of this.deps.colliders) {
      if (c.disabled) continue;
      const b = c.box;
      if (b.max.y <= p.y + 0.5 || b.min.y >= p.y + 1.6) continue;
      const cx = Math.min(Math.max(p.x, b.min.x), b.max.x);
      const cz = Math.min(Math.max(p.z, b.min.z), b.max.z);
      let dx = p.x - cx;
      let dz = p.z - cz;
      let d = Math.hypot(dx, dz);
      if (d >= MARGIN) continue;
      if (d < 1e-4) {
        // Inside it: straight out, away from its middle, at full strength.
        // Dividing by the near-zero distance here made the push ten thousand
        // times too strong, and threw a man stood inside a box clean out of
        // the building in one frame.
        dx = p.x - (b.min.x + b.max.x) / 2;
        dz = p.z - (b.min.z + b.max.z) / 2;
        d = Math.hypot(dx, dz);
        if (d < 1e-4) {
          dx = 1;
          dz = 0;
          d = 1;
        }
        out.x += dx / d;
        out.z += dz / d;
        continue;
      }
      const w = (MARGIN - d) / MARGIN;
      out.x += (dx / d) * w;
      out.z += (dz / d) * w;
    }
    return out;
  }

  /** Rotate `dir` about Y, in place. */
  private static turn(dir: THREE.Vector3, a: number): THREE.Vector3 {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return dir.set(dir.x * c - dir.z * s, 0, dir.x * s + dir.z * c).normalize();
  }

  /** The best heading on one given side, widening until something is clear. */
  private deflect(desired: THREE.Vector3, side: number, look: number): THREE.Vector3 {
    const cand = EnemyAI.tmpB;
    let widest = 0;
    for (const ang of [0.55, 1.0, 1.5, 2.1, 2.7]) {
      cand.copy(desired);
      EnemyAI.turn(cand, ang * side);
      widest = ang;
      if (this.pathClear(cand, look)) return desired.copy(cand);
    }
    // Nothing on this side is clear. Take the widest anyway rather than
    // switching sides — switching is what starts the buzzing.
    return EnemyAI.turn(desired, widest * side);
  }

  /**
   * Turn the direction they WANT to go into one they can actually walk.
   *
   * Without this they walked dead at the target and left resolveCollisions to
   * shove them out of whatever they hit — which, frame after frame, is an
   * agent grinding along a wall going nowhere. It only showed up once there
   * were targets off the waypoint graph to chase: an investigate point or a
   * last-known player position can be straight through a wall.
   *
   * The commitment is the delicate part. A first attempt re-picked a side
   * every frame and just SEARCHED the old side first, so the moment that side
   * closed up it switched — and the agent buzzed on the spot at 1080 deg/sec,
   * flipping every second frame. So: once a side is chosen it is held outright
   * for avoidHold, the hold is not refreshed while it runs, and the direct
   * line has to be clear well past the probe distance before the avoidance is
   * given up at all. Releasing on the short probe put them straight back into
   * the same corner.
   */
  private steerAround(desired: THREE.Vector3, dt: number): THREE.Vector3 {
    const LOOK = 1.6;
    this.avoidHold = Math.max(0, this.avoidHold - dt);
    this.escapeTimer = Math.max(0, this.escapeTimer - dt);

    // Shoved out of a corner at a random angle: ignore everything else and go
    if (this.escapeTimer > 0) return EnemyAI.turn(desired, this.escapeAngle);

    // Mid-avoidance: stay on the committed side until there is real daylight
    if (this.avoidHold > 0 && this.avoidSide !== 0) {
      if (this.pathClear(desired, LOOK * 1.8)) {
        this.avoidSide = 0;
        this.avoidHold = 0;
        return desired;
      }
      return this.deflect(desired, this.avoidSide, LOOK);
    }

    if (this.pathClear(desired, LOOK)) {
      this.avoidSide = 0;
      return desired;
    }

    // Free to choose: take the side that opens up at the shallowest angle,
    // then commit to it and stop thinking about it for a beat.
    let bestSide = 1;
    let bestAng = Infinity;
    const cand = EnemyAI.tmpB;
    for (const side of [1, -1]) {
      for (const ang of [0.55, 1.0, 1.5, 2.1, 2.7]) {
        cand.copy(desired);
        EnemyAI.turn(cand, ang * side);
        if (this.pathClear(cand, LOOK)) {
          if (ang < bestAng) {
            bestAng = ang;
            bestSide = side;
          }
          break;
        }
      }
    }
    this.avoidSide = bestSide;
    this.avoidHold = 1.2;
    return this.deflect(desired, bestSide, LOOK);
  }

  private resolveCollisions(): void {
    const p = this.enemy.position;
    const R = 0.42; // wide enough that the ragdoll arms never spawn inside a wall
    for (let pass = 0; pass < 2; pass++) {
      for (const c of this.deps.colliders) {
        if (c.disabled) continue;
        const b = c.box;
        // Horizontal slab of the enemy's capsule; skip floors (top below the knees)
        // Skip floors and anything below the knee (stair treads) so they can climb
        if (b.max.y <= p.y + 0.5 || b.min.y >= p.y + 1.6) continue;
        const ox = Math.min(p.x + R - b.min.x, b.max.x - (p.x - R));
        const oz = Math.min(p.z + R - b.min.z, b.max.z - (p.z - R));
        if (ox <= 0 || oz <= 0) continue;
        if (ox < oz) p.x += p.x < (b.min.x + b.max.x) / 2 ? -ox : ox;
        else p.z += p.z < (b.min.z + b.max.z) / 2 ? -oz : oz;
      }
    }
  }

  /** Straight-line steering used along waypoint links. Returns true on arrival. */
  /**
   * Route via the waypoint graph toward a position (possibly on another
   * floor). Used whenever a target isn't on this floor: enemies take the
   * stairs, never the shortcut through the slab.
   */
  private routeTo(target: THREE.Vector3): boolean {
    const wps = this.deps.waypoints;
    const nearest = (p: THREE.Vector3, y: number): number => {
      let best = -1;
      let bestD = Infinity;
      for (let i = 0; i < wps.length; i++) {
        if (Math.abs(wps[i].pos.y - y) > 1.5 || wps[i].links.length === 0) continue;
        const d = wps[i].pos.distanceToSquared(p);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      return best;
    };
    const start = nearest(this.enemy.position, this.enemy.position.y);
    const dest = nearest(target, target.y);
    if (start < 0 || dest < 0) return false;
    const prev = new Map<number, number>([[start, -1]]);
    const queue = [start];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur === dest) break;
      for (const n of wps[cur].links) {
        if (!prev.has(n)) {
          prev.set(n, cur);
          queue.push(n);
        }
      }
    }
    if (!prev.has(dest)) return false;
    const route: number[] = [];
    for (let n = dest; n !== -1; n = prev.get(n)!) route.unshift(n);
    this.path = route;
    this.targetWp = this.path.shift()!;
    return true;
  }

  /** Follow the planned route one leg at a time. Returns true when the route is done. */
  private followRoute(speed: number, dt: number): boolean {
    const wp = this.deps.waypoints[this.targetWp];
    if (this.moveToward(wp.pos, speed, dt, 0.4, true)) {
      if (this.path.length === 0) return true;
      this.targetWp = this.path.shift()!;
    }
    return false;
  }

  private moveToward(target: THREE.Vector3, speed: number, dt: number, arriveDist = 0.35, followY = false): boolean {
    const enemy = this.enemy;
    const to = EnemyAI.tmpA.set(target.x - enemy.position.x, 0, target.z - enemy.position.z);
    const dist = to.length();
    if (dist < arriveDist) {
      enemy.setWalk(0);
      return true;
    }
    to.normalize();
    // Walk the way that is actually walkable, and face that way too — an
    // agent staring at a target through a wall while sliding along it is
    // exactly what reads as hugging.
    this.steerAround(to, dt);
    if (to.lengthSq() < 0.01) {
      enemy.setWalk(0);
      return false;
    }
    // Hold a standoff from the walls on the way. Deflection alone still let
    // them graze along whatever they were rounding.
    const push = this.wallPush(EnemyAI.tmpD);
    if (push.lengthSq() > 1e-6) to.addScaledVector(push, 0.9).normalize();
    // Ease onto the chosen heading instead of snapping to it. Steering is a
    // per-frame decision and the geometry it reads changes as they move, so
    // without a rate limit a corner can spin them on the spot — which is what
    // sent the weapon lights swinging.
    if (this.steerDir.lengthSq() < 0.01) {
      // Seed from where they are already facing, not from the first heading
      // we want — otherwise every agent snaps round the instant play starts.
      this.enemy.forwardDir(this.steerDir);
    } else {
      const cur = Math.atan2(this.steerDir.x, this.steerDir.z);
      let d = Math.atan2(to.x, to.z) - cur;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      const a = cur + THREE.MathUtils.clamp(d, -4.5 * dt, 4.5 * dt);
      this.steerDir.set(Math.sin(a), 0, Math.cos(a));
    }
    to.copy(this.steerDir);
    EnemyAI.tmpC.copy(enemy.position).addScaledVector(to, 2);
    enemy.faceToward(EnemyAI.tmpC, dt, 6);
    const step = Math.min(speed * dt, dist);
    enemy.position.addScaledVector(to, step);

    // Still shuffling on the spot after all that? Stop being clever, turn a
    // random way and walk that for a moment to break the deadlock.
    this.stuckTimer += dt;
    if (this.stuckTimer > 1.3) {
      if (enemy.position.distanceTo(this.stuckAnchor) < 0.4) {
        this.avoidSide = Math.random() < 0.5 ? 1 : -1;
        this.avoidHold = 1.8;
        this.escapeTimer = 0.9;
        this.escapeAngle = (0.9 + Math.random() * 0.9) * this.avoidSide;
      }
      this.stuckAnchor.copy(enemy.position);
      this.stuckTimer = 0;
    }
    // Climb/descend ONLY along waypoint links (the stairs). Chasing a target
    // on another floor never changes height — that's what routeTo is for.
    if (followY) enemy.position.y += (target.y - enemy.position.y) * Math.min(1, step / Math.max(0.001, dist));
    this.resolveCollisions();
    enemy.setWalk(Math.min(1, speed / 2.5));

    // Footstep noise for the player to track
    this.stepTimer -= dt;
    if (this.stepTimer <= 0) {
      this.stepTimer = 0.38;
      this.deps.audio.enemyFootstep(this.playerDistance());
    }
    return false;
  }
}
