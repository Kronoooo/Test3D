// Récupère les données de ville du mode super-héros depuis le serveur optionnel (voir
// server/routes/levels.js, docs/backend.md), avec repli local garanti si le serveur est
// éteint/injoignable/renvoie un payload invalide — jamais d'exception visible, jamais de
// blocage. `fetchCityData()` est la SEULE fonction async de ce fichier : main.js l'attend
// avant de construire SuperHeroMode (voir startSuperHero()), qui reste lui 100% synchrone.
import { generateCityData, isValidCityData, DEFAULT_CITY_SEED } from '../../shared/cityGenerator.js';
import { API_BASE_URL } from './apiBase.js';

export async function fetchCityData({
  fetchImpl = fetch,
  timeoutMs = 2500,
  baseUrl = `${API_BASE_URL}/api/levels/superhero`,
} = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(baseUrl, { signal: controller.signal }); // pas de seed -> ville nouvelle
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!isValidCityData(data)) throw new Error('invalid payload');
    return data;
  } catch {
    // Serveur éteint, timeout, réseau coupé, payload malformé... : repli local silencieux sur
    // la seed historique — le mode super-héros doit rester jouable identiquement à avant
    // l'ajout de ce backend optionnel.
    return generateCityData(DEFAULT_CITY_SEED);
  } finally {
    clearTimeout(timer);
  }
}
