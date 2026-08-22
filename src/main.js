import * as THREE from 'three';
import { createRenderer } from './game/SceneSetup.js';
import { InputManager } from './game/InputManager.js';
import { KeyBindingsStore } from './game/KeyBindings.js';
import { HUD } from './ui/HUD.js';
import { KartingHUD, formatTime } from './ui/KartingHUD.js';
import { SpeedOverlay } from './ui/SpeedOverlay.js';
import { SuperHeroHUD } from './ui/SuperHeroHUD.js';
import { FPSHUD } from './ui/FPSHUD.js';
import { ControlsMenu } from './ui/ControlsMenu.js';
import { AudioMenu } from './ui/AudioMenu.js';
import { InputDebug } from './ui/InputDebug.js';
import { AudioManager } from './audio/AudioManager.js';
import { AdventureMode } from './modes/adventure/AdventureMode.js';
import { LEVEL_ORDER, LEVELS, nextLevelId } from './modes/adventure/LevelManager.js';
import { CampaignManager } from './modes/adventure/CampaignManager.js';
import * as AdventureSave from './game/AdventureSave.js';
import { KartingMode } from './modes/karting/KartingMode.js';
import { TRACK_ORDER } from './modes/karting/TrackManager.js';
import { ChampionshipManager } from './modes/karting/ChampionshipManager.js';
import { SuperHeroMode } from './modes/superhero/SuperHeroMode.js';
import { FPSMode } from './modes/fps/FPSMode.js';
import { RhythmMode } from './modes/rhythm/RhythmMode.js';
import { RhythmHUD } from './ui/RhythmHUD.js';
import { RhythmSongSelect } from './ui/RhythmSongSelect.js';
import { SONGS, DIFFICULTIES, getSong, rhythmGameId } from './modes/rhythm/SongManager.js';
import { LeaderboardStore, GAME_IDS } from './game/Leaderboard.js';
import { LeaderboardUI } from './ui/LeaderboardUI.js';
import { fetchCityData } from './net/CityClient.js'; // backend optionnel, voir docs/backend.md
import { LeaderboardSync } from './net/LeaderboardSync.js';
import { isMobileDevice } from './game/DeviceManager.js';
import { MobileControls } from './ui/mobile/MobileControls.js';

// --- Coeur partagé entre tous les modes (voir CLAUDE.md, "Architecture multi-mode") ---
const canvas = document.getElementById('game-canvas');
const { renderer, camera } = createRenderer(canvas);
const keyBindings = new KeyBindingsStore();
const input = new InputManager(canvas, keyBindings);
const hud = new HUD();
const kartingHud = new KartingHUD();
const speedOverlay = new SpeedOverlay();
const heroHud = new SuperHeroHUD();
const fpsHud = new FPSHUD();
const rhythmHud = new RhythmHUD();
const audio = new AudioManager();
const controlsMenu = new ControlsMenu(keyBindings, input);
const inputDebug = new InputDebug(input, keyBindings); // panneau F1, voir CLAUDE.md
const audioMenu = new AudioMenu(audio);
// Backend optionnel (voir docs/backend.md) : LeaderboardSync décore LeaderboardStore avec une
// synchronisation serveur, en gardant EXACTEMENT la même API synchrone — LeaderboardUI n'a
// besoin d'aucune modification, il continue d'appeler getTop()/submit() sur `leaderboard`
// comme avant.
const leaderboard = new LeaderboardSync(new LeaderboardStore());
const leaderboardUI = new LeaderboardUI(leaderboard, audio);
const rhythmSongSelect = new RhythmSongSelect(leaderboard); // voir CLAUDE.md, "Mode Rythme"
leaderboard.pullAll(); // fire-and-forget au démarrage : informe isHighScore() dès que possible

// --- Support mobile / tactile (voir CLAUDE.md, "Support mobile / tactile") ---
// Détecté UNE fois au démarrage (pas de ré-évaluation par frame) : `data-mobile` pilote
// tout le CSS scopé (style.css), `mobileControls` orchestre joystick/boutons/drag caméra
// par-dessus le même InputManager que le clavier — voir MobileControls.js. Sur PC,
// `mobileControls` est un no-op complet (voir son constructeur) : zéro comportement
// nouveau, conformément à la demande.
document.documentElement.dataset.mobile = String(isMobileDevice());
const mobileControls = new MobileControls(input, document.getElementById('mobile-controls-root'));
// Sans clavier, rien d'autre ne peut ouvrir le menu pause au doigt (pas de touche Échap) —
// le bouton pause tactile appelle exactement le même togglePause() que le listener Échap
// plus bas, jamais une logique de pause dupliquée.
mobileControls.onPauseRequested = () => togglePause();

// Petit feedback sonore générique sur tous les boutons de l'UI (menus, écrans de fin...).
for (const btn of document.querySelectorAll('button')) {
  btn.addEventListener('click', () => audio.menuSelect());
}

let clock = new THREE.Clock();

// --- Chronomètre de partie (générique, 4 modes) — voir CLAUDE.md, section Score et
// leaderboard arcade / Chronomètre. Mesure le temps RÉEL (horloge murale, `performance.now()`)
// entre le lancement d'un mode et sa fin, en excluant explicitement le temps passé en pause :
// `togglePause()`/`resumeFromPause()` alimentent `runPausedAccumMs`. Sert de source de temps
// pour Aventure/Super-héros (qui n'exposent aujourd'hui aucune donnée de timing propre dans
// leurs callbacks) SANS toucher à ces deux fichiers de mode. Karting (`player.finishTime`,
// déjà précis et utilisé ailleurs) et le FPS (son propre chronomètre interne, arrêté pile au
// moment où le boss meurt plutôt qu'à la transition d'écran, voir FPSMode.js) ont une source
// plus précise et ne dépendent pas de celle-ci pour leur score — seule l'aventure/le
// super-héros s'en servent réellement.
let runStartTime = 0;
let runPausedAccumMs = 0;
let pauseStartedAt = 0;

function startRunTimer() {
  runStartTime = performance.now();
  runPausedAccumMs = 0;
}

function getRunElapsedSeconds() {
  return Math.max(0, (performance.now() - runStartTime - runPausedAccumMs) / 1000);
}

// --- Machine à états de l'application (menu / mode actif / overlays) ---
const App = {
  MENU: 'menu',
  ADVENTURE: 'adventure',
  ADVENTURE_MAP: 'adventure-map',
  KARTING: 'karting',
  KARTING_MENU: 'karting-menu',
  KARTING_TRACK_SELECT: 'karting-track-select',
  SUPERHERO: 'superhero',
  FPS: 'fps',
  RHYTHM: 'rhythm',
  RHYTHM_SELECT: 'rhythm-select',
  OPTIONS: 'options',
  CONTROLS: 'controls',
  AUDIO: 'audio',
  PAUSE: 'pause',
  LEADERBOARD_SELECT: 'leaderboard-select',
  LEADERBOARD_LIST: 'leaderboard-list',
};

let appState = App.MENU;
let previousAppState = App.MENU; // pour savoir où revenir depuis OPTIONS/CONTROLS/PAUSE
let activeMode = null; // instance AdventureMode ou KartingMode actuellement jouée
let pausedMode = null; // mode en pause (mis de côté, pas détruit) pendant App.PAUSE

