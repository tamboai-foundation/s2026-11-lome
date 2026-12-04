# Livrable 6 — Correspondance Frontend / Modèles

Ce document fait le lien entre les neuf modèles TModeler, les types TypeScript
de l'interface et les composants React réellement branchés.

- Modèles : `core/src/commonMain/kotlin/ai/tambo/foundation/ngoma/models/`
- Contrat TypeScript : `src/lib/types.ts`
- Passerelle : `src/lib/tmodeler.ts`
- Aiguillage mock/TModeler : `src/lib/bridge.ts`
- Chargement Wasm : `src/lib/tm.ts`
- Écrans : `src/components/`

## 1. Chaîne d'appel

```text
Écran React
  └─ accountBridge / messagingBridge / videoBridge  (src/lib/bridge.ts)
       ├─ aiguillage hasCore() ? TModeler : mock
       ├─ TModeler*Bridge                             (src/lib/tmodeler.ts)
       │    ├─ parse() du JSON du core
       │    ├─ SHA-256, session, staging média
       │    └─ getCore().ngoma…                        (src/lib/tm.ts)
       └─ Mock*Bridge                                 (src/lib/mock.ts)
```

`bridge.ts` expose trois objets stables. Les composants ne savent jamais si la
donnée vient du mock ou du core. `useBridge` s'abonne aux deux implémentations
pour que le basculement après chargement asynchrone du Wasm provoque un rendu.

## 2. Correspondance modèle → type UI

### 2.1 `User` → `User`

| Modèle TModeler | Type TypeScript | Transformation |
|---|---|---|
| `_id` | `id` | `_id` local exposé comme identifiant UI |
| `name` | `name` | tel quel |
| `bio` | `bio` | tel quel |
| `joinedAt` | `joinedAt` | date → millisecondes Unix |
| `identifier` | — | jamais exposé à l'UI |
| `passwordHash` | — | jamais exposé à l'UI |
| `id` serveur | — | non utilisé par l'interface locale |

Type :

```ts
export type User = { id: number; name: string; bio?: string; joinedAt?: number }
```

### 2.2 `Conversation` + `ConversationParticipant` + `Message` → `Conversation`

| Source | Champ TypeScript | Transformation |
|---|---|---|
| `Conversation._id` | `id` | identifiant local |
| `Conversation.title` | `title` | tel quel |
| messages non lus | `unread` | calculés avec `lastReadAt`, jamais stockés |
| `ConversationParticipant.pinned` | `pinned` | booléen du participant courant |
| `ConversationParticipant.muted` | `muted` | booléen du participant courant |
| `ConversationParticipant.archived` | `archived` | booléen du participant courant |
| dernier `Message` non supprimé | `last` | objet `Message` complet, optionnel |

Type :

```ts
export type Conversation = {
  id: number
  title: string
  unread: number
  pinned: boolean
  muted: boolean
  archived: boolean
  last?: Message
}
```

`last` a été ajouté au type existant pour éviter un second parcours de la liste
des messages dans `Home.tsx`.

### 2.3 `Message` + `MessageReaction` → `Message`

| Modèle TModeler | Champ TypeScript | Transformation |
|---|---|---|
| `Message._id` | `id` | identifiant local |
| `Message.conversation` | `conversationId` | `_id` de la conversation |
| `Message.author` | `authorId` | `_id` de l'auteur |
| `Message.text` | `text` | tel quel |
| `Message.createdAt` | `time` | millisecondes Unix |
| `Message.replyTo` | `replyToId` | `_id` du message cité ou `undefined` |
| `Message.edited` | `edited` | booléen |
| `Message.deleted` | `deleted` | booléen |
| `Message.attachment` | `attachment` | **nom lisible** du fichier, pas le chemin |
| `MessageReaction` | `reactions` | agrégat `{ "👍": 2, "❤️": 1 }` |

Type :

```ts
export type Message = {
  id: number
  conversationId: number
  authorId: number
  text: string
  time: number
  replyToId?: number
  edited?: boolean
  deleted?: boolean
  attachment?: string
  reactions: Record<string, number>
}
```

