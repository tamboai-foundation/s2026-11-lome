// Implémentations TModeler des trois ponts UI. Toutes les données viennent du core Kotlin/Wasm.
// Le core exécute chaque accès dans `TGate.data` (différé) : toutes ces méthodes renvoient une Promise.
import { call, getCore, hasCore, type CoreOp, type NGomaCore } from './tm'
import type { AccountBridge, Conversation, Message, MessagingBridge, Post, PostComment, User, VideoBridge } from './types'

const SESSION_KEY = 'ngoma_user_id'
const CHUNK_BYTES = 48 * 1024

function messageOf(code: string): string {
  const messages: Record<string, string> = {
    IDENTIFIER_REQUIRED: "L'identifiant est obligatoire.",
    IDENTIFIER_EXISTS: 'Cet identifiant est déjà utilisé.',
    USER_NOT_FOUND: 'Utilisateur introuvable.',
    BAD_PASSWORD: 'Mot de passe incorrect.',
    NO_CURRENT_USER: 'Connectez-vous avant de continuer.',
    CONVERSATION_NOT_FOUND: 'Conversation introuvable.',
    MESSAGE_NOT_FOUND: 'Message introuvable.',
    POST_NOT_FOUND: 'Publication introuvable.',
    COMMENT_NOT_FOUND: 'Commentaire introuvable.',
    EMPTY_MESSAGE: 'Le message ne peut pas être vide.',
    EMPTY_POST: 'La publication ne peut pas être vide.',
    EMPTY_COMMENT: 'Le commentaire ne peut pas être vide.',
    FORBIDDEN: "Vous ne pouvez pas accéder à cette conversation, ni modifier ou supprimer le contenu d'un autre utilisateur.",
    UNKNOWN_FLAG: 'Préférence inconnue.',
    REPLY_NOT_FOUND: "Le message auquel vous répondez n'existe pas dans cette conversation.",
    PARENT_NOT_FOUND: "Le commentaire auquel vous répondez n'existe pas dans cette publication.",
    MESSAGE_DELETED: 'Ce message a été supprimé.',
    INVALID_TARGET: 'Vous ne pouvez pas ouvrir une conversation avec vous-même.',
    ALREADY_PARTICIPANT: 'Cette personne participe déjà à la conversation.',
    EMPTY_EMOJI: 'Réaction vide.',
    INVALID_USER: 'Identifiant utilisateur invalide.',
    OPERATION_FAILED: "L'opération a échoué. Réessayez.",
  }
  return messages[code] ?? code
}

/** Les exports du core renvoient `{"error":"CODE"}` : on le transforme en Error rejetée. */
function unwrap<T>(value: T & { error?: string }): T {
  if (value && typeof value === 'object' && value.error) throw new Error(messageOf(value.error))
  return value
}

async function sha256(value: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Hachage indisponible (contexte sécurisé requis)')
  const bytes = new TextEncoder().encode(value)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function safeName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-60) || 'fichier'
}

const mediaCache = new Map<string, string>()

/**
 * Écrit un `File` dans le système de fichiers virtuel TModeler, par morceaux base64.
 * Le système de fichiers n'est pas la base : ces appels restent synchrones côté core.
 */
export async function stageFile(file: File): Promise<string> {
  const c = getCore()
  const path = `media/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safeName(file.name)}`
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (bytes.length === 0) {
    if (!c.ngomaStageFile(path, '', false)) throw new Error("Impossible d'enregistrer le fichier")
    return path
  }
  for (let offset = 0; offset < bytes.length; offset += CHUNK_BYTES) {
    const chunk = bytes.subarray(offset, offset + CHUNK_BYTES)
    let binary = ''
    for (const b of chunk) binary += String.fromCharCode(b)
    if (!c.ngomaStageFile(path, btoa(binary), offset > 0)) {
      c.ngomaDiscardFile(path)
      throw new Error('Espace de stockage local insuffisant pour ce média')
    }
  }
  return path
}

