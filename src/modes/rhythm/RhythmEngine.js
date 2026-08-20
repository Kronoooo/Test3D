// Moteur de jugement : compare le temps audio actuel (RhythmClock.getSongTime()) à chaque
// note du chart, consomme les hits horodatés de RhythmInput, calcule PERFECT/GREAT/GOOD/MISS
// et la vie restante. Ne dépend JAMAIS du framerate/de `dt` — voir CLAUDE.md, "Mode Rythme".
export const JUDGMENT_WINDOWS = { perfect: 0.05, great: 0.1, good: 0.16 }; // secondes
export const LIFE_MAX = 100;
const LIFE_LOSS = 8; // seule une MISS entame la vie (PERFECT/GREAT/GOOD ne l'entament ni ne la régénèrent)
const LANE_COUNT = 4;

function toNoteState(raw) {
  return { time: raw.time, lane: raw.lane, judged: false, judgment: null };
}

export class RhythmEngine {
  constructor(chart, clock, input, scoreManager) {
    this.notes = chart.map(toNoteState).sort((a, b) => a.time - b.time || a.lane - b.lane);
    this.clock = clock;
    this.input = input;
    this.score = scoreManager;
    this.life = LIFE_MAX;
    this.finished = false;
    this.failed = false;
    this.lastJudgment = null; // { judgment, lane } — dernier jugement rendu, pour le feedback HUD/3D

    // Un index de "prochaine note non expirée" par lane (les notes sont déjà triées par
    // temps) : évite de rescanner tout le chart à chaque frame.
    this._byLane = Array.from({ length: LANE_COUNT }, () => []);
    for (const note of this.notes) this._byLane[note.lane].push(note);
    this._nextIndexByLane = new Array(LANE_COUNT).fill(0);
  }

  update() {
    if (this.finished || this.failed) return;
    const songTime = this.clock.getSongTime();

    // 1) Consomme les hits en attente (horodatés précisément par RhythmInput) contre la note
    //    la plus proche encore non jugée de leur lane.
    for (const hit of this.input.drain()) {
      this._judgeHit(hit.lane, hit.time);
    }

    // 2) Toute note dont la fenêtre GOOD est expirée sans avoir été jugée devient un MISS
    //    automatique (le joueur n'a pas appuyé à temps). S'arrête net dès que `failed`
    //    passe à vrai (vie à 0) : un gros saut d'horloge qui ferait expirer plusieurs notes
    //    d'un coup ne doit pas continuer à en juger d'autres "pour rien" après l'échec, pour
    //    que le nombre de MISS enregistrés reste un invariant prévisible/testable (voir
    //    scripts/verify-rhythm.mjs, partie E).
    for (let lane = 0; lane < LANE_COUNT && !this.failed; lane++) {
      const list = this._byLane[lane];
      let idx = this._nextIndexByLane[lane];
      while (idx < list.length && list[idx].time + JUDGMENT_WINDOWS.good < songTime) {
        if (!list[idx].judged) this._applyJudgment(list[idx], 'miss', lane);
        idx++;
        if (this.failed) break;
      }
      this._nextIndexByLane[lane] = idx;
    }

    // 3) Fin de chanson : soit toutes les notes ont été jugées, soit l'audio est fini depuis
    //    largement plus longtemps que la fenêtre GOOD (filet de sécurité si une note traîne
    //    tout près de la fin d'un chart mal formé — voir ChartManager.js).
    if (this.notes.every((n) => n.judged) || songTime >= this.clock.duration + JUDGMENT_WINDOWS.good + 0.2) {
      this.finished = true;
    }
  }

  _judgeHit(lane, hitTime) {
    const list = this._byLane[lane];
    let idx = this._nextIndexByLane[lane];
    while (idx < list.length && list[idx].judged) idx++; // saute les notes déjà jugées
    if (idx >= list.length) return; // aucune note en attente sur cette lane : hit ignoré, pas de pénalité
    const note = list[idx];
    const diff = Math.abs(hitTime - note.time);
    if (diff > JUDGMENT_WINDOWS.good) return; // trop tôt/tard pour compter : ignoré, pas de pénalité
    const judgment = diff <= JUDGMENT_WINDOWS.perfect ? 'perfect' : diff <= JUDGMENT_WINDOWS.great ? 'great' : 'good';
    this._applyJudgment(note, judgment, lane);
  }

  _applyJudgment(note, judgment, lane) {
    note.judged = true;
    note.judgment = judgment;
    this.score.register(judgment);
    if (judgment === 'miss') this.life = Math.max(0, this.life - LIFE_LOSS);
    this.lastJudgment = { judgment, lane };
    if (this.life <= 0) this.failed = true;
  }
}
