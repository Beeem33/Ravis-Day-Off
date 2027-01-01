/**
 * Who the menu's level select is for: nobody, until the access code's been typed
 * in on this device (CREDITS → STAFF ACCESS), and from then on whoever plays here.
 *
 * The code itself is nowhere in the game, which anyone can read: what's here is a
 * hash of a key that's slow to work out from it. The key is what's remembered on
 * the device, so a new code shuts everyone out until they type the new one in.
 * To change the code: node tools/access-code.mjs "THE NEW CODE"
 */
const CHECK = 'c70eeca841e7ca4c7302b493f1ee00ae8f4fda1686a490b65e842fe0277e7fd6';
const SALT = 'ravis-day-off/level-select';
const ROUNDS = 200_000;
const KEY = 'ravi.access';

const hex = (b: ArrayBuffer): string => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const bytes = (s: string): Uint8Array<ArrayBuffer> => new Uint8Array(new TextEncoder().encode(s));

export class LevelAccess {
  /** The code's been given on this device. */
  static open = false;
  /** Told when that changes (the menu, if it's up). */
  static onChange: (() => void) | null = null;

  /** What's remembered from last time, checked again. */
  static async restore(): Promise<void> {
    let key: string | null = null;
    try {
      key = localStorage.getItem(KEY);
    } catch {
      /* blocked storage: nothing was kept */
    }
    if (key && (await LevelAccess.fits(key))) LevelAccess.unlock();
  }

  /** A code typed in: right, wrong, or this browser can't tell (no crypto off a plain http address). */
  static async enter(code: string): Promise<'open' | 'wrong' | 'cannot'> {
    // (capitals, spaces and dashes don't matter)
    const plain = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!plain) return 'wrong';
    if (!globalThis.crypto?.subtle) return 'cannot';
    const base = await crypto.subtle.importKey('raw', bytes(plain), 'PBKDF2', false, ['deriveBits']);
    const key = hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(SALT), iterations: ROUNDS }, base, 256));
    if (!(await LevelAccess.fits(key))) return 'wrong';
    try {
      localStorage.setItem(KEY, key);
    } catch {
      /* private window: open for this visit */
    }
    LevelAccess.unlock();
    return 'open';
  }

  private static async fits(key: string): Promise<boolean> {
    if (!globalThis.crypto?.subtle) return false;
    return hex(await crypto.subtle.digest('SHA-256', bytes(key))) === CHECK;
  }

  private static unlock(): void {
    LevelAccess.open = true;
    LevelAccess.onChange?.();
  }
}