// --- Ecrans ---
const screens = {
  menu: document.getElementById('screen-menu'),
  options: document.getElementById('screen-options'),
  controls: document.getElementById('screen-controls'),
  audio: document.getElementById('screen-audio'),
  gameover: document.getElementById('screen-gameover'),
  victory: document.getElementById('screen-victory'),
  raceResults: document.getElementById('screen-race-results'),
  adventureMap: document.getElementById('screen-adventure-map'),
  kartingMenu: document.getElementById('screen-karting-menu'),
  kartingTrackSelect: document.getElementById('screen-karting-track-select'),
  raceComplete: document.getElementById('screen-race-complete'),
  championshipResults: document.getElementById('screen-championship-results'),
  pause: document.getElementById('screen-pause'),
  heroFailed: document.getElementById('screen-hero-failed'),
  heroComplete: document.getElementById('screen-hero-complete'),
  fpsGameover: document.getElementById('screen-fps-gameover'),
  fpsVictory: document.getElementById('screen-fps-victory'),
  rhythmSelect: document.getElementById('screen-rhythm-select'),
  rhythmResults: document.getElementById('screen-rhythm-results'),
  rhythmGameover: document.getElementById('screen-rhythm-gameover'),
  leaderboardSelect: document.getElementById('screen-leaderboard-select'),
  leaderboardAdventureSelect: document.getElementById('screen-leaderboard-adventure-select'),
  leaderboardKartingSelect: document.getElementById('screen-leaderboard-karting-select'),
  leaderboardRhythmSelect: document.getElementById('screen-leaderboard-rhythm-select'),
  leaderboardRhythmDifficulty: document.getElementById('screen-leaderboard-rhythm-difficulty'),
  leaderboardList: document.getElementById('screen-leaderboard-list'),
};

// --- Recommencer (touche R, action globale "restart") ---
// Pendant une partie : maintenir la touche ~0.6s (anti-appui accidentel, voir
// CLAUDE.md). Depuis le menu pause : effet immédiat, comme le bouton RECOMMENCER (le
// joueur a déjà l'intention explicite d'être dans ce menu).
const RESTART_HOLD_DURATION = 0.6;
const restartHoldIndicator = document.getElementById('restart-hold-indicator');
const restartHoldBar = document.getElementById('restart-hold-bar');
const restartHoldKeyEl = document.getElementById('restart-hold-key');
let restartHoldTime = 0;
let restartArmed = true; // false tant que R reste maintenue après un déclenchement (évite la reprise en boucle)

// Backend optionnel (voir docs/backend.md) : le clic sur SUPER HERO résout désormais les
// données de ville via un await (réseau ou repli local, voir startSuperHero()) avant de
// construire le mode — ce petit indicateur couvre ce court instant, jamais plus.
const heroLoadingIndicator = document.getElementById('hero-loading-indicator');
function setHeroLoading(isLoading) {
  heroLoadingIndicator.classList.toggle('hidden', !isLoading);
}

function hideAllScreens() {
  for (const el of Object.values(screens)) el.classList.add('hidden');
  hud.hide();
  kartingHud.hide();
  speedOverlay.hide();
  heroHud.hide();
  fpsHud.hide();
  rhythmHud.hide();
  mobileControls.hide(); // relâche aussi tout état tactile actif (voir MobileControls.hide())
}

function refreshTitleHint() {
  const g = (id) => keyBindings.getLabel(id);
  document.getElementById('controls-hint-text').textContent =
    `${g('moveForward')}${g('moveLeft')}${g('moveBackward')}${g('moveRight')}: déplacement — ` +
    `${g('jump')}: saut — ${g('run')}: courir — ${g('attack')} / Clic gauche: attaque — ` +
    `${g('restart')} (maintenu): recommencer`;
  restartHoldKeyEl.textContent = g('restart');
}
refreshTitleHint();
keyBindings.ready?.then(refreshTitleHint);

// --- Navigation : menu principal ---
function goToMenu() {
  disposeActiveMode();
  hideAllScreens();
  screens.menu.classList.remove('hidden');
  audio.stopMusic();
  audio.stopEngine();
  appState = App.MENU;
  currentChampionship = null; // MENU PRINCIPAL abandonne un championnat en cours, comme
  // n'importe quel autre "retour au menu" abandonne la partie en cours (voir CLAUDE.md).
  document.documentElement.dataset.inGame = 'false'; // voir #mobile-rotate-hint, style.css
  refreshTitleHint();
}

function disposeActiveMode() {
  if (activeMode) {
    activeMode.dispose();
    activeMode = null;
  }
  if (pausedMode) {
    pausedMode.dispose();
    pausedMode = null;
  }
}

// --- Score + leaderboard arcade (voir CLAUDE.md, section Leaderboard) ---
// Formules volontairement simples (pas de multiplicateurs/combo) : juste de quoi donner
// envie de rejouer pour améliorer son score, un par jeu, jamais mélangés entre eux. Chacune
// intègre maintenant un bonus/malus de temps autour d'un "par" (temps de référence, ni
// bonus ni pénalité) — voir CLAUDE.md "Score et leaderboard arcade" pour le détail de
// pourquoi ce poids et pas un autre. Adapté du système existant plutôt que remplacé (demande
// explicite) : la structure de base (gemmes/position/victoire) ne change pas, seul le terme
// de temps s'y ajoute.
function timeBonus(timeSeconds, parSeconds, weightPerSecond) {
  return Math.round((parSeconds - timeSeconds) * weightPerSecond);
}

function computeAdventureScore(gems, won, timeSeconds) {
  const bonus = won ? timeBonus(timeSeconds, 90, 8) : 0; // par : 90s
  return { score: Math.max(0, gems * 100 + (won ? 1000 : 0) + bonus), time: won ? timeSeconds : null };
}

function computeKartingScore(player) {
  // Déjà fortement pondéré par le temps (1/temps, asymptotique) — laissé tel quel, voir
  // commentaire ci-dessus : c'était déjà un système "bien conçu" pour le speedrun.
  if (!player) return 0;
  const timeSeconds = player.finishTime ?? 999;
  const positionBonus = player.position ? (4 - player.position) * 300 : 0;
  return { score: Math.max(0, Math.round(100000 / (timeSeconds + 1)) + positionBonus), time: player.finishTime ?? null };
}

function computeHeroScore(won, timeSeconds) {
  // Remplace l'ancien HERO_COMPLETE_SCORE fixe : mission chronométrée par construction
  // (RING_TIME_LIMIT/RESCUE_TIME_LIMIT dans MissionManager.js), le temps de complétion a
  // donc toujours du sens ici. Pas de score sur un échec, comme avant.
  if (!won) return { score: 0, time: null };
  const bonus = timeBonus(timeSeconds, 150, 10); // par : 150s (2 missions enchaînées)
  return { score: Math.max(0, 5000 + bonus), time: timeSeconds };
}

// Si le score obtenu entre dans le top 10 du jeu, propose immédiatement la saisie du
// pseudo (voir LeaderboardUI.js) — sinon ne fait rien, l'écran de fin reste tel quel.
function maybeOfferHighScore(gameId, score, timeSeconds) {
  if (leaderboard.isHighScore(gameId, score)) {
    audio.highScore();
    leaderboardUI.promptHighScore(gameId, score, timeSeconds, () => {});
  }
}

// --- Campagne Aventure (voir CLAUDE.md, "Mode Aventure (campagne)") ---
// `currentAdventureLevelId`/`currentCampaign` au niveau module, même rôle EXACT que
// `currentKartingTrackId`/`currentChampionship` (voir plus bas) : c'est ce qui permet à
// RESTART/pause de relancer le BON niveau. Contrairement au championnat karting (jamais
// persisté, abandonné à tout retour au menu), la progression de campagne elle-même est
// persistée en continu par `AdventureSave` (voir CampaignManager.recordLevelComplete) — SEUL
// `currentCampaign` (le chrono Any% de CETTE traversée, voir CampaignManager.js) est perdu si
// la page est rechargée en cours de route, comme n'importe quel autre état "de session".
let currentAdventureLevelId = 'jungle';
let currentCampaign = null;

function computeAdventureAnyScore(timeSeconds) {
  // Même patron que computeKartingScore (asymptotique, favorise un temps total plus court) —
  // voir CLAUDE.md, "Score et leaderboard arcade".
  return Math.max(0, Math.round(100000 / (timeSeconds + 1)));
}

