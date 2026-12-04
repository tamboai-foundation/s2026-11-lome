import { hasCore, isDemoMode, lastCoreError } from './tm'
import { AccountBridgeMock, MessagingBridgeMock, VideoBridgeMock } from './mock'
import { TModelerAccountBridge, TModelerMessagingBridge, TModelerVideoBridge } from './tmodeler'
import type {
  AccountBridge, Conversation, MessagingBridge, Message, Post, PostComment, User, VideoBridge,
} from './types'

/**
 * Identifiant de l'utilisateur connecté (live binding ESM : importé par les composants).
 * `0` = personne n'est connecté. On ne retombe JAMAIS sur un utilisateur existant (ancien `ME = 1`,
 * qui attribuait les écritures faites hors session au premier compte venu).
 */
export let ME = 0
function setMe(id: number) {
  ME = Number.isFinite(id) && id > 0 ? id : 0
}

const mockAccount = new AccountBridgeMock()
const mockMessaging = new MessagingBridgeMock()
const mockVideo = new VideoBridgeMock()

const coreAccount = new TModelerAccountBridge(setMe)
const coreMessaging = new TModelerMessagingBridge()
const coreVideo = new TModelerVideoBridge()

/**
 * Aiguillage explicite des modes.
 * - **core** : le noyau TModeler est chargé → implémentations réelles, seules acceptables pour F1-16 ;
 * - **démo** : mocks, UNIQUEMENT si `?demo` / `VITE_NGOMA_MODE=demo` a été demandé explicitement ;
 * - **hors** : ni noyau ni démo (échec du démarrage). Les lectures renvoient du vide et les écritures
 *   lèvent une erreur explicite : on ne remplace JAMAIS une écriture réelle par une écriture mock.
 */
function impls() {
  if (hasCore()) return { account: coreAccount, messaging: coreMessaging, video: coreVideo }
  if (isDemoMode()) return { account: mockAccount, messaging: mockMessaging, video: mockVideo }
  return { account: coreAccount, messaging: coreMessaging, video: coreVideo }
}

/** Message lisible du mode « hors » : TModeler n'est pas chargé et la démo n'a pas été demandée. */
export function noCoreMessage(): string {
  const reason = lastCoreError()
  return `TModeler n'est pas disponible${reason ? ` (${reason})` : ''}. `
    + "Aucune écriture n'est enregistrée. Rechargez la page ou vérifiez le build du core."
}

/** Refuse une écriture non persistable : jamais un faux succès en mémoire. */
function requireWritable(): void {
  if (!hasCore() && !isDemoMode()) throw new Error(noCoreMessage())
}

// ---------------------------------------------------------------------------------------------
// Cache « dernière valeur connue ».
//
// Les lectures du core sont asynchrones : `TGate.data` est différé. Pour que React puisse peindre
// tout de suite, chaque lecture renvoie la dernière valeur connue et lance la lecture réelle en
// arrière-plan ; quand elle arrive, les abonnés sont notifiés et l'écran se met à jour.
// Aucune écriture n'émet d'événement : on ne notifie qu'après confirmation du core (voir `write`).
// ---------------------------------------------------------------------------------------------

class ReadCache<T> {
  private store = new Map<string, Snapshot<T>>()
  private pending = new Set<string>()
  private listeners = new Set<() => void>()

  constructor(private readonly empty: T, private readonly load: (key: string) => Promise<T>) {}

  /**
   * Dernière valeur connue. Une lecture ne DÉCLENCHE le chargement que si la clé n'est pas encore
   * connue : sinon chaque rendu relancerait une lecture, dont la réponse provoquerait un nouveau
   * rendu… et une boucle infinie qui fige le fil principal. Les mises à jour viennent de `refresh()`
   * (après une écriture confirmée, une connexion, ou un événement du core).
   */
  read(key = ''): T {
    if (!this.store.has(key)) this.refresh(key)
    return this.store.get(key)?.value ?? this.empty
  }

  refresh(key = '') {
    if (this.pending.has(key)) return
    this.pending.add(key)
    void this.load(key)
      .catch((e: unknown) => {
        // Une lecture refusée (droits, session) ne remplace pas la valeur connue par du vide.
        this.failed = e
        this.pending.delete(key)
        this.emit()
        return undefined
      })
      .then((value) => {
        this.pending.delete(key)
        if (value === undefined) return
        this.failed = null
        this.store.set(key, { value })
        this.emit()
      })
  }

  /** Dernière erreur de lecture, exposée pour l'interface (jamais ignorée en silence). */
  failed: unknown = null

