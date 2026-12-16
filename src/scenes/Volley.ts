import type * as THREE from 'three';
import type { Enemy } from '../entities/Enemy';

/** One pellet of a blast that found somebody. */
export interface PelletHit {
  e: Enemy;
  part: string;
  point: THREE.Vector3;
  /** On his feet when it hit him (false: already down, or staggering off a wound). */
  alive: boolean;
}

/**
 * Shotgun V2's blast, while its pellets are being cast: the Arsenal opens
 * it, every pellet goes through the scene's own castBullet (so each level's
 * rules — armour, hit points, who can be hurt — still decide what a pellet
 * does), and the scene notes here who each one found. When the last pellet
 * is down the Arsenal hands the lot back to the scene that cast them, which
 * throws the dead and takes off what was shot off (CombatScene.settleVolley).
 */
export type VolleySettle = (hits: PelletHit[], eye: THREE.Vector3, fwd: THREE.Vector3) => { hit: boolean; kill: boolean };

export const Volley = {
  hits: null as PelletHit[] | null,
  /** The scene the pellets went into, to settle them: set by its castBullet. */
  settle: null as VolleySettle | null
};