// Une carte par niveau (`LEVEL_ORDER`), état (verrouillé/débloqué/terminé/cristal) lu depuis
// `AdventureSave.loadProgress()` à CHAQUE ouverture — jamais mis en cache, pour refléter la
// progression réelle même après un rechargement de page. `temple` a une règle de
// déverrouillage différente des 3 premiers niveaux (les 3 cristaux, pas la simple complétion
// séquentielle — voir CLAUDE.md).
function renderAdventureMap() {
  const progress = AdventureSave.loadProgress();
  const container = document.getElementById('adventure-map-levels');
  container.innerHTML = '';
  for (const levelId of LEVEL_ORDER) {
    const def = LEVELS[levelId];
    const unlocked = def.requiresAllCrystals ? progress.crystals.length >= 3 : progress.unlockedLevels.includes(levelId);
    const completed = progress.completedLevels.includes(levelId);
    const hasCrystal = progress.crystals.includes(levelId);

    const btn = document.createElement('button');
    btn.className = 'track-select-btn';
    btn.disabled = !unlocked;
    if (!unlocked) btn.classList.add('btn-secondary');

    const name = document.createElement('span');
    name.className = 'track-select-name';
    name.textContent = `${def.icon} ${def.label}`;
    const sub = document.createElement('span');
    sub.className = 'track-select-subtitle';
    if (!unlocked) {
      sub.textContent = def.requiresAllCrystals ? `🔒 Nécessite les 3 cristaux (${progress.crystals.length}/3)` : '🔒 Verrouillé';
    } else if (completed) {
      sub.textContent = hasCrystal ? '✓ Terminé — 💎 cristal récupéré' : '✓ Terminé — rejouer pour le cristal';
    } else {
      sub.textContent = 'Disponible';
    }
    btn.append(name, sub);
    if (unlocked) btn.addEventListener('click', () => startAdventure(levelId, currentCampaign || (currentCampaign = new CampaignManager())));
    container.appendChild(btn);
  }
}

function openAdventureMap() {
  renderAdventureMap();
  hideAllScreens();
  screens.adventureMap.classList.remove('hidden');
  appState = App.ADVENTURE_MAP;
}

// --- Lancement du mode Aventure ---
function startAdventure(levelId = currentAdventureLevelId, campaign = currentCampaign) {
  disposeActiveMode();
  hideAllScreens();
  startRunTimer();
  document.documentElement.dataset.inGame = 'true'; // voir #mobile-rotate-hint, style.css

  currentAdventureLevelId = levelId;
  currentCampaign = campaign;

  activeMode = new AdventureMode({ camera, canvas, input, audio, hud, levelId, campaignContext: campaign });
  mobileControls.showForMode('adventure', activeMode);
  activeMode.onGameOver = ({ gems, totalGems }) => {
    hideAllScreens();
    const { score } = computeAdventureScore(gems, false, getRunElapsedSeconds());
    document.getElementById('gameover-stats').textContent = `Gemmes récupérées : ${gems} / ${totalGems} — Score : ${score}`;
    screens.gameover.classList.remove('hidden');
    maybeOfferHighScore(`adventure-${levelId}`, score, null);
  };
  activeMode.onVictory = ({ gems, totalGems, hasCrystal }) => {
    hideAllScreens();
    const time = getRunElapsedSeconds();
    const { score } = computeAdventureScore(gems, true, time);
    const gameId = `adventure-${levelId}`;

    // Capturé AVANT `recordLevelComplete` (qui persiste immédiatement, voir AdventureSave) pour
    // détecter la transition EXACTE "2 -> 3 cristaux" — sans ça, `summary.allCrystals` resterait
    // vrai pour toujours après coup et l'annonce "TEMPLE DÉBLOQUÉ" réapparaîtrait à chaque
    // rejeu d'un niveau déjà terminé, voir CLAUDE.md "Mode Aventure (campagne)".
    const hadAllCrystalsBefore = AdventureSave.loadProgress().crystals.length >= 3;
    const summary = campaign.recordLevelComplete(levelId, { gems, totalGems, time, hasCrystalReward: hasCrystal });
    const justUnlockedFinal = !hadAllCrystalsBefore && summary.allCrystals;

    document.getElementById('victory-stats').textContent =
      `Gemmes récupérées : ${gems} / ${totalGems} — Temps : ${formatTime(time)} — Score : ${score}`;
    document.getElementById('victory-crystal').textContent = justUnlockedFinal
      ? '💎 Cristal récupéré ! — 🔓 TOUS LES CRISTAUX RÉUNIS : LE TEMPLE FINAL EST OUVERT !'
      : hasCrystal
        ? '💎 Cristal récupéré !'
        : '';
    document.getElementById('victory-title').textContent = summary.nextLevelId ? 'NIVEAU TERMINÉ !' : 'ADVENTURE COMPLETE !';
    document.getElementById('btn-victory-next-level').classList.toggle('hidden', !summary.nextLevelId);
    screens.victory.classList.remove('hidden');

    maybeOfferHighScore(gameId, score, time);

    if (!summary.nextLevelId) {
      // Plus de niveau suivant = campagne terminée : le boss du Temple vient d'être vaincu
      // (voir AdventureMode.js — un niveau à boss ne déclenche `onVictory` QUE sur sa mort,
      // jamais via une simple zone au sol, voir TempleLevel.js/AdventureBoss.js).
      AdventureSave.markBossDefeated();
      const campaignScore = computeAdventureAnyScore(campaign.campaignElapsedSeconds);
      maybeOfferHighScore('adventure-any', campaignScore, campaign.campaignElapsedSeconds);
    }
  };

  appState = App.ADVENTURE;
  clock = new THREE.Clock();
}

// --- Lancement du mode Karting ---
// Contexte courant retenu au niveau du module (pas dans KartingMode, qui est recréé à chaque
// course, voir CLAUDE.md "Architecture multi-mode") : quel circuit relancer sur RESTART/pause,
// et le championnat en cours le cas échéant (`null` en course rapide). C'est ce qui permet à
// RESTART de relancer la BONNE course sans jamais réinitialiser un championnat en cours.
let currentKartingTrackId = 'track1';
let currentChampionship = null; // ChampionshipManager | null — voir ChampionshipManager.js

function ordinal(position) {
  if (!position) return '—';
  return position === 1 ? '1ER' : `${position}E`;
}

function startKarting(trackId = currentKartingTrackId, championship = currentChampionship) {
  disposeActiveMode();
  hideAllScreens();
  startRunTimer();
  document.documentElement.dataset.inGame = 'true'; // voir #mobile-rotate-hint, style.css

  currentKartingTrackId = trackId;
  currentChampionship = championship;
  const raceContext = championship ? { raceNumber: championship.raceNumber, totalRaces: championship.totalRaces } : null;

  activeMode = new KartingMode({ camera, canvas, input, audio, keyBindings, trackId, raceContext });
  activeMode.onFinish = (results) => {
    hideAllScreens();
    kartingHud.hide();
    speedOverlay.hide();
    const playerResult = results.find((r) => r.isPlayer);
    const { score, time } = computeKartingScore(playerResult);
    const gameId = `karting-${trackId}`; // classement par circuit (voir CLAUDE.md, section Karting)

    if (championship) {
      const summary = championship.recordRaceResults(results);
      document.getElementById('race-complete-position').textContent = ordinal(summary.position);
      document.getElementById('race-complete-time').textContent = summary.finishTime !== null ? formatTime(summary.finishTime) : '—';
      document.getElementById('race-complete-points').textContent = String(summary.points);
      renderLapBreakdown('race-complete-laps', playerResult?.lapTimes);
      screens.raceComplete.classList.remove('hidden');
    } else {
      renderRaceResults(results);
      document.getElementById('race-results-score').textContent =
        time !== null ? `Temps : ${formatTime(time)} — Score : ${score}` : `Score : ${score}`;
      renderLapBreakdown('race-results-laps', playerResult?.lapTimes);
      screens.raceResults.classList.remove('hidden');
    }
    maybeOfferHighScore(gameId, score, time);
  };

  kartingHud.show();
  speedOverlay.show();
  mobileControls.showForMode('karting', activeMode);
  appState = App.KARTING;
  clock = new THREE.Clock();
}

