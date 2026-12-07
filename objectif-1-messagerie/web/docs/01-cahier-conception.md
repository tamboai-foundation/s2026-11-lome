# Livrable 1 — Cahier de conception NGoma (SI-M01)

## 1. Contexte et objectifs

**Projet :** NGoma, application de messagerie instantanée et de partage de contenus.
**Équipe :** Team Lomé — TAMBOai Foundation.
**Tâche :** F1-12, système d'information du Module 1 — trois modules interconnectés
(utilisateurs, conversations et messages, publications et interactions) avec un CRUD
cohérent. Le durcissement du contrôle d'accès correspond à F1-16.
**Périmètre technique :** application web React/TypeScript existante, core métier
Kotlin compilé en WebAssembly, modélisation et persistance avec TModeler.

L'interface cliente est déjà réalisée : les écrans Messages, Vidéos, Personnes et
Profil sont opérationnels avec des mocks. Le travail de conception consiste à :

1. identifier les entités et leurs relations ;
2. produire le MCD, le MLD et le dictionnaire de données ;
3. définir les modèles TModeler en Kotlin ;
4. raccorder ces modèles aux interfaces TypeScript existantes ;
5. remplacer progressivement les mocks par le core TModeler sans casser l'interface.

**Objectif principal :** disposer d'une première application fonctionnelle intégrant
les trois modules, avec une gestion cohérente des données et des opérations CRUD.

## 2. Périmètre fonctionnel

### Inclus

- **Module A — Utilisateurs** : inscription, connexion, restauration de session,
  consultation et recherche d'utilisateurs, modification du profil, suppression de
  compte, consultation des publications d'un utilisateur.
- **Module B — Conversations et messagerie** : création de conversations, participants,
  liste des conversations, envoi et réception de messages, réponse à un message,
  modification et suppression logique, réactions, pièces jointes, marquage comme lu,
  épinglage, mise en sourdine et archivage.
- **Module C — Publications et interactions** : publication avec légende et média
  facultatif (photo ou vidéo), modification et suppression, fil de publications,
  mentions J'aime, commentaires et réponses, modification et suppression de commentaires,
  J'aime sur les commentaires, publications d'un utilisateur.

### Exclus de cette itération