/** TModeler ne stocke qu'un chemin : on reconstruit une URL lisible par <img>/<video>. */
export function mediaUrl(path: string, kind?: string): string {
  if (!path) return ''
  const cached = mediaCache.get(path)
  if (cached) return cached
  const base64 = getCore().ngomaReadFileBase64(path)
  if (!base64) return ''
  const ext = path.split('.').pop()?.toLowerCase() ?? ''
  const mime =
    ext === 'png' ? 'image/png' :
      ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' :
        ext === 'gif' ? 'image/gif' :
          ext === 'webp' ? 'image/webp' :
            ext === 'webm' ? 'video/webm' :
              ext === 'mp4' || ext === 'm4v' ? 'video/mp4' :
                kind === 'image' ? 'image/jpeg' : 'video/mp4'
  const url = `data:${mime};base64,${base64}`
  mediaCache.set(path, url)
  return url
}

class Listeners {
  private set = new Set<() => void>()
  subscribe(listener: () => void) {
    this.set.add(listener)
    return () => this.set.delete(listener)
  }
  emit() {
    this.set.forEach((l) => l())
  }
}

/**
 * L'utilisateur connecté vit dans le core (lecture immédiate, sans accès à la base).
 * On le met à jour AVANT toute opération asynchrone pour éviter deux blocages au démarrage.
 */
function setCurrentUser(id: number) {
  if (!hasCore()) return
  getCore().ngomaSetCurrentUser(id)
}

export class TModelerAccountBridge implements AccountBridge {
  private listeners = new Listeners()
  private me: User | null = null

  constructor(private readonly onUser: (id: number) => void) { }

  subscribe = (listener: () => void) => this.listeners.subscribe(listener)

  /** Restaure la session uniquement si l'utilisateur existe encore en base. */
  async restoreSession(): Promise<User | null> {
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const id = Number(raw)
    if (!Number.isFinite(id) || id <= 0) {
      localStorage.removeItem(SESSION_KEY)
      setCurrentUser(-1)
      return null
    }
    setCurrentUser(id)
    let json: string | null
    try {
      json = await call<string | null>(getCore().ngomaUser as CoreOp, id)
    } catch (e) {
      console.warn('Session non restaurée', e)
      localStorage.removeItem(SESSION_KEY)
      setCurrentUser(-1)
      return null
    }
    if (!json) {
      localStorage.removeItem(SESSION_KEY)
      setCurrentUser(-1)
      return null
    }
    const user = unwrap(json as unknown as User)
    this.me = user
    this.onUser(user.id)
    return user
  }

  private open(user: User, setUser = true): User {
    if (setUser) setCurrentUser(user.id)
    localStorage.setItem(SESSION_KEY, String(user.id))
    this.me = user
    this.onUser(user.id)
    this.listeners.emit()
    return user
  }

  async login(identifier: string, password: string): Promise<User> {
    // Le core inscrit l'utilisateur connecté dans le même bloc TGate que la vérification.
    const hash = await sha256(password)
    const user = unwrap(await call<User & { error?: string }>(getCore().ngomaLogin as CoreOp, identifier, hash))
    return this.open(user)
  }

  async register(name: string, identifier: string, password: string): Promise<User> {
    const hash = await sha256(password)
    const user = unwrap(
      await call<User & { error?: string }>(getCore().ngomaRegister as CoreOp, name, identifier, hash),
    )
    return this.open(user)
  }

  async logout(): Promise<void> {
    if (hasCore()) getCore().ngomaLogout()
    localStorage.removeItem(SESSION_KEY)
    this.me = null
    this.onUser(0)
    this.listeners.emit()
  }

  async users(query = ''): Promise<User[]> {
    if (!hasCore()) return []
    return unwrap(await call<User[]>(getCore().ngomaUsers as CoreOp, query))
  }

  async user(id: number): Promise<User | undefined> {
    if (!hasCore() || id <= 0) return undefined
    const user = await call<User | null | { error?: string }>(getCore().ngomaUser as CoreOp, id)
    // `ngomaUser` exige désormais une session : une erreur du core doit remonter, jamais être
    // retournée comme si c'était un utilisateur (l'ancien code renvoyait l'objet {"error":…}).
    if (user && typeof user === 'object' && 'error' in user) {
      throw new Error(messageOf(user.error ?? 'OPERATION_FAILED'))
    }
    return (user as User | null) ?? undefined
  }