// Ecran final du championnat (voir ChampionshipManager.js) : classement cumulé + CHAMPION!/
// position finale. Réutilise .race-results-list/.race-result-row (déjà stylées) plutôt que de
// dupliquer du CSS pour un tableau qui a exactement la même forme.
function showChampionshipResults() {
  hideAllScreens();
  const list = document.getElementById('championship-standings');
  list.innerHTML = '';
  list.className = 'race-results-list championship-standings';
  currentChampionship.getStandings().forEach((s, i) => {
    const row = document.createElement('div');
    row.className = 'race-result-row' + (s.isPlayer ? ' is-player' : '');
    row.innerHTML = `<span>${i + 1}. ${s.name}</span><span>${s.points} PTS</span>`;
    list.appendChild(row);
  });
  const playerPosition = currentChampionship.getPlayerFinalPosition();
  const outcomeEl = document.getElementById('championship-outcome');
  if (playerPosition === 1) {
    outcomeEl.textContent = 'CHAMPION !';
    audio.championshipWin();
  } else {
    outcomeEl.textContent = `${ordinal(playerPosition)} PLACE`;
  }
  screens.championshipResults.classList.remove('hidden');
}

// --- Lancement du mode Super-héros ---
// `async` depuis l'ajout du backend optionnel (voir docs/backend.md) : les données de ville
// sont résolues (réseau ou repli local, voir src/net/CityClient.js) AVANT de construire
// SuperHeroMode, qui reste lui-même 100% synchrone en interne (voir SuperHeroMode.js). Sûr par
// construction pour la boucle de rendu : animate() ne touche `activeMode`/`appState` que via
// les gardes `appState === App.X && activeMode`, et les deux ne sont affectés qu'en tout
// dernier ici — pendant l'attente, animate() ne fait simplement rien ce frame-là (voir
// CLAUDE.md, "Pièges connus"). Tous les appelants existants (bouton menu, retry, replay,
// restart) fonctionnent sans changement : un listener/dispatch `async` est accepté tel quel.
async function startSuperHero() {
  disposeActiveMode();
  hideAllScreens();
  setHeroLoading(true);

  const cityData = await fetchCityData(); // jamais d'exception, repli local garanti

  setHeroLoading(false);
  startRunTimer(); // démarré après résolution : la latence réseau n'entre pas dans le chrono du run
  document.documentElement.dataset.inGame = 'true'; // voir #mobile-rotate-hint, style.css

  activeMode = new SuperHeroMode({ camera, canvas, input, audio, cityData });
  mobileControls.showForMode('superhero', activeMode);
  activeMode.onFailed = () => {
    hideAllScreens();
    screens.heroFailed.classList.remove('hidden');
    // Pas de score sur un échec (mission chronométrée non terminée) — cohérent avec le
    // choix de n'en attribuer un qu'en cas de succès pour ce mode, voir computeAdventureScore
    // pour le contre-exemple assumé (l'aventure, elle, note aussi un run perdu).
  };
  activeMode.onComplete = () => {
    hideAllScreens();
    const { score, time } = computeHeroScore(true, getRunElapsedSeconds());
    document.getElementById('hero-complete-score').textContent = `Temps : ${formatTime(time)} — Score : ${score}`;
    screens.heroComplete.classList.remove('hidden');
    maybeOfferHighScore('superhero', score, time);
  };

  heroHud.show();
  appState = App.SUPERHERO;
  clock = new THREE.Clock();
}

// --- Lancement du mode FPS ---
const FPS_DEATH_REASON_LABEL = { combat: 'Éliminé au combat.', fall: 'Chute mortelle.' };
function startFPS() {
  disposeActiveMode();
  hideAllScreens();
  startRunTimer();
  document.documentElement.dataset.inGame = 'true'; // voir #mobile-rotate-hint, style.css

  activeMode = new FPSMode({ camera, canvas, input, audio, hud: fpsHud });
  mobileControls.showForMode('fps', activeMode);
  activeMode.onGameOver = ({ reason, score }) => {
    hideAllScreens();
    document.getElementById('fps-gameover-stats').textContent =
      `${FPS_DEATH_REASON_LABEL[reason] || 'Le complexe reste hostile.'} Score : ${score}`;
    screens.fpsGameover.classList.remove('hidden');
    maybeOfferHighScore('fps', score, null); // pas de "temps" pour une partie non terminée
  };
  activeMode.onVictory = ({ score, time }) => {
    hideAllScreens();
    document.getElementById('fps-victory-time').textContent = formatTime(time);
    document.getElementById('fps-victory-score-value').textContent = String(score);
    screens.fpsVictory.classList.remove('hidden');
    maybeOfferHighScore('fps', score, time);
  };

  appState = App.FPS;
  clock = new THREE.Clock();
}

// --- Lancement du mode Rythme (voir CLAUDE.md, "Mode Rythme") ---
// `currentRhythmSongId`/`currentRhythmDifficulty` tenus au niveau du module, même patron que
// `currentKartingTrackId` (voir "Système de course (karting)") : c'est ce qui permet à
// RESTART/pause/RETRY de relancer exactement la MÊME chanson+difficulté. Contrairement au
// championnat karting, il n'y a pas de séquence à préserver entre deux morceaux (chaque
// chanson est une "partie" indépendante, RhythmMode ne connaît d'ailleurs jamais SONGS dans
// son ensemble) — ces deux variables suffisent, pas de ChampionshipManager équivalent.
let currentRhythmSongId = SONGS[0].id;
let currentRhythmDifficulty = 'normal';

function startRhythm(songId, difficulty) {
  disposeActiveMode();
  hideAllScreens();
  startRunTimer(); // inutilisé par ce mode (RhythmMode calcule son propre score/temps, voir
  // CLAUDE.md "Score et leaderboard arcade") — appelé quand même pour rester sur le même
  // patron que les 4 autres startXxx(), sans effet de bord si jamais lu.
  document.documentElement.dataset.inGame = 'true'; // voir #mobile-rotate-hint, style.css

  currentRhythmSongId = songId;
  currentRhythmDifficulty = difficulty;
  const gameId = rhythmGameId(songId, difficulty);

  activeMode = new RhythmMode({ camera, canvas, input, audio, keyBindings, songId, difficulty });
  mobileControls.showForMode('rhythm', activeMode);
  activeMode.onComplete = (result) => {
    hideAllScreens();
    document.getElementById('rhythm-results-rank').textContent = result.rank;
    document.getElementById('rhythm-results-score').textContent = String(result.score);
    document.getElementById('rhythm-results-accuracy').textContent = `${result.accuracy.toFixed(1)}%`;
    document.getElementById('rhythm-results-combo').textContent = String(result.maxCombo);
    document.getElementById('rhythm-results-perfect').textContent = String(result.counts.perfect);
    document.getElementById('rhythm-results-great').textContent = String(result.counts.great);
    document.getElementById('rhythm-results-good').textContent = String(result.counts.good);
    document.getElementById('rhythm-results-miss').textContent = String(result.counts.miss);
    screens.rhythmResults.classList.remove('hidden');
    // `time: null` volontaire (voir maybeOfferHighScore) : la "durée" d'une chanson est
    // quasi identique d'une tentative à l'autre (même morceau), donc pas une colonne TIME
    // pertinente à comparer entre joueurs, contrairement au karting/FPS (speedrun) — voir
    // LeaderboardUI.js, `timeRowEl` reste masqué quand `time` est `null`.
    maybeOfferHighScore(gameId, result.score, null);
  };
  activeMode.onGameOver = (result) => {
    hideAllScreens();
    document.getElementById('rhythm-gameover-stats').textContent =
      `Score : ${result.score} — Précision : ${result.accuracy.toFixed(1)}%`;
    screens.rhythmGameover.classList.remove('hidden');
    maybeOfferHighScore(gameId, result.score, null);
  };

  rhythmHud.show();
  appState = App.RHYTHM;
  clock = new THREE.Clock();
}

