import * as THREE from 'three';

/**
 * What a level put on the graphics card goes with it.
 *
 * Three.js keeps every model and picture it has ever drawn until each is
 * thrown away by name, and a level is thousands of them, half of them made
 * mid-fight. Left there, a run through the game (or a hard level's worth of
 * restarts) piled up gigabytes, until things slowed down or the page died.
 *
 * So everything that goes up is written down here, and when a level's done the
 * lot is let go. Nothing's lost by it: anything still wanted (Ravi's own
 * hands, the agents, the guns) is sent up again the next time it's drawn,
 * which is under the next loading card.
 *
 * Left alone: render targets and their depth, whose picture only exists on
 * the card and so couldn't be sent again.
 */
type Held = (THREE.Texture | THREE.BufferGeometry | THREE.InstancedMesh) & { isDepthTexture?: boolean };
const up = new Set<Held>();

/** The renderer listens for the end of everything it sends up: that's how it's known. */
for (const { prototype } of [THREE.Texture, THREE.BufferGeometry, THREE.InstancedMesh] as unknown as { prototype: THREE.EventDispatcher<{ dispose: object }> & Held }[]) {
  const { addEventListener, removeEventListener } = THREE.EventDispatcher.prototype;
  prototype.addEventListener = function (this: Held, type: never, listener: never): void {
    if (type === 'dispose' && !this.isDepthTexture) up.add(this);
    addEventListener.call(this, type, listener);
  } as never;
  prototype.removeEventListener = function (this: Held, type: never, listener: never): void {
    if (type === 'dispose') up.delete(this);
    removeEventListener.call(this, type, listener);
  } as never;
}

/** Between levels: everything off the card. */
export function sweepGpu(): void {
  for (const x of [...up]) x.dispose();
  up.clear();
}