- Notifications push et temps réel multi-utilisateurs.
- Authentification serveur, récupération de mot de passe, vérification d'e-mail.
- Modération, signalement et contrôle parental.
- Transcodage ou compression des médias.
- Synchronisation multi-appareils et résolution de conflits.
- Compteurs dénormalisés (nombre de J'aime, de commentaires, de non-lus).

Ces exclusions sont volontaires : elles ne sont pas nécessaires pour démontrer le
CRUD des trois modules et alourdiraient le premier livrable. Les Compteurs sont
calculés à la lecture à partir des entités de jointure.

## 3. Acteurs

| Acteur | Description | Actions principales |
|---|---|---|
| Visiteur | Personne non connectée | créer un compte, se connecter |
| Utilisateur connecté | Compte authentifié | gérer son profil, discuter, publier, interagir, supprimer son compte |
| Utilisateur cité | Destinataire d'un message, d'une réponse ou d'un J'aime | apparaît comme auteur ou participant, sans action spécifique |
| Équipe de développement | Réalise et maintient le core | compiler, migrer, tester, documenter |
| Évaluateur technique | Vérifie la cohérence | contrôler MCD/MLD, modèles, CRUD et règles |

Un futur rôle **administrateur** n'est pas modélisé : aucune fonctionnalité de
modération n'est demandée dans cette itération.

## 4. Les trois modules

### Module A — Gestion des utilisateurs

Entité centrale : `USER`. L'identifiant de connexion (`identifier`) est unique.
Le mot de passe n'est jamais stocké en clair : le bridge TypeScript calcule un
SHA-256 et le core ne conserve que `passwordHash`.

Fonctionnalités : inscription, connexion, session locale, profil, recherche,
publications d'un utilisateur, suppression du compte.

### Module B — Conversations et messagerie

Entités : `CONVERSATION`, `CONVERSATION_PARTICIPANT`, `MESSAGE`, `MESSAGE_REACTION`.

Les préférences d'épinglage, de sourdine, d'archivage et la dernière lecture sont
portées par `CONVERSATION_PARTICIPANT`, car elles diffèrent d'un utilisateur à
l'autre dans une même conversation.

Les messages peuvent citer un autre message (`MESSAGE.replyTo`), être modifiés
(`edited`) ou supprimés logiquement (`deleted`). Une réaction est unique par couple
`(message, user)` : la même personne peut changer d'emoji, pas cumuler deux réactions.

### Module C — Publications et interactions

Entités : `POST`, `POST_LIKE`, `COMMENT`, `COMMENT_LIKE`.

Une publication contient une légende et, facultativement, un média (`FileField`)
avec `mediaType = image | video`. Sans média, l'interface affiche une carte colorée
avec la légende : le modèle reste valide.

Les commentaires peuvent répondre à un commentaire racine (`COMMENT.parent`), avec
un seul niveau d'imbrication dans l'interface. Les J'aime sont des entités de
jointure, ce qui permet d'identifier précisément l'utilisateur qui a aimé.

## 5. Règles de gestion principales

Le détail et la justification de chaque règle sont dans
[`ngoma-modele-donnees.md`](ngoma-modele-donnees.md#22-règles-de-gestion).

| # | Règle | Conséquence technique |
|---|---|---|
| RG1 | `USER.identifier` unique | contrôle dans `register` + `.unique()` déclaré |
| RG2 | un participant par `(conversation, user)` | `requireParticipant` pour vérifier l'appartenance ; `addParticipant` refuse un doublon (`ALREADY_PARTICIPANT`) |
| RG3 | une réaction par `(message, user)` | `react` remplace ou retire la réaction existante |
| RG4 | un J'aime par `(post, user)` | `togglePostLike` crée ou supprime la ligne |
| RG5 | un J'aime par `(comment, user)` | `toggleCommentLike` crée ou supprime la ligne |
| RG6 | suppression logique des messages, publications et commentaires | `deleted = true`, contenu conservé pour les réponses |
| RG7 | une réponse reste dans le même fil | contrôle de la conversation parente et de la publication parente |
| RG8 | non-lus calculés | comparaison avec `lastReadAt`, aucun compteur stocké |
| RG9 | médias TModeler | `FileField`/`TFile`, jamais de `blob:` en base |
| RG10 | titre de conversation stocké | `CONVERSATION.title` |
| RG11 | modification signalée | `edited = true` sur message, publication ou commentaire |
| RG12 | type de média explicite | `POST.mediaType` vaut `image`, `video` ou vide |
| RG13 | accès réservé aux membres | `requireCurrentUser`, `requireConversation`, `requireParticipant` en tête de chaque opération de messagerie ; un non-membre reçoit `FORBIDDEN` |

**Point d'attention :** le moteur Wasm de TModeler conserve les lignes en JSON et
n'applique pas les contraintes `UNIQUE`/`INDEX` déclarées. Les règles RG1 à RG5 sont
donc garanties par le contrôleur Kotlin. Les `.unique()` restent déclarés pour les
cibles natives et pour documenter le schéma.

## 6. Choix d'architecture

### 6.1 Vue d'ensemble

```text
React / TypeScript (écrans existants)
        │  types.ts : AccountBridge, MessagingBridge, VideoBridge
        ▼
bridge.ts : bascule mock ↔ TModeler, live binding ME
        │
        ▼
tmodeler.ts : implémentations des trois ponts, JSON, SHA-256, médias
        │
        ▼
tm.ts : chargement du bundle Wasm et contrat des exports
        │
        ▼
NGomaCore.kt : contrôleur CRUD, règles métier, seed
        │
        ▼
9 modèles TModeler (User, Conversation, …)
        │
        ▼
TModeler 1.0.1 / stockage local du navigateur
```

### 6.2 Décisions et justifications

| Décision | Justification |
|---|---|
| Conserver l'interface React existante | contrainte explicite : ne pas reconstruire les écrans ; les ponts suffisent |
| Core métier en Kotlin/Wasm | architecture imposée ; le métier reste typé et testable côté Kotlin |
| Trois ponts TypeScript | séparation nette des modules A, B et C, conformément aux interfaces existantes |
| Sorties du core en JSON `String` | évite d'exposer des objets Kotlin au JS ; contrat simple et stable |
| Identifiants en `Double` côté JS | un `Long` Kotlin n'est pas directement manipulable par TypeScript |
| `ME` en live binding ESM | les composants lisent toujours l'utilisateur courant après login/logout |
| SHA-256 côté TypeScript | Web Crypto est disponible dans le navigateur ; le core ne voit jamais le mot de passe |
| Session dans `localStorage` (`ngoma_user_id`) | restauration simple au rechargement, sans serveur |
| `FileField`/`TFile` pour les médias | mécanisme officiel TModeler ; aucune URL `blob:` persistée |
| Suppression logique | préserve les réponses et l'historique des conversations |
| Unicité composite dans le contrôleur | TModeler 1.0.1 ne permet pas de déclarer une contrainte composite |
| `DB_VERSION = 2` | les 9 modèles ajoutés nécessitent une base repartant vide puis seedée |
| Pas de repli silencieux sur les mocks | si le core échoue, l'application affiche un bandeau et **refuse les écritures** ; les mocks ne servent que si `?demo` / `VITE_NGOMA_MODE=demo` est demandé explicitement (`bridge.ts`), sinon la cohérence et l'isolation des données ne seraient pas garanties |
| Aucune session ouverte par le seed | le seed ne pose pas `currentUserId` : l'application restaure la session (`ngomaSetCurrentUser`) ou affiche la connexion ; l'annuaire est illisible sans session |

### 6.3 Alternatives écartées

- **Ajouter une entité `MEDIA`** : inutile, `FileField` porte déjà le fichier et le
  chemin. Une dixième entité aurait dupliqué la gestion des octets.
- **Stocker des compteurs (`likeCount`, `unreadCount`)** : risque de désynchronisation.
  Les compteurs sont calculés à la lecture.
- **Stocker les préférences dans `CONVERSATION`** : faux dès qu'une conversation a
  plusieurs participants, car chaque personne a ses propres réglages.
- **Utiliser `JOIN`/`GROUP BY` dans le core** : non supportés par le moteur Wasm.
  Les agrégations sont faites par lecture de listes et filtrage en Kotlin.
- **Supprimer physiquement les messages** : casserait les réponses et l'historique.
  La suppression logique est conservée.

## 7. Hypothèses et limites

1. Le stockage est local au navigateur : les données ne sont pas partagées entre
   appareils. C'est suffisant pour la démonstration du Module 1.
2. Le compte démo `demo@ngoma` / `demo` est créé par le seed si la base est vide. Le seed
   n'ouvre pas de session : il faut se connecter (ou restaurer une session existante).
3. Les mots de passe sont hachés en SHA-256 sans sel côté client. Pour une mise en
   production, utiliser un hachage lent côté serveur (Argon2, bcrypt) et TLS.
4. `TFile` est un système de fichiers virtuel persisté dans `localStorage` ; le quota
   du navigateur (environ 256 Kio dans ce contexte) limite la taille des médias.
5. Le moteur Wasm n'applique pas les clés étrangères, `UNIQUE` et `INDEX`. Le
   contrôleur garantit les règles applicatives ; les index restent des recommandations.
6. La suppression d'un compte supprime la ligne `USER`, ses participations, ses
   réactions et ses J'aime, afin de ne pas laisser de références orphelines. Les
   conversations qui n'ont plus aucun membre sont supprimées avec leurs messages ;
   celles qui gardent d'autres membres sont conservées. Les messages, publications et
   commentaires déjà créés restent en base et s'affichent avec un auteur inconnu,
   afin de ne pas détruire l'historique des autres participants. Une future politique
   de conservation/anonymisation devra être décidée.
7. Les réponses aux messages et commentaires sont limitées à un niveau dans
   l'interface ; le modèle permet une auto-référence plus profonde, mais le contrôleur
   vérifie au minimum l'appartenance au même fil.
8. `tests/core-rules.mjs` (`npm run test:core`) vérifie automatiquement les règles
   contre le bundle Wasm réel dans Chromium : unicité, session obligatoire, annuaire
   protégé, restauration de session, appartenance aux conversations, auteur seul,
   `MESSAGE_DELETED`, `REPLY_NOT_FOUND`/`PARENT_NOT_FOUND`, conversation privée
   (jamais un groupe), `addParticipant`, publications et cascade de `deleteAccount`.
   L'accessibilité, les autres navigateurs et le multi-onglets restent hors couverture.

## 8. Critères d'acceptation

- Les 9 entités sont documentées avec identifiant, attributs, types et relations.
- Le MCD et le MLD sont cohérents avec les modèles Kotlin.
- Les règles RG1 à RG13 sont implémentées ou explicitement limitées.
- Les trois interfaces `AccountBridge`, `MessagingBridge`, `VideoBridge` sont
  implémentées par le core TModeler ; sans core, les écritures sont refusées (mocks
  uniquement en mode démo explicite).
- Les parcours CRUD des trois modules fonctionnent dans le navigateur.
- `npm run core:build`, `npm run sync:core` et `npm run build` passent.
- Aucun mot de passe en clair et aucune URL temporaire ne sont persistés.
- La documentation permet à un développeur débutant de reprendre le travail.