function openRhythmSelect() {
  // `disposeActiveMode()` : sans effet si on arrive depuis le menu principal (`activeMode`
  // déjà `null`), mais nécessaire si on arrive depuis l'écran de fin ("SONG SELECT" après
  // une chanson terminée, voir startRhythm()) — `appState` y restait `App.RHYTHM` avec un
  // `activeMode` non détruit (même patron que les autres modes, voir CLAUDE.md "Architecture
  // multi-mode" : l'écran de fin ne dispose pas le mode, seul un nouveau lancement/RETOUR AU
  // MENU le fait) ; sans cet appel ici, "← RETOUR" depuis cet écran laisserait la scène/les
  // ressources GPU de la chanson terminée orphelines indéfiniment (voir CLAUDE.md, "Points
  // importants Three.js").
  disposeActiveMode();
  hideAllScreens();
  document.documentElement.dataset.inGame = 'false'; // écran de sélection, pas une partie en cours
  rhythmSongSelect.show(); // re-rend la liste à chaque affichage : les meilleurs scores
  // peuvent avoir changé depuis la dernière visite (voir RhythmSongSelect.js)
  appState = App.RHYTHM_SELECT;
}

// Détail tour par tour du joueur (voir CLAUDE.md point 19, "LAP 1/2/3 + TOTAL") — `lapTimes`
// vient de `KartingMode._buildResults()` (voir Kart.js/RaceManager.js, la donnée existait déjà,
// simplement jamais affichée jusqu'ici au-delà du meilleur tour). Le meilleur tour est mis en
// évidence (même rôle que `bestLap` déjà affiché ailleurs), la ligne TOTAL en dernier.
function renderLapBreakdown(containerId, lapTimes) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';
  if (!lapTimes || lapTimes.length === 0) return;
  const best = Math.min(...lapTimes);
  const total = lapTimes.reduce((sum, t) => sum + t, 0);
  lapTimes.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'lap-breakdown-row' + (t === best && lapTimes.length > 1 ? ' is-best' : '');
    row.innerHTML = `<span>TOUR ${i + 1}</span><span>${formatTime(t)}</span>`;
    container.appendChild(row);
  });
  const totalRow = document.createElement('div');
  totalRow.className = 'lap-breakdown-row is-total';
  totalRow.innerHTML = `<span>TOTAL</span><span>${formatTime(total)}</span>`;
  container.appendChild(totalRow);
}

function renderRaceResults(results) {
  const list = document.getElementById('race-results-list');
  list.innerHTML = '';
  results.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'race-result-row' + (r.isPlayer ? ' is-player' : '');
    const timeText = r.finishTime !== null && r.finishTime !== undefined ? formatTime(r.finishTime) : 'N/A';
    row.innerHTML = `<span>${r.position}. ${r.name}</span><span>${timeText}${
      r.bestLap ? ` — meilleur tour ${formatTime(r.bestLap)}` : ''
    }</span>`;
    list.appendChild(row);
  });
}

// --- Boutons : menu principal ---
document.getElementById('btn-mode-adventure').addEventListener('click', openAdventureMap);
document.getElementById('btn-adventure-map-back').addEventListener('click', () => {
  hideAllScreens();
  screens.menu.classList.remove('hidden');
  appState = App.MENU;
});
document.getElementById('btn-victory-next-level').addEventListener('click', () => {
  const next = nextLevelId(currentAdventureLevelId);
  if (next) startAdventure(next, currentCampaign);
});
document.getElementById('btn-victory-map').addEventListener('click', () => {
  disposeActiveMode();
  audio.stopMusic();
  document.documentElement.dataset.inGame = 'false';
  openAdventureMap();
});
document.getElementById('btn-mode-karting').addEventListener('click', openKartingMenu);
document.getElementById('btn-mode-superhero').addEventListener('click', startSuperHero);
document.getElementById('btn-mode-fps').addEventListener('click', startFPS);
document.getElementById('btn-mode-rhythm').addEventListener('click', openRhythmSelect);
document.getElementById('btn-leaderboard').addEventListener('click', openLeaderboardSelect);

// --- Ecran RHYTHM SELECT (voir CLAUDE.md, "Mode Rythme") : même patron que le sous-menu
// KARTING ci-dessous (screen pré-partie, retour direct au menu sans passer par goToMenu() —
// aucun mode actif à disposer/aucune musique à couper à ce stade). Cliquer une difficulté
// lance directement la chanson (RhythmSongSelect.onPlay), pas d'écran intermédiaire de plus.
rhythmSongSelect.onPlay = (songId, difficulty) => startRhythm(songId, difficulty);
document.getElementById('btn-rhythm-select-back').addEventListener('click', () => {
  hideAllScreens();
  screens.menu.classList.remove('hidden');
  appState = App.MENU;
});

// --- Sous-menu KARTING : COURSE RAPIDE (sélection de circuit) / CHAMPIONNAT (voir CLAUDE.md,
// section Karting) — même patron de navigation que MENU -> OPTIONS -> CONTRÔLES.
function openKartingMenu() {
  hideAllScreens();
  screens.kartingMenu.classList.remove('hidden');
  appState = App.KARTING_MENU;
  // Musique de menu Karting (voir CLAUDE.md point 9) : `transitionToMusic` plutôt que
  // `startMusic` — sans effet audible en venant du silence (menu principal), mais un fondu
  // propre en y REVENANT depuis l'écran de sélection de circuit (`btn-track-select-back` mène
  // ici, voir plus bas) où la même musique était déjà en cours (MusicEngine ignore alors la
  // demande, voir `start()`), et surtout un fondu propre depuis l'ancienne musique si jamais
  // cet écran est atteint autrement à l'avenir.
  audio.transitionToMusic('kartingMenu', { fadeOut: 0.3, fadeIn: 0.6 });
}
document.getElementById('btn-karting-menu-back').addEventListener('click', () => {
  hideAllScreens();
  screens.menu.classList.remove('hidden');
  appState = App.MENU;
  audio.fadeOutMusic(0.4);
});
document.getElementById('btn-karting-quickrace').addEventListener('click', () => {
  hideAllScreens();
  screens.kartingTrackSelect.classList.remove('hidden');
  appState = App.KARTING_TRACK_SELECT;
});
document.getElementById('btn-track-select-back').addEventListener('click', openKartingMenu);
for (const trackId of TRACK_ORDER) {
  document.getElementById(`btn-track-${trackId}`).addEventListener('click', () => startKarting(trackId, null));
}
document.getElementById('btn-karting-championship').addEventListener('click', () => {
  const championship = new ChampionshipManager();
  startKarting(championship.currentTrackId, championship);
});
document.getElementById('btn-race-complete-continue').addEventListener('click', () => {
  if (!currentChampionship) return;
  if (currentChampionship.isComplete) showChampionshipResults();
  else startKarting(currentChampionship.currentTrackId, currentChampionship);
});
document.getElementById('btn-championship-continue').addEventListener('click', goToMenu);