Le chemin complet (`media/…`) reste dans le modèle. L'UI n'affiche que le nom du
fichier dans une conversation ; le média des publications est hydraté en data URL.

### 2.4 `Post` → `Post`

| Modèle TModeler | Champ TypeScript | Transformation |
|---|---|---|
| `Post._id` | `id` | identifiant local |
| `Post.author` | `authorId` | `_id` de l'auteur |
| `Post.caption` | `caption` | tel quel |
| `Post.media` | `mediaUrl` | chemin → data URL via `mediaUrl()` |
| `Post.mediaType` | `mediaType` | `image` / `video` / absent |
| `Post.createdAt` | `time` | millisecondes Unix |
| `Post.edited` | `edited` | booléen |
| `PostLike` | `likes` | tableau des `_id` utilisateurs |
| `Post.deleted` | — | filtre : la publication n'est pas renvoyée |

Type :

```ts
export type Post = {
  id: number
  authorId: number
  caption: string
  mediaUrl: string
  mediaType?: 'image' | 'video'
  time: number
  edited?: boolean
  likes: number[]
}
```

`mediaUrl` est un champ **dérivé**. La valeur persistée est le chemin TModeler ;
la data URL est reconstruite à chaque lecture et mise en cache en mémoire.

### 2.5 `Comment` + `CommentLike` → `PostComment`

| Modèle TModeler | Champ TypeScript | Transformation |
|---|---|---|
| `Comment._id` | `id` | identifiant local |
| `Comment.post` | `postId` | `_id` de la publication |
| `Comment.author` | `authorId` | `_id` de l'auteur |
| `Comment.text` | `text` | tel quel |
| `Comment.createdAt` | `time` | millisecondes Unix |
| `Comment.parent` | `parentId` | `_id` du commentaire parent ou `undefined` |
| `Comment.edited` | `edited` | booléen |
| `Comment.deleted` | `deleted` | booléen |
| `CommentLike` | `likes` | tableau des `_id` utilisateurs |

Type :

```ts
export type PostComment = {
  id: number
  postId: number
  authorId: number
  text: string
  time: number
  parentId?: number
  edited?: boolean
  deleted?: boolean
  likes: number[]
}
```

## 3. Correspondance des opérations

### 3.1 Comptes (`AccountBridge`)

| Méthode UI | Implémentation TModeler | Modèle touché |
|---|---|---|
| `restoreSession()` | lit `ngoma_user_id`, pose l'identité (`ngomaSetCurrentUser`) **puis** appelle `ngomaUser` | `User` |
| `login(identifier, password)` | SHA-256 puis `ngomaLogin` | `User` |
| `register(name, identifier, password)` | SHA-256 puis `ngomaRegister` | `User` |
| `logout()` | `ngomaLogout`, supprime `ngoma_user_id` | session |
| `users(query)` | `ngomaUsers` (session obligatoire) | `User` |
| `user(id)` | `ngomaUser` (session obligatoire) | `User` |
| `updateProfile({name,bio})` | `ngomaUpdateProfile` | `User` |
| `deleteAccount()` | `ngomaDeleteAccount`, supprime la session | `User` |

### 3.2 Messagerie (`MessagingBridge`)

| Méthode UI | Implémentation TModeler | Modèles touchés |
|---|---|---|
| `conversations()` | `ngomaConversations` | `Conversation`, participant, `Message` |
| `messages(id)` | `ngomaMessages` | `Message`, `MessageReaction` |
| `lastMessage(id)` | `Conversation.last` ou dernier message | `Message` |
| `send(id, text, opts)` | `ngomaSend` après staging éventuel ; si le staging échoue, aucun message vide n'est créé | `Message`, `Conversation` |
| `edit(id, text)` | `ngomaEditMessage` | `Message` |
| `remove(id)` | `ngomaDeleteMessage` | `Message` |
| `react(id, emoji)` | `ngomaReact` | `MessageReaction` |
| `markRead(id)` | `ngomaMarkRead` | `ConversationParticipant` |
| `setPinned(id, value)` | `ngomaSetFlag(..., "pinned", ...)` | `ConversationParticipant` |
| `setMuted(id, value)` | `ngomaSetFlag(..., "muted", ...)` | `ConversationParticipant` |
| `setArchived(id, value)` | `ngomaSetFlag(..., "archived", ...)` | `ConversationParticipant` |
| `createConversation(title)` | `ngomaStartConversationWith` ou `ngomaCreateConversation` | `Conversation`, participant |

