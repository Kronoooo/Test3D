// Gère la logique de course : progression le long du circuit, ordre des checkpoints
// (anti-triche : impossible de valider un tour sans être passé par tous les checkpoints
// dans l'ordre), tours, chronomètre, classement.

export const TOTAL_LAPS = 3;
const CHECKPOINT_RADIUS = 6;
const FINISH_RADIUS = 5;

export class RaceManager {
  constructor(circuit, racers) {
    this.circuit = circuit;
    this.racers = racers; // [{ kart, isPlayer, name }]
    this.raceTime = 0;
    this.finished = false;
    this.results = [];
    for (const r of racers) {
      r.kart.lap = 1;
      r.kart.nextCheckpoint = 0;
      r.kart.lapStartTime = 0;
    }
  }

  update(dt) {
    if (this.finished) return;
    this.raceTime += dt;

    for (const r of this.racers) {
      const kart = r.kart;
      if (kart.finished) continue;

      const progress = kart.progressSample;
      if (!progress) continue;

      // Validation des checkpoints dans l'ordre strict
      const cps = this.circuit.checkpoints;
      if (kart.nextCheckpoint < cps.length) {
        const cp = cps[kart.nextCheckpoint];
        const dx = kart.position.x - cp.point.x;
        const dz = kart.position.z - cp.point.z;
        if (dx * dx + dz * dz < CHECKPOINT_RADIUS * CHECKPOINT_RADIUS) {
          kart.nextCheckpoint++;
        }
      } else {
        // tous les checkpoints validés : vérifie le passage sur la ligne de départ/arrivée
        const start = this.circuit.startSample.point;
        const dx = kart.position.x - start.x;
        const dz = kart.position.z - start.z;
        if (dx * dx + dz * dz < FINISH_RADIUS * FINISH_RADIUS) {
          this._completeLap(r);
        }
      }

      // Classement : distance totale parcourue = tours complets * longueur + progression actuelle
      kart.totalProgress = (kart.lap - 1) * this.circuit.length + progress.distance;
    }

    // Classement trié par distance totale décroissante
    const ranked = [...this.racers].sort((a, b) => b.kart.totalProgress - a.kart.totalProgress);
    ranked.forEach((r, i) => (r.kart.position_ = i + 1));

    if (!this.finished && this.racers.find((r) => r.isPlayer)?.kart.finished) {
      this._maybeEndRace();
    }
  }

  _completeLap(racer) {
    const kart = racer.kart;
    const lapTime = this.raceTime - kart.lapStartTime;
    kart.lapTimes.push(lapTime);
    if (kart.bestLap === null || lapTime < kart.bestLap) kart.bestLap = lapTime;
    kart.lapStartTime = this.raceTime;
    kart.nextCheckpoint = 0;

    if (kart.lap >= TOTAL_LAPS) {
      kart.finished = true;
      kart.finishTime = this.raceTime;
      this.results.push(racer);
    } else {
      kart.lap += 1;
    }
  }

  _maybeEndRace() {
    // La course se termine pour de bon lorsque le joueur a fini (les IA restantes sont
    // "auto-complétées" au classement courant pour ne pas bloquer l'écran de résultats).
    this.finished = true;
    for (const r of this.racers) {
      if (!this.results.includes(r)) this.results.push(r);
    }
    this.results.sort((a, b) => {
      if (a.kart.finished && b.kart.finished) return a.kart.finishTime - b.kart.finishTime;
      if (a.kart.finished) return -1;
      if (b.kart.finished) return 1;
      return b.kart.totalProgress - a.kart.totalProgress;
    });
  }

  getPlayerRacer() {
    return this.racers.find((r) => r.isPlayer);
  }

  getPosition(racer) {
    return racer.kart.position_ || 1;
  }
}