// --- Boutons : options / contrôles / audio (accessibles depuis le menu ET la pause) ---
document.getElementById('btn-options').addEventListener('click', () => openOptions(App.MENU));
document.getElementById('btn-options-back').addEventListener('click', () => closeOptions());
document.getElementById('btn-open-controls').addEventListener('click', () => {
  screens.options.classList.add('hidden');
  controlsMenu.show();
});
document.getElementById('btn-controls-back').addEventListener('click', () => {
  controlsMenu.hide();
  screens.options.classList.remove('hidden');
});
document.getElementById('btn-open-audio').addEventListener('click', () => {
  screens.options.classList.add('hidden');
  screens.audio.classList.remove('hidden');
});
document.getElementById('btn-audio-back').addEventListener('click', () => {
  screens.audio.classList.add('hidden');
  screens.options.classList.remove('hidden');
});

function openOptions(from) {
  previousAppState = from;
  hideAllScreens();
  screens.options.classList.remove('hidden');
  appState = App.OPTIONS;
}

function closeOptions() {
  screens.options.classList.add('hidden');
  if (previousAppState === App.PAUSE) {
    screens.pause.classList.remove('hidden');
    appState = App.PAUSE;
  } else {
    screens.menu.classList.remove('hidden');
    appState = App.MENU;
    refreshTitleHint();
  }
}

// --- Leaderboard arcade : MENU -> sélection du jeu -> top 10 -> ← RETOUR (même patron de
// navigation que OPTIONS -> CONTRÔLES, voir CLAUDE.md section Leaderboard). Les boutons
// LEADERBOARD des écrans de fin de partie sautent directement la sélection (le jeu est déjà
// connu) et reviennent au menu depuis la liste plutôt qu'à l'écran de fin déjà quitté.
//
// Troisième origine possible depuis cette correction : le menu PAUSE (voir CLAUDE.md,
// "Pièges connus" — avant cette correction, il n'existait tout simplement aucun chemin pour
// ouvrir le leaderboard pendant une partie en cours). Dans ce cas la liste s'ouvre directement
// sur le jeu en cours (même patron que les écrans de fin) mais "← RETOUR" doit ramener à
// l'écran PAUSE — pas au menu principal — pour ne pas abandonner la partie en pause.
// `leaderboardListBackTarget` retient laquelle des 3 origines a ouvert la liste.
let leaderboardListBackTarget = 'select'; // 'select' | 'menu' | 'pause'
// Jeu actuellement affiché par l'écran leaderboard — sert de garde contre une réponse réseau
// tardive : si le joueur ouvre FPS puis navigue vers Karting avant que le pullRemote('fps') ne
// réponde, ce dernier ne doit PAS écraser l'écran Karting déjà affiché à sa résolution (voir
// openLeaderboardList ci-dessous).
let leaderboardCurrentGameId = null;

// Ni Karting ni Aventure ne sont dans cette table : leurs classements sont respectivement par
// circuit (`karting-${currentKartingTrackId}`) et par niveau (`adventure-${currentAdventureLevelId}`,
// voir CLAUDE.md "Mode Aventure (campagne)") — calculés au point d'appel plutôt que via une
// table statique appState -> gameId.
const APP_STATE_TO_GAME_ID = {
  [App.SUPERHERO]: 'superhero',
  [App.FPS]: 'fps',
};

function openLeaderboardSelect() {
  hideAllScreens();
  screens.leaderboardSelect.classList.remove('hidden');
  appState = App.LEADERBOARD_SELECT;
}

// Sous-écran du leaderboard karting : un classement par circuit (voir CLAUDE.md, section
// Karting) — même patron de navigation que openLeaderboardSelect().
function openKartingLeaderboardSelect() {
  hideAllScreens();
  screens.leaderboardKartingSelect.classList.remove('hidden');
  appState = App.LEADERBOARD_SELECT;
}

// Sous-écran du leaderboard Aventure : un classement par niveau (voir CLAUDE.md, "Mode
// Aventure (campagne)") — même patron EXACT que openKartingLeaderboardSelect() ci-dessus.
function openAdventureLeaderboardSelect() {
  hideAllScreens();
  screens.leaderboardAdventureSelect.classList.remove('hidden');
  appState = App.LEADERBOARD_SELECT;
}

function openLeaderboardList(gameId, backTarget) {
  leaderboardUI.renderList(gameId); // rendu local immédiat, jamais d'attente réseau visible
  hideAllScreens();
  screens.leaderboardList.classList.remove('hidden');
  appState = App.LEADERBOARD_LIST;
  leaderboardListBackTarget = backTarget;
  leaderboardCurrentGameId = gameId;

  // Backend optionnel : rafraîchit ce classement depuis le serveur en arrière-plan, et ne
  // re-rend que si le joueur regarde TOUJOURS ce même jeu à la résolution (voir la garde
  // `leaderboardCurrentGameId` plus haut — sans elle, une réponse tardive pour un jeu déjà
  // quitté écraserait l'écran d'un jeu ouvert entre-temps).
  leaderboard.pullRemote(gameId).then((changed) => {
    if (changed && appState === App.LEADERBOARD_LIST && leaderboardCurrentGameId === gameId) {
      leaderboardUI.renderList(gameId);
    }
  });
}

// Réaffiche l'écran PAUSE sans toucher à `pausedMode`/`pausedAppState` : la partie est
// restée en pause (gameplay arrêté, musique suspendue, aucun update() appelé, voir
// togglePause()) pendant toute la consultation du leaderboard — on remet juste l'overlay
// visible, exactement l'inverse d'ouvrir le leaderboard depuis la pause.
function returnToPauseScreen() {
  hideAllScreens();
  screens.pause.classList.remove('hidden');
  appState = App.PAUSE;
}

// btn-leaderboard-select-back : passe par goToMenu() (pas un simple changement d'écran) pour
// garantir dispose() + arrêt musique même si la sélection a été atteinte après une partie
// laissée non nettoyée — voir CLAUDE.md, section Leaderboard / Pièges connus pour le bug que
// ça corrige (scène et musique orphelines après LEADERBOARD -> ← RETOUR).
document.getElementById('btn-leaderboard-select-back').addEventListener('click', goToMenu);
document.getElementById('btn-leaderboard-adventure-open').addEventListener('click', openAdventureLeaderboardSelect);
document.getElementById('btn-leaderboard-adventure-select-back').addEventListener('click', openLeaderboardSelect);
document.getElementById('btn-leaderboard-karting-open').addEventListener('click', openKartingLeaderboardSelect);
document.getElementById('btn-leaderboard-karting-select-back').addEventListener('click', openLeaderboardSelect);
for (const gameId of GAME_IDS) {
  // Les ids `rhythm-*` sont générés dynamiquement depuis SONGS (voir shared/rhythmSongs.js)
  // et n'ont donc PAS de bouton statique `btn-leaderboard-<gameId>` dans le DOM (contrairement
  // à karting/aventure, dont les niveaux/circuits sont fixes) — leur entrée passe par
  // openRhythmLeaderboardSelect()/openRhythmLeaderboardDifficulty() ci-dessous, peuplées en
  // JS. Sans cette exclusion, `getElementById(...)` renverrait `null` pour chacun d'eux et
  // `.addEventListener` sur `null` ferait planter tout ce script au chargement.
  if (gameId.startsWith('rhythm-')) continue;
  // Les classements karting/aventure vivent chacun dans leur sous-écran dédié (voir
  // openKartingLeaderboardSelect/openAdventureLeaderboardSelect ci-dessus) : leur "← RETOUR"
  // doit y ramener, pas à l'écran de sélection principal.
  const backTarget = gameId.startsWith('karting-') ? 'karting-select' : gameId.startsWith('adventure-') ? 'adventure-select' : 'select';
  document.getElementById(`btn-leaderboard-${gameId}`).addEventListener('click', () => openLeaderboardList(gameId, backTarget));
}

