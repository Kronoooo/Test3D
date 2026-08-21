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
  index.js                  point d'entrée réel + petit loader server/.env (voir "Panel admin")
  routes/leaderboard.js     GET/POST /api/leaderboard/:gameId (public, pas d'authentification)
  routes/levels.js          GET /api/levels/superhero?seed= (public)
  routes/admin.js           /api/admin/* — SEULES routes protégées du projet, voir "Panel admin"
  data/fileStore.js         stockage JSON par fichier, écriture atomique
  data/leaderboard.json     généré au premier POST, jamais versionné (voir .gitignore)

src/net/                 # couche réseau côté client
  LeaderboardSync.js        décore LeaderboardStore, API 100% synchrone préservée
  CityClient.js             fetchCityData() avec repli local garanti

admin.html, src/admin/   # panel admin — point d'entrée Vite SÉPARÉ, voir "Panel admin"
  AdminApp.js                login + gestion des scores, n'importe jamais src/main.js
  admin.css                   réutilise src/style.css via @import
```

## Panel admin

Outil d'opérateur séparé du jeu (voir CLAUDE.md, section "Panel admin", pour l'analyse de
sécurité complète et les limites assumées) — atteignable à `/admin` (alias explicite dans
`server/app.js`) ou `/admin.html`, jamais lié depuis le jeu.

**Ne fonctionne QUE si ce backend tourne** ET que `ADMIN_PASSWORD` est configuré :

```bash
# développement : soit dans le shell, soit dans server/.env (jamais versionné)
echo "ADMIN_PASSWORD=un-mot-de-passe-a-vous" > server/.env
npm run server
# -> ouvrir http://localhost:5173/admin.html (dev, via Vite) ou http://localhost:3001/admin (prod/origine unique)
```

Sans `ADMIN_PASSWORD` configuré, `/api/admin/login` renvoie systématiquement 503 — l'admin est
**désactivé**, pas protégé par un mot de passe par défaut devinable (voir CLAUDE.md).

Routes (toutes sous `/api/admin`, toutes sauf `/login` protégées par un jeton `Bearer` — voir
`server/routes/admin.js`) :

| Route | Méthode | Auth | Effet |
|---|---|---|---|
| `/login` | POST `{password}` | — | 200 `{token}` / 401 / 429 (verrouillage) / 503 (désactivé) |
| `/logout` | POST | Bearer | invalide le jeton |
| `/leaderboard/:gameId/:date` | DELETE | Bearer | supprime UNE entrée (`date` = clé déjà stockée) |
| `/leaderboard/:gameId` | DELETE | Bearer | vide un jeu |
| `/leaderboard` | DELETE | Bearer | vide TOUS les jeux |

Les **lectures** (liste des scores, stats, export CSV) réutilisent l'endpoint public existant
`GET /api/leaderboard/:gameId` — `src/admin/AdminApp.js` calcule tout côté client à partir de ce
même GET, pas de route dédiée en plus.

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

## Déploiement à origines séparées (client statique + backend ailleurs)

Utile pour un hébergeur qui ne fait QUE du statique sans disque persistant/process long-lived
(ex. Vercel) : le serveur Express (stockage fichier, sessions admin en mémoire, `app.listen()`)
n'y tourne pas tel quel (voir "Panel admin" pour l'analyse détaillée) — le client (jeu + panel
admin, tous les deux 100% statiques après `npm run build`) peut y aller, le backend va sur un
hébergeur qui supporte un process Node persistant + un disque (Railway, Render, Fly.io, un VPS...).

**Aucun changement côté serveur** : `app.use(cors())` (déjà permissif, `server/app.js`) accepte
déjà les requêtes cross-origin — pas d'ajout d'origine à autoriser.

**Côté client**, une seule variable à fixer AU BUILD (`src/net/apiBase.js`, seule source de
vérité, réutilisée par `LeaderboardSync.js`/`CityClient.js`/`src/admin/AdminApp.js`) :

```bash
# .env.production (ou une variable d'environnement du même nom posée par la plateforme
# d'hébergement au moment du build, ex. Vercel → Project Settings → Environment Variables) :
VITE_API_BASE_URL=https://votre-backend.example.com   # SANS slash final
```

Sans cette variable, comportement inchangé (chemins relatifs `/api/...`, déploiement à origine
unique ci-dessus). Avec elle, `npm run build` fige cette URL dans le bundle — Vite ne lit
`import.meta.env.VITE_*` qu'AU BUILD, jamais au runtime (variable préfixée `VITE_`, seules
exposées au code client par choix de sécurité de Vite) : **un build cible un seul backend**, pas
reconfigurable après coup sans rebuild.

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
                       # temporaire, testé via fetch natif — couvre aussi le champ `platform`
                       # et l'authentification/les mutations du panel admin (voir "Panel admin")
```

## Limite connue

Ce backend a été conçu sans accès à Context7 (non connecté à la session ayant écrit ce code) —
les patterns Express/Node utilisés (routeur, écriture fichier atomique, `AbortController` pour
les timeouts, `express.static` + fallback SPA) reposent sur des pratiques établies plutôt que
sur une vérification de documentation en direct. À revalider via Context7 si souhaité.
