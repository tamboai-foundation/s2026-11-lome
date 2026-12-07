# Livrable 5 — Modèles TModeler

Ce document décrit la définition Kotlin des neuf modèles, leurs champs TModeler,
leurs relations et les règles de persistance appliquées par le contrôleur
`NGomaBridge`.

- Code source : `core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/`
- Contrôleur : `core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/NGomaCore.kt`
- Version utilisée : **TModeler 1.0.1**
- Cible : Kotlin Multiplatform / WasmJS, bibliothèque de production

## 1. Conventions communes

Chaque modèle hérite de `TModel<T>` et suit le même squelette :

```kotlin
class Exemple : TModel<Exemple>() {

    var texte = TextField().default("")
    var actif = BoolField().default(false)
    var creeLe = TimeField()

    @TMignore var texte_ by texte
    @TMignore var actif_ by actif
    @TMignore var creeLe_ by creeLe

    companion object {
        val tms by lazy { Tms(Exemple::class) }
    }
}
```

| Convention | Rôle |
|---|---|
| `TModel<T>` | fournit `_id` (clé locale auto-incrémentée) et `id` (identifiant serveur) |
| `TextField().default("")` | chaîne toujours définie, jamais nulle |
| `BoolField().default(false)` | booléen toujours défini, stocké `0`/`1` en JSON |
| `TimeField()` | date/heure ; le contrôleur la renseigne explicitement |
| `ModelField(X::class)` | référence vers un autre modèle ; vide tant qu'elle n'est pas affectée |
| `FileField()` | média TModeler (`TFile`), facultatif |
| `@TMignore var x_ by x` | accesseur Kotlin pratique, non persisté comme colonne distincte |
| `Tms(X::class)` | point d'entrée de lecture/écriture pour le modèle |

Le registry KSP est généré à la compilation avec :

```kotlin
ksp {
    arg("tmodeler.registryPackage", "ai.tambo.foundation.ngoma.generated")
}
```

`NGomaBridge.init` appelle `registerAllTModels()` avant `tmodelerInit("$dbName-$DB_VERSION")`.
Le suffixe de version évite de relire une base créée avec un schéma incompatible.

## 2. Vue d'ensemble des modèles

| Modèle | Table logique | Rôle | Champs métier |
|---|---|---|---|
| `User` | `USER` | compte et identité de connexion | `name`, `identifier`, `passwordHash`, `bio`, `joinedAt` |
| `Conversation` | `CONVERSATION` | fil de discussion | `title`, `createdAt`, `updatedAt` |
| `ConversationParticipant` | `CONVERSATION_PARTICIPANT` | participation et préférences | `conversation`, `user`, `pinned`, `muted`, `archived`, `lastReadAt`, `joinedAt` |
| `Message` | `MESSAGE` | message texte/média | `conversation`, `author`, `text`, `attachment`, `replyTo`, `createdAt`, `edited`, `deleted` |
| `MessageReaction` | `MESSAGE_REACTION` | réaction emoji | `message`, `user`, `emoji`, `createdAt` |
| `Post` | `POST` | publication | `author`, `caption`, `media`, `mediaType`, `createdAt`, `edited`, `deleted` |
| `PostLike` | `POST_LIKE` | J'aime d'une publication | `post`, `user`, `createdAt` |
| `Comment` | `COMMENT` | commentaire ou réponse | `post`, `author`, `text`, `parent`, `createdAt`, `edited`, `deleted` |
| `CommentLike` | `COMMENT_LIKE` | J'aime d'un commentaire | `comment`, `user`, `createdAt` |

Le modèle `Note` du projet de départ reste compilé pour la démonstration, mais il
ne fait pas partie du périmètre fonctionnel NGoma.

## 3. Définition détaillée

### 3.1 `User`

```kotlin
class User : TModel<User>() {
    var name = TextField().default("")
    var identifier = TextField().default("").unique().notNull()
    var passwordHash = TextField().default("")
    var bio = TextField().default("")
    var joinedAt = TimeField()

    @TMignore var name_ by name
    @TMignore var identifier_ by identifier
    @TMignore var passwordHash_ by passwordHash
    @TMignore var bio_ by bio
    @TMignore var joinedAt_ by joinedAt

    companion object { val tms by lazy { Tms(User::class) } }
}
```

