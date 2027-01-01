/**
 * EventBus — tiny typed pub/sub hub decoupling gameplay systems.
 * Systems publish gameplay facts (gunshots, kills, UI intents) and
 * interested parties subscribe without holding hard references.
 */
export type EventHandler<T = any> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<string, Set<EventHandler>>();

  on<T = any>(event: string, handler: EventHandler<T>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler as EventHandler);
    return () => this.off(event, handler);
  }

  once<T = any>(event: string, handler: EventHandler<T>): () => void {
    const wrapped: EventHandler<T> = (payload) => {
      this.off(event, wrapped);
      handler(payload);
    };
    return this.on(event, wrapped);
  }

  off<T = any>(event: string, handler: EventHandler<T>): void {
    this.listeners.get(event)?.delete(handler as EventHandler);
  }

  emit<T = any>(event: string, payload?: T): void {
    const set = this.listeners.get(event);
    if (!set) return;
    // Copy so handlers that unsubscribe mid-emit don't break iteration.
    for (const handler of [...set]) handler(payload as T);
  }

  clear(): void {
    this.listeners.clear();
  }
}

/** Well-known event names used across the game. */
export const Events = {
  /** {position: THREE.Vector3, radius: number, kind: 'gunshot'|'footstep'|'glass'|'impact'} */
  Sound: 'sound',
  /** {name: string, remaining: number, headshot: boolean} */
  EnemyKilled: 'enemy-killed',
  /** {killer: string} */
  PlayerDied: 'player-died',
  /** {health: number, maxHealth: number} */
  PlayerDamaged: 'player-damaged',
  LevelComplete: 'level-complete',
  /** {slot: number} — a new game, saved into that slot. */
  StartGame: 'start-game',
  /** {slot: number} — the game saved in that slot, from where it was. */
  LoadGame: 'load-game',
  ReturnToMenu: 'return-menu',
  RestartLevel: 'restart-level',
  /** Intro cleared — hand off to the main office level. */
  /** The walk in done, at his desk: on to the opening at his computer. */
  PrologueComplete: 'prologue-complete',
  IntroComplete: 'intro-complete',
  /** Across the gallery and through the door at the end of it: on to the office. */
  BalconyComplete: 'balcony-complete',
  ReturnComplete: 'return-complete',
  RestartIntro: 'restart-intro',
  /** Office floor cleared and the player walked out — on to level three. */
  OfficeComplete: 'office-complete',
  RestartLevel3: 'restart-level3',
  /** Level three cleared — on to the dark floor. */
  Level3Complete: 'level3-complete',
  RestartLevel4: 'restart-level4',
  /** Level four cleared and the back door taken — down to the basement. */
  Level4Complete: 'level4-complete',
  RestartLevel5: 'restart-level5',
  /** Knocked out at the breaker — the screen has gone to black. */
  Level5Complete: 'level5-complete',
  RestartLevel6: 'restart-level6',
  /** The boss's office cleared and the vent found. */
  Level6Complete: 'level6-complete',
  RestartLevel7: 'restart-level7',
  /** The office floor held, the cameras checked, and the stairwell door reached. */
  Level7Complete: 'level7-complete',
  /** {checkpoint: number} — back down the stairwell from the last checkpoint reached. */
  RestartStairwell: 'restart-stairwell',
  /** Down Stairwell B and out of the door at the bottom: on to the car park. */
  StairwellComplete: 'stairwell-complete',
  RestartLevel8: 'restart-level8',
  /** The General down and the Civic away up the road after the boss. */
  Level8Complete: 'level8-complete',
  /** The Well of Death again, from the top. */
  RestartWell: 'restart-well',
  /** The boss out of the gate of the Maut ka Kuan: on to the street. */
  WellComplete: 'well-complete',
  /** {checkpoint: number} — the street again: 0 from the start, 1 from the highway past the cop. */
  RestartStreet: 'restart-street',
  /** The boss up the airstair and into his jet. */
  StreetComplete: 'street-complete',
  /** Level 11 played out: left on the runway, into the van, the crew suited up. */
  RunwayComplete: 'runway-complete',
  /** {checkpoint: number} — the HQ assault again: 0 the gate crash, 1 the towers, 2 the advance, 3 past the breach. */
  RestartHQ: 'restart-hq',
  /** In under the stairs of Calamity Company's headquarters. */
  HQComplete: 'hq-complete',
  /** {checkpoint: number} — Level 13 again: 0 the tube and the sewer, 1 the hall, 2 the lever, 3 the last ladder. */
  RestartLevel13: 'restart-level13',
  /** The door at the end of the walkways blown. */
  Level13Complete: 'level13-complete',
  /** {checkpoint: number} — Level 14 again: 0 the way in, 1 the fight, 2 the run. */
  RestartLevel14: 'restart-level14',
  /** Through the fire door at the end of the hallway. */
  Level14Complete: 'level14-complete',
  /** Into the Atom Warper. */
  Level15Complete: 'level15-complete',
  /** {checkpoint: number} — Level 16 again: 0 the station, 1 the tracker, 2 over the cliff, 3 past the water, 4 the big one, 5 it's dead, 6 its cannons are his, 7 the chasm. */
  RestartLevel16: 'restart-level16',
  /** Into the cave at the end of the canyon: part two. */
  Level16Cave: 'level16-cave',
  /** Out of the cave's far end, and it's come down behind him: the sinkhole. */
  Level16Out: 'level16-out',
  /** {checkpoint: number} — Level 16 part two again: 0 the cave's mouth, 1 past the first chamber. */
  RestartLevel16b: 'restart-level16b',
  /** {checkpoint: number} — the sinkhole again: 0 the way in, then ledge by ledge. */
  RestartSinkhole: 'restart-sinkhole',
  /** Through the receiver at the end of the cave: Level 17. */
  Level16Complete: 'level16-complete',
  /** {checkpoint: number} — Level 17 again: 0 the arrival, 1 the hallway, 2 the offices, 3 the boiler room, 4 the records. */
  RestartLevel17: 'restart-level17',
  /** The last of the B rooms quiet: on up the tower, Level 18. */
  Level17Complete: 'level17-complete',
  /** {checkpoint: number} — Level 18 again: 0 the courtyard, 1 floor 3 (the stalled lift), 2 the north-west lift, 3 the north lift, 4 over the laser, 5 the middle lift, 6 the store under the bridge, 7 the fan room. */
  RestartLevel18: 'restart-level18',
  /** Out of the lift's control cab, through the door: part three, the top floor and its glass. */
  Level18Top: 'level18-top',
  /** {checkpoint: number} — the glass floor again: 0 in at the door; 1 the floor going; 2 to 4 further along. */
  RestartTopfloor: 'restart-topfloor',
  /** Up the stairs at the end of the glass floor: part two, the roof. */
  Level18Roof: 'level18-roof',
  /** {checkpoint: number} — the roof again: 0 out of the door, 1 the run (the boss already aboard). */
  RestartLevel18b: 'restart-level18b',
  /** Off the roof on the end of the grabber, after the jet: Level 19, in her hold. */
  Level18Complete: 'level18-complete',
  /** {checkpoint: number} — Level 19 again: 0 the hold, 1 past the lounge, 2 the cockpit. */
  RestartLevel19: 'restart-level19',
  /** Out of the plane's back door after the boss: part two, the fall. */
  Level19Jump: 'level19-jump',
  /** {checkpoint: number} — the fall again. */
  RestartLevel19b: 'restart-level19b',
  /** Washed up on the island: to be continued. */
  Level19Complete: 'level19-complete',
  /** {checkpoint: number} — Level 20 again: 0 the walk-out, 1 the bell. */
  RestartLevel20: 'restart-level20',
  /** The boss done: the ride home. */
  Level20Complete: 'level20-complete',
  /** Home: the ride back watched to the end of the credits, or skipped. */
  Level21Complete: 'level21-complete',
  /** {level: LevelId} — jump straight to a level from the menu's test page. */
  SelectLevel: 'select-level',
  /** The menu's testing range, unlocked by beating the game: dummies, every weapon, nothing running out. Also its reset. */
  TestRange: 'test-range',
  /** {lethal: boolean} */
  HitMarker: 'hit-marker',
  /** {gun: 'pistol'|'shotgun'|'rifle'} — Ravi pulled the trigger (the crosshair kicks). */
  ShotFired: 'shot-fired',
  Resize: 'resize'
} as const;

