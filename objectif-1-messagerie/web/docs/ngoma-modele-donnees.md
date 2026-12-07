# NGoma — Modèle de données (MCD / MLD / TModeler)

Périmètre : les 9 entités du Module 1 SI — utilisateurs, messagerie, publications et interactions.

- **MCD** : entités, attributs, clés, associations et cardinalités.
- **MLD** : tables, clés primaires/étrangères, contraintes d'unicité et index.
- **Modèles TModeler** : classes Kotlin dans `core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models`.

## 1. Conventions

TModeler fournit à chaque modèle deux colonnes implicites, qui ne sont pas redéclarées en Kotlin :

| Colonne | Rôle |
|---|---|
| `_id` | clé primaire locale, auto-incrémentée (identifiant utilisé par l'interface) |
| `id` | identifiant serveur, unique (synchronisation) |

Types logiques utilisés dans le MCD, et leur champ TModeler :

| Type MCD | Champ TModeler | Valeur Kotlin |
|---|---|---|
| `string` | `TextField` | `String` |
| `bool` | `BoolField` | `Boolean` |
| `datetime` | `TimeField` | `kotlinx.datetime.LocalDateTime` |
| `file` | `FileField` | `TFile` |
| référence | `ModelField(X::class)` | `X` |

Un champ `TextField` ou `BoolField` est toujours créé avec `.default(...)` (règle du projet web).
Une référence (`ModelField`) est vide (`null`) tant qu'elle n'est pas affectée : c'est le cas de
`Message.replyTo` et `Comment.parent`.

## 2. MCD

Les entités associatives `CONVERSATION_PARTICIPANT`, `MESSAGE_REACTION`, `POST_LIKE` et
`COMMENT_LIKE` portent une identité propre (`_id`) et des attributs : ce sont à la fois des
associations (n,n) et des entités, exactement comme les modèles TModeler correspondants.

```mermaid
erDiagram
    USER {
        long _id PK "clé locale TModeler"
        long id UK "identifiant serveur"
        string name "nom affiché"
        string identifier UK "email ou téléphone de connexion"
        string passwordHash "empreinte du mot de passe"
        string bio "description du profil"
        datetime joinedAt "date d'inscription"
    }

    CONVERSATION {
        long _id PK
        long id UK
        string title "titre affiché"
        datetime createdAt "création"
        datetime updatedAt "dernière activité"
    }

    CONVERSATION_PARTICIPANT {
        long _id PK
        long id UK
        long conversation FK "CONVERSATION._id"
        long user FK "USER._id"
        bool pinned "conversation épinglée"
        bool muted "notifications en sourdine"
        bool archived "conversation archivée"
        datetime lastReadAt "dernière lecture"
        datetime joinedAt "date d'ajout"
    }

    MESSAGE {
        long _id PK
        long id UK
        long conversation FK "CONVERSATION._id"
        long author FK "USER._id"
        string text "contenu texte"
        file attachment "pièce jointe (média TModeler)"
        long replyTo FK "MESSAGE._id (message cité)"
        datetime createdAt "envoi"
        bool edited "message modifié"
        bool deleted "message supprimé (logique)"
    }

    MESSAGE_REACTION {
        long _id PK
        long id UK
        long message FK "MESSAGE._id"
        long user FK "USER._id"
        string emoji "réaction (👍, ❤️, 😂, 😮)"
        datetime createdAt "date de la réaction"
    }

    POST {
        long _id PK
        long id UK
        long author FK "USER._id"
        string caption "légende"
        file media "photo ou vidéo (média TModeler)"
        string mediaType "image | video | vide"
        datetime createdAt "publication"
        bool edited "légende modifiée"
        bool deleted "publication supprimée (logique)"
    }

    POST_LIKE {
        long _id PK
        long id UK
        long post FK "POST._id"
        long user FK "USER._id"
        datetime createdAt "date du j'aime"
    }

    COMMENT {
        long _id PK
        long id UK
        long post FK "POST._id"
        long author FK "USER._id"
        string text "contenu"
        long parent FK "COMMENT._id (réponse)"
        datetime createdAt "écriture"
        bool edited "commentaire modifié"
        bool deleted "commentaire supprimé (logique)"
    }

    COMMENT_LIKE {
        long _id PK
        long id UK
        long comment FK "COMMENT._id"
        long user FK "USER._id"
        datetime createdAt "date du j'aime"
    }

    USER ||--o{ MESSAGE : "écrit"
    CONVERSATION ||--o{ MESSAGE : "contient"
    MESSAGE |o--o{ MESSAGE : "répond à"

    USER ||--o{ MESSAGE_REACTION : "réagit"
    MESSAGE ||--o{ MESSAGE_REACTION : "reçoit"

    USER ||--o{ CONVERSATION_PARTICIPANT : "participe"
    CONVERSATION ||--o{ CONVERSATION_PARTICIPANT : "réunit"

    USER ||--o{ POST : "publie"
    USER ||--o{ COMMENT : "écrit"
    POST ||--o{ COMMENT : "reçoit"
    COMMENT |o--o{ COMMENT : "répond à"

    USER ||--o{ POST_LIKE : "aime"
    POST ||--o{ POST_LIKE : "est aimé"

    USER ||--o{ COMMENT_LIKE : "aime"
    COMMENT ||--o{ COMMENT_LIKE : "est aimé"
```

Lecture des cardinalités (sens gauche → droite) :

- `USER ||--o{ MESSAGE` : un message a exactement un auteur, un utilisateur écrit zéro ou plusieurs messages.
- `MESSAGE |o--o{ MESSAGE` : un message répond à zéro ou un message parent, un message peut avoir plusieurs réponses.
- `POST ||--o{ COMMENT` : un commentaire appartient à exactement une publication, une publication reçoit zéro ou plusieurs commentaires.
- `COMMENT |o--o{ COMMENT` : une réponse a zéro ou un commentaire parent, un commentaire peut avoir plusieurs réponses (un seul niveau dans l'interface).

### 2.1 Les 15 associations

| # | Association | Entité A | Cardinalité | Entité B | Rôle |
|---|---|---|---|---|---|
| 1 | écrire | USER | 1,n | MESSAGE | auteur du message |
| 2 | contenir | CONVERSATION | 1,n | MESSAGE | messages de la conversation |
| 3 | répondre (message) | MESSAGE | 0,1 → 0,n | MESSAGE | citation d'un message |
| 4 | réagir | USER | 1,n | MESSAGE_REACTION | auteur de la réaction |
| 5 | recevoir une réaction | MESSAGE | 1,n | MESSAGE_REACTION | réactions du message |
| 6 | participer | USER | 1,n | CONVERSATION_PARTICIPANT | préférences par utilisateur |
| 7 | réunir | CONVERSATION | 1,n | CONVERSATION_PARTICIPANT | membres de la conversation |
| 8 | publier | USER | 1,n | POST | auteur de la publication |
| 9 | écrire un commentaire | USER | 1,n | COMMENT | auteur du commentaire |
| 10 | recevoir un commentaire | POST | 1,n | COMMENT | commentaires de la publication |
| 11 | répondre (commentaire) | COMMENT | 0,1 → 0,n | COMMENT | commentaire parent |
| 12 | aimer une publication | USER | 1,n | POST_LIKE | auteur du j'aime |
| 13 | être aimée | POST | 1,n | POST_LIKE | j'aime de la publication |
| 14 | aimer un commentaire | USER | 1,n | COMMENT_LIKE | auteur du j'aime |
| 15 | être aimé | COMMENT | 1,n | COMMENT_LIKE | j'aime du commentaire |

### 2.2 Règles de gestion

| # | Règle |
|---|---|
| RG1 | `USER.identifier` est unique : un email/téléphone = un compte. |
| RG2 | Un utilisateur ne participe qu'une fois à une conversation : unicité `(conversation, user)` dans `CONVERSATION_PARTICIPANT`. `addParticipant` refuse un doublon (`ALREADY_PARTICIPANT`) et `requireParticipant` vérifie l'appartenance. |
| RG3 | Un utilisateur ne réagit qu'une fois à un message : unicité `(message, user)` dans `MESSAGE_REACTION`. L'interface peut remplacer la réaction existante, mais jamais la dupliquer. |
| RG4 | Un utilisateur n'aime qu'une fois une publication : unicité `(post, user)` dans `POST_LIKE`. `toggleLike` crée ou supprime la ligne. |
| RG5 | Un utilisateur n'aime qu'une fois un commentaire : unicité `(comment, user)` dans `COMMENT_LIKE`. |
| RG6 | Suppression logique : `MESSAGE`, `POST` et `COMMENT` restent en base avec `deleted = true` (les réponses à un message/commentaire supprimé restent lisibles). |
| RG7 | Une réponse (`Message.replyTo`, `Comment.parent`) appartient au même fil : message de la même conversation, commentaire de la même publication. Un commentaire n'a qu'un niveau de réponse. |
| RG8 | Le nombre de non-lus d'une conversation est calculé, pas stocké : messages non supprimés, postérieurs à `CONVERSATION_PARTICIPANT.lastReadAt`, et non écrits par l'utilisateur. |
| RG9 | Les médias (pièce jointe d'un message, photo/vidéo d'une publication) sont des fichiers TModeler (`FileField`), jamais une URL temporaire (`blob:`). |
| RG10 | Le titre d'une conversation est stocké dans `CONVERSATION.title`. |
| RG11 | Un message, une publication ou un commentaire modifié porte `edited = true`. |
| RG12 | `POST.mediaType` vaut `image`, `video` ou vide (publication sans média : carte colorée avec la légende). |
| RG13 | Une opération de messagerie exige une session (`requireCurrentUser`) et l'appartenance à la conversation (`requireConversation`, `requireParticipant`). Aucune opération n'inscrit un utilisateur de force : un non-membre reçoit `FORBIDDEN`. |

> **Moteur web** : le moteur de stockage Wasm de TModeler conserve les lignes en JSON et **n'applique
> pas** les contraintes `UNIQUE`/`INDEX` déclarées sur les champs. Les règles RG1 à RG5 sont donc
> garanties par le contrôleur (`NGomaBridge`), les `.unique()` restant déclarés pour les cibles natives
> (Android/JVM) et pour documenter le schéma.
>
> **Périmètre des règles RG8 et RG13** : l'interface n'expose aucune opération de suppression d'un
> message, d'une publication ou d'un commentaire **déjà supprimé** ; ces opérations sont refusées par le
> contrôleur (`MESSAGE_DELETED`, `POST_NOT_FOUND`, `COMMENT_NOT_FOUND`). De même, `editMessage`,
> `deleteMessage`, `react`, `markRead` et `setFlag` exigent l'appartenance à la conversation ; pour les
> publications, la session est exigée mais pas un droit d'accès particulier (fil public à tous les
> comptes connectés).

## 3. MLD

Convention de nommage : la colonne d'une référence porte le nom de la propriété Kotlin
(`conversation`, `author`, `replyTo`…) et contient l'entier `_id` de la ligne cible.
Toutes les tables possèdent `_id` (PK) et `id` (UK) fournis par TModeler.

### 3.1 USER

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK, auto-incrément |
| `id` | INTEGER | UK (serveur) |
| `name` | TEXT | NOT NULL, défaut `""` |
| `identifier` | TEXT | NOT NULL, **UNIQUE** |
| `passwordHash` | TEXT | NOT NULL, défaut `""` |
| `bio` | TEXT | NOT NULL, défaut `""` |
| `joinedAt` | TEXT (datetime) | — |

### 3.2 CONVERSATION

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `title` | TEXT | NOT NULL, défaut `""` |
| `createdAt` | TEXT (datetime) | — |
| `updatedAt` | TEXT (datetime) | — |

### 3.3 CONVERSATION_PARTICIPANT

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `conversation` | INTEGER | FK → `CONVERSATION._id` |
| `user` | INTEGER | FK → `USER._id` |
| `pinned` | INTEGER (bool) | NOT NULL, défaut `0` |
| `muted` | INTEGER (bool) | NOT NULL, défaut `0` |
| `archived` | INTEGER (bool) | NOT NULL, défaut `0` |
| `lastReadAt` | TEXT (datetime) | nullable |
| `joinedAt` | TEXT (datetime) | — |

Contrainte : **UK `(conversation, user)`** — RG2.
Index : `user` (liste des conversations d'un utilisateur).

### 3.4 MESSAGE

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `conversation` | INTEGER | FK → `CONVERSATION._id` |
| `author` | INTEGER | FK → `USER._id` |
| `text` | TEXT | NOT NULL, défaut `""` |
| `attachment` | TEXT (file) | nullable, média TModeler |
| `replyTo` | INTEGER | FK → `MESSAGE._id`, nullable |
| `createdAt` | TEXT (datetime) | — |
| `edited` | INTEGER (bool) | NOT NULL, défaut `0` |
| `deleted` | INTEGER (bool) | NOT NULL, défaut `0` |

Index : `(conversation, createdAt)` (fil de discussion), `replyTo`.

### 3.5 MESSAGE_REACTION

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `message` | INTEGER | FK → `MESSAGE._id` |
| `user` | INTEGER | FK → `USER._id` |
| `emoji` | TEXT | NOT NULL, défaut `""` |
| `createdAt` | TEXT (datetime) | — |

Contrainte : **UK `(message, user)`** — RG3.
Index : `message` (agrégation des réactions d'un message).

### 3.6 POST

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `author` | INTEGER | FK → `USER._id` |
| `caption` | TEXT | NOT NULL, défaut `""` |
| `media` | TEXT (file) | nullable, média TModeler |
| `mediaType` | TEXT | NOT NULL, défaut `""` (`image`, `video` ou vide) |
| `createdAt` | TEXT (datetime) | — |
| `edited` | INTEGER (bool) | NOT NULL, défaut `0` |
| `deleted` | INTEGER (bool) | NOT NULL, défaut `0` |

Index : `(author, createdAt)` (onglet « Mes vidéos » et fil), `createdAt` (fil global).

### 3.7 POST_LIKE

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `post` | INTEGER | FK → `POST._id` |
| `user` | INTEGER | FK → `USER._id` |
| `createdAt` | TEXT (datetime) | — |

Contrainte : **UK `(post, user)`** — RG4.
Index : `post`, `user`.

### 3.8 COMMENT

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `post` | INTEGER | FK → `POST._id` |
| `author` | INTEGER | FK → `USER._id` |
| `text` | TEXT | NOT NULL, défaut `""` |
| `parent` | INTEGER | FK → `COMMENT._id`, nullable |
| `createdAt` | TEXT (datetime) | — |
| `edited` | INTEGER (bool) | NOT NULL, défaut `0` |
| `deleted` | INTEGER (bool) | NOT NULL, défaut `0` |

Index : `(post, createdAt)` (fil de commentaires), `parent`.

### 3.9 COMMENT_LIKE

| Colonne | Type | Contrainte |
|---|---|---|
| `_id` | INTEGER | PK |
| `id` | INTEGER | UK |
| `comment` | INTEGER | FK → `COMMENT._id` |
| `user` | INTEGER | FK → `USER._id` |
| `createdAt` | TEXT (datetime) | — |

Contrainte : **UK `(comment, user)`** — RG5.
Index : `comment`, `user`.

## 4. Correspondance TModeler

| Modèle Kotlin | Fichier | Champs TModeler |
|---|---|---|
| `User` | `models/User.kt` | `TextField` ×4, `TimeField` |
| `Conversation` | `models/Conversation.kt` | `TextField`, `TimeField` ×2 |
| `ConversationParticipant` | `models/ConversationParticipant.kt` | `ModelField` ×2, `BoolField` ×3, `TimeField` ×2 |
| `Message` | `models/Message.kt` | `ModelField` ×3 (dont auto-référence), `TextField`, `FileField`, `TimeField`, `BoolField` ×2 |
| `MessageReaction` | `models/MessageReaction.kt` | `ModelField` ×2, `TextField`, `TimeField` |
| `Post` | `models/Post.kt` | `ModelField`, `TextField` ×2, `FileField`, `TimeField`, `BoolField` ×2 |
| `PostLike` | `models/PostLike.kt` | `ModelField` ×2, `TimeField` |
| `Comment` | `models/Comment.kt` | `ModelField` ×3 (dont auto-référence), `TextField`, `TimeField`, `BoolField` ×2 |
| `CommentLike` | `models/CommentLike.kt` | `ModelField` ×2, `TimeField` |

Chaque champ `x` est doublé d'un accesseur `x_` annoté `@TMignore` (valeur manipulée par le bridge).
Chaque modèle expose `companion object { val tms by lazy { Tms(X::class) } }`.

## 5. Implémentation

- Les 9 classes sont dans `core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models`.
- Le registre KSP (`registerAllTModels`) est régénéré au build : aucun enregistrement manuel.
- `NGomaCore.DB_VERSION` vaut `2` (les 9 modèles ont été ajoutés) : la base repart vide.
- Chaque `Tms` est initialisé à la demande (`by lazy`) au premier accès du bridge ; c'est
  l'initialisation du `Tms` qui prépare la table correspondante.
