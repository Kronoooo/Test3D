// Séquence des 3 courses du mode CHAMPIONNAT + classement à points cumulé (voir CLAUDE.md,
// section Karting). Vit dans main.js (pas dans KartingMode) : KartingMode est recréé
// entièrement à chaque course (voir "Architecture multi-mode" dans CLAUDE.md), donc l'état qui
// doit SURVIVRE à plusieurs courses — le classement cumulé, la progression dans la séquence —
// ne peut pas être possédé par une instance de mode elle-même détruite/recréée à chaque course.
// Même logique que ChampionshipManager restant hors de KartingMode : c'est main.js qui orchestre
// déjà startKarting() d'une course à l'autre.
import { AI_ROSTER, PLAYER_NAME } from './Racers.js';
import { TRACK_ORDER, getTrack } from './TrackManager.js';

// Barème de points classique (façon F1 ancienne génération) : 1er → 10, ..., 8e → 1, au-delà 0.
export const POINTS_TABLE = [10, 8, 6, 5, 4, 3, 2, 1];

export function pointsForPosition(position) {
  return POINTS_TABLE[position - 1] || 0;
}

export class ChampionshipManager {
  constructor() {
    this.raceIndex = 0; // index dans TRACK_ORDER de la course en cours/à venir
    this.standings = new Map(); // name -> { name, isPlayer, points, bestFinishTime }
    this.standings.set(PLAYER_NAME, { name: PLAYER_NAME, isPlayer: true, points: 0 });
    for (const r of AI_ROSTER) this.standings.set(r.name, { name: r.name, isPlayer: false, points: 0 });
    this.history = []; // { trackId, results: [{name,isPlayer,position,points,finishTime}] }
  }

  get currentTrackId() {
    return TRACK_ORDER[this.raceIndex];
  }

  get currentTrack() {
    return getTrack(this.currentTrackId);
  }

  get raceNumber() {
    return this.raceIndex + 1;
  }

  get totalRaces() {
    return TRACK_ORDER.length;
  }

  get isComplete() {
    return this.raceIndex >= TRACK_ORDER.length;
  }

  // `results` : sortie de KartingMode._buildResults() ([{position, name, isPlayer, bestLap,
  // finishTime}]), déjà triée par position. Attribue les points, avance à la course suivante,
  // renvoie le sous-ensemble utile à l'écran "RACE COMPLETE" (position/points/temps du joueur).
  recordRaceResults(results) {
    const scored = results.map((r) => ({ ...r, points: pointsForPosition(r.position) }));
    for (const r of scored) {
      const entry = this.standings.get(r.name);
      if (entry) entry.points += r.points;
    }
    this.history.push({ trackId: this.currentTrackId, results: scored });
    this.raceIndex++;

    const playerResult = scored.find((r) => r.isPlayer);
    return {
      position: playerResult ? playerResult.position : null,
      points: playerResult ? playerResult.points : 0,
      finishTime: playerResult ? playerResult.finishTime : null,
      raceNumber: this.raceIndex, // course qui vient de se terminer (1-based)
      totalRaces: this.totalRaces,
    };
  }

  // Classement cumulé trié par points décroissants (égalité : le joueur reste comparé comme
  // n'importe quel autre pilote, pas de bonus caché). Formule volontairement simple, pas de
  // barème de départage (le brief ne le demande pas).
  getStandings() {
    return [...this.standings.values()].sort((a, b) => b.points - a.points);
  }

  // Position finale du joueur (1-based) une fois le championnat terminé.
  getPlayerFinalPosition() {
    const standings = this.getStandings();
    return standings.findIndex((s) => s.isPlayer) + 1;
  }
}