// Sous-écrans Leaderboard du mode Rythme (voir CLAUDE.md, "Mode Rythme") : un niveau de plus
// que le karting (chanson PUIS difficulté, pas seulement un circuit) — `leaderboardRhythmSongId`
// retient la chanson choisie pour peupler l'écran de difficulté et pour que "← RETOUR" depuis
// le top 10 y ramène directement (backTarget 'rhythm-difficulty-select' ci-dessous).
let leaderboardRhythmSongId = null;

function openRhythmLeaderboardSelect() {
  hideAllScreens();
  const container = document.getElementById('leaderboard-rhythm-song-buttons');
  container.innerHTML = '';
  for (const song of SONGS) {
    const btn = document.createElement('button');
    btn.textContent = song.title;
    btn.addEventListener('click', () => openRhythmLeaderboardDifficulty(song.id));
    container.appendChild(btn);
  }
  screens.leaderboardRhythmSelect.classList.remove('hidden');
  appState = App.LEADERBOARD_SELECT;
}

function openRhythmLeaderboardDifficulty(songId) {
  leaderboardRhythmSongId = songId;
  hideAllScreens();
  const song = getSong(songId);
  document.getElementById('leaderboard-rhythm-difficulty-title').textContent = song ? song.title : 'RHYTHM';
  screens.leaderboardRhythmDifficulty.classList.remove('hidden');
  appState = App.LEADERBOARD_SELECT;
}

document.getElementById('btn-leaderboard-rhythm-open').addEventListener('click', openRhythmLeaderboardSelect);
document.getElementById('btn-leaderboard-rhythm-select-back').addEventListener('click', openLeaderboardSelect);
document.getElementById('btn-leaderboard-rhythm-difficulty-back').addEventListener('click', openRhythmLeaderboardSelect);
for (const difficulty of DIFFICULTIES) {
  document.getElementById(`btn-leaderboard-rhythm-difficulty-${difficulty}`).addEventListener('click', () =>
    openLeaderboardList(rhythmGameId(leaderboardRhythmSongId, difficulty), 'rhythm-difficulty-select')
  );
}

document.getElementById('btn-leaderboard-list-back').addEventListener('click', () => {
  if (leaderboardListBackTarget === 'select') openLeaderboardSelect();
  else if (leaderboardListBackTarget === 'karting-select') openKartingLeaderboardSelect();
  else if (leaderboardListBackTarget === 'adventure-select') openAdventureLeaderboardSelect();
  else if (leaderboardListBackTarget === 'rhythm-difficulty-select') openRhythmLeaderboardDifficulty(leaderboardRhythmSongId);
  else if (leaderboardListBackTarget === 'pause') returnToPauseScreen();
  else goToMenu();
});

document.getElementById('btn-gameover-leaderboard').addEventListener('click', () => openLeaderboardList(`adventure-${currentAdventureLevelId}`, 'menu'));
document.getElementById('btn-victory-leaderboard').addEventListener('click', () => openLeaderboardList(`adventure-${currentAdventureLevelId}`, 'menu'));
document.getElementById('btn-race-leaderboard').addEventListener('click', () => openLeaderboardList(`karting-${currentKartingTrackId}`, 'menu'));
document.getElementById('btn-hero-failed-leaderboard').addEventListener('click', () => openLeaderboardList('superhero', 'menu'));
document.getElementById('btn-hero-complete-leaderboard').addEventListener('click', () => openLeaderboardList('superhero', 'menu'));
document.getElementById('btn-fps-gameover-leaderboard').addEventListener('click', () => openLeaderboardList('fps', 'menu'));
document.getElementById('btn-fps-victory-leaderboard').addEventListener('click', () => openLeaderboardList('fps', 'menu'));

// Bouton LEADERBOARD du menu pause (voir plus haut) : ouvre directement le classement du
// jeu actuellement en pause, "← RETOUR" ramène à la pause (pas au menu) — voir
// returnToPauseScreen(). C'est le correctif du bug rapporté : avant, ce bouton n'existait
// tout simplement pas. Karting : classement par circuit (voir APP_STATE_TO_GAME_ID plus haut).
document.getElementById('btn-pause-leaderboard').addEventListener('click', () => {
  const gameId =
    pausedAppState === App.KARTING
      ? `karting-${currentKartingTrackId}`
      : pausedAppState === App.ADVENTURE
      ? `adventure-${currentAdventureLevelId}`
      : pausedAppState === App.RHYTHM
      ? rhythmGameId(currentRhythmSongId, currentRhythmDifficulty)
      : APP_STATE_TO_GAME_ID[pausedAppState] || `adventure-${currentAdventureLevelId}`;
  openLeaderboardList(gameId, 'pause');
});

// --- Boutons : fin de partie (aventure) ---
// `() => startAdventure()`, PAS `startAdventure` directement : addEventListener passerait
// l'objet Event du clic en 1er argument, qui écraserait le défaut `levelId =
// currentAdventureLevelId` (piège introduit par l'ajout de paramètres à cette fonction pour la
// campagne — voir CLAUDE.md, même précaution déjà appliquée à btn-race-retry ci-dessous).
document.getElementById('btn-retry').addEventListener('click', () => startAdventure());
document.getElementById('btn-gameover-menu').addEventListener('click', goToMenu);
document.getElementById('btn-menu').addEventListener('click', goToMenu);

// --- Boutons : résultats de course (karting) ---
document.getElementById('btn-race-retry').addEventListener('click', () => startKarting());
document.getElementById('btn-race-menu').addEventListener('click', goToMenu);

// --- Boutons : fin de mission (super-héros) ---
document.getElementById('btn-hero-retry').addEventListener('click', startSuperHero);
document.getElementById('btn-hero-menu').addEventListener('click', goToMenu);
document.getElementById('btn-hero-replay').addEventListener('click', startSuperHero);
document.getElementById('btn-hero-complete-menu').addEventListener('click', goToMenu);

// --- Boutons : fin de partie (FPS) ---
document.getElementById('btn-fps-retry').addEventListener('click', startFPS);
document.getElementById('btn-fps-gameover-menu').addEventListener('click', goToMenu);
document.getElementById('btn-fps-replay').addEventListener('click', startFPS);
document.getElementById('btn-fps-victory-menu').addEventListener('click', goToMenu);

// --- Boutons : fin de chanson (mode Rythme) ---
document.getElementById('btn-rhythm-retry').addEventListener('click', () => startRhythm(currentRhythmSongId, currentRhythmDifficulty));
document.getElementById('btn-rhythm-next').addEventListener('click', () => {
  const idx = SONGS.findIndex((s) => s.id === currentRhythmSongId);
  const next = SONGS[(idx + 1) % SONGS.length]; // boucle sur la première chanson après la dernière
  startRhythm(next.id, currentRhythmDifficulty);
});
document.getElementById('btn-rhythm-results-leaderboard').addEventListener('click', () =>
  openLeaderboardList(rhythmGameId(currentRhythmSongId, currentRhythmDifficulty), 'menu')
);
document.getElementById('btn-rhythm-results-select').addEventListener('click', openRhythmSelect);
document.getElementById('btn-rhythm-results-menu').addEventListener('click', goToMenu);

document.getElementById('btn-rhythm-gameover-retry').addEventListener('click', () => startRhythm(currentRhythmSongId, currentRhythmDifficulty));
document.getElementById('btn-rhythm-gameover-leaderboard').addEventListener('click', () =>
  openLeaderboardList(rhythmGameId(currentRhythmSongId, currentRhythmDifficulty), 'menu')
);
document.getElementById('btn-rhythm-gameover-select').addEventListener('click', openRhythmSelect);
document.getElementById('btn-rhythm-gameover-menu').addEventListener('click', goToMenu);