/** The levels the menu's test page can start from, in running order. */
export const LEVELS = [
  { id: 'prologue', n: '0', name: 'CLOCKING IN', blurb: 'The lobby, Maheer, and the walk through to his desk' },
  { id: 'intro', n: '1', name: 'THE CALL FLOOR', blurb: 'The desk, the drawer, the first agent' },
  { id: 'return', n: '1 PT 2', name: 'THE WAY OUT', blurb: 'Back across the call floor, the lobby theirs, the tank, the ceiling' },
  { id: 'balcony', n: '1 PT 3', name: 'THE GALLERY', blurb: 'Up the fire stairs, the man on the rail, the atrium fighting back' },
  { id: 'office', n: '2', name: 'DIAL CENTRAL', blurb: 'The call floor proper — pistol, shotgun, AK' },
  { id: 'level3', n: '3', name: 'THE OTHER FLOOR', blurb: 'Upstairs, and whoever is still up there' },
  { id: 'level4', n: '4', name: 'LIGHTS OUT', blurb: 'The dark floor, by torchlight' },
  { id: 'level5', n: '5', name: 'THE SERVICE LIFT', blurb: 'Down to the basement' },
  { id: 'level6', n: '6', name: 'THE BOSS', blurb: 'Tied to a chair in his office' },
  { id: 'level7', n: '7', name: 'THE TOP FLOOR', blurb: 'The staff are fighting back' },
  { id: 'stairwell', n: '8', name: 'STAIRWELL B', blurb: 'All the way down, the hard way' },
  { id: 'level8', n: '9', name: 'THE PARKING LOT', blurb: 'The General' },
  { id: 'well', n: '9 PT 2', name: 'MAUT KA KUAN', blurb: 'After him into the Well of Death, mid-race, round and round the wall' },
  { id: 'street', n: '10', name: 'THE STREET', blurb: 'After him, through traffic, to the airport' },
  { id: 'runway', n: '11', name: 'LEFT ON THE RUNWAY', blurb: 'The jet gets away, and the van turns up' },
  { id: 'hq', n: '12', name: 'CALAMITY COMPANY', blurb: 'Through the gates, the towers, and up to the headquarters' },
  { id: 'level13', n: '13', name: 'THE UNDERWORKS', blurb: 'Down the tube, through the sewers, across the walkways over the abyss' },
  { id: 'level14', n: '14', name: 'THE LABORATORY', blurb: 'The report, the scientists, the rocket and the hallway' },
  { id: 'level15', n: '15', name: 'THE PORTAL ROOM', blurb: 'The suit, the three buttons, the Atom Warper' },
  { id: 'level16', n: '16', name: 'THE FAR SIDE', blurb: 'The station, the tracker, the water, and the thing with the arms' },
  { id: 'level16b', n: '16 PT 2', name: 'THE CAVE', blurb: 'Eggs on the walls, things in the holes, and the way out' },
  { id: 'sinkhole', n: '16 PT 3', name: 'THE SINKHOLE', blurb: 'Up the great hole by the grabber: grips, gulpers, what lives behind the falls, and the gate home' },
  { id: 'level17', n: '17', name: 'THE B WING', blurb: 'Home through the receiver, the floor stormed, two Uzis and room B-7' },
  { id: 'level18', n: '18', name: 'THE LIFT LOBBY', blurb: 'Nine open lifts up the tower: the barrel, the laser, the crew disco, the control room' },
  { id: 'topfloor', n: '18 PT 3', name: 'THE GLASS FLOOR', blurb: 'One more floor before the roof: a corridor of glass, a helicopter alongside it, and the floor coming down behind' },
  { id: 'level18b', n: '18 PT 2', name: 'THE ROOF', blurb: 'Sunrise on the tower runway: his jet rolling, the run, and the grabber on its ladder' },
  { id: 'level19', n: '19', name: 'THE FLYING LOUNGE', blurb: 'Stowed away on the boss\'s plane: the security, the cockpit, the back door' },
  { id: 'level19b', n: '19 PT 2', name: 'FREEFALL', blurb: 'After him, down through the birds, the planes and the FBI' },
  { id: 'level20', n: '20', name: 'THE BOSS', blurb: 'On the beach, in the ring, with his bare hands' },
  { id: 'level21', n: '21', name: 'THE RIDE HOME', blurb: 'The van floats, the sun goes down, and nobody has to do anything' }
] as const;

export type LevelId = (typeof LEVELS)[number]['id'];