  async updateProfile(patch: { name?: string; bio?: string }): Promise<User | null> {
    if (!hasCore()) return null
    const current = this.me ?? (await this.user(Number(localStorage.getItem(SESSION_KEY) ?? -1)))
    if (!current) return null
    const user = unwrap(
      await call<User & { error?: string }>(
        getCore().ngomaUpdateProfile as CoreOp,
        patch.name ?? current.name,
        patch.bio ?? current.bio ?? '',
      ),
    )
    this.me = user
    this.listeners.emit()
    return user
  }

  async deleteAccount(): Promise<void> {
    const c = getCore()
    unwrap(await call<{ ok: boolean } & { error?: string }>(c.ngomaDeleteAccount as CoreOp))
    localStorage.removeItem(SESSION_KEY)
    this.me = null
    this.onUser(0)
    this.listeners.emit()
  }
}

export class TModelerMessagingBridge implements MessagingBridge {
  private listeners = new Listeners()
  private c(): NGomaCore { return getCore() }

  subscribe = (listener: () => void) => this.listeners.subscribe(listener)

  /** Émet une fois l'écriture confirmée par le core (jamais avant). */
  private async write<T>(promise: Promise<T>): Promise<T> {
    const value = await promise
    this.listeners.emit()
    return value
  }

  async conversations(): Promise<Conversation[]> {
    return unwrap(await call<Conversation[]>(this.c().ngomaConversations as CoreOp))
  }

  async messages(conversationId: number): Promise<Message[]> {
    return unwrap(await call<Message[]>(this.c().ngomaMessages as CoreOp, conversationId))
  }

  async lastMessage(conversationId: number): Promise<Message | undefined> {
    const [convs, messages] = await Promise.all([this.conversations(), this.messages(conversationId)])
    const fromList = convs.find((c) => c.id === conversationId)?.last
    return fromList ?? [...messages].reverse().find((m) => !m.deleted)
  }

  async send(conversationId: number, text: string, opts?: { replyToId?: number; attachment?: File | string }): Promise<Message> {
    const replyToId = opts?.replyToId ?? -1
    const attachment = opts?.attachment
    let path = ''
    if (attachment instanceof File) {
      try {
        path = await stageFile(attachment)
      } catch (e) {
        // Ne jamais stocker un nom de fichier à la place d'un TFile inexistant,
        // ni créer un message vide quand la pièce jointe est le seul contenu.
        console.warn('Pièce jointe non enregistrée', e)
        if (!text.trim()) throw e
      }
    } else if (typeof attachment === 'string') {
      path = attachment
    }
    return this.write(
      call<Message & { error?: string }>(this.c().ngomaSend as CoreOp, conversationId, text, replyToId, path).then(unwrap),
    )
  }

  async edit(messageId: number, text: string): Promise<Message> {
    return this.write(
      call<Message & { error?: string }>(this.c().ngomaEditMessage as CoreOp, messageId, text).then(unwrap),
    )
  }

  async remove(messageId: number): Promise<Message> {
    return this.write(
      call<Message & { error?: string }>(this.c().ngomaDeleteMessage as CoreOp, messageId).then(unwrap),
    )
  }

  async react(messageId: number, emoji: string): Promise<Message> {
    return this.write(
      call<Message & { error?: string }>(this.c().ngomaReact as CoreOp, messageId, emoji).then(unwrap),
    )
  }

  async markRead(conversationId: number): Promise<void> {
    // Une erreur (conversation dont on n'est pas membre) doit remonter : pas de faux succès.
    unwrap(await call<{ ok: boolean } & { error?: string }>(this.c().ngomaMarkRead as CoreOp, conversationId))
  }

  private async flag(conversationId: number, name: string, value: boolean): Promise<void> {
    unwrap(await this.write(call<{ ok: boolean } & { error?: string }>(this.c().ngomaSetFlag as CoreOp, conversationId, name, value)))
  }

  setPinned(conversationId: number, value: boolean): Promise<void> { return this.flag(conversationId, 'pinned', value) }
  setMuted(conversationId: number, value: boolean): Promise<void> { return this.flag(conversationId, 'muted', value) }
  setArchived(conversationId: number, value: boolean): Promise<void> { return this.flag(conversationId, 'archived', value) }

