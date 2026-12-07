# Livrable 7 — Plan d'implémentation

Ce plan décrit l'ordre de réalisation réellement suivi pour raccorder les neuf
modèles TModeler à l'interface NGoma, puis les critères de validation et l'état
des vérifications.

## 1. Principe directeur

L'interface React existante ne doit pas être reconstruite. Le travail consiste à
remplacer progressivement les mocks par des implémentations TModeler derrière les
trois interfaces déjà utilisées par les écrans.

Ordre imposé et respecté :

```text
MCD → MLD → modèles TModeler → CRUD → connexion TypeScript → remplacement des mocks → tests
```

## 2. Découpage en phases

### Phase 0 — Audit de l'existant

| Tâche | Fichier / zone | Résultat |
|---|---|---|
| inventorier les écrans et les interfaces | `src/components/`, `src/lib/types.ts` | trois ponts identifiés : comptes, messagerie, publications |
| inventorier les mocks | `src/lib/mock.ts` | comportement de référence conservé |
| vérifier le core existant | `core/src/commonMain/.../NGomaCore.kt` | contrôleur et exports à étendre |
| vérifier la chaîne de build | `core/build.gradle.kts`, `package.json` | KSP + Wasm + Vite opérationnels |

**Critère de sortie :** aucun fichier de l'interface n'est supprimé ; le périmètre
des trois modules est connu.

### Phase 1 — Conception des données

| Tâche | Livrable |
|---|---|
| identifier les 9 entités et leurs relations | MCD dans `ngoma-modele-donnees.md` |
| définir clés, types et contraintes | MLD dans `ngoma-modele-donnees.md` |
| formaliser les règles de gestion | RG1 à RG13 |
| décrire chaque attribut | `03-dictionnaire-donnees.md` |
| documenter les choix et limites | `01-cahier-conception.md` |

**Décisions structurantes :**

- pas de dixième entité `MEDIA` : `FileField`/`TFile` portent les médias ;
- préférences de conversation sur `CONVERSATION_PARTICIPANT` ;
- associations n,n matérialisées par quatre modèles de jointure ;
- suppression logique des contenus ;
- compteurs calculés à la lecture.

**Critère de sortie :** le MCD et le MLD sont cohérents avec les neuf classes
Kotlin et les règles sont testables.

### Phase 2 — Modèles TModeler

| Tâche | Fichier |
|---|---|
| compte | `models/User.kt` |
| conversation | `models/Conversation.kt` |
| participation et préférences | `models/ConversationParticipant.kt` |
| message | `models/Message.kt` |
| réaction | `models/MessageReaction.kt` |
| publication | `models/Post.kt` |
| J'aime publication | `models/PostLike.kt` |
| commentaire | `models/Comment.kt` |
| J'aime commentaire | `models/CommentLike.kt` |

Chaque modèle :

- hérite de `TModel<T>` ;
- déclare des `TextField().default(...)` / `BoolField().default(...)` ;
- utilise `ModelField(X::class)` pour les relations ;
- utilise `FileField()` pour les médias ;
- expose un `Tms` paresseux dans son `companion object` ;
- est enregistré par KSP via `registerAllTModels()`.

**Critère de sortie :** `kspKotlinWasmJs` et `compileKotlinWasmJs` passent.

### Phase 3 — Contrôleur CRUD et règles métier

| Tâche | Zone dans `NGomaCore.kt` |
|---|---|
| initialisation et version de base | `DB_VERSION`, `init` |
| helpers de lecture et de conversion | `refId`, `fileValue`, `fileName`, `msOf`, `userJson`, `messageJson` |
| helpers d'autorisation (purs, sur données déjà lues) | `requireCurrentUser`, `requireConversation`, `requireParticipant`, `requireMessage` |
| comptes | `register`, `login`, `users`, `user`, `updateProfile`, `deleteAccount` |
| conversations | `createConversation`, `startConversationWith`, `addParticipant`, `conversations` |
| messages | `messages`, `send`, `editMessage`, `deleteMessage`, `react`, `markRead`, `setFlag` |
| publications | `posts`, `publish`, `editPost`, `deletePost`, `togglePostLike` |
| commentaires | `comments`, `addComment`, `editComment`, `deleteComment`, `toggleCommentLike` |
| médias | `stageFile`, `readFileBase64`, `discardFile`, `fileExists` |
| seed de démonstration | remplissage dans `init`, sous `if (User.tms.all().isEmpty())`, dans le même bloc `TGate.data` (aucune session ouverte) |

