import { hasCore } from './tm'
import { AccountBridgeMock, MessagingBridgeMock, VideoBridgeMock } from './mock'
import { TModelerAccountBridge, TModelerMessagingBridge, TModelerVideoBridge } from './tmodeler'
import type {
  AccountBridge, Conversation, MessagingBridge, Message, Post, PostComment, User, VideoBridge,
} from './types'

/** Identifiant de l'utilisateur connecté (live binding ESM : importé par les composants). */
export let ME = 1
function setMe(id: number) {
  ME = id > 0 ? id : 1
}

const mockAccount = new AccountBridgeMock()
const mockMessaging = new MessagingBridgeMock()
const mockVideo = new VideoBridgeMock()

const coreAccount = new TModelerAccountBridge(setMe)
const coreMessaging = new TModelerMessagingBridge()
const coreVideo = new TModelerVideoBridge()

// Si le core TModeler n'a pas pu démarrer, l'application continue avec les mocks.
const impl = {
  account: () => (hasCore() ? coreAccount : mockAccount),
  messaging: () => (hasCore() ? coreMessaging : mockMessaging),
  video: () => (hasCore() ? coreVideo : mockVideo),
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

  read(key = ''): T {
    this.refresh(key)
    return this.store.get(key)?.value ?? this.empty
  }

  refresh(key = '') {
    if (this.pending.has(key)) return
    this.pending.add(key)
    void this.load(key)
      .catch((e: unknown) => {
        console.warn('Lecture NGoma impossible', e)
        return undefined
      })
      .then((value) => {
        this.pending.delete(key)
        if (value === undefined) return
        this.store.set(key, { value })
        this.emit()
      })
  }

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
   * Une lecture déjà lancée n'est pas jetée : c'est souvent celle du premier rendu du shell,
   * faite avant l'abonnement de React. La jeter laisserait l'écran vide jusqu'au rechargement.
   */
  clear() {
    this.store.clear()
    this.pending.clear()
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

const usersCache = new ReadCache<User[]>([], (key) => impl.account().users(key.replace(/^q:/, '')))
const userCache = new ReadCache<User | undefined>(undefined, async (key) => impl.account().user(Number(key)))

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
    const user = await impl.account().restoreSession()
    setMe(user?.id ?? 1)
    usersCache.clear()
    convsCache.clear()
    return user
  },

  async login(identifier, password) {
    const user = await impl.account().login(identifier, password)
    setMe(user.id)
    usersCache.clear()
    // Le shell lit conversations() dès la connexion : ce cache a pu être rempli par la session
    // précédente (ou par les mocks avant le démarrage du core) et doit repartir à vide.
    convsCache.clear()
    return user
  },

  async register(name, identifier, password) {
    const user = await impl.account().register(name, identifier, password)
    setMe(user.id)
    usersCache.clear()
    convsCache.clear()
    return user
  },

  async logout() {
    await impl.account().logout()
    setMe(1)
    usersCache.clear()
    convsCache.clear()
  },

  users(query = ''): Promise<User[]> {
    return Promise.resolve(usersCache.read(`q:${query}`))
  },

  user(id: number): Promise<User | undefined> {
    return Promise.resolve(userCache.read(String(id)))
  },

  async updateProfile(patch) {
    const user = await impl.account().updateProfile(patch)
    usersCache.clear()
    if (user) userCache.refresh(String(user.id))
    return user
  },

  async deleteAccount() {
    await impl.account().deleteAccount()
    setMe(1)
    usersCache.clear()
    emitAccount()
  },
}

// --- messagerie ------------------------------------------------------------------------------

const messagingListeners = new Set<() => void>()

const convsCache = new ReadCache<Conversation[]>([], () => impl.messaging().conversations())
const messagesCache = new ReadCache<Message[]>([], (key) => impl.messaging().messages(Number(key)))

function refreshMessaging() {
  convsCache.refresh()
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
async function messagingWrite<T>(op: Promise<T>): Promise<T> {
  const value = await op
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

  send: (conversationId, text, opts) => messagingWrite(impl.messaging().send(conversationId, text, opts)),
  edit: (messageId, text) => messagingWrite(impl.messaging().edit(messageId, text)),
  remove: (messageId) => messagingWrite(impl.messaging().remove(messageId)),
  react: (messageId, emoji) => messagingWrite(impl.messaging().react(messageId, emoji)),
  markRead: (conversationId) => messagingWrite(impl.messaging().markRead(conversationId)),
  setPinned: (conversationId, value) => messagingWrite(impl.messaging().setPinned(conversationId, value)),
  setMuted: (conversationId, value) => messagingWrite(impl.messaging().setMuted(conversationId, value)),
  setArchived: (conversationId, value) => messagingWrite(impl.messaging().setArchived(conversationId, value)),
  createConversation: (title, user) => messagingWrite(impl.messaging().createConversation(title, user)),
}

// --- publications ----------------------------------------------------------------------------

const postsCache = new ReadCache<Post[]>([], () => impl.video().posts())
const userPostsCache = new ReadCache<Post[]>([], (key) => impl.video().userPosts(Number(key)))
const commentsCache = new ReadCache<PostComment[]>([], (key) => impl.video().comments(Number(key)))

function refreshVideo() {
  postsCache.refresh()
  for (const id of userPostsCache.keys()) userPostsCache.refresh(id)
  for (const id of commentsCache.keys()) commentsCache.refresh(id)
}

async function videoWrite<T>(op: Promise<T>): Promise<T> {
  const value = await op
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

  publish: (input) => videoWrite(impl.video().publish(input)),
  editPost: (postId, caption) => videoWrite(impl.video().editPost(postId, caption)),
  removePost: (postId) => videoWrite(impl.video().removePost(postId)),
  toggleLike: (postId) => videoWrite(impl.video().toggleLike(postId)),
  comments: (postId) => Promise.resolve(commentsCache.read(String(postId))),
  addComment: (postId, text, parentId) =>
    videoWrite(impl.video().addComment(postId, text, parentId).then((c) => {
      commentsCache.refresh(String(postId))
      return c
    })),
  editComment: (commentId, text) => videoWrite(impl.video().editComment(commentId, text)),
  removeComment: (commentId) => videoWrite(impl.video().removeComment(commentId)),
  toggleCommentLike: (commentId) => videoWrite(impl.video().toggleCommentLike(commentId)),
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
