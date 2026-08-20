// Chargement + validation d'un chart JSON (voir docs/rhythm.md pour le format exact et
// comment en ajouter un). Défensif comme leaderboardSchema.normalizeList : une entrée
// invalide est simplement écartée plutôt que de faire planter le chargement d'une chanson
// entière — un chart mal formé (édité à la main par l'utilisateur) ne doit jamais crasher le
// mode, juste donner une chanson moins complète.
export async function loadChart(url, laneCount = 4) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`chart introuvable: ${url} (${res.status})`);
  const raw = await res.json();
  return normalizeChart(raw, laneCount);
}

// Exporté séparément pour scripts/verify-rhythm.mjs (validation headless sans fetch/DOM).
export function normalizeChart(raw, laneCount = 4) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set(); // dédoublonne (temps, lane) identiques — une note ne peut pas être
  // jugée deux fois au même instant sur la même lane, voir RhythmEngine.js.
  const out = [];
  for (const n of raw) {
    if (!n || typeof n !== 'object') continue;
    const time = Number(n.time);
    const lane = Number(n.lane);
    if (!Number.isFinite(time) || time < 0) continue;
    if (!Number.isInteger(lane) || lane < 0 || lane >= laneCount) continue;
    const key = `${time}|${lane}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ time, lane });
  }
  return out.sort((a, b) => a.time - b.time || a.lane - b.lane);
}