| Point | Décision |
|---|---|
| `identifier` | e-mail ou téléphone ; non nul, déclaré unique |
| `passwordHash` | SHA-256 calculé côté navigateur ; aucun mot de passe en clair |
| `joinedAt` | renseigné par `register` et par le seed |
| Exposition UI | `name`, `bio`, `joinedAt` uniquement ; `identifier` et `passwordHash` restent internes |

L'unicité est **aussi** vérifiée dans `register`, car le moteur Wasm ne fait pas
appliquer la contrainte `UNIQUE` au stockage local.

### 3.2 `Conversation`

```kotlin
class Conversation : TModel<Conversation>() {
    var title = TextField().default("")
    var createdAt = TimeField()
    var updatedAt = TimeField()

    @TMignore var title_ by title
    @TMignore var createdAt_ by createdAt
    @TMignore var updatedAt_ by updatedAt

    companion object { val tms by lazy { Tms(Conversation::class) } }
}
```

Le titre est stocké sur la conversation. `updatedAt` est modifié à chaque envoi
de message. Les préférences personnelles ne sont volontairement pas ici.

### 3.3 `ConversationParticipant`

```kotlin
class ConversationParticipant : TModel<ConversationParticipant>() {
    var conversation = ModelField(Conversation::class)
    var user = ModelField(User::class)
    var pinned = BoolField().default(false)
    var muted = BoolField().default(false)
    var archived = BoolField().default(false)
    var lastReadAt = TimeField()
    var joinedAt = TimeField()

    companion object { val tms by lazy { Tms(ConversationParticipant::class) } }
}
```

| Champ | Rôle |
|---|---|
| `conversation` | conversation rejointe |
| `user` | participant |
| `pinned` | épinglage propre à ce participant |
| `muted` | sourdine propre à ce participant |
| `archived` | archivage propre à ce participant |
| `lastReadAt` | borne de calcul des messages non lus |
| `joinedAt` | date d'ajout |

`(conversation, user)` doit être unique. `newParticipant` construit la ligne sans écrire,
`addParticipant` refuse un doublon (`ALREADY_PARTICIPANT`) et `requireParticipant` vérifie
l'appartenance avant chaque opération : ces contrôles garantissent la règle.

### 3.4 `Message`

```kotlin
class Message : TModel<Message>() {
    var conversation = ModelField(Conversation::class)
    var author = ModelField(User::class)
    var text = TextField().default("")
    var attachment = FileField()
    var replyTo = ModelField(Message::class)
    var createdAt = TimeField()
    var edited = BoolField().default(false)
    var deleted = BoolField().default(false)

    companion object { val tms by lazy { Tms(Message::class) } }
}
```

| Champ | Rôle |
|---|---|
| `conversation` | conversation qui contient le message |
| `author` | auteur |
| `text` | contenu texte ; peut être vide si le message est un média seul |
| `attachment` | `TFile` de la pièce jointe ; vide si aucune |
| `replyTo` | message cité, dans la même conversation |
| `createdAt` | date d'envoi |
| `edited` | `true` après modification |
| `deleted` | suppression logique ; le contenu est effacé mais la ligne reste |

Le contrôleur n'affecte `attachment` que si le chemin est non vide. Affecter `""`
à un `FileField` rend le modèle invalide et `save()` n'écrit rien.

### 3.5 `MessageReaction`

```kotlin
class MessageReaction : TModel<MessageReaction>() {
    var message = ModelField(Message::class)
    var user = ModelField(User::class)
    var emoji = TextField().default("")
    var createdAt = TimeField()

    companion object { val tms by lazy { Tms(MessageReaction::class) } }
}
```

Une seule ligne par `(message, user)`. `react` supprime la ligne si le même emoji
est renvoyé, sinon remplace l'emoji existant.

### 3.6 `Post`

```kotlin
class Post : TModel<Post>() {
    var author = ModelField(User::class)
    var caption = TextField().default("")
    var media = FileField()
    var mediaType = TextField().default("")
    var createdAt = TimeField()
    var edited = BoolField().default(false)
    var deleted = BoolField().default(false)

    companion object { val tms by lazy { Tms(Post::class) } }
}
```

| Champ | Rôle |
|---|---|
| `caption` | légende, éventuellement vide |
| `media` | photo ou vidéo facultative (`TFile`) |
| `mediaType` | `image`, `video` ou `""` |
| `edited` | `true` après modification de la légende |
| `deleted` | suppression logique |

`publish` normalise `mediaType` : `image` si le bridge a identifié une image,
sinon `video` ; `""` si aucun média. Une publication avec légende seule est
valide.

