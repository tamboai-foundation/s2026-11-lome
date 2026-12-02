import { hasCore } from './tm'
import { AccountBridgeMock, MessagingBridgeMock, VideoBridgeMock } from './mock'
import { TModelerAccountBridge, TModelerMessagingBridge, TModelerVideoBridge } from './tmodeler'
import type { AccountBridge, MessagingBridge, VideoBridge } from './types'

/** Identifiant de l'utilisateur connecté, mis à jour à la connexion (live binding ESM). */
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

const account = () => (hasCore() ? coreAccount : mockAccount)
const messaging = () => (hasCore() ? coreMessaging : mockMessaging)
const video = () => (hasCore() ? coreVideo : mockVideo)

/** Une seule écoute abonne les deux implémentations : le basculement peut arriver après le premier rendu. */
function subscribeAll(a: AccountBridge, b: AccountBridge, listener: () => void) {
  const offA = a.subscribe(listener)
  const offB = b.subscribe(listener)
  return () => { offA(); offB() }
}

export const accountBridge: AccountBridge = {
  subscribe: (listener) => subscribeAll(mockAccount, coreAccount, listener),
  async restoreSession() {
    const user = await account().restoreSession()
    setMe(user?.id ?? 1)
    return user
  },
  async login(identifier, password) {
    const user = await account().login(identifier, password)
    setMe(user.id)
    return user
  },
  async register(name, identifier, password) {
    const user = await account().register(name, identifier, password)
    setMe(user.id)
    return user
  },
  async logout() {
    await account().logout()
    setMe(1)
  },
  users: (query) => account().users(query),
  user: (id) => account().user(id),
  updateProfile: (patch) => account().updateProfile(patch),
  async deleteAccount() {
    await account().deleteAccount()
    setMe(1)
  },
}

export const messagingBridge: MessagingBridge = {
  subscribe: (listener) => {
    const offA = mockMessaging.subscribe(listener)
    const offB = coreMessaging.subscribe(listener)
    return () => { offA(); offB() }
  },
  conversations: () => messaging().conversations(),
  messages: (conversationId) => messaging().messages(conversationId),
  lastMessage: (conversationId) => messaging().lastMessage(conversationId),
  send: (conversationId, text, opts) => messaging().send(conversationId, text, opts),
  edit: (messageId, text) => messaging().edit(messageId, text),
  remove: (messageId) => messaging().remove(messageId),
  react: (messageId, emoji) => messaging().react(messageId, emoji),
  markRead: (conversationId) => messaging().markRead(conversationId),
  setPinned: (conversationId, value) => messaging().setPinned(conversationId, value),
  setMuted: (conversationId, value) => messaging().setMuted(conversationId, value),
  setArchived: (conversationId, value) => messaging().setArchived(conversationId, value),
  createConversation: (title) => messaging().createConversation(title),
}

export const videoBridge: VideoBridge = {
  subscribe: (listener) => {
    const offA = mockVideo.subscribe(listener)
    const offB = coreVideo.subscribe(listener)
    return () => { offA(); offB() }
  },
  posts: () => video().posts(),
  userPosts: (userId) => video().userPosts(userId),
  publish: (input) => video().publish(input),
  editPost: (postId, caption) => video().editPost(postId, caption),
  removePost: (postId) => video().removePost(postId),
  toggleLike: (postId) => video().toggleLike(postId),
  comments: (postId) => video().comments(postId),
  addComment: (postId, text, parentId) => video().addComment(postId, text, parentId),
  editComment: (commentId, text) => video().editComment(commentId, text),
  removeComment: (commentId) => video().removeComment(commentId),
  toggleCommentLike: (commentId) => video().toggleCommentLike(commentId),
}

export * from './types'