Points d'implémentation importants :

- `send` ne remplit `attachment` que si le chemin est non vide ;
- `editMessage`, `deleteMessage`, `editPost`, `deletePost`, `editComment`,
  `deleteComment` vérifient l'auteur ;
- `replyTo` et `parent` vérifient l'appartenance au même fil ;
- `react`, `togglePostLike`, `toggleCommentLike` utilisent l'utilisateur courant
  réel, jamais un identifiant fixe ;
- `deleteAccount` supprime la ligne `USER`, ses participations, réactions et J'aime,
  puis remet `currentUserId` à `-1` ; les contenus rédigés restent pour l'historique.

**Critère de sortie :** le contrôleur compile et les exports `ngoma…` (dont
`ngomaAddParticipant`) sont présents dans le bundle Wasm.

### Phase 4 — Build et synchronisation du core

| Commande | Résultat attendu |
|---|---|
| `npm run core:build` | `BUILD SUCCESSFUL` ; `.wasm` et `.mjs` produits |
| `npm run sync:core` | bundle copié dans `src/core` |

**Critère de sortie :** `src/core/ngoma-core-web-wasm-js.mjs` contient les
fonctions `ngoma…` attendues.

### Phase 5 — Contrat TypeScript et chargement

| Tâche | Fichier |
|---|---|
| déclarer le type `NGomaCore` | `src/lib/tm.ts` |
| charger le bundle dynamiquement | `startTModeler` |
| exposer `getCore`, `hasCore`, `lastCoreError` | `src/lib/tm.ts` |
| conserver les interfaces existantes | `src/lib/types.ts` |
| ajouter `Conversation.last` et `publish` asynchrone | `src/lib/types.ts` |

**Critère de sortie :** `tsc -b` accepte le contrat sans `any` implicite.

### Phase 6 — Implémentations TModeler des trois ponts

| Pont | Classe | Responsabilités |
|---|---|---|
| comptes | `TModelerAccountBridge` | session, SHA-256, profil, suppression |
| messagerie | `TModelerMessagingBridge` | conversations, messages, réactions, staging pièce jointe |
| publications | `TModelerVideoBridge` | fil, publication, likes, commentaires, hydratation média |

Fonctions transverses :

- `parse<T>` : JSON + erreurs applicatives ;
- `sha256` : Web Crypto ;
- `stageFile` : écriture par morceaux de 48 Kio ;
- `mediaUrl` : chemin TFile → data URL ;
- `Listeners` : notification des composants.

**Critère de sortie :** les trois interfaces sont implémentées sans changer leur
signature publique, hors évolutions explicitement documentées.

### Phase 7 — Aiguillage et remplacement des mocks

| Tâche | Fichier |
|---|---|
| instancier mocks et ponts TModeler | `src/lib/bridge.ts` |
| aiguiller selon `hasCore()` | `bridge.ts` |
| rendre `ME` dynamique | `bridge.ts` |
| abonner les deux implémentations | `bridge.ts` |
| envoyer le `File` depuis la conversation | `ConversationView.tsx` |
| attendre `publish` | `VideoFeed.tsx` |
| afficher les erreurs de connexion | `Auth.tsx` |
| adapter les mocks aux nouvelles signatures | `src/lib/mock.ts` |

