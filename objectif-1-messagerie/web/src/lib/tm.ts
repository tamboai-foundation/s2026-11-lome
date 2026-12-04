// Chargement du core Kotlin/Wasm (TModeler) et contrat d'exports NGoma.
// Le core est construit par `npm run core:build` puis copié par `npm run sync:core` dans src/core.
//
// Contrat : chaque opération qui lit ou écrit des données reçoit un callback `(String) -> Unit`.
// Le core appelle ce callback UNE seule fois, depuis un bloc TGate.data (exécution différée), avec
// le résultat JSON ou {"error":"CODE"}. La fonction `call` ci-dessous transforme ce callback en
// Promise, seule forme utilisée par les ponts TypeScript.
import { DB_NAME } from './config'

type Done = (json: string) => void

/** Signature commune des exports asynchrones du core. */
export type CoreOp = (...args: [...unknown[], Done]) => void

export type NGomaCore = {
  ngomaInit(dbName: string): boolean
  ngomaSetCurrentUser(id: number): void
  ngomaCurrentUserId(): number
  ngomaRegister(name: string, identifier: string, passwordHash: string, done: Done): void
  ngomaLogin(identifier: string, passwordHash: string, done: Done): void
  ngomaLogout(): void
  ngomaUsers(query: string, done: Done): void
  ngomaUser(id: number, done: Done): void
  ngomaUpdateProfile(name: string, bio: string, done: Done): void
  ngomaDeleteAccount(done: Done): void
  ngomaConversations(done: Done): void
  ngomaMessages(conversationId: number, done: Done): void
  ngomaSend(conversationId: number, text: string, replyToId: number, attachment: string, done: Done): void
  ngomaEditMessage(messageId: number, text: string, done: Done): void
  ngomaDeleteMessage(messageId: number, done: Done): void
  ngomaReact(messageId: number, emoji: string, done: Done): void
  ngomaMarkRead(conversationId: number, done: Done): void
  ngomaSetFlag(conversationId: number, flag: string, value: boolean, done: Done): void
  ngomaCreateConversation(title: string, done: Done): void
  ngomaStartConversationWith(userId: number, done: Done): void
  ngomaAddParticipant(conversationId: number, userId: number, done: Done): void
  ngomaPosts(userId: number, done: Done): void
  ngomaPublish(caption: string, mediaPath: string, mediaType: string, done: Done): void
  ngomaEditPost(postId: number, caption: string, done: Done): void
  ngomaDeletePost(postId: number, done: Done): void
  ngomaTogglePostLike(postId: number, done: Done): void
  ngomaComments(postId: number, done: Done): void
  ngomaAddComment(postId: number, text: string, parentId: number, done: Done): void
  ngomaEditComment(commentId: number, text: string, done: Done): void
  ngomaDeleteComment(commentId: number, done: Done): void
  ngomaToggleCommentLike(commentId: number, done: Done): void
  // Le système de fichiers virtuel TModeler n'est pas la base : ces appels restent synchrones.
  ngomaStageFile(path: string, base64: string, append: boolean): boolean
  ngomaReadFileBase64(path: string): string
  ngomaDiscardFile(path: string): boolean
  ngomaFileExists(path: string): boolean
  ngomaCreateNote(title: string, content: string, done: Done): void
  ngomaNoteCount(done: Done): void
}

let core: NGomaCore | null = null
let coreError = ''

/**
 * Pourquoi le core n'est pas là. L'interface s'en sert pour afficher un état clair : une erreur
 * de démarrage TModeler ne doit JAMAIS ressembler à une application qui fonctionne.
 */
export type CoreFailure =
  | 'BUNDLE_MISSING'
  | 'INIT_REFUSED'
  | 'LOAD_FAILED'
  | 'DEMO_MODE'

let coreFailure: CoreFailure | null = null

/**
 * En mode démo, les ponts utilisent des données fictives. Ce mode n'est actif que s'il a été
 * demandé explicitement (`?demo` dans l'URL ou `VITE_NGOMA_MODE=demo`) ; il ne s'active jamais
 * tout seul en repli.
 */
let demo = false

export function isDemoRequested(): boolean {
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('demo')) return true
  try {
    return import.meta.env?.VITE_NGOMA_MODE === 'demo'
  } catch {
    return false
  }
}

export function coreFailureReason(): CoreFailure | null {
  return coreFailure
}

export function isDemoMode(): boolean {
  return demo
}

export async function startTModeler(): Promise<boolean> {
  demo = isDemoRequested()
  if (demo) {
    coreFailure = 'DEMO_MODE'
    coreError = 'Mode démo demandé explicitement (données fictives, non persistées dans TModeler)'
    return false
  }
  try {
    const load = Object.values(import.meta.glob<{ default?: unknown }>('../core/ngoma-core-web-wasm-js.mjs'))[0]
    if (!load) {
      coreFailure = 'BUNDLE_MISSING'
      coreError = 'Bundle du core introuvable (npm run core:build puis npm run sync:core)'
      return false
    }
    const mod = await load()
    const c = (mod.default ?? mod) as NGomaCore
    if (!c.ngomaInit(DB_NAME)) {
      coreFailure = 'INIT_REFUSED'
      coreError = 'Initialisation TModeler refusée'
      return false
    }
    core = c
    coreError = ''
    coreFailure = null
    return true
  } catch (e) {
    coreFailure = 'LOAD_FAILED'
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

/**
 * Appelle un export asynchrone du core et attend son callback.
 * `TGate.data` étant différé, le résultat n'arrive jamais de façon synchrone : d'où la Promise.
 */
export function call<T>(op: CoreOp, ...args: unknown[]): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false
    try {
      op(...args, (json: string) => {
        if (settled) return
        settled = true
        try {
          resolve(JSON.parse(json) as T)
        } catch {
          reject(new Error('Réponse TModeler invalide'))
        }
      })
    } catch (e) {
      settled = true
      reject(e instanceof Error ? e : new Error(String(e)))
    }
  })
}

export async function noteCount(): Promise<number | null> {
  if (!core) return null
  const res = await call<{ count: number }>(core.ngomaNoteCount as CoreOp)
  return res.count
}

export async function createNote(title: string, content: string): Promise<boolean> {
  if (!core) return false
  await call<{ id: number }>(core.ngomaCreateNote as CoreOp, title, content)
  return true
}