`createConversation(title)` cherche d'abord un utilisateur dont le nom correspond
exactement au titre. S'il existe, la conversation est créée avec les deux
participants ; sinon une conversation simple est créée.

### 3.3 Publications (`VideoBridge`)

| Méthode UI | Implémentation TModeler | Modèles touchés |
|---|---|---|
| `posts()` | `ngomaPosts(0)` | `Post`, `PostLike` |
| `userPosts(id)` | `ngomaPosts(id)` | `Post`, `PostLike` |
| `publish({caption,file})` | staging puis `ngomaPublish`, retourne `Post` | `Post` |
| `editPost(id, caption)` | `ngomaEditPost` | `Post` |
| `removePost(id)` | `ngomaDeletePost` | `Post` |
| `toggleLike(id)` | `ngomaTogglePostLike` | `PostLike` |
| `comments(id)` | `ngomaComments` | `Comment`, `CommentLike` |
| `addComment(id, text, parentId)` | `ngomaAddComment` | `Comment` |
| `editComment(id, text)` | `ngomaEditComment` | `Comment` |
| `removeComment(id)` | `ngomaDeleteComment` | `Comment` |
| `toggleCommentLike(id)` | `ngomaToggleCommentLike` | `CommentLike` |

Convention de `ngomaPosts(userId)` :

| `userId` | Résultat |
|---|---|
| `0` | fil général (toutes les publications non supprimées) |
| `-1` | publications de l'utilisateur connecté |
| `id > 0` | publications de l'utilisateur correspondant (tableau vide si inconnu) |
| `id < -1` | erreur `INVALID_USER` |

Une session est obligatoire dans tous les cas (`NO_CURRENT_USER`). L'onglet « Pour vous »
appelle `posts()` → `ngomaPosts(0)` ; « Mes vidéos » et le profil d'un tiers appellent
`userPosts(id)` → `ngomaPosts(id)` avec un identifiant positif.

## 4. Correspondance des écrans

| Écran / composant | Données lues | Opérations |
|---|---|---|
| `Auth.tsx` | — | `register`, `login` |
| `Shell.tsx` | `ME`, `restoreSession` | navigation, `logout` |
| `Home.tsx` | `conversations`, `lastMessage` | filtres, `markRead`, `createConversation` |
| `ConversationView.tsx` | `messages` | `send`, `edit`, `remove`, `react`, flags, pièce jointe |
| `VideoFeed.tsx` | `posts`, `userPosts`, `comments` | `publish`, `editPost`, `removePost`, `toggleLike`, commentaires et J'aime |
| `People.tsx` | `users`, `user`, `userPosts` | recherche, ouverture de profil, « écrire » |
| `Profile.tsx` | `user(ME)`, `userPosts(ME)` | `updateProfile`, `deleteAccount` |

## 5. Gestion de session et utilisateur courant

- `ME` est un **live binding ESM** exporté par `src/lib/bridge.ts`.
- `setMe(id)` met à jour `ME` après connexion, inscription, restauration ou
  déconnexion.
- Le core maintient aussi son `currentUserId` via `ngomaSetCurrentUser`.
- La session est persistée sous la clé `localStorage.ngoma_user_id`.
- Au rechargement, `restoreSession` relit l'identifiant, le transmet au core et
  récupère l'utilisateur.
- En cas d'échec, la clé est supprimée et l'écran de connexion est affiché.

