// Icônes/libellés de plateforme du leaderboard (voir shared/leaderboardSchema.js PLATFORMS,
// src/game/DeviceManager.js detectPlatform()) — un seul endroit pour cette table, réutilisé
// par LeaderboardUI.js (leaderboard joueur) ET src/admin/AdminApp.js (panel admin), pour ne
// jamais avoir à maintenir la même carte icône/libellé à deux endroits.
//
// Emoji plutôt qu'une bibliothèque d'icônes : trois symboles à afficher, aucune raison
// d'ajouter une dépendance pour ça (voir CLAUDE.md, "Conventions de code"). `renderPlatformBadge`
// pose `role="img"`/`aria-label`/`title` explicitement — un emoji seul n'est pas garanti
// d'être annoncé de façon utile par un lecteur d'écran selon la plateforme/police système.
export const PLATFORM_ICON = {
  desktop: '🖥️',
  ios: '🍎',
  android: '🤖',
  unknown: '❔',
};

export const PLATFORM_LABEL = {
  desktop: 'PC',
  ios: 'iOS',
  android: 'Android',
  unknown: 'Plateforme inconnue',
};

// Construit un <span> autonome (pas juste une chaîne) : accessible par construction, jamais
// besoin de refaire ces trois attributs à chaque site d'appel.
export function renderPlatformBadge(platform) {
  const key = PLATFORM_ICON[platform] ? platform : 'unknown';
  const span = document.createElement('span');
  span.className = 'platform-badge';
  span.setAttribute('role', 'img');
  span.setAttribute('aria-label', PLATFORM_LABEL[key]);
  span.title = PLATFORM_LABEL[key];
  span.textContent = PLATFORM_ICON[key];
  return span;
}
