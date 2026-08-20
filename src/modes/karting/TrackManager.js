// Registre des circuits (voir CLAUDE.md, section Karting). Un 4e circuit futur n'est qu'un
// nouveau fichier `tracks/trackN.js` + une entrée ici — `Circuit.js`/`CircuitDecor.js`/
// `CircuitStructures.js` sont déjà génériques et n'ont rien à changer.
import { TRACK1 } from './tracks/track1.js';
import { TRACK2 } from './tracks/track2.js';
import { TRACK3 } from './tracks/track3.js';

export const TRACKS = { track1: TRACK1, track2: TRACK2, track3: TRACK3 };

// Ordre du championnat : difficulté croissante puis la finale nocturne (voir CLAUDE.md).
export const TRACK_ORDER = ['track1', 'track2', 'track3'];

export function getTrack(id) {
  return TRACKS[id];
}

export function getAllTracks() {
  return TRACK_ORDER.map((id) => TRACKS[id]);
}