### 3.7 `PostLike`

```kotlin
class PostLike : TModel<PostLike>() {
    var post = ModelField(Post::class)
    var user = ModelField(User::class)
    var createdAt = TimeField()

    companion object { val tms by lazy { Tms(PostLike::class) } }
}
```

Une seule ligne par `(post, user)`. Le nombre de J'aime est calculé à la lecture
par `postJson`, jamais stocké dans `Post`.

### 3.8 `Comment`

```kotlin
class Comment : TModel<Comment>() {
    var post = ModelField(Post::class)
    var author = ModelField(User::class)
    var text = TextField().default("")
    var parent = ModelField(Comment::class)
    var createdAt = TimeField()
    var edited = BoolField().default(false)
    var deleted = BoolField().default(false)

    companion object { val tms by lazy { Tms(Comment::class) } }
}
```

`parent` est vide pour un commentaire racine. Une réponse doit référencer un
commentaire de la même publication ; `addComment` le vérifie. La suppression est
logique et efface le texte. `edited` signale une modification.

### 3.9 `CommentLike`

```kotlin
class CommentLike : TModel<CommentLike>() {
    var comment = ModelField(Comment::class)
    var user = ModelField(User::class)
    var createdAt = TimeField()

    companion object { val tms by lazy { Tms(CommentLike::class) } }
}
```

Une seule ligne par `(comment, user)`. Le nombre est calculé à la lecture.

## 4. Relations et cardinalités

```text
USER 1 ─── n CONVERSATION_PARTICIPANT n ─── 1 CONVERSATION
USER 1 ─── n MESSAGE n ─── 1 CONVERSATION
MESSAGE 1 ─── n MESSAGE_REACTION n ─── 1 USER
MESSAGE 1 ─── n MESSAGE (replyTo, auto-référence)
USER 1 ─── n POST
POST 1 ─── n POST_LIKE n ─── 1 USER
POST 1 ─── n COMMENT
COMMENT 1 ─── n COMMENT (parent, auto-référence)
COMMENT 1 ─── n COMMENT_LIKE n ─── 1 USER
```

Règles de mise en œuvre :

- TModeler porte la relation côté « many » avec `ModelField` ; aucun champ inverse
  n'est déclaré dans le modèle cible.
- Les associations n,n sont matérialisées par des modèles de jointure avec `_id`.
- Les références sont lues par `refId()` car le stockage TModeler peut représenter
  une référence par une valeur positive ou négative. Ce détail d'implémentation
  ne doit pas fuiter dans le modèle conceptuel.
- Les dates sont stockées en `LocalDateTime` et exposées en millisecondes Unix.

## 5. Lecture, écriture et suppression

Règle TModeler 1.0.1 : **toute lecture/écriture passe par les fonctions publiques `all()`, `save()`
et `delete()` DANS un bloc `TGate.data { }`**. Aucune fonction interne `i*` (`isave`, `idelete`,
`iget`…) n'est utilisée ; le `context(TmsScope)` exigé par ces fonctions n'est fourni que par le
lambda `TGate.data`, donc la règle est garantie par le compilateur.

| Opération | API utilisée | Remarque |
|---|---|---|
| lecture complète | `X.tms.all()` | pas de `JOIN`/`GROUP BY` en Wasm : filtrage en Kotlin |
| création / mise à jour | `X.tms.save(model)` | écrit la ligne et met à jour `_id` |
| suppression d'une jointure | `MessageReaction.tms.delete(true, list)` / `PostLike` / `CommentLike` | suppression réelle utilisée pour réactions et J'aime |
| suppression d'un compte | `User.tms.delete(true, mine)` + purge des liens | participations, réactions et J'aime supprimés ; contenus historiques conservés ; conversations sans membre supprimées |
| suppression de contenu | `deleted = true` puis `save()` | messages, publications, commentaires |
| fichier | `TFile.writeBytes` / `readBytes` | via `ngomaStageFile` / `ngomaReadFileBase64` (système de fichiers, pas la base : pas de TGate) |

Le contrôleur recharge les listes à chaque appel. Les volumes de démonstration
sont faibles ; une future version devra ajouter du cache ou des requêtes natives.

## 6. Médias

1. React fournit un objet `File`.
2. `stageFile(file)` calcule un chemin
   `media/<horodatage>-<aléa>-<nom-nettoyé>`.
