/**
 * Which blood the game draws, chosen in the admin menu while the two are
 * tried against each other:
 *
 * - 'particles': the original spray — an exit jet of drops, an entry splash
 *   and a little fine mist at the wound.
 * - 'mist': a cloud. Soft red puffs blown out along the hit and hanging a
 *   moment before they thin and sink, with only a few heavy drops in it.
 *
 * Kept in this browser between visits. Every level's ParticleManager asks
 * here on each hit, so a change shows on the next shot.
 */
export type BloodMode = 'particles' | 'mist';

const KEY = 'ravi.blood';

export class BloodStyle {
  private static _mode: BloodMode = BloodStyle.load();

  static get mode(): BloodMode {
    return BloodStyle._mode;
  }

  static set mode(m: BloodMode) {
    BloodStyle._mode = m;
    try {
      localStorage.setItem(KEY, m);
    } catch {
      /* private window: for this visit only */
    }
  }

  private static load(): BloodMode {
    try {
      return localStorage.getItem(KEY) === 'mist' ? 'mist' : 'particles';
    } catch {
      return 'particles';
    }
  }
}