**Critère de sortie :** l'interface fonctionne avec le core ; si le Wasm est
indisponible, les écritures sont refusées et un bandeau l'affiche. Les mocks ne sont
utilisés qu'en mode démo explicite (`?demo` / `VITE_NGOMA_MODE=demo`).

### Phase 8 — Vérification et documentation

| Tâche | Résultat |
|---|---|
| compiler TypeScript + Vite | réussi après la dernière modification |
| tester les parcours navigateur | voir §5 |
| vérifier l'absence d'erreurs console | voir §5 |
| documenter les livrables 1 à 7 | `docs/` |
| mettre à jour le README | lien vers la documentation |

## 3. Dépendances entre phases

```text
Phase 0 ─► Phase 1 ─► Phase 2 ─► Phase 3 ─► Phase 4
                                             │
                                             ▼
Phase 5 ─► Phase 6 ─► Phase 7 ─► Phase 8
```

- La phase 5 peut démarrer dès que les noms d'exports de la phase 3 sont figés.
- La phase 6 dépend du contrat de la phase 5.
- La phase 7 ne doit pas être mergée avant que les modes « core » et « hors » soient testés.
- La phase 8 exige un bundle synchronisé, pas seulement le code Kotlin.

## 4. Fichiers modifiés ou créés

### Core Kotlin

```text
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/NGomaCore.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/User.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/Conversation.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/ConversationParticipant.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/Message.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/MessageReaction.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/Post.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/PostLike.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/Comment.kt
core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/CommentLike.kt
```

### Frontend

```text
src/lib/tm.ts
src/lib/tmodeler.ts
src/lib/types.ts
src/lib/bridge.ts
src/lib/mock.ts
src/components/Auth.tsx
src/components/ConversationView.tsx
src/components/VideoFeed.tsx
```

### Documentation et outillage

```text
docs/README.md
docs/01-cahier-conception.md
docs/ngoma-modele-donnees.md
docs/03-dictionnaire-donnees.md
docs/04-modeles-tmodeler.md
docs/05-correspondance-frontend.md
docs/06-plan-implementation.md
scripts/core-build.mjs
scripts/sync-core.mjs
tests/core-rules.mjs
README.md
package.json
```

## 5. Vérifications exécutées

**Environnement :** Windows, Node/Vite 6.4.6, Chromium piloté par un script de
vérification, core Kotlin/Wasm compilé localement. Les tests automatisés des règles
métier sont versionnés (`tests/core-rules.mjs`, `npm run test:core`) ; les éventuels
scripts de parcours d'écran restent des outils ponctuels, non versionnés.

### 5.1 Build

| Commande | Statut |
|---|---|
| `npm run core:build` | réussi après la dernière modification Kotlin |
| `npm run sync:core` | réussi ; bundle copié dans `src/core` |
| `npm run build` | réussi (`tsc -b` + `vite build`) après la dernière modification |

### 5.2 Parcours navigateur

| Scénario | Observation |
|---|---|
| connexion `demo@ngoma` / `demo` | écran Messages affiché, seed visible |
| seed | 4 conversations, 6 utilisateurs, messages, publications, J'aime et commentaires |
| inscription | compte créé, session ouverte, `passwordHash` présent, aucun mot de passe en clair |
| restauration après rechargement | session restaurée, écran Messages affiché |
| profil | nom et bio modifiés en base |
| recherche d'utilisateur | utilisateur trouvé par son nom |
| suppression de compte | retour à l'écran de connexion, ligne `USER` absente, session effacée |
| suppression de compte (cascade) | participations, réactions et J'aime du compte supprimés ; messages/publications/commentaires rédigés conservés |
| épinglage / sourdine / archivage | les trois booléens du participant sont mis à jour |
| filtre Archivées | conversation archivée visible dans le filtre, masquée des autres |
| création de conversation | ligne `CONVERSATION` et participation créées |
| envoi de message | message persisté et affiché |
| réponse à un message | `replyToId` enregistré, citation affichée |
| réaction | réaction enregistrée et comptée |
| modification de message | `edited = true`, texte mis à jour |
| suppression de message | `deleted = true`, texte affiché comme supprimé |
| pièce jointe | `TFile` créé, chemin en base, nom `ngoma-test.png` affiché |
| publication sans média | publication créée avec `mediaType = ""` |
| publication avec image | `TFile` créé, `mediaType = "image"`, image rendue en data URL |
| J'aime publication | `PostLike` créé, compteur affiché à 1 |
| commentaire | `Comment` créé et affiché |
| réponse à un commentaire | `parentId` enregistré |
| modification de commentaire | `edited = true`, texte mis à jour |
| modification de légende | `edited = true`, légende mise à jour |
| suppression de publication | `deleted = true`, publication retirée du fil |

