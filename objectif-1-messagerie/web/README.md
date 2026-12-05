# NGoma — Web (React + TModeler)

Projet de départ Foundation. Package Kotlin : `ai.tambo.foundation.ngoma`. Charte rouge (`#E0262D`, voir `tailwind.config.js`).

## Lancer l'interface
```
npm install
npm run core:build      # compile le core Kotlin/Wasm
npm run sync:core       # copie le bundle dans src/core
npm run dev
```
Build de vérification : `npm run build`. Le compte de démonstration est `demo@ngoma` / `demo`.

## Écrans (de quoi réaliser le Module 1 SI)
Barre d'onglets : **Messages**, **Vidéos**, **Personnes**, **Profil**.
1. **Gestion des utilisateurs** : inscription / connexion, **Personnes** (liste, recherche, profil d'une personne, écrire un message), **Profil** (modifier son nom et sa description, voir ses vidéos, se déconnecter, supprimer son compte).
2. **Conversations et messages** : liste des conversations (recherche, filtres, épingler, sourdine, archiver), conversation (envoi, réponse, modification, suppression, réactions, pièce jointe).
3. **Publications vidéo et interactions**, façon TikTok : **Vidéos** (fil à défilement vertical, lecture de la vidéo visible), publier (photo ou vidéo, facultatives, + légende ; une légende seule est acceptée), modifier la légende, supprimer, j'aime, commentaires et réponses (aimer, modifier, supprimer les siens), publications des autres, onglet « Mes vidéos ».

## Architecture des ponts
- Interfaces : `src/lib/types.ts` (`AccountBridge`, `MessagingBridge`, `VideoBridge`).
- Implémentations réelles : `src/lib/tmodeler.ts` (appels du core Kotlin/Wasm, sans autre accès).
- Aiguillage et cache de lecture : `src/lib/bridge.ts` (identité `ME`, mode core/démo, `live.*`).
- Démo : `src/lib/mock.ts` (données fictives, utilisées uniquement en mode démo explicite).
- Les écrans ne changent pas : ils lisent via `live.*` et écrivent via les trois ponts asynchrones.

## TModeler (core Kotlin/Wasm)
- Modèle de données (MCD, MLD, règles) : [`docs/ngoma-modele-donnees.md`](docs/ngoma-modele-donnees.md). Les 9 modèles (utilisateur, conversation, participant, message, réaction, publication, j'aime, commentaire) sont dans `core/src/commonMain/.../models`.
- `core/` : `co.tamboai:TModeler:1.0.1` (Maven Central), `core/src/commonMain/.../NGomaCore.kt` (init) et `models/Note.kt` (modèle d'exemple).
- Construire (un seul build Gradle à la fois, c'est lourd) :
```
npm run core:build
npm run sync:core
```
  Le core est copié dans `src/core` (jamais dans `public/` : Vite refuse d'y importer du code) et chargé par `src/lib/tm.ts`.
- **Pas de repli silencieux sur les mocks** : si le core ne démarre pas, l'application affiche un bandeau et **refuse les écritures**. Les mocks ne servent qu'avec `?demo` dans l'URL (`VITE_NGOMA_MODE=demo` en build de démonstration).

## Tests des règles métier
```
npm ci
npx patchright install chromium   # une fois par machine / CI
npm run core:build && npm run sync:core
npm run test:core
```
`tests/core-rules.mjs` lance Chromium sur le bundle Wasm réel, dans une base au nom unique (aucune donnée
applicative touchée), et vérifie : unicité, session obligatoire, **annuaire protégé et séquence de
restauration** (`ngomaSetCurrentUser` puis `ngomaUser`), appartenance aux conversations, auteur seul,
**réaction d'un non-membre refusée sans écriture**, `USER_NOT_FOUND`, `MESSAGE_DELETED`, conversation
privée réutilisée (jamais un groupe), participant, publications/commentaires, et **cascade complète de
`deleteAccount`** : publication/commentaire/message conservés pour l'historique, J'aime/réactions/
participations supprimés, conversation orpheline et ses messages supprimés, conversation partagée
conservée.
Le pilote est `patchright` (compatible Playwright), déclaré en `devDependencies` et verrouillé dans
`package-lock.json` : aucune dépendance à un cache npm local. `PLAYWRIGHT_MODULE=<chemin>` reste accepté
pour utiliser une autre installation de Playwright/patchright.

## Contrôle d'accès (F1-16)
Toutes les règles sont appliquées **côté noyau Kotlin** (`NGomaCore.kt`), pas seulement dans React :
`requireCurrentUser`, `requireConversation`, `requireParticipant` sont appelés en tête de chaque opération
de la messagerie. Un utilisateur non membre reçoit `FORBIDDEN`, et **aucune opération n'inscrit un
utilisateur dans une conversation sans passer par `addParticipant`**.

### Règles de gestion des participants (périmètre F1-16)
- **`startConversationWith(userId)`** ne réutilise qu'une **conversation privée**, c'est-à-dire une
  conversation qui contient **exactement deux membres : l'appelant et la cible** (`members.size == 2`).
  Une conversation de groupe qui contient déjà ces deux personnes **et d'autres membres** n'est jamais
  retournée : une nouvelle conversation privée est créée.
- **`createConversation(title)`** crée un groupe dont le créateur est le **seul** membre ; aucun autre
  utilisateur n'est ajouté implicitement.
- **`addParticipant(conversationId, userId)`** : **tout membre déjà existant** de la conversation peut
  ajouter **tout utilisateur existant**. Un **non-membre reçoit `FORBIDDEN`** (il ne peut ni s'ajouter ni
  ajouter quelqu'un dans un fil étranger). Un utilisateur ne peut pas être ajouté **deux fois**
  (`ALREADY_PARTICIPANT`), et la cible doit exister (`USER_NOT_FOUND`).
  Il n'y a **pas de rôle administrateur/modérateur** dans ce périmètre : ce point est documenté ici et dans
  le commentaire de `addParticipant`.

>- Limite à ne pas masquer : le stockage est local au navigateur. Ces contrôles garantissent la cohérence
>du prototype ; ils ne remplacent pas une authentification serveur de confiance.

- Règles TModeler web : `TextField` / `BoolField` avec `.default(...)` ; nom de base = nom + version (`DB_VERSION` dans `NGomaCore.kt`, l'incrémenter repart d'une base vide).
- Le serveur `vite` lancé depuis un dossier réseau (`\\wsl$\…`, partage) peut ne pas voir les modifications : relancez-le.

