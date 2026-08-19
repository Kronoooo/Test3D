# Backend optionnel

Ce document explique le serveur Node/Express optionnel ajouté au projet, pourquoi son
périmètre est volontairement restreint, et comment le lancer. Voir aussi `CLAUDE.md`, section
"Backend optionnel", pour les invariants à respecter dans le code.

## Pourquoi

Le jeu reste ce qu'il a toujours été : **100% jouable dans le navigateur, sans backend**. Ce
serveur ajoute deux usages *optionnels* :

1. **Leaderboard partagé** : les scores enregistrés localement (`localStorage`, voir
   `src/game/Leaderboard.js`) peuvent en plus être synchronisés avec un serveur, pour que
   plusieurs joueurs/onglets/appareils voient le même classement.
2. **Villes procédurales (mode Super-héros uniquement)** : au lieu de toujours la même ville
   (seed fixe `9001`), le serveur peut en générer une nouvelle à chaque lancement.

Si le serveur est éteint, injoignable, ou en erreur : le jeu ne doit **jamais** le montrer.
Chaque appel réseau côté client a un timeout court (~2.5s) et un repli silencieux — voir
`src/net/LeaderboardSync.js`/`src/net/CityClient.js`.

## Pourquoi seulement le mode Super-héros pour les niveaux procéduraux

Les 4 modes ont chacun leur générateur de niveau codé en dur (`Level.js`, `Circuit.js`,
`City.js`, `FPSLevel.js` — voir `CLAUDE.md`). Un audit du code réel a montré qu'un seul d'entre
eux sépare déjà proprement les **données** du niveau (positions/tailles, scalaires purs,
JSON-sérialisables) de sa **construction visuelle** Three.js :

- `City.js` (super-héros) : `buildings` est un tableau de `{x, z, w, d, h, color, isLandmark}`
  — aucun mesh mêlé. Extraction directe possible vers `shared/cityGenerator.js`.
- `Level.js` (aventure) et `FPSLevel.js` (FPS) : chaque plateforme/mur/porte est un objet qui
  mélange une `Box` (AABB maison) **et** un `mesh` Three.js réel, consommé directement par
  `Collision.js`. Séparer proprement demanderait de retoucher la brique de collision partagée
  par plusieurs modes — hors périmètre de cette évolution.
- `Circuit.js` (karting) : le tracé (`CONTROL_POINTS`) est validé par simulation headless
  contre l'auto-intersection et la franchissabilité par l'IA (voir `docs/architecture.md`). Le
  régénérer aléatoirement à chaque partie invaliderait cette garantie sans un nouveau système
  de validation à la volée — hors périmètre.

Étendre la génération procédurale serveur aux 3 autres modes reste possible plus tard, mais
demande un travail dédié par mode, pas une extension mécanique du système actuel.

## Structure

```
shared/                  # ESM pur, importé par le client (Vite) ET le serveur (Node)
  leaderboardSchema.js      validation identique des deux côtés (voir CLAUDE.md)
  cityGenerator.js          génération de données de ville (aucun THREE.*)

server/                  # package.json isolé, jamais dans le bundle client
  app.js                    createApp({dataDir, serveClient}) — testable sans .listen()
  index.js                  point d'entrée réel
  routes/leaderboard.js     GET/POST /api/leaderboard/:gameId
  routes/levels.js          GET /api/levels/superhero?seed=
  data/fileStore.js         stockage JSON par fichier, écriture atomique
  data/leaderboard.json     généré au premier POST, jamais versionné (voir .gitignore)

src/net/                 # couche réseau côté client
  LeaderboardSync.js        décore LeaderboardStore, API 100% synchrone préservée
  CityClient.js             fetchCityData() avec repli local garanti
```

## Lancer en développement

Deux terminaux :

```bash
npm run dev              # front Vite, http://localhost:5173 (proxy /api -> :3001 déjà configuré)
npm install --prefix server   # une seule fois
npm run server            # backend Express, http://localhost:3001
```

Le jeu fonctionne dans les deux cas (serveur lancé ou non) — c'est le comportement à préserver
pour toute évolution future de ce backend.

## Déploiement à origine unique (optionnel)

```bash
npm run build              # génère dist/
npm run server              # server/app.js sert dist/ en statique + les routes /api dessus
```

Pas de configuration supplémentaire : `server/app.js` détecte `dist/` et sert le jeu buildé
avec un fallback SPA pour toute route qui n'est pas `/api/*`.

## Stockage

Fichiers JSON simples (`server/data/*.json`), pas de base de données — cohérent avec l'échelle
du projet. Écriture atomique (fichier temporaire + `rename`) et sérialisation des écritures
concurrentes (voir `server/data/fileStore.js`) pour éviter toute corruption si deux requêtes
arrivent en même temps. Suffisant pour un leaderboard à quelques centaines d'entrées ; à
reconsidérer seulement si ce volume change d'ordre de grandeur.

## Vérification (sans navigateur, pas de Jest)

Même patron que `scripts/verify-input.mjs` (voir `CLAUDE.md`, "Procédure de test") : Node
`assert`, pas de framework de test.

```bash
npm run test:city     # shared/cityGenerator.js : déterminisme + rejeu du correctif
                       # "anneau piégé dans immeubles denses" (voir CLAUDE.md, Pièges connus)
npm run test:server   # server/app.js : démarré en mémoire sur un port éphémère + dataDir
                       # temporaire, testé via fetch natif
```

## Limite connue

Ce backend a été conçu sans accès à Context7 (non connecté à la session ayant écrit ce code) —
les patterns Express/Node utilisés (routeur, écriture fichier atomique, `AbortController` pour
les timeouts, `express.static` + fallback SPA) reposent sur des pratiques établies plutôt que
sur une vérification de documentation en direct. À revalider via Context7 si souhaité.