  /** Avec un utilisateur : réutilise la conversation privée existante ou en crée une. Sinon : par titre. */
  async createConversation(title: string, user?: User): Promise<number> {
    const c = this.c()
    const res = user
      ? await call<{ id: number } & { error?: string }>(c.ngomaStartConversationWith as CoreOp, user.id)
      : await call<{ id: number } & { error?: string }>(c.ngomaCreateConversation as CoreOp, title)
    this.listeners.emit()
    return unwrap(res).id
  }

  /** Ajoute un membre ; le noyau vérifie que l'appelant participe déjà et que la cible existe. */
  async addParticipant(conversationId: number, userId: number): Promise<void> {
    unwrap(await this.write(
      call<{ ok: boolean } & { error?: string }>(this.c().ngomaAddParticipant as CoreOp, conversationId, userId),
    ))
  }
}

function hydrate(post: Post): Post {
  const value = mediaUrl(post.mediaUrl, post.mediaType)
  return value === post.mediaUrl ? post : { ...post, mediaUrl: value }
}

export class TModelerVideoBridge implements VideoBridge {
  private listeners = new Listeners()
  private c(): NGomaCore { return getCore() }

  subscribe = (listener: () => void) => this.listeners.subscribe(listener)

  private async write<T>(promise: Promise<T>): Promise<T> {
    const value = await promise
    this.listeners.emit()
    return value
  }

  /** Fil général : `ngomaPosts(0)`. */
  async posts(): Promise<Post[]> {
    return unwrap(await call<Post[]>(this.c().ngomaPosts as CoreOp, 0)).map(hydrate)
  }

  /** Publications d'un utilisateur : identifiant positif uniquement. */
  async userPosts(userId: number): Promise<Post[]> {
    if (!Number.isSafeInteger(userId) || userId <= 0) throw new Error('Identifiant utilisateur invalide.')
    return unwrap(await call<Post[]>(this.c().ngomaPosts as CoreOp, userId)).map(hydrate)
  }

  async publish(input: { caption: string; file?: File }): Promise<Post> {
    const c = this.c()
    let path = ''
    let kind = ''
    if (input.file) {
      kind = input.file.type.startsWith('image/') ? 'image' : 'video'
      try {
        path = await stageFile(input.file)
      } catch (e) {
        console.warn('Publication sans média', e)
        if (!input.caption.trim()) throw e
      }
    }
    const post = await this.write(
      call<Post & { error?: string }>(c.ngomaPublish as CoreOp, input.caption, path, kind).then(unwrap),
    )
    return hydrate(post)
  }

  async editPost(postId: number, caption: string): Promise<Post> {
    const post = await this.write(
      call<Post & { error?: string }>(this.c().ngomaEditPost as CoreOp, postId, caption).then(unwrap),
    )
    return hydrate(post)
  }

  async removePost(postId: number): Promise<Post | null> {
    await this.write(call<{ ok: boolean } & { error?: string }>(this.c().ngomaDeletePost as CoreOp, postId).then(unwrap))
    return null
  }

  async toggleLike(postId: number): Promise<Post> {
    const post = await this.write(
      call<Post & { error?: string }>(this.c().ngomaTogglePostLike as CoreOp, postId).then(unwrap),
    )
    return hydrate(post)
  }

  async comments(postId: number): Promise<PostComment[]> {
    return unwrap(await call<PostComment[]>(this.c().ngomaComments as CoreOp, postId))
  }

  async addComment(postId: number, text: string, parentId?: number): Promise<PostComment> {
    return this.write(
      call<PostComment & { error?: string }>(this.c().ngomaAddComment as CoreOp, postId, text, parentId ?? -1).then(unwrap),
    )
  }

  async editComment(commentId: number, text: string): Promise<PostComment> {
    return this.write(
      call<PostComment & { error?: string }>(this.c().ngomaEditComment as CoreOp, commentId, text).then(unwrap),
    )
  }

  async removeComment(commentId: number): Promise<PostComment> {
    return this.write(
      call<PostComment & { error?: string }>(this.c().ngomaDeleteComment as CoreOp, commentId).then(unwrap),
    )
  }

  async toggleCommentLike(commentId: number): Promise<PostComment> {
    return this.write(
      call<PostComment & { error?: string }>(this.c().ngomaToggleCommentLike as CoreOp, commentId).then(unwrap),
    )
  }
}