// Relance le mode indiqué (App.ADVENTURE/KARTING/SUPERHERO) — partagée par le bouton
// RECOMMENCER de la pause et par la touche R (pause ET maintien en jeu), pour ne pas
// dupliquer ce dispatch à plusieurs endroits (voir CLAUDE.md, règle input centralisé).
function restartCurrentMode(state) {
  if (state === App.KARTING) startKarting();
  else if (state === App.SUPERHERO) startSuperHero();
  else if (state === App.FPS) startFPS();
  else if (state === App.RHYTHM) startRhythm(currentRhythmSongId, currentRhythmDifficulty);
  else startAdventure();
}

// --- Pause (Echap) ---
document.getElementById('btn-pause-resume').addEventListener('click', resumeFromPause);
document.getElementById('btn-pause-restart').addEventListener('click', () => restartCurrentMode(pausedAppState));
document.getElementById('btn-pause-options').addEventListener('click', () => openOptions(App.PAUSE));
document.getElementById('btn-pause-menu').addEventListener('click', goToMenu);

let pausedAppState = App.ADVENTURE;

function togglePause() {
  if (
    appState === App.ADVENTURE ||
    appState === App.KARTING ||
    appState === App.SUPERHERO ||
    appState === App.FPS ||
    appState === App.RHYTHM
  ) {
    pausedMode = activeMode;
    activeMode = null; // évite toute double-référence (voir disposeActiveMode)
    pausedAppState = appState;
    hideAllScreens();
    screens.pause.classList.remove('hidden');
    appState = App.PAUSE;
    // Pause réelle : plus aucun update() n'est appelé (voir animate()) et la musique
    // se fige elle aussi (les notes déjà programmées restent en attente, pas de coupure
    // au son ni de dérive au chronomètre de course).
    audio.pauseMusic();
    pauseStartedAt = performance.now();
  } else if (appState === App.PAUSE) {
    resumeFromPause();
  }
}

function resumeFromPause() {
  runPausedAccumMs += performance.now() - pauseStartedAt;
  screens.pause.classList.add('hidden');
  appState = pausedAppState;
  activeMode = pausedMode;
  pausedMode = null;
  if (appState === App.KARTING) {
    kartingHud.show();
    mobileControls.showForMode('karting', activeMode);
  } else if (appState === App.SUPERHERO) {
    heroHud.show();
    mobileControls.showForMode('superhero', activeMode);
  } else if (appState === App.FPS) {
    fpsHud.show();
    mobileControls.showForMode('fps', activeMode);
    // Le pointer lock est relâché automatiquement par le navigateur pendant que le menu
    // pause est affiché (voir FirstPersonCamera.js) : on le redemande ici, dans le même
    // geste utilisateur que le clic sur CONTINUER, pour reprendre le jeu sans clic
    // supplémentaire sur le canvas. N'a aucun sens au doigt (pas de curseur à capturer) :
    // sur mobile le regard reprend directement via le drag tactile, voir FirstPersonCamera.js.
    if (!isMobileDevice()) activeMode.player.fpCamera.requestLock();
  } else if (appState === App.RHYTHM) {
    rhythmHud.show();
    mobileControls.showForMode('rhythm', activeMode);
  } else {
    hud.show();
    mobileControls.showForMode('adventure', activeMode);
  }
  audio.resumeMusic();
}

function resetRestartHold() {
  restartHoldTime = 0;
  restartArmed = true;
  restartHoldIndicator.classList.add('hidden');
}

// Appelée chaque frame tant qu'une partie est active et non en pause (voir animate()).
// Ne dépend d'aucune touche codée en dur : lit uniquement l'action "restart" (voir
// KeyBindings.js), comme le reste du gameplay.
function updateRestartHold(dt) {
  if (!input.isDown('restart')) {
    resetRestartHold();
    return;
  }
  if (!restartArmed) return; // touche encore maintenue depuis le dernier déclenchement
  restartHoldTime += dt;
  restartHoldIndicator.classList.remove('hidden');
  restartHoldBar.style.transform = `scaleX(${Math.min(1, restartHoldTime / RESTART_HOLD_DURATION)})`;
  if (restartHoldTime >= RESTART_HOLD_DURATION) {
    // Ordre important : resetRestartHold() remettrait restartArmed à true, ce qui
    // annulerait la garde anti-répétition ci-dessous si on l'appelait après elle.
    restartHoldTime = 0;
    restartHoldIndicator.classList.add('hidden');
    restartArmed = false;
    restartCurrentMode(appState);
  }
}

window.addEventListener('keydown', (e) => {
  // La saisie du pseudo (NEW HIGH SCORE) capture le clavier caractère par caractère, y
  // compris Échap pour annuler (voir LeaderboardUI.js) — ne pas laisser ce Échap ouvrir la
  // pause par-dessus. Ce listener étant enregistré avant celui de l'overlay (créé
  // dynamiquement bien plus tard), l'ordre de déclenchement des deux ne peut pas être
  // utilisé pour se protéger l'un l'autre : on vérifie explicitement le drapeau.
  if (leaderboardUI.isActive) return;
  if (e.code === 'Escape') {
    if (appState === App.CONTROLS) {
      // laissé à ControlsMenu (annulation de capture) — géré via InputManager
      return;
    }
    if (
      appState === App.ADVENTURE ||
      appState === App.KARTING ||
      appState === App.SUPERHERO ||
      appState === App.FPS ||
      appState === App.RHYTHM ||
      appState === App.PAUSE
    ) {
      togglePause();
    }
  }
});

// --- Boucle de rendu ---
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  // Touche R : maintien pendant le jeu, déclenchement immédiat (une pression) depuis la
  // pause — voir CLAUDE.md, "Recommencer (R)". `appState` reste sur le mode en cours (pas de
  // App.GAMEOVER dédié) pendant l'écran de fin ET l'overlay "NEW HIGH SCORE" qui peut suivre
  // (voir LeaderboardUI.js) : sans la garde `leaderboardUI.isActive` ci-dessous, un pseudo
  // contenant R maintenu (ex. taper "RRR") pourrait redémarrer la partie en plein milieu de
  // la saisie, avant même d'avoir pu enregistrer le score — voir CLAUDE.md, "Pièges connus".
  if (leaderboardUI.isActive) {
    resetRestartHold();
  } else if (appState === App.PAUSE) {
    if (input.consume('restart')) restartCurrentMode(pausedAppState);
  } else if (
    appState === App.ADVENTURE ||
    appState === App.KARTING ||
    appState === App.SUPERHERO ||
    appState === App.FPS ||
    appState === App.RHYTHM
  ) {
    updateRestartHold(dt);
  } else {
    resetRestartHold();
  }

  if (appState === App.ADVENTURE && activeMode) {
    activeMode.update(dt, clock.getElapsedTime());
    renderer.render(activeMode.scene, camera);
  } else if (appState === App.KARTING && activeMode) {
    activeMode.update(dt);
    const kartState = activeMode.getHudState();
    kartingHud.update(kartState);
    speedOverlay.update(kartState.speedRatio);
    renderer.render(activeMode.scene, camera);
  } else if (appState === App.SUPERHERO && activeMode) {
    activeMode.update(dt);
    heroHud.update(activeMode.getHudState());
    renderer.render(activeMode.scene, camera);
  } else if (appState === App.FPS && activeMode) {
    activeMode.update(dt);
    fpsHud.update(activeMode.getHudState());
    renderer.render(activeMode.scene, camera);
  } else if (appState === App.RHYTHM && activeMode) {
    activeMode.update(dt);
    rhythmHud.update(activeMode.getHudState());
    renderer.render(activeMode.scene, camera);
  } else if (pausedMode) {
    // écran figé par-dessus le jeu (pause, options ouvertes depuis la pause...) :
    // on continue de rendre la dernière scène active sans mettre à jour la logique.
    renderer.render(pausedMode.scene, camera);
  }

  inputDebug.update();
}

animate();