3. Le contenu est envoyé en base64 par morceaux de 48 Kio à `ngomaStageFile`.
4. Le core écrit les octets dans `TFile`.
5. Le modèle ne conserve que le chemin (`FileField`).
6. À la lecture, `mediaUrl(path)` relit les octets et construit une URL `data:`
   pour `<img>` ou `<video>`.

Le chemin est la seule donnée persistée. Aucun `blob:` ni URL temporaire n'est
stocké dans un modèle. `mediaCache` est un cache mémoire côté TypeScript ; il
disparaît au rechargement et n'a aucun rôle de stockage.

## 7. Contrat du contrôleur

Les exports JS sont des fonctions top-level `@JsExport`, avec des types simples
(`String`, `Double`, `Boolean`) :

| Export | Rôle |
|---|---|
| `ngomaInit`, `ngomaSetCurrentUser`, `ngomaCurrentUserId`, `ngomaLogout` | cycle de vie et session |
| `ngomaRegister`, `ngomaLogin`, `ngomaUsers`, `ngomaUser`, `ngomaUpdateProfile`, `ngomaDeleteAccount` | comptes |
| `ngomaConversations`, `ngomaMessages`, `ngomaSend`, `ngomaEditMessage`, `ngomaDeleteMessage`, `ngomaReact`, `ngomaMarkRead`, `ngomaSetFlag`, `ngomaCreateConversation`, `ngomaStartConversationWith`, `ngomaAddParticipant` | messagerie |
| `ngomaPosts`, `ngomaPublish`, `ngomaEditPost`, `ngomaDeletePost`, `ngomaTogglePostLike`, `ngomaComments`, `ngomaAddComment`, `ngomaEditComment`, `ngomaDeleteComment`, `ngomaToggleCommentLike` | publications et interactions |
| `ngomaStageFile`, `ngomaReadFileBase64`, `ngomaDiscardFile`, `ngomaFileExists` | médias |
| `ngomaLogout`, `ngomaCurrentUserId` | session |
| `ngomaCreateNote`, `ngomaNoteCount` | démonstration `Note` (hors périmètre SI-M01) |

Chaque opération asynchrone reçoit un callback `(String) -> Unit` appelé **une fois**
depuis le bloc `TGate.data`, avec le JSON du résultat. Une mutation renvoie `{"ok":true}`
ou l'objet JSON créé/modifié ; une lecture renvoie un tableau ou un objet. Une erreur
applicative est `{"error":"CODE"}` et le bridge TypeScript la transforme en message
français (voir `src/lib/tmodeler.ts`, `messageOf`).

## 8. Limites connues de TModeler 1.0.1

| Limite | Conséquence | Contournement |
|---|---|---|
| pas de `CREATE INDEX` généré | performances non garanties sur de gros volumes | index documentés dans le MLD |
| pas de contrainte composite `UNIQUE` | doublons possibles au niveau moteur | contrôle dans le contrôleur |
| `UNIQUE` non appliqué par le stockage local | la contrainte de `identifier` seule ne suffit pas | vérification avant `register` |
| pas de `JOIN`, `GROUP BY`, `HAVING` | agrégations impossibles en SQL | listes chargées et filtrées en Kotlin |
| `TFile` virtuel dans `localStorage` | quota limité (environ 256 Kio selon le navigateur) | staging par morceaux, message d'erreur explicite |
| `FileField` vide invalide | `save()` sans effet si on affecte `""` | n'affecter le champ que si le chemin est non vide |
| `TimeField` sans valeur | date à `0` côté DTO | le contrôleur renseigne toujours la date |

Ces limites sont des constats d'implémentation, pas des fonctionnalités
supposées. Toute évolution de TModeler devra être vérifiée dans la documentation
officielle avant modification du schéma.

## 9. Compilation et synchronisation

Depuis `web/` :

```bash
npm run core:build   # gradlew :wasmJsBrowserProductionLibraryDistribution
npm run sync:core    # copie le bundle dans src/core
npm run build        # vérification TypeScript + Vite
```

Le bundle produit est chargé dynamiquement par `src/lib/tm.ts` via
`import.meta.glob('../core/ngoma-core-web-wasm-js.mjs')`. Si le chargement ou
`ngomaInit` échoue, `hasCore()` reste `false` : l'application affiche un bandeau et
**refuse les écritures**. Les mocks ne sont utilisés que si le mode démo a été demandé
explicitement (`?demo` ou `VITE_NGOMA_MODE=demo`, voir `src/lib/bridge.ts`).
