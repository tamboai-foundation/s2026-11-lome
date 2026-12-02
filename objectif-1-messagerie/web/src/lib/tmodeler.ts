// Implémentations TModeler des trois ponts UI. Toutes les données viennent du core Kotlin/Wasm.
import { getCore, hasCore, type NGomaCore } from './tm'
import type { AccountBridge, Conversation, Message, MessagingBridge, Post, PostComment, User, VideoBridge } from './types'

const SESSION_KEY = 'ngoma_user_id'
const CHUNK_BYTES = 48 * 1024

function parse<T>(json: string): T {
  try {
    const value = JSON.parse(json) as T & { error?: string }
    if (value && value.error) throw new Error(messageOf(value.error))
    return value
  } catch (e) {
    if (e instanceof Error && !/Unexpected token|JSON/.test(e.message)) throw e
    throw new Error('Réponse TModeler invalide')
  }
}

function messageOf(code: string): string {
  const messages: Record<string, string> = {
    IDENTIFIER_REQUIRED: "L'identifiant est obligatoire.",
    IDENTIFIER_EXISTS: 'Cet identifiant est déjà utilisé.',
    USER_NOT_FOUND: 'Utilisateur introuvable.',
    BAD_PASSWORD: 'Mot de passe incorrect.',
    NO_CURRENT_USER: 'Connectez-vous avant de continuer.',
    CONVERSATION_NOT_FOUND: 'Conversation introuvable.',
  }
  return messages[code] ?? code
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

/** Écrit un `File` dans le système de fichiers virtuel TModeler, par morceaux base64. */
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

export class TModelerAccountBridge implements AccountBridge {
  private listeners = new Listeners()
  private me: User | null = null

  constructor(private readonly onUser: (id: number) => void) {}

  subscribe = (listener: () => void) => this.listeners.subscribe(listener)

  async restoreSession(): Promise<User | null> {
    const c = getCore()
    const raw = localStorage.getItem(SESSION_KEY)
    if (!raw) return null
    const id = Number(raw)
    if (!Number.isFinite(id)) {
      localStorage.removeItem(SESSION_KEY)
      c.ngomaSetCurrentUser(-1)
      return null
    }
    c.ngomaSetCurrentUser(id)
    const json = c.ngomaUser(id)
    if (!json) {
      localStorage.removeItem(SESSION_KEY)
      c.ngomaSetCurrentUser(-1)
      return null
    }
    const user = parse<User>(json)
    this.me = user
    this.onUser(user.id)
    return user
  }

  private async open(json: string): Promise<User> {
    const user = parse<User>(json)
    localStorage.setItem(SESSION_KEY, String(user.id))
    this.me = user
    this.onUser(user.id)
    this.listeners.emit()
    return user
  }

  async login(identifier: string, password: string): Promise<User> {
    return this.open(getCore().ngomaLogin(identifier, await sha256(password)))
  }

  async register(name: string, identifier: string, password: string): Promise<User> {
    return this.open(getCore().ngomaRegister(name, identifier, await sha256(password)))
  }

  async logout(): Promise<void> {
    getCore().ngomaLogout()
    localStorage.removeItem(SESSION_KEY)
    this.me = null
    this.onUser(-1)
    this.listeners.emit()
  }

  users(query = ''): User[] {
    if (!hasCore()) return []
    return parse<User[]>(getCore().ngomaUsers(query))
  }

  user(id: number): User | undefined {
    if (!hasCore() || id <= 0) return undefined
    const json = getCore().ngomaUser(id)
    return json ? parse<User>(json) : undefined
  }

  updateProfile(patch: { name?: string; bio?: string }): void {
    if (!hasCore()) return
    const current: User = this.me ?? this.user(Number(localStorage.getItem(SESSION_KEY) ?? -1)) ?? { id: -1, name: '' }
    const json = getCore().ngomaUpdateProfile(patch.name ?? current.name, patch.bio ?? current.bio ?? '')
    this.me = parse<User>(json)
    this.listeners.emit()
  }

  async deleteAccount(): Promise<void> {
    getCore().ngomaDeleteAccount()
    localStorage.removeItem(SESSION_KEY)
    this.me = null
    this.onUser(-1)
    this.listeners.emit()
  }
}

export class TModelerMessagingBridge implements MessagingBridge {
  private listeners = new Listeners()
  private c(): NGomaCore { return getCore() }

  subscribe = (listener: () => void) => this.listeners.subscribe(listener)

  conversations(): Conversation[] {
    return parse<Conversation[]>(this.c().ngomaConversations())
  }

  messages(conversationId: number): Message[] {
    return parse<Message[]>(this.c().ngomaMessages(conversationId))
  }

  lastMessage(conversationId: number): Message | undefined {
    return this.conversations().find((c) => c.id === conversationId)?.last
      ?? [...this.messages(conversationId)].reverse().find((m) => !m.deleted)
  }

  send(conversationId: number, text: string, opts?: { replyToId?: number; attachment?: File | string }): void {
    const c = this.c()
    const replyToId = opts?.replyToId ?? -1
    const attachment = opts?.attachment
    const finish = (value: string) => {
      c.ngomaSend(conversationId, text, replyToId, value)
      this.listeners.emit()
    }
    if (attachment instanceof File) {
      void stageFile(attachment).then(finish).catch((e: unknown) => {
        // Ne jamais stocker un nom de fichier à la place d'un TFile inexistant,
        // ni créer un message vide quand la pièce jointe est le seul contenu.
        console.warn('Pièce jointe non enregistrée', e)
        if (text.trim()) finish('')
      })
      return
    }
    finish(attachment ?? '')
  }

  edit(messageId: number, text: string): void {
    this.c().ngomaEditMessage(messageId, text)
    this.listeners.emit()
  }

  remove(messageId: number): void {
    this.c().ngomaDeleteMessage(messageId)
    this.listeners.emit()
  }

  react(messageId: number, emoji: string): void {
    this.c().ngomaReact(messageId, emoji)
    this.listeners.emit()
  }

  markRead(conversationId: number): void {
    this.c().ngomaMarkRead(conversationId)
    this.listeners.emit()
  }

  private flag(conversationId: number, name: string, value: boolean) {
    this.c().ngomaSetFlag(conversationId, name, value)
    this.listeners.emit()
  }

  setPinned(conversationId: number, value: boolean): void { this.flag(conversationId, 'pinned', value) }
  setMuted(conversationId: number, value: boolean): void { this.flag(conversationId, 'muted', value) }
  setArchived(conversationId: number, value: boolean): void { this.flag(conversationId, 'archived', value) }

  createConversation(title: string): number {
    const c = this.c()
    const match = c.ngomaUsers(title.trim()).startsWith('[')
      ? parse<User[]>(c.ngomaUsers(title.trim())).find((u) => u.name === title.trim())
      : undefined
    const id = match ? c.ngomaStartConversationWith(match.id) : c.ngomaCreateConversation(title)
    this.listeners.emit()
    return id
  }
}

function hydrate(post: Post): Post {
  const mediaUrlValue = mediaUrl(post.mediaUrl, post.mediaType)
  return mediaUrlValue === post.mediaUrl ? post : { ...post, mediaUrl: mediaUrlValue }
}

export class TModelerVideoBridge implements VideoBridge {
  private listeners = new Listeners()
  private c(): NGomaCore { return getCore() }

  subscribe = (listener: () => void) => this.listeners.subscribe(listener)

  posts(): Post[] {
    return parse<Post[]>(this.c().ngomaPosts(-1)).map(hydrate)
  }

  userPosts(userId: number): Post[] {
    return parse<Post[]>(this.c().ngomaPosts(userId)).map(hydrate)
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
      }
    }
    const post = hydrate(parse<Post>(c.ngomaPublish(input.caption, path, kind)))
    this.listeners.emit()
    return post
  }

  editPost(postId: number, caption: string): void {
    this.c().ngomaEditPost(postId, caption)
    this.listeners.emit()
  }

  removePost(postId: number): void {
    this.c().ngomaDeletePost(postId)
    this.listeners.emit()
  }

  toggleLike(postId: number): void {
    this.c().ngomaTogglePostLike(postId)
    this.listeners.emit()
  }

  comments(postId: number): PostComment[] {
    return parse<PostComment[]>(this.c().ngomaComments(postId))
  }

  addComment(postId: number, text: string, parentId?: number): void {
    this.c().ngomaAddComment(postId, text, parentId ?? -1)
    this.listeners.emit()
  }

  editComment(commentId: number, text: string): void {
    this.c().ngomaEditComment(commentId, text)
    this.listeners.emit()
  }

  removeComment(commentId: number): void {
    this.c().ngomaDeleteComment(commentId)
    this.listeners.emit()
  }

  toggleCommentLike(commentId: number): void {
    this.c().ngomaToggleCommentLike(commentId)
    this.listeners.emit()
  }
}