`ME` retombe à `1` quand aucun utilisateur n'est connecté, pour rester compatible
avec le mock. Les écrans n'affichent leurs données qu'après authentification.

## 6. Incohérences corrigées

| Incohérence initiale | Correction |
|---|---|
| pièce jointe transmise comme `File.name` (simple chaîne) | `attachment: File | string` ; le bridge stage le `File` dans `TFile` |
| `publish` synchrone alors que le staging média est asynchrone | `publish` retourne `Promise<Post>` ; `VideoFeed` attend la fin avant fermeture |
| `ME` figé exporté par le mock | live binding dans `bridge.ts`, mis à jour à chaque changement de session |
| `Conversation` sans dernier message | champ `last?` fourni par le contrôleur, fallback `lastMessage()` |
| compte démo implicite « tout identifiant accepté » | compte seedé `demo@ngoma` / `demo`, erreurs explicites |
| `send` avec `FileField.setValue("")` | n'affecte le champ que si la pièce jointe est non vide |
| nom de fichier affiché avec le préfixe de staging | `fileName()` retire `media/<horodatage>-<aléa>-` |
| `mediaType` quelconque | normalisé en `image`, `video` ou `""` |
| modification/suppression sans contrôle d'auteur | contrôle `refId(author) == currentUserId` dans le contrôleur |
| réponse pouvant venir d'un autre fil | vérification de la conversation ou de la publication parente |

## 7. Gestion des erreurs

Le core renvoie `{"error":"CODE"}`. `parse()` lève une `Error` avec un message
français :

| Code | Message UI |
|---|---|
| `IDENTIFIER_REQUIRED` | L'identifiant est obligatoire. |
| `IDENTIFIER_EXISTS` | Cet identifiant est déjà utilisé. |
| `USER_NOT_FOUND` | Utilisateur introuvable. |
| `BAD_PASSWORD` | Mot de passe incorrect. |
| `NO_CURRENT_USER` | Connectez-vous avant de continuer. |
| `CONVERSATION_NOT_FOUND` | Conversation introuvable. |

`Auth.tsx` attrape ces erreurs et les affiche. Les autres composants utilisent des
opérations idempotentes ; un échec silencieux reste possible pour une action
interdite (par exemple modifier le message d'un autre), et le contrôleur ne
modifie alors rien.

## 8. Fallback mock

- Si `startTModeler()` échoue, `hasCore()` est faux.
- `account()`, `messaging()` et `video()` sélectionnent alors les mocks.
- Les abonnements sont branchés sur les deux implémentations, donc un basculement
  tardif est visible.
- `lastCoreError()` conserve la raison de l'échec pour le diagnostic.
- Le mock reste la référence de comportement pour l'interface, mais le core est
  l'implémentation cible dès qu'il est disponible.

## 9. Cohérence des identifiants

| Notion | Source | Utilisation |
|---|---|---|
| `_id` local | TModeler | identifiant exposé à l'UI (`id`) |
| `id` serveur | TModeler | synchronisation future, non utilisé localement |
| `ME` | session | comparaison avec `authorId` et `likes` |
| `conversationId` | `Message.conversation` | filtrage des messages |
| `replyToId` | `Message.replyTo` | citation |
| `parentId` | `Comment.parent` | réponse à un commentaire |

Ne jamais confondre l'`id` serveur et le `_id` local : l'interface et tous les
exports du contrôleur utilisent le `_id`.

## 10. Points de vigilance pour une évolution

1. Toute nouvelle donnée affichée doit avoir un DTO explicite ; ne pas exposer un
   modèle Kotlin directement.
2. Un champ média doit rester un chemin dans le modèle et une URL dérivée dans
   l'UI.
3. Les compteurs doivent rester calculés tant qu'aucune stratégie de cohérence
   n'est définie.
4. Les règles d'unicité composites doivent être ajoutées au contrôleur et au
   dictionnaire avant d'être considérées comme garanties.
5. Toute modification du schéma doit incrémenter `DB_VERSION`.