  /** Clés déjà chargées (pour rafraîchir ce que l'écran affiche après une écriture). */
  keys(): string[] {
    return [...this.store.keys()]
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /**
   * Vide le cache (connexion, déconnexion, changement d'utilisateur).
   * Les lectures en cours sont laissées tranquilles : elles se termineront et rempliront le store avec
   * les données de la NOUVELLE session (le core a déjà changé d'identité). Vider `pending` ici
   * permettrait à l'écran de relancer sans cesse des lectures déjà en cours, en boucle.
   */
  clear() {
    this.store.clear()
    this.emit()
  }

  private emit() {
    this.listeners.forEach((l) => l())
  }
}

type Snapshot<T> = { value: T }

// --- comptes ---------------------------------------------------------------------------------

const accountListeners = new Set<() => void>()
function emitAccount() { accountListeners.forEach((l) => l()) }

const usersCache = new ReadCache<User[]>([], (key) => impls().account.users(key.replace(/^q:/, '')))
const userCache = new ReadCache<User | undefined>(undefined, async (key) => impls().account.user(Number(key)))

export const accountBridge: AccountBridge = {
  subscribe(listener) {
    // Le basculement mock → core peut arriver après le premier rendu : on écoute les deux.
    const offA = mockAccount.subscribe(listener)
    const offB = coreAccount.subscribe(listener)
    const offCache = usersCache.subscribe(listener)
    const offUser = userCache.subscribe(listener)
    accountListeners.add(listener)
    return () => { offA(); offB(); offCache(); offUser(); accountListeners.delete(listener) }
  },

  async restoreSession() {
    let user: User | null = null
    try {
      user = await impls().account.restoreSession()
    } finally {
      // Aucune session ⇒ identité nul (0). Une restauration échouée ne doit pas laisser de cache.
      setMe(user?.id ?? 0)
      usersCache.clear()
      userCache.clear()
      convsCache.clear()
      messagesCache.clear()
    }
    return user
  },

  async login(identifier, password) {
    const user = await impls().account.login(identifier, password)
    setMe(user.id)
    usersCache.clear()
    userCache.clear()
    // Le shell lit conversations() dès la connexion : ce cache a pu être rempli par la session
    // précédente et doit repartir à vide. Messages et profils aussi (ancienne identité).
    convsCache.clear()
    messagesCache.clear()
    return user
  },

  async register(name, identifier, password) {
    const user = await impls().account.register(name, identifier, password)
    setMe(user.id)
    usersCache.clear()
    userCache.clear()
    convsCache.clear()
    messagesCache.clear()
    return user
  },

  async logout() {
    await impls().account.logout()
    setMe(0)
    signOut()
  },

  users(query = ''): Promise<User[]> {
    return Promise.resolve(usersCache.read(`q:${query}`))
  },

  user(id: number): Promise<User | undefined> {
    return Promise.resolve(userCache.read(String(id)))
  },

  async updateProfile(patch) {
    const user = await impls().account.updateProfile(patch)
    usersCache.clear()
    if (user) userCache.refresh(String(user.id))
    return user
  },

  async deleteAccount() {
    await impls().account.deleteAccount()
    setMe(0)
    signOut()
  },
}

/** Vide tous les caches de session : aucune donnée d'ancienne identité ne doit rester affichée. */
function signOut() {
  usersCache.clear()
  userCache.clear()
  convsCache.clear()
  messagesCache.clear()
  postsCache.clear()
  userPostsCache.clear()
  commentsCache.clear()
  emitAccount()
}

// --- messagerie ------------------------------------------------------------------------------

const messagingListeners = new Set<() => void>()

const convsCache = new ReadCache<Conversation[]>([], () => impls().messaging.conversations())
const messagesCache = new ReadCache<Message[]>([], (key) => impls().messaging.messages(Number(key)))

function refreshMessaging() {
  convsCache.refresh()
  // Quand on change de compte, les messages des conversations changent AUSSI (droits, non-lus).
  // Les rafraîchir évite d'afficher le fil de l'utilisateur précédent.
  for (const id of messagesCache.keys()) messagesCache.refresh(id)
}

function messagingSubscribe(listener: () => void) {
  const offA = mockMessaging.subscribe(listener)
  const offB = coreMessaging.subscribe(() => {
    refreshMessaging()
    listener()
  })
  const offCache = convsCache.subscribe(listener)
  const offMessages = messagesCache.subscribe(listener)
  messagingListeners.add(listener)
  return () => {
    offA(); offB(); offCache(); offMessages()
    messagingListeners.delete(listener)
  }
}

/** Écriture : on attend la confirmation du core, PUIS on rafraîchit et on notifie. */
async function messagingWrite<T>(op: () => Promise<T>): Promise<T> {
  requireWritable()
  const value = await op()
  refreshMessaging()
  for (const id of messagesCache.keys()) messagesCache.refresh(id)
  return value
}

export const messagingBridge: MessagingBridge = {
  subscribe: messagingSubscribe,

  conversations: () => Promise.resolve(convsCache.read()),

  messages: (conversationId) => Promise.resolve(messagesCache.read(String(conversationId))),

  lastMessage(conversationId) {
    const fromList = convsCache.read().find((c) => c.id === conversationId)?.last
    if (fromList) return Promise.resolve(fromList)
    return Promise.resolve([...messagesCache.read(String(conversationId))].reverse().find((m) => !m.deleted))
  },

  send: (conversationId, text, opts) => messagingWrite(() => impls().messaging.send(conversationId, text, opts)),
  edit: (messageId, text) => messagingWrite(() => impls().messaging.edit(messageId, text)),
  remove: (messageId) => messagingWrite(() => impls().messaging.remove(messageId)),
  react: (messageId, emoji) => messagingWrite(() => impls().messaging.react(messageId, emoji)),
  markRead: (conversationId) => messagingWrite(() => impls().messaging.markRead(conversationId)),
  setPinned: (conversationId, value) => messagingWrite(() => impls().messaging.setPinned(conversationId, value)),
  setMuted: (conversationId, value) => messagingWrite(() => impls().messaging.setMuted(conversationId, value)),
  setArchived: (conversationId, value) => messagingWrite(() => impls().messaging.setArchived(conversationId, value)),
  createConversation: (title, user) => messagingWrite(() => impls().messaging.createConversation(title, user)),
  addParticipant: (conversationId, userId) => messagingWrite(() => impls().messaging.addParticipant(conversationId, userId)),
}

// --- publications ----------------------------------------------------------------------------

const postsCache = new ReadCache<Post[]>([], () => impls().video.posts())
const userPostsCache = new ReadCache<Post[]>([], (key) => impls().video.userPosts(Number(key)))
const commentsCache = new ReadCache<PostComment[]>([], (key) => impls().video.comments(Number(key)))

function refreshVideo() {
  postsCache.refresh()
  for (const id of userPostsCache.keys()) userPostsCache.refresh(id)
  for (const id of commentsCache.keys()) commentsCache.refresh(id)
}

async function videoWrite<T>(op: () => Promise<T>): Promise<T> {
  requireWritable()
  const value = await op()
  refreshVideo()
  return value
}

export const videoBridge: VideoBridge = {
  subscribe(listener) {
    const offA = mockVideo.subscribe(listener)
    const offB = coreVideo.subscribe(() => {
      refreshVideo()
      listener()
    })
    const offC = postsCache.subscribe(listener)
    const offD = userPostsCache.subscribe(listener)
    const offE = commentsCache.subscribe(listener)
    return () => { offA(); offB(); offC(); offD(); offE() }
  },

  posts: () => Promise.resolve(postsCache.read()),
  userPosts: (userId) => Promise.resolve(userPostsCache.read(String(userId))),

  publish: (input) => videoWrite(() => impls().video.publish(input)),
  editPost: (postId, caption) => videoWrite(() => impls().video.editPost(postId, caption)),
  removePost: (postId) => videoWrite(() => impls().video.removePost(postId)),
  toggleLike: (postId) => videoWrite(() => impls().video.toggleLike(postId)),
  comments: (postId) => Promise.resolve(commentsCache.read(String(postId))),
  addComment: (postId, text, parentId) =>
    videoWrite(() => impls().video.addComment(postId, text, parentId).then((c) => {
      commentsCache.refresh(String(postId))
      return c
    })),
  editComment: (commentId, text) => videoWrite(() => impls().video.editComment(commentId, text)),
  removeComment: (commentId) => videoWrite(() => impls().video.removeComment(commentId)),
  toggleCommentLike: (commentId) => videoWrite(() => impls().video.toggleCommentLike(commentId)),
}

export * from './types'

/**
 * Lectures synchrones pour le rendu React.
 * Les ponts ci-dessus renvoient des Promises (contrat TGate) ; pour peindre sans attendre, l'interface
 * lit la dernière valeur connue pendant que la lecture réelle se fait en arrière-plan.
 * Les écritures, elles, passent toujours par les méthodes asynchrones des ponts.
 */
export const live = {
  account: {
    users: (query = '') => usersCache.read(`q:${query}`),
    user: (id: number) => userCache.read(String(id)),
  },
  messaging: {
    conversations: () => convsCache.read(),
    messages: (conversationId: number) => messagesCache.read(String(conversationId)),
    lastMessage: (conversationId: number) =>
      convsCache.read().find((c) => c.id === conversationId)?.last
      ?? [...messagesCache.read(String(conversationId))].reverse().find((m) => !m.deleted),
  },
  video: {
    posts: () => postsCache.read(),
    userPosts: (userId: number) => userPostsCache.read(String(userId)),
    comments: (postId: number) => commentsCache.read(String(postId)),
    commentCount: (postId: number) => commentsCache.read(String(postId)).filter((c) => !c.deleted).length,
  },
}
