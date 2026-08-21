// Détection centralisée mobile/tactile — voir CLAUDE.md, "Support mobile / tactile".
// Un seul point de vérité : tout code (menus, contrôles tactiles, perf) qui a besoin de
// savoir "suis-je sur mobile ?" importe cette fonction plutôt que de retester
// navigator.userAgent/matchMedia à son propre endroit.
//
// Ne se contente jamais d'un seul signal :
// - `hasTouch` seul classerait à tort un PC portable à écran tactile (souris comme
//   pointeur principal) comme mobile.
// - `matchMedia('(pointer: coarse)')`/`(hover: none)` reflètent le pointeur PRINCIPAL du
//   navigateur (pas juste "un écran tactile existe") : c'est justement ce qui exclut le
//   cas du portable tactile piloté à la souris (pointeur fin, hover disponible) tout en
//   incluant un vrai téléphone/tablette (pointeur grossier, pas de hover).
// - L'UA sert de filet de sécurité/complément, jamais de seul critère (`matchMedia` peut
//   être indisponible ou trompeur sur certains navigateurs embarqués) — avec un cas
//   particulier : iPadOS 13+ se présente en UA comme "Macintosh" (masquant son origine
//   iPad), seul distinguable d'un vrai Mac via `navigator.maxTouchPoints > 1` (un Mac n'a
//   pas de points de contact tactiles).
export function isMobileDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIPadOS = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua) || isIPadOS;
  const hasTouch =
    (navigator.maxTouchPoints || 0) > 0 || (typeof window !== 'undefined' && 'ontouchstart' in window);
  const coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  const noHover = typeof matchMedia === 'function' && matchMedia('(hover: none)').matches;

  return hasTouch && (coarsePointer || noHover || uaMobile);
}

// Plateforme du joueur pour le leaderboard (voir CLAUDE.md, "Score et leaderboard arcade") —
// 'desktop' | 'ios' | 'android' | 'unknown', jamais choisie par le joueur lui-même, détectée
// au moment où un score est enregistré (voir LeaderboardUI.js). Ne se contente jamais du
// simple "mobile = iOS/Android" : distingue explicitement les deux plateformes mobiles ET le
// desktop, avec un signal moderne en priorité quand il est disponible.
//
// - `navigator.userAgentData` (Client Hints, Chromium uniquement) donne un `platform` fiable
//   ("Android", "Windows", "macOS", "Linux", "Chrome OS"...) sans sniffing de chaîne UA — mais
//   n'existe pas du tout sur Safari/WebKit (donc jamais suffisant seul pour distinguer iOS).
// - Repli par UA, en réutilisant la détection iPadOS déjà écrite pour isMobileDevice() ci-dessus
//   (UA "Macintosh" + `maxTouchPoints > 1` = iPad, pas un vrai Mac) plutôt que de la dupliquer.
// - Un mobile détecté par isMobileDevice() mais non identifiable comme iOS/Android (UA
//   inhabituel, navigateur embarqué...) retombe sur 'unknown' plutôt qu'un mauvais choix devine.
export function detectPlatform() {
  if (typeof navigator === 'undefined') return 'unknown';
  const uaData = navigator.userAgentData;
  if (uaData && typeof uaData.platform === 'string') {
    if (/android/i.test(uaData.platform)) return 'android';
    if (!isMobileDevice()) return 'desktop'; // Windows/macOS/Linux/Chrome OS via UA-CH
  }

  const ua = navigator.userAgent || '';
  const isIPadOS = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  if (/iPhone|iPad|iPod/.test(ua) || isIPadOS) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return isMobileDevice() ? 'unknown' : 'desktop';
}
