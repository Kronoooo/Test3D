# Mode Rythme

Ce document explique comment ajouter une chanson au mode Rythme (mp3 personnel + chart), et
comment fonctionne le moteur de timing sous le capot. Voir aussi `CLAUDE.md`, section "Mode
Rythme", pour les invariants d'architecture à respecter dans le code.

## Ajouter une chanson

Trois fichiers/étapes, jamais besoin de toucher un fichier moteur (`RhythmEngine.js`,
`RhythmClock.js`, `RhythmMode.js`...) :

1. **Le fichier audio.** Dépose ton `.mp3` dans `public/music/` :

   ```
   public/music/ma-chanson.mp3
   ```

2. **Les charts** (un fichier JSON par difficulté). Crée un dossier à l'id de ta chanson dans
   `public/charts/` :

   ```
   public/charts/ma-chanson/easy.json
   public/charts/ma-chanson/normal.json
   public/charts/ma-chanson/hard.json
   ```

   Un chart est un tableau JSON d'objets `{ "time": <secondes>, "lane": <0-3> }`, trié ou non
   (le moteur trie lui-même) :

   ```json
   [
     { "time": 1.25, "lane": 0 },
     { "time": 1.75, "lane": 2 },
     { "time": 2.0, "lane": 1 }
   ]
   ```

   - `time` : instant en secondes depuis le DÉBUT de l'audio (pas depuis le lancement du
     décompte 3-2-1 — le décompte n'existe que côté jeu, `time=0` correspond au premier
     échantillon du fichier audio).
   - `lane` : entier 0 à 3 (Q/S/D/F en AZERTY, A/S/D/F en QWERTY — voir "Contrôles" plus bas).
   - Toute entrée malformée (temps négatif/non numérique, lane hors `[0,4[`, doublon exact
     temps+lane) est silencieusement écartée au chargement (voir `ChartManager.js`,
     `normalizeChart`) — un chart imparfait ne fait jamais planter le jeu, il joue juste
     "moins complet".
   - Il n'y a **aucune obligation** que les 3 difficultés existent toutes : une chanson peut
     n'avoir qu'un chart `normal.json` par exemple (les boutons EASY/HARD resteront simplement
     absents pour cette chanson dans RHYTHM SELECT — voir `song.difficulties` ci-dessous).

3. **L'entrée dans le registre.** Ajoute la chanson dans `shared/rhythmSongs.js`, tableau
   `SONGS` :

   ```js
   {
     id: 'ma-chanson',            // doit correspondre au dossier public/charts/<id>/ et,
                                    // idéalement, au nom du fichier public/music/<id>.mp3
     title: 'MA CHANSON',
     artist: 'MON NOM',
     bpm: 140,                     // affiché dans RHYTHM SELECT, purement informatif (le
                                    // chart n'a PAS besoin d'être calé sur une grille de BPM)
     audioOffset: 0,               // voir "BPM et offset" plus bas
     builtin: false,                // true réservé aux 3 morceaux intégrés (audio synthétisé)
     audio: '/music/ma-chanson.mp3',
     difficulties: ['easy', 'normal', 'hard'], // celles pour lesquelles un chart existe
   },
   ```

   Cette seule entrée suffit à faire apparaître la chanson dans **RHYTHM SELECT** (menu de
   sélection) ET dans le **leaderboard** (un id `rhythm-ma-chanson-<difficulté>` est généré
   automatiquement pour chaque difficulté déclarée, voir `shared/leaderboardSchema.js`) — rien
   d'autre à modifier.

## BPM et offset

- `bpm` est **purement informatif** (affiché dans RHYTHM SELECT) : le moteur de jugement ne se
  cale jamais sur une grille de tempo, il compare directement chaque `time` du chart à
  l'horloge audio réelle (voir "Synchronisation" plus bas) — un chart n'a donc pas besoin
  d'aligner ses temps sur des multiples exacts de `60/bpm`.
