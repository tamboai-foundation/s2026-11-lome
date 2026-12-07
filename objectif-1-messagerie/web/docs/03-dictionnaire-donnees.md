# Livrable 4 — Dictionnaire de données

Ce dictionnaire décrit chaque colonne réellement utilisée par le contrôleur et les
modèles TModeler. Il complète le MLD de [`ngoma-modele-donnees.md`](ngoma-modele-donnees.md#3-mld).

## Légende

| Colonne | Valeur | Signification |
|---|---|---|
| Type | `INTEGER` | entier (identifiant, booléen 0/1, ou référence) |
| | `TEXT` | chaîne de caractères |
| | `DATETIME` | date/heure stockée par `TimeField` |
| | `TEXT (file)` | chemin d'un `TFile` géré par `FileField` |
| Obligatoire | `Oui` | toujours renseigné par le modèle ou le bridge |
| | `Non` | peut être nul / vide |
| | `Oui (applicatif)` | le moteur ne l'impose pas, mais le bridge le renseigne toujours |
| Clé | `PK` | clé primaire locale |
| | `UK` | clé unique |
| | `FK` | clé étrangère vers `_id` d'une autre table |
| | `PK, FK` | clé primaire qui est aussi une référence (non utilisé ici) |

**Convention TModeler :** `_id` et `id` sont fournis implicitement par `TModel`.
Les autres colonnes portent le nom de la propriété Kotlin.

## 1. USER

Rôle : compte utilisateur et identité de connexion.

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local auto-incrémenté, utilisé par l'interface |
| `id` | INTEGER | Oui | UK | identifiant serveur de synchronisation |
| `name` | TEXT | Oui | — | nom affiché ; défaut `""`, remplacé par « Utilisateur » à l'inscription si vide |
| `identifier` | TEXT | Oui | UK | e-mail ou téléphone de connexion ; unique, non nul |
| `passwordHash` | TEXT | Oui | — | empreinte SHA-256 du mot de passe ; jamais le mot de passe en clair |
| `bio` | TEXT | Oui | — | description libre du profil ; défaut `""` |
| `joinedAt` | DATETIME | Oui (applicatif) | — | date d'inscription, renseignée par le bridge |

**Règles :** RG1 (`identifier` unique). Le doublon est refusé par `register` avant
toute écriture. `passwordHash` n'est jamais affiché dans les DTO de l'interface.
À la suppression du compte, la ligne `USER` est supprimée avec les participations,
réactions et J'aime qui lui appartiennent ; les contenus rédigés sont conservés
pour l'historique des autres utilisateurs.

## 2. CONVERSATION

Rôle : fil de discussion commun à plusieurs participants.

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local de la conversation |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `title` | TEXT | Oui | — | titre affiché ; défaut `""`, remplacé par un libellé si vide |
| `createdAt` | DATETIME | Oui (applicatif) | — | date de création |
| `updatedAt` | DATETIME | Oui (applicatif) | — | date de la dernière activité (envoi de message) |

**Règles :** RG10 (le titre est stocké dans cette table). Les préférences ne sont
pas ici : elles appartiennent à `CONVERSATION_PARTICIPANT`.

## 3. CONVERSATION_PARTICIPANT

Rôle : association n,n entre un utilisateur et une conversation, porteuse des
préférences individuelles.

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local de la participation |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `conversation` | INTEGER | Oui | FK → `CONVERSATION._id` | conversation rejointe |
| `user` | INTEGER | Oui | FK → `USER._id` | participant |
| `pinned` | INTEGER (bool) | Oui | — | conversation épinglée pour cet utilisateur ; défaut `0` |
| `muted` | INTEGER (bool) | Oui | — | notifications en sourdine pour cet utilisateur ; défaut `0` |
| `archived` | INTEGER (bool) | Oui | — | conversation archivée pour cet utilisateur ; défaut `0` |
| `lastReadAt` | DATETIME | Non | — | dernière lecture ; permet de calculer les non-lus |
| `joinedAt` | DATETIME | Oui (applicatif) | — | date d'ajout du participant |

**Règles :** RG2 (unicité applicative `(conversation, user)`), RG8 (non-lus calculés).
`requireParticipant` vérifie l'appartenance (sinon `FORBIDDEN`) ; `addParticipant`
refuse un doublon (`ALREADY_PARTICIPANT`) et exige que la cible existe (`USER_NOT_FOUND`).

## 4. MESSAGE

Rôle : message texte et/ou média dans une conversation, éventuellement en réponse.

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local du message |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `conversation` | INTEGER | Oui | FK → `CONVERSATION._id` | conversation qui contient le message |
| `author` | INTEGER | Oui | FK → `USER._id` | auteur du message |
| `text` | TEXT | Oui | — | contenu texte ; défaut `""` (un message peut être un média seul) |
| `attachment` | TEXT (file) | Non | — | chemin `TFile` de la pièce jointe ; vide si aucune |
| `replyTo` | INTEGER | Non | FK → `MESSAGE._id` | message cité ; doit appartenir à la même conversation (RG7) |
| `createdAt` | DATETIME | Oui (applicatif) | — | date d'envoi |
| `edited` | INTEGER (bool) | Oui | — | passe à `1` après modification ; défaut `0` |
| `deleted` | INTEGER (bool) | Oui | — | suppression logique ; défaut `0` |

**Règles :** RG6 (suppression logique), RG7 (réponse dans le même fil ; une référence
invalide est une erreur `REPLY_NOT_FOUND`), RG9 (média TModeler), RG11 (`edited`),
RG13 (appartenance à la conversation). Le contrôleur vérifie que l'auteur est
l'utilisateur courant avant modification ou suppression, et refuse un message déjà
supprimé (`MESSAGE_DELETED`).

## 5. MESSAGE_REACTION

Rôle : réaction emoji d'un utilisateur à un message (association n,n porteuse).

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local de la réaction |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `message` | INTEGER | Oui | FK → `MESSAGE._id` | message réagi |
| `user` | INTEGER | Oui | FK → `USER._id` | auteur de la réaction |
| `emoji` | TEXT | Oui | — | emoji choisi (`👍`, `❤️`, `😂`, `😮`) ; défaut `""` |
| `createdAt` | DATETIME | Oui (applicatif) | — | date de la réaction |

**Règles :** RG3 (une réaction par `(message, user)`). `react` retire la réaction si
le même emoji est choisi, sinon remplace l'emoji existant.

## 6. POST

Rôle : publication du fil, avec légende et média facultatif.

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local de la publication |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `author` | INTEGER | Oui | FK → `USER._id` | auteur de la publication |
| `caption` | TEXT | Oui | — | légende ; défaut `""` |
| `media` | TEXT (file) | Non | — | chemin `TFile` de la photo ou vidéo ; vide si légende seule |
| `mediaType` | TEXT | Oui | — | `image`, `video` ou `""` (aucun média) ; défaut `""` |
| `createdAt` | DATETIME | Oui (applicatif) | — | date de publication |
| `edited` | INTEGER (bool) | Oui | — | passe à `1` après modification de la légende |
| `deleted` | INTEGER (bool) | Oui | — | suppression logique ; défaut `0` |

**Règles :** RG6, RG9, RG11, RG12. Le contrôleur normalise `mediaType` : `image` si
le média est une image, sinon `video` ; vide si aucun média.

## 7. POST_LIKE

Rôle : J'aime d'un utilisateur sur une publication (association n,n).

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local du J'aime |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `post` | INTEGER | Oui | FK → `POST._id` | publication aimée |
| `user` | INTEGER | Oui | FK → `USER._id` | utilisateur qui aime |
| `createdAt` | DATETIME | Oui (applicatif) | — | date du J'aime |

**Règles :** RG4 (un seul J'aime par `(post, user)`). `togglePostLike` crée la ligne
ou la supprime ; le nombre de J'aime est calculé à la lecture.

## 8. COMMENT

Rôle : commentaire d'une publication, éventuellement réponse à un commentaire racine.

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local du commentaire |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `post` | INTEGER | Oui | FK → `POST._id` | publication commentée |
| `author` | INTEGER | Oui | FK → `USER._id` | auteur du commentaire |
| `text` | TEXT | Oui | — | contenu ; défaut `""` |
| `parent` | INTEGER | Non | FK → `COMMENT._id` | commentaire parent ; doit appartenir à la même publication (RG7) |
| `createdAt` | DATETIME | Oui (applicatif) | — | date d'écriture |
| `edited` | INTEGER (bool) | Oui | — | passe à `1` après modification |
| `deleted` | INTEGER (bool) | Oui | — | suppression logique ; défaut `0` |

**Règles :** RG6, RG7, RG11. Un seul niveau de réponse est proposé dans l'interface ;
le contrôleur vérifie l'appartenance du parent à la même publication. Le contrôleur
vérifie que l'auteur est l'utilisateur courant avant modification ou suppression.

## 9. COMMENT_LIKE

Rôle : J'aime d'un utilisateur sur un commentaire (association n,n).

| Attribut | Type | Obligatoire | Clé | Description |
|---|---|---|---|---|
| `_id` | INTEGER | Oui | PK | identifiant local du J'aime |
| `id` | INTEGER | Oui | UK | identifiant serveur |
| `comment` | INTEGER | Oui | FK → `COMMENT._id` | commentaire aimé |
| `user` | INTEGER | Oui | FK → `USER._id` | utilisateur qui aime |
| `createdAt` | DATETIME | Oui (applicatif) | — | date du J'aime |

**Règles :** RG5 (un seul J'aime par `(comment, user)`). `toggleCommentLike` crée la
ligne ou la supprime ; le nombre est calculé à la lecture.

## 10. Colonnes techniques et modèle exclu

Les colonnes `meta`, `state`, `_state`, `linkers` sont ajoutées par TModeler pour la
persistance et la synchronisation. Elles ne font pas partie du modèle conceptuel et
ne sont jamais manipulées directement par le code métier.

Le modèle `Note.kt` présent dans le projet est un exemple technique du projet de
départ. Il ne fait pas partie des 9 entités du Module 1 et n'est pas utilisé par
l'interface NGoma.
