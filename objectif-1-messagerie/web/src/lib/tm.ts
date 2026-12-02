// Chargement du core Kotlin/Wasm (TModeler) et contrat d'exports NGoma.
// Le core est construit par `npm run core:build` puis copié par `npm run sync:core` dans src/core.
import { DB_NAME } from './config'

export type NGomaCore = {
  ngomaInit(dbName: string): boolean
  ngomaSetCurrentUser(id: number): void
  ngomaCurrentUserId(): number
  ngomaRegister(name: string, identifier: string, passwordHash: string): string
  ngomaLogin(identifier: string, passwordHash: string): string
  ngomaLogout(): void
  ngomaUsers(query: string): string
  ngomaUser(id: number): string
  ngomaUpdateProfile(name: string, bio: string): string
  ngomaDeleteAccount(): boolean
  ngomaConversations(): string
  ngomaMessages(conversationId: number): string
  ngomaSend(conversationId: number, text: string, replyToId: number, attachment: string): string
  ngomaEditMessage(messageId: number, text: string): boolean
  ngomaDeleteMessage(messageId: number): boolean
  ngomaReact(messageId: number, emoji: string): boolean
  ngomaMarkRead(conversationId: number): void
  ngomaSetFlag(conversationId: number, flag: string, value: boolean): void
  ngomaCreateConversation(title: string): number
  ngomaStartConversationWith(userId: number): number
  ngomaPosts(userId: number): string
  ngomaPublish(caption: string, mediaPath: string, mediaType: string): string
  ngomaEditPost(postId: number, caption: string): boolean
  ngomaDeletePost(postId: number): boolean
  ngomaTogglePostLike(postId: number): void
  ngomaComments(postId: number): string
  ngomaAddComment(postId: number, text: string, parentId: number): void
  ngomaEditComment(commentId: number, text: string): boolean
  ngomaDeleteComment(commentId: number): boolean
  ngomaToggleCommentLike(commentId: number): void
  ngomaStageFile(path: string, base64: string, append: boolean): boolean
  ngomaReadFileBase64(path: string): string
  ngomaDiscardFile(path: string): boolean
  ngomaFileExists(path: string): boolean
  ngomaCreateNote(title: string, content: string): number
  ngomaNoteCount(): number
}

let core: NGomaCore | null = null
let coreError = ''

export async function startTModeler(): Promise<boolean> {
  try {
    const load = Object.values(import.meta.glob<{ default?: unknown }>('../core/ngoma-core-web-wasm-js.mjs'))[0]
    if (!load) {
      coreError = 'Bundle du core introuvable'
      return false
    }
    const mod = await load()
    const c = (mod.default ?? mod) as NGomaCore
    if (!c.ngomaInit(DB_NAME)) {
      coreError = 'Initialisation TModeler refusée'
      return false
    }
    core = c
    coreError = ''
    return true
  } catch (e) {
    coreError = e instanceof Error ? e.message : String(e)
    console.warn('Core TModeler indisponible :', e)
    return false
  }
}

export function lastCoreError(): string {
  return coreError
}

export function getCore(): NGomaCore {
  if (!core) throw new Error('TModeler core non initialisé')
  return core
}

export function hasCore(): boolean {
  return core != null
}

export function noteCount(): number | null {
  return core ? core.ngomaNoteCount() : null
}

export function createNote(title: string, content: string): boolean {
  if (!core) return false
  core.ngomaCreateNote(title, content)
  return true
}
