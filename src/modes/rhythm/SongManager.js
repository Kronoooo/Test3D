// Point d'entrée unique du client vers le registre de chansons (voir shared/rhythmSongs.js) :
// RhythmSongSelect.js/RhythmMode.js n'ont besoin de connaître ni l'URL des charts ni leur
// format, seulement cette API. Voir CLAUDE.md, "Mode Rythme".
import { SONGS, DIFFICULTIES, DIFFICULTY_LABELS, LANE_COUNT, getSong, chartUrl, rhythmGameId } from '../../../shared/rhythmSongs.js';
import { loadChart } from './ChartManager.js';

export { SONGS, DIFFICULTIES, DIFFICULTY_LABELS, LANE_COUNT, getSong, rhythmGameId };

export async function loadSongChart(songId, difficulty) {
  return loadChart(chartUrl(songId, difficulty), LANE_COUNT);
}