- `audioOffset` (secondes, généralement `0`) compense un éventuel silence en tête de fichier
  mp3 ou une caractéristique du fichier qui décale tout le morceau par rapport à `time=0` du
  chart — un décalage **constant** ajouté à l'horloge de lecture (voir `RhythmClock.js`,
  `getSongTime()`). Différent du réglage **AUDIO OFFSET** du joueur (voir "Calibration"
  ci-dessous), qui s'ajoute PAR-DESSUS celui-ci : `audioOffset` corrige le fichier une fois
  pour toutes, la calibration corrige la perception du joueur (casque/latence système) à
  chaque partie.

## Calibration (AUDIO OFFSET / INPUT OFFSET)

Accessible directement sur l'écran RHYTHM SELECT (deux réglages en millisecondes, persistés
dans `localStorage`, voir `src/modes/rhythm/RhythmSettings.js`) :

- **AUDIO OFFSET** : si les notes semblent systématiquement en avance/retard sur ce qu'on
  entend (latence audio du système/du casque), ajuster ce réglage décale l'horloge de lecture
  de tous les morceaux.
- **INPUT OFFSET** : si le joueur a tendance à systématiquement appuyer un peu trop tôt/tard
  (biais de réaction, latence tactile sur mobile), ce réglage décale l'horodatage de CHAQUE
  frappe avant jugement (voir `RhythmInput.js`).

Les deux sont globaux (pas par chanson), en plus du `audioOffset` par chanson ci-dessus.

## Synchronisation : comment ça marche

**Priorité absolue du moteur** (voir aussi `CLAUDE.md`, "Mode Rythme") : jamais de
`setInterval`/`setTimeout`/comptage de frames pour le timing des notes.

```
AudioContext.currentTime (RhythmClock.getSongTime())
        ↓
temps de la note (chart.json)
        ↓
différence en secondes
        ↓
PERFECT (±50ms) / GREAT (±100ms) / GOOD (±160ms) / MISS
```

`RhythmClock` joue l'audio via un `AudioBufferSourceNode` démarré à un instant précis du
`AudioContext` partagé (le même que la musique/les effets sonores du reste du jeu, voir
`AudioManager.getContext()`) et expose `getSongTime()` = position de lecture actuelle en
secondes, calculée à partir de `ctx.currentTime` — jamais d'un timer JS. `RhythmInput` capture
les frappes clavier/tactile avec leur PROPRE timestamp (lu de façon synchrone au moment même de
l'évènement `keydown`/`pointerdown`, pas au prochain frame de rendu) pour une précision
sub-frame. `RhythmEngine.update()` (appelé une fois par frame de rendu) ne fait que comparer
ces deux horloges — le résultat ne dépend donc jamais du framerate (vérifié par simulation
headless, voir `scripts/verify-rhythm.mjs`, partie E).

## Contrôles

4 lanes, touches **physiques** Q/S/D/F sur un clavier AZERTY (A/S/D/F sur QWERTY — même touche
physique, seul le libellé change selon le layout, voir `KeyBindings.js`). Rebindables comme
n'importe quelle autre action du jeu, depuis **OPTIONS → CONTRÔLES**. Sur tactile : 4 boutons
en rangée basse, multitouch réel (voir `CLAUDE.md`, "Mode Rythme" / "Support mobile /
tactile").

## Difficultés

Le moteur (`RhythmEngine.js`) est strictement identique quelle que soit la difficulté — seule
la densité de notes du chart change. Convention utilisée par les 3 morceaux intégrés
(`src/modes/rhythm/ProceduralTrack.js`, `generateChart()`) : EASY = temps forts uniquement,
NORMAL = + contretemps, HARD = + syncopes — mais rien n'oblige un chart ajouté à la main à
suivre cette convention, n'importe quelle densité/motif de notes est valide tant que le format
JSON est respecté.

## Les 3 morceaux intégrés

`neon-runner`, `volt-drive`, `midnight-arcade` ont un audio **synthétisé** (pas de mp3, voir
`ProceduralTrack.js`) et des charts **générés** (pas écrits à la main) par
`scripts/generate-rhythm-charts.mjs`, à partir de la même grille rythmique que l'audio — ce qui
garantit une synchronisation parfaite sans calage à l'oreille. Si jamais la grille de
`ProceduralTrack.js` change (nouveau motif, nouveau tempo...), relancer ce script pour
régénérer les 9 fichiers JSON committés dans `public/charts/`.
