// Panel admin — page séparée (voir admin.html, vite.config.js), jamais importée par
// src/main.js ni l'inverse. N'agit que via le serveur optionnel : les lectures réutilisent
// l'endpoint PUBLIC existant (GET /api/leaderboard/:gameId, voir server/routes/leaderboard.js),
// les mutations (suppression/reset) passent par les routes protégées de
// server/routes/admin.js — voir CLAUDE.md, "Panel admin", pour le modèle de sécurité et ses
// limites assumées.
//
// Même conventions que le reste du projet : pas de framework UI, DOM manipulé directement,
// GAME_IDS/GAME_LABELS/PLATFORMS réutilisés depuis shared/leaderboardSchema.js (jamais
// redéfinis ici), icônes de plateforme depuis src/ui/PlatformIcons.js (même carte que le
// leaderboard joueur), formatTime depuis src/ui/KartingHUD.js (même réutilisation déjà
// pratiquée par LeaderboardUI.js — voir son en-tête).
import { GAME_IDS, GAME_LABELS } from '../../shared/leaderboardSchema.js';
import { PLATFORM_LABEL, renderPlatformBadge } from '../ui/PlatformIcons.js';
import { formatTime } from '../ui/KartingHUD.js';
import { API_BASE_URL } from '../net/apiBase.js';

// Clé DÉDIÉE, jamais celle du jeu (`retro-adventure-leaderboard-v1`) : le panel admin ne doit
// jamais lire/écrire les données de jeu du joueur qui l'ouvrirait sur le même navigateur.
const TOKEN_KEY = 'retro-adventure-admin-token';
const FETCH_TIMEOUT_MS = 6000;

function $(id) {
  return document.getElementById(id);
}

