# CLAUDE.md - Version légère

## Contexte
Retro Adventure = 5 jeux 3D en un (Aventure/Karting/Super-héros/FPS/Rythme)
Technos : Three.js r160 + Vite + JS ES modules

## Commandes essentielles
npm run dev | build | preview | test:city | test:server | test:tracks | test:rhythm | test:music

## Règles critiques (à lire avant toute modif)
- Toujours passer par InputManager (actions, pas event.key)
- KeyboardEvent.code, jamais .key
- ThirdPersonCamera.dispose() obligatoire
- Pas d'assets externes (sauf exceptions documentées)
- disposeObject3D() pour libérer la mémoire GPU

## Architecture
main.js = orchestrateur
src/game/ = core (partagé)
src/modes/ = 5 jeux
Chaque mode = { new, update, scene, dispose }

## Points sensibles
- Karting : test:tracks après modif de circuit/de Kart.js — circuits avec saut/drift 3 paliers/
  boost pads/raccourcis (presqu'île sur la même courbe, PAS un graphe de branches), voir
  docs/architecture.md "Gameplay Karting — drift/boost/saut" et "Raccourcis karting" (piège IA
  déjà rencontré : toujours revérifier après un ajustement de tracé, pas juste relire les points)
- Rythme : test:rhythm après modif de chart
- Musique Aventure/Karting : identité par niveau/circuit + boss/dernier tour + jingles
  (src/audio/MusicThemes.js), test:music après modif — voir docs/architecture.md "Identité
  musicale par niveau (Aventure)" et "Identité musicale Karting"
- FPS : attention à la convention de cap différente
- Mobile : joystick/zone caméra par mode

## Dossier docs/
Voir docs/backend.md, docs/rhythm.md, docs/architecture.md pour les détails

## Documentation des bibliothèques

Utilise systématiquement Context7 MCP lorsque tu dois :

- utiliser une API d'une bibliothèque ;
- vérifier la syntaxe actuelle d'une bibliothèque ;
- implémenter une fonctionnalité basée sur une bibliothèque externe ;
- configurer WebGL / Three.js ;
- utiliser des API audio Web ;
- utiliser des API mobiles / navigateur ;
- intégrer une nouvelle dépendance ;
- vérifier une API dont la version peut avoir changé.

Privilégie toujours la documentation actuelle fournie par Context7 plutôt que de supposer la syntaxe d'une API à partir de tes connaissances internes.

Avant d'implémenter une fonctionnalité importante basée sur une bibliothèque externe :
1. identifie la bibliothèque et sa version utilisée dans le projet ;
2. consulte Context7 ;
3. utilise la documentation correspondant à cette version ;
4. implémente ensuite la solution ;
5. vérifie que le code existant reste compatible.

N'utilise pas Context7 inutilement pour du code métier propre au projet qui ne dépend pas d'une bibliothèque externe./