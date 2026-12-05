export type User = { id: number; name: string; bio?: string; joinedAt?: number }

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

export type Conversation = {
  id: number
  title: string
  unread: number
  pinned: boolean
  muted: boolean
  archived: boolean
  /** Dernier message non supprimé, fourni par le contrôleur TModeler. */
  last?: Message
}

/**
 * Interface UI <-> TModeler : compte.
 * Toute opération qui lit ou écrit des données est asynchrone : le core exécute les accès dans
 * `TGate.data`, de façon différée. Les erreurs sont rejetées (`Error` avec un message lisible).
 */
export interface AccountBridge {
  restoreSession(): Promise<User | null>
  login(identifier: string, password: string): Promise<User>
  register(name: string, identifier: string, password: string): Promise<User>
  logout(): Promise<void>
  /** Gestion des utilisateurs (M1 SI, module 1) : voir les users, rechercher, modifier son profil, supprimer son compte. */
  subscribe(listener: () => void): () => void
  users(query?: string): Promise<User[]>
  user(id: number): Promise<User | undefined>
  updateProfile(patch: { name?: string; bio?: string }): Promise<User | null>
  deleteAccount(): Promise<void>
}

/** Interface UI <-> TModeler : messagerie. */
export interface MessagingBridge {
  subscribe(listener: () => void): () => void
  conversations(): Promise<Conversation[]>
  messages(conversationId: number): Promise<Message[]>
  lastMessage(conversationId: number): Promise<Message | undefined>
  /** Envoie un message ; `attachment` peut être un fichier à enregistrer ou un chemin déjà stocké. */
  send(conversationId: number, text: string, opts?: { replyToId?: number; attachment?: File | string }): Promise<Message>
  edit(messageId: number, text: string): Promise<Message>
  remove(messageId: number): Promise<Message>
  react(messageId: number, emoji: string): Promise<Message>
  markRead(conversationId: number): Promise<void>
  setPinned(conversationId: number, value: boolean): Promise<void>
  setMuted(conversationId: number, value: boolean): Promise<void>
  setArchived(conversationId: number, value: boolean): Promise<void>
  /** Ouvre la conversation : avec l'utilisateur si [user] est fourni (privée, 2 membres), sinon par titre. */
  createConversation(title: string, user?: User): Promise<number>
  /** Ajoute un participant ; l'appelant doit déjà être membre (machine à états côté noyau). */
  addParticipant(conversationId: number, userId: number): Promise<void>
}

/** Publication (M1 SI, module 3) : média facultatif (photo ou vidéo) et légende. `mediaUrl` vide : légende seule, affichée sur une carte colorée. */
export type Post = {
  id: number
  authorId: number
  caption: string
  mediaUrl: string
  /** Type du média (`image` ou `video`) ; absent si `mediaUrl` est vide. */
  mediaType?: 'image' | 'video'
  time: number
  edited?: boolean
  /** Identifiants des utilisateurs qui ont aimé la publication. */
  likes: number[]
}

export type PostComment = {
  id: number
  postId: number
  authorId: number
  text: string
  time: number
  /** Réponse à un commentaire : identifiant du commentaire parent (un seul niveau d'imbrication dans l'interface). */
  parentId?: number
  edited?: boolean
  deleted?: boolean
  likes: number[]
}

/** Interface UI <-> TModeler : publications vidéo, likes, commentaires et réponses. */
export interface VideoBridge {
  subscribe(listener: () => void): () => void
  /** Fil d'actualité : publications de tous les utilisateurs, la plus récente en premier. */
  posts(): Promise<Post[]>
  userPosts(userId: number): Promise<Post[]>
  publish(input: { caption: string; file?: File }): Promise<Post>
  editPost(postId: number, caption: string): Promise<Post>
  removePost(postId: number): Promise<Post | null>
  /** Aime ou n'aime plus (bascule) pour l'utilisateur connecté. */
  toggleLike(postId: number): Promise<Post>
  comments(postId: number): Promise<PostComment[]>
  addComment(postId: number, text: string, parentId?: number): Promise<PostComment>
  editComment(commentId: number, text: string): Promise<PostComment>
  removeComment(commentId: number): Promise<PostComment>
  toggleCommentLike(commentId: number): Promise<PostComment>
}