// fetch() avec timeout court (même patron que src/net/LeaderboardSync.js/CityClient.js) —
// jamais un blocage indéfini si le serveur est éteint/injoignable.
async function timedFetch(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

class AdminApp {
  constructor() {
    this.loginScreen = $('admin-login-screen');
    this.loginForm = $('admin-login-form');
    this.passwordInput = $('admin-login-password');
    this.loginError = $('admin-login-error');
    this.offlineNotice = $('admin-offline-notice');

    this.panel = $('admin-panel');
    this.logoutBtn = $('admin-logout-btn');
    this.gameSelect = $('admin-game-select');
    this.statsEl = $('admin-stats');
    this.searchInput = $('admin-search-input');
    this.platformFilter = $('admin-platform-filter');
    this.sortSelect = $('admin-sort-select');
    this.tableBody = $('admin-table-body');
    this.tableEmpty = $('admin-table-empty');
    this.exportBtn = $('admin-export-btn');
    this.resetGameBtn = $('admin-reset-game-btn');
    this.resetAllBtn = $('admin-reset-all-btn');

    this.confirmOverlay = $('admin-confirm-overlay');
    this.confirmMessage = $('admin-confirm-message');
    this.confirmInput = $('admin-confirm-input');
    this.confirmCancel = $('admin-confirm-cancel');
    this.confirmOk = $('admin-confirm-ok');

    // Voir le commentaire dans _restoreSession() : un jeton restauré n'est PAS revalidé tant
    // qu'aucune action de mutation n'a été tentée — compromis assumé, pas un oubli.
    this.token = localStorage.getItem(TOKEN_KEY) || null;
    this.currentGameId = null;
    this.currentList = []; // liste brute (déjà normalisée serveur) du jeu actuellement chargé

    this._populateGameSelect();
    this._wireEvents();
    this._restoreSession();
  }

  _populateGameSelect() {
    this.gameSelect.innerHTML = '';
    for (const gameId of GAME_IDS) {
      const opt = document.createElement('option');
      opt.value = gameId;
      opt.textContent = GAME_LABELS[gameId] || gameId.toUpperCase();
      this.gameSelect.appendChild(opt);
    }
  }

  _wireEvents() {
    this.loginForm.addEventListener('submit', (e) => {
      e.preventDefault();
      this._login();
    });
    this.logoutBtn.addEventListener('click', () => this._logout());
    this.gameSelect.addEventListener('change', () => this._loadGame(this.gameSelect.value));
    this.searchInput.addEventListener('input', () => this._renderTable());
    this.platformFilter.addEventListener('change', () => this._renderTable());
    this.sortSelect.addEventListener('change', () => this._renderTable());
    this.exportBtn.addEventListener('click', () => this._exportCsv());
    this.resetGameBtn.addEventListener('click', () => this._resetGame());
    this.resetAllBtn.addEventListener('click', () => this._resetAll());
    this.confirmCancel.addEventListener('click', () => this._resolveConfirm(false));
  }

  // Un jeton déjà présent en localStorage (session précédente) affiche directement le panel —
  // pas de round-trip réseau pour le "revalider" (aucune route ne le permet sans effet de
  // bord : /login en émettrait un nouveau, /logout invaliderait celui qu'on teste). S'il est
  // en réalité expiré/invalide, la première action de mutation tentée renverra 401 et
  // ramènera proprement à l'écran de login (voir _authedFetch) — compromis simple assumé pour
  // un outil interne, pas un vrai risque : les lectures restent publiques de toute façon.
  _restoreSession() {
    if (this.token) {
      this._setAuthenticated(true);
    } else {
      this._setAuthenticated(false);
    }
  }

  _setAuthenticated(authed) {
    this.loginScreen.classList.toggle('hidden', authed);
    this.panel.classList.toggle('hidden', !authed);
    if (authed) {
      this.passwordInput.value = '';
      this.loginError.classList.add('hidden');
      this._loadGame(this.gameSelect.value || GAME_IDS[0]);
    }
  }

  async _login() {
    this.loginError.classList.add('hidden');
    this.offlineNotice.classList.add('hidden');
    const password = this.passwordInput.value;
    let res;
    try {
      res = await timedFetch(`${API_BASE_URL}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
    } catch {
      this.offlineNotice.classList.remove('hidden');
      return;
    }
    if (res.status === 503) {
      this._showLoginError('ADMIN DÉSACTIVÉ — ADMIN_PASSWORD non configuré côté serveur.');
      return;
    }
    if (res.status === 429) {
      this._showLoginError('TROP DE TENTATIVES — réessayez dans 15 minutes.');
      return;
    }
    if (!res.ok) {
      this._showLoginError('MOT DE PASSE INCORRECT.');
      return;
    }
    const { token } = await res.json();
    this.token = token;
    localStorage.setItem(TOKEN_KEY, token);
    this._setAuthenticated(true);
  }

  _showLoginError(message) {
    this.loginError.textContent = message;
    this.loginError.classList.remove('hidden');
  }

  async _logout() {
    if (this.token) {
      try {
        await timedFetch(`${API_BASE_URL}/api/admin/logout`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.token}` },
        });
      } catch {
        // hors-ligne : rien à faire de plus, on efface quand même le jeton local
      }
    }
    this.token = null;
    localStorage.removeItem(TOKEN_KEY);
    this._setAuthenticated(false);
  }

  // Requête authentifiée générique pour les mutations (suppression/reset). Un 401 (jeton
  // absent/expiré/invalide) ramène proprement à l'écran de login plutôt que d'échouer
  // silencieusement — voir le commentaire de _restoreSession().
  async _authedFetch(url, options = {}) {
    const res = await timedFetch(url, {
      ...options,
      headers: { ...(options.headers || {}), Authorization: `Bearer ${this.token}` },
    });
    if (res.status === 401) {
      this.token = null;
      localStorage.removeItem(TOKEN_KEY);
      this._setAuthenticated(false);
      this._showLoginError('SESSION EXPIRÉE — reconnectez-vous.');
      throw new Error('unauthorized');
    }
    return res;
  }

  async _loadGame(gameId) {
    this.currentGameId = gameId;
    this.gameSelect.value = gameId;
    try {
      const res = await timedFetch(`${API_BASE_URL}/api/leaderboard/${gameId}`);
      this.currentList = res.ok ? await res.json() : [];
    } catch {
      this.currentList = [];
    }
    this._renderTable();
  }

  // --- Filtre/tri/recherche : purement en mémoire sur currentList, jamais un nouveau fetch ---
  _filteredSortedList() {
    const query = this.searchInput.value.trim().toUpperCase();
    const platform = this.platformFilter.value;
    let list = this.currentList.filter((e) => {
      if (query && !String(e.name).toUpperCase().includes(query)) return false;
      if (platform !== 'all' && e.platform !== platform) return false;
      return true;
    });
    const [field, dir] = this.sortSelect.value.split('-');
    const mul = dir === 'asc' ? 1 : -1;
    list = [...list].sort((a, b) => {
      const av = field === 'time' ? (a.time ?? Infinity) : field === 'date' ? a.date : a.score;
      const bv = field === 'time' ? (b.time ?? Infinity) : field === 'date' ? b.date : b.score;
      return (av - bv) * mul;
    });
    return list;
  }

  _renderTable() {
    const list = this._filteredSortedList();
    this._renderStats(list);

    this.tableBody.innerHTML = '';
    this.tableEmpty.classList.toggle('hidden', list.length > 0);

    list.forEach((entry, i) => {
      const tr = document.createElement('tr');

      const rank = document.createElement('td');
      rank.textContent = String(i + 1);

      const name = document.createElement('td');
      name.textContent = entry.name; // textContent : jamais d'innerHTML avec un pseudo saisi par un joueur

      const score = document.createElement('td');
      score.className = 'admin-col-num';
      score.textContent = String(entry.score);

      const time = document.createElement('td');
      time.className = 'admin-col-num';
      time.textContent = entry.time !== null && entry.time !== undefined ? formatTime(entry.time) : '—';

      const platform = document.createElement('td');
      platform.appendChild(renderPlatformBadge(entry.platform));

      const date = document.createElement('td');
      date.className = 'admin-col-num';
      date.textContent = entry.date ? new Date(entry.date).toLocaleDateString() : '—';

      const action = document.createElement('td');
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'admin-delete-btn';
      delBtn.textContent = '🗑️';
      delBtn.setAttribute('aria-label', `Supprimer le score de ${entry.name}`);
      delBtn.title = `Supprimer le score de ${entry.name}`;
      delBtn.addEventListener('click', () => this._deleteEntry(entry));
      action.appendChild(delBtn);

      tr.append(rank, name, score, time, platform, date, action);
      this.tableBody.appendChild(tr);
    });
  }

  _renderStats(list) {
    const uniquePlayers = new Set(list.map((e) => e.name)).size;
    const best = list.reduce((max, e) => Math.max(max, e.score), 0);
    const counts = { desktop: 0, ios: 0, android: 0, unknown: 0 };
    for (const e of list) counts[e.platform] = (counts[e.platform] || 0) + 1;

    this.statsEl.innerHTML = '';
    const cards = [
      ['SCORES', String(list.length)],
      ['JOUEURS UNIQUES', String(uniquePlayers)],
      ['MEILLEUR SCORE', String(best)],
    ];
    for (const [label, value] of cards) {
      this.statsEl.appendChild(this._statCard(label, value));
    }

    // Répartition plateforme (%) — voir point 11 de la demande : petites cartes, pas un
    // système de graphiques dédié.
    const platformCard = document.createElement('div');
    platformCard.className = 'admin-stat-card admin-stat-card-platforms';
    const title = document.createElement('div');
    title.className = 'admin-stat-label';
    title.textContent = 'PLATEFORMES';
    platformCard.appendChild(title);
    for (const key of ['desktop', 'ios', 'android', 'unknown']) {
      const pct = list.length > 0 ? Math.round((counts[key] / list.length) * 100) : 0;
      const row = document.createElement('div');
      row.className = 'admin-platform-row';
      const icon = renderPlatformBadge(key);
      const label = document.createElement('span');
      label.textContent = `${PLATFORM_LABEL[key]}`;
      const pctEl = document.createElement('span');
      pctEl.className = 'admin-platform-pct';
      pctEl.textContent = `${pct}%`;
      row.append(icon, label, pctEl);
      platformCard.appendChild(row);
    }
    this.statsEl.appendChild(platformCard);
  }

  _statCard(label, value) {
    const card = document.createElement('div');
    card.className = 'admin-stat-card';
    const labelEl = document.createElement('div');
    labelEl.className = 'admin-stat-label';
    labelEl.textContent = label;
    const valueEl = document.createElement('div');
    valueEl.className = 'admin-stat-value';
    valueEl.textContent = value;
    card.append(labelEl, valueEl);
    return card;
  }

  // --- Modale de confirmation générique, retourne une Promise<boolean> — réutilisée pour les
  // 3 actions destructrices (suppression individuelle, reset d'un jeu, reset global). ---
  _confirm({ message, requireText = null }) {
    this.confirmMessage.textContent = message;
    this.confirmInput.classList.toggle('hidden', !requireText);
    this.confirmInput.value = '';
    this.confirmOk.disabled = !!requireText;
    this.confirmOverlay.classList.remove('hidden');

    return new Promise((resolve) => {
      this._pendingResolve = resolve;
      const onInput = () => {
        if (requireText) this.confirmOk.disabled = this.confirmInput.value.trim() !== requireText;
      };
      this.confirmInput.oninput = onInput;
      this.confirmOk.onclick = () => this._resolveConfirm(true);
    });
  }

  _resolveConfirm(result) {
    this.confirmOverlay.classList.add('hidden');
    this.confirmInput.oninput = null;
    this.confirmOk.onclick = null;
    if (this._pendingResolve) {
      this._pendingResolve(result);
      this._pendingResolve = null;
    }
  }

  async _deleteEntry(entry) {
    const ok = await this._confirm({
      message: `Cette action supprimera définitivement le score de ${entry.name} (${entry.score}) du leaderboard ${GAME_LABELS[this.currentGameId] || this.currentGameId}.`,
    });
    if (!ok) return;
    try {
      await this._authedFetch(`${API_BASE_URL}/api/admin/leaderboard/${this.currentGameId}/${entry.date}`, { method: 'DELETE' });
      await this._loadGame(this.currentGameId);
    } catch {
      // 401 déjà géré par _authedFetch (retour au login) ; toute autre erreur reste silencieuse
      // ici, cohérent avec le reste du projet (repli réseau sans exception visible au joueur/opérateur).
    }
  }

  async _resetGame() {
    const label = GAME_LABELS[this.currentGameId] || this.currentGameId;
    const ok = await this._confirm({
      message: `Cette action supprimera définitivement les scores du leaderboard ${label}.`,
    });
    if (!ok) return;
    try {
      await this._authedFetch(`${API_BASE_URL}/api/admin/leaderboard/${this.currentGameId}`, { method: 'DELETE' });
      await this._loadGame(this.currentGameId);
    } catch {
      // voir _deleteEntry
    }
  }

  async _resetAll() {
    const ok = await this._confirm({
      message: 'Cette action supprimera DÉFINITIVEMENT les scores de TOUS les leaderboards, pour tous les jeux. Tapez RESET ALL pour confirmer.',
      requireText: 'RESET ALL',
    });
    if (!ok) return;
    try {
      await this._authedFetch(`${API_BASE_URL}/api/admin/leaderboard`, { method: 'DELETE' });
      await this._loadGame(this.currentGameId);
    } catch {
      // voir _deleteEntry
    }
  }

  _exportCsv() {
    const list = this._filteredSortedList();
    const header = ['player', 'game', 'score', 'time', 'platform', 'date'];
    const rows = list.map((e) => [
      e.name,
      this.currentGameId,
      e.score,
      e.time !== null && e.time !== undefined ? e.time : '',
      e.platform,
      e.date ? new Date(e.date).toISOString() : '',
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `leaderboard-${this.currentGameId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}

new AdminApp();