**Erreurs console observées pendant ces parcours :** aucune.
**Requêtes réseau en échec observées :** aucune.

Vérifications rejouées après le dernier rebuild (02/12/2026) : messagerie,
conversations, réponse à un message, pièce jointe/publication image, CRUD
vidéo, CRUD utilisateurs, cohérence des données et suppression de compte avec
purge des liens personnels. Le scénario de cascade a été corrigé pour cibler la
bulle dans le panneau de conversation.

### 5.3 Ce que les tests ne couvrent pas encore

- Tests des écrans React (aucun test de composant versionné).
- Synchronisation multi-onglets et multi-appareils.
- Quota de stockage saturé et très gros médias vidéo.
- Accès concurrent de deux utilisateurs au même contenu.
- Accessibilité clavier complète et lecteurs d'écran.
- Navigateurs autres que Chromium.

## 6. Critères d'acceptation

- [x] les 9 entités sont modélisées et documentées ;
- [x] le MCD, le MLD et le dictionnaire sont présents ;
- [x] les modèles Kotlin sont compilés par KSP ;
- [x] le contrôleur expose les opérations CRUD des trois modules ;
- [x] un compte de démonstration est seedé ;
- [x] les trois ponts TModeler implémentent les interfaces existantes ;
- [x] sans core, les écritures sont refusées (mocks uniquement en mode démo explicite) ;
- [x] les règles métier sont vérifiées par `tests/core-rules.mjs` (`npm run test:core`) ;
- [x] les parcours CRUD principaux ont été vérifiés dans Chromium ;
- [x] `npm run build` passe après la dernière modification ;
- [x] une branche de travail a été créée et poussée ; la proposition de PR est prête ;
- [x] aucun mot de passe en clair n'est stocké ;
- [x] aucun média n'est stocké sous forme d'URL temporaire.

## 7. Reproductibilité

Pour vérifier ce livrable sur une machine vierge, depuis `web/` :

```bash
npm install
npm run core:build     # compile le core Kotlin/Wasm (gradlew :wasmJsBrowserProductionLibraryDistribution)
npm run sync:core      # copie le bundle dans src/core (jamais dans public/)
npm run build          # tsc -b + vite build
npx patchright install chromium   # une fois par machine
npm run test:core      # règles métier contre le bundle Wasm réel
npm run dev            # compte de démonstration demo@ngoma / demo
```

Les fichiers générés (`core/build`, `src/core/*.wasm`, `src/core/*.mjs`) sont des
artefacts de build : ils ne font pas partie du livrable de conception.

## 8. Suites recommandées

1. Ajouter des tests Kotlin (unitaires) sur les helpers d'autorisation, en complément de `tests/core-rules.mjs`.
2. Ajouter des tests Playwright versionnés pour les trois parcours CRUD.
3. Décider d'une politique de conservation lors de la suppression d'un compte
   (anonymisation ou conservation de l'historique).
4. Étudier une contrainte composite native ou un index applicatif si TModeler
   évolue.
5. Passer à un stockage serveur et à une authentification robuste avant toute
   mise en production.
6. Remplacer SHA-256 par un hachage lent côté serveur (Argon2 ou bcrypt).
