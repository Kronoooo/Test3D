// Génère les 9 fichiers de chart JSON des 3 morceaux intégrés du mode Rythme
// (public/charts/<id>/{easy,normal,hard}.json) depuis la grille déterministe de
// ProceduralTrack.js — voir CLAUDE.md, "Mode Rythme". PAS un script jetable : à relancer si
// jamais la grille de ProceduralTrack.js change (nouveau motif, nouveau tempo...), pour que
// les charts committés restent synchronisés avec l'audio synthétisé au lancement.
//
// Usage : node scripts/generate-rhythm-charts.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SONGS } from '../shared/rhythmSongs.js';
import { generateChart } from '../src/modes/rhythm/ProceduralTrack.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CHARTS_ROOT = path.join(__dirname, '..', 'public', 'charts');

for (const song of SONGS) {
  const dir = path.join(CHARTS_ROOT, song.id);
  await mkdir(dir, { recursive: true });
  for (const difficulty of song.difficulties) {
    const chart = generateChart(song, difficulty);
    const file = path.join(dir, `${difficulty}.json`);
    await writeFile(file, JSON.stringify(chart, null, 2) + '\n');
    console.log(`${path.relative(process.cwd(), file)} — ${chart.length} notes`);
  }
}
