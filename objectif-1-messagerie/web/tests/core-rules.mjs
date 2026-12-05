/**
 * Tests des règles métier NGoma, exécutés contre le core Kotlin/Wasm RÉEL.
 *
 * Pourquoi dans le navigateur ? Le bundle Kotlin/Wasm (wasm-gc) ne se charge pas sous Node, et surtout
 * TModeler persiste dans `localStorage`. On lance donc Chromium (Playwright) sur une page minimale et :
 *   1. on instancie `src/core/ngoma-core-web-wasm-js.mjs` (le même bundle que l'application) ;
 *   2. on l'initialise dans une base au nom UNIQUE (préfixe aléatoire) : chaque exécution part d'une
 *      base vierge, aucune donnée de l'application n'est lue ni modifiée ;
 *   3. on appelle ses exports JS comme le fait `src/lib/tmodeler.ts` (callback -> Promise) ;
 *   4. on vérifie les codes d'erreur et la persistance.
 *
 * Usage :  npm ci && npx patchright install chromium
 *          npm run test:core
 *          PLAYWRIGHT_MODULE=chemin/vers/playwright npm run test:core   (autre installation)
 */
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))

/**
 * Charge le pilote Chromium : `patchright` (déclaré dans package.json, compatible Playwright),
 * une installation Playwright, ou un module fourni par PLAYWRIGHT_MODULE.
 */
async function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, 'patchright', 'playwright'].filter(Boolean)
  const req = createRequire(import.meta.url)
  for (const name of candidates) {
    try {
      return req(name)
    } catch { /* essaie le suivant */ }
  }
  console.error('Pilote Chromium introuvable. Lancez `npm ci`, puis `npx patchright install chromium` (ou passez PLAYWRIGHT_MODULE=…).')
  process.exit(2)
}

const bundleUninst = readFileSync(join(root, 'src/core/ngoma-core-web-wasm-js.uninstantiated.mjs'), 'utf8')
const wasmPath = join(root, 'src/core/ngoma-core-web-wasm-js.wasm')
const jodaPath = join(root, 'node_modules/@js-joda/core/dist/js-joda.esm.js')
if (!existsSync(wasmPath)) {
  console.error('Bundle du core absent : lancez `npm run core:build` puis `npm run sync:core`.')
  process.exit(2)
}
if (!existsSync(jodaPath)) {
  console.error('Dépendance @js-joda/core absente : lancez `npm install`.')
  process.exit(2)
}
const jodaBundle = readFileSync(jodaPath, 'utf8')

const page_html = '<!doctype html><html><body>NGoma core tests</body></html>'

/** Script exécuté DANS la page : exerce les règles et renvoie un tableau de résultats. */
async function runChecks(page, dbName) {
  return page.evaluate(async (dbName) => {
    const core = window.__core
    const results = []
    const call = (fn, ...args) => new Promise((resolve, reject) => {
      const f = typeof fn === 'string' ? core[fn] : fn
      const t = setTimeout(() => reject(new Error(`TIMEOUT ${typeof fn === 'string' ? fn : ''}`)), 15000)
      f(...args, (json) => { clearTimeout(t); resolve(json) })
    })
    const json = async (fn, ...args) => JSON.parse(await call(fn, ...args))
    const errOf = async (fn, ...args) => { const v = await json(fn, ...args); return v && v.error ? v.error : null }
    const check = (name, ok, detail) => results.push({ name, ok, detail: detail === undefined ? '' : JSON.stringify(detail) })

    check('init', core.ngomaInit(dbName) === true)
    // L'annuaire est une donnée applicative : aucune lecture sans session.
    core.ngomaLogout()
    check('sans session: annuaire refusé', (await errOf('ngomaUsers', '')) === 'NO_CURRENT_USER')
    check('sans session: fiche utilisateur refusée', (await errOf('ngomaUser', 1)) === 'NO_CURRENT_USER')

    // --- RG1 unicité -----------------------------------------------------------
    check('RG1 doublon interdit', (await errOf('ngomaRegister', 'X', 'DEMO@NGOMA', 'h')) === 'IDENTIFIER_EXISTS')
    check('RG1 identifiant vide', (await errOf('ngomaRegister', 'X', '  ', 'h')) === 'IDENTIFIER_REQUIRED')
    check('RG1 mot de passe faux', (await errOf('ngomaLogin', 'demo@ngoma', 'faux')) === 'BAD_PASSWORD')

    // --- Identité : aucune session ⇒ aucune écriture ------------------------------
    core.ngomaLogout()
    check('sans session: conversations refusées', (await errOf('ngomaConversations')) === 'NO_CURRENT_USER')
    check('sans session: publication refusée', (await errOf('ngomaPublish', 'x', '', '')) === 'NO_CURRENT_USER')
    check('sans session: fil général refusé', (await errOf('ngomaPosts', 0)) === 'NO_CURRENT_USER')
    check('sans session: publications du connecté refusées', (await errOf('ngomaPosts', -1)) === 'NO_CURRENT_USER')
    check('sans session: profil refusé', (await errOf('ngomaUpdateProfile', 'x', 'y')) === 'NO_CURRENT_USER')

    // --- Connexion démo -----------------------------------------------------------
    const me = await json('ngomaLogin', 'demo@ngoma', '2a97516c354b68848cdbd8f54a226a0a55b21ed138e207ad6c5cbb9c00aa5aea')
    check('connexion demo (hash)', me.id > 0, me)
    // L'annuaire n'est lisible qu'une fois la session ouverte.
    const users = await json('ngomaUsers', '')
    check('seed: 6 utilisateurs', users.length === 6, users.length)
    const demo = users.find((u) => u.name === 'Moi')
    const awa = users.find((u) => u.name === 'Awa Traoré')
    const kofi = users.find((u) => u.name === 'Kofi Mensah')
    const fatou = users.find((u) => u.name === 'Fatou Diop')
    const moussa = users.find((u) => u.name === 'Moussa Keita')
    check('utilisateurs seedés', !!demo && !!awa && !!kofi && !!fatou && !!moussa, { demo: demo?.id, awa: awa?.id })
    check('connexion demo correspond au seed', me.id === demo.id, me)

    // --- Restauration de session : séquence réelle de tmodeler.restoreSession() ----
    // L'id est posé dans le core AVANT la lecture de la fiche : ngomaSetCurrentUser puis ngomaUser.
    core.ngomaLogout()
    core.ngomaSetCurrentUser(demo.id)
    const restored = await json('ngomaUser', demo.id)
    check('restauration: fiche lue après ngomaSetCurrentUser', restored?.id === demo.id, restored)
    check('restauration: annuaire accessible', (await json('ngomaUsers', '')).length === 6)
    check('restauration: fiche d\'un tiers (écran Personnes)', (await json('ngomaUser', kofi.id)).id === kofi.id)
    // Session obsolète : id stocké mais compte inexistant ⇒ refus, le pont efface la session.
    core.ngomaSetCurrentUser(999999)
    check('restauration: session obsolète refusée', (await errOf('ngomaUser', 999999)) === 'NO_CURRENT_USER')
    core.ngomaLogout()
    check('déconnexion: annuaire à nouveau refusé', (await errOf('ngomaUsers', '')) === 'NO_CURRENT_USER')
    // Reprise du scénario : session démo par restauration (sans mot de passe).
    core.ngomaSetCurrentUser(demo.id)

    const convs = await json('ngomaConversations')
    check('4 conversations pour demo', convs.length === 4, convs.length)
    const convAwa = convs.find((c) => c.title === 'Awa Traoré')

    // --- Lecture d'une conversation dont on n'est PAS membre ----------------------
    // Awa est membre de la conversation « Awa Traoré » (avec demo) mais d'AUCUNE conversation de Kofi seul.
    const convKofiFresh = (await json('ngomaConversations')).find((c) => c.title === 'Kofi Mensah')
    // demo est membre de ce fil : on relève l'id du message AVANT de changer de session, car Awa
    // (non-membre) ne peut pas lire la conversation pour le découvrir elle-même.
    const kofiMsgForReact = (await json('ngomaMessages', convKofiFresh.id))[0]
    check('message d\'un autre fil disponible pour le test', !!kofiMsgForReact && kofiMsgForReact.id > 0, kofiMsgForReact)
    const kofiReactionsBefore = JSON.stringify(kofiMsgForReact?.reactions ?? {})
    core.ngomaSetCurrentUser(awa.id)
    check('non membre: messages refusés', (await errOf('ngomaMessages', convKofiFresh.id)) === 'FORBIDDEN')
    check('non membre: envoi refusé', (await errOf('ngomaSend', convKofiFresh.id, 'intrusion', -1, '')) === 'FORBIDDEN')
    check('non membre: marquage lu refusé', (await errOf('ngomaMarkRead', convKofiFresh.id)) === 'FORBIDDEN')
    check('non membre: épinglage refusé', (await errOf('ngomaSetFlag', convKofiFresh.id, 'pinned', true)) === 'FORBIDDEN')
    // Awa n'est PAS membre de la conversation « Kofi Mensah » : la réaction sur un message d'un autre
    // fil doit être refusée (faille signalée par l'audit F1-16).
    check('non membre: réaction sur un autre fil refusée', (await errOf('ngomaReact', kofiMsgForReact.id, '👍')) === 'FORBIDDEN')
    // Sur SA propre conversation, elle peut réagir (contrôle de membre, pas d'auteur).
    const awaMsg = (await json('ngomaMessages', convAwa.id)).find((m) => m.authorId === awa.id)
    check('membre: réaction autorisée', (await json('ngomaReact', awaMsg.id, '👍')).reactions['👍'] === 1)
    check('membre: réaction retirée', (await json('ngomaReact', awaMsg.id, '👍')).reactions['👍'] == null)
    const convsAwa = await json('ngomaConversations')
    check('liste d\'Awa ne contient que ses conversations', convsAwa.every((c) => c.id !== convKofiFresh.id), convsAwa.length)
    // Preuve d'absence d'écriture : on relit le message depuis le compte membre (demo).
    core.ngomaSetCurrentUser(demo.id)
    const kofiMsgAfter = (await json('ngomaMessages', convKofiFresh.id)).find((m) => m.id === kofiMsgForReact.id)
    check('non membre: aucune réaction enregistrée', JSON.stringify(kofiMsgAfter?.reactions ?? {}) === kofiReactionsBefore, kofiMsgAfter?.reactions)

    // --- Retour à la session démo ------------------------------------------------
    core.ngomaSetCurrentUser(demo.id)

    // --- RG7 réponse invalide -----------------------------------------------------
    const kofiMsg = (await json('ngomaMessages', convKofiFresh.id).catch(() => [])) ?? []
    check('RG7 réponse hors conversation', (await errOf('ngomaSend', convAwa.id, 'r', kofiMsg[0]?.id ?? -1, '')) === 'REPLY_NOT_FOUND')
    check('message vide refusé', (await errOf('ngomaSend', convAwa.id, '   ', -1, '')) === 'EMPTY_MESSAGE')

    // --- Envoi + réponse valide --------------------------------------------------
    const target = (await json('ngomaMessages', convAwa.id)).find((m) => m.authorId === awa.id)
    const sent = await json('ngomaSend', convAwa.id, 'test F1-16', target.id, '')
    check('envoi persistant', sent.id > 0 && sent.replyToId === target.id, sent)
    const after = await json('ngomaMessages', convAwa.id)
    check('message relu après envoi', after.some((m) => m.id === sent.id && m.text === 'test F1-16'))

    // --- Auteur seul -------------------------------------------------------------
    check('auteur: modification d\'un autre refusée', (await errOf('ngomaEditMessage', target.id, 'piratage')) === 'FORBIDDEN')
    check('auteur: suppression d\'un autre refusée', (await errOf('ngomaDeleteMessage', target.id)) === 'FORBIDDEN')
    const edited = await json('ngomaEditMessage', sent.id, 'test F1-16 modifié')
    check('auteur: sa propre modification acceptée', edited.edited === true && edited.text === 'test F1-16 modifié')
    const removed = await json('ngomaDeleteMessage', sent.id)
    check('suppression logique', removed.deleted === true && removed.text === '')
    // Un message supprimé n'est plus modifiable ni aimable, même par son auteur.
    check('message supprimé: édition refusée', (await errOf('ngomaEditMessage', sent.id, 'après suppression')) === 'MESSAGE_DELETED')
    check('message supprimé: réaction refusée', (await errOf('ngomaReact', sent.id, '👍')) === 'MESSAGE_DELETED')

    // --- Réaction ----------------------------------------------------------------
    const before = (await json('ngomaMessages', convAwa.id)).find((m) => m.id === target.id).reactions['👍'] ?? 0
    const reacted = await json('ngomaReact', target.id, '👍')
    check('réaction ajoutée', (reacted.reactions['👍'] ?? 0) === before + 1, reacted.reactions)
    const unreacted = await json('ngomaReact', target.id, '👍')
    check('réaction retirée (bascule)', (unreacted.reactions['👍'] ?? 0) === before, unreacted.reactions)

    // --- Conversations : création/réutilisation ------------------------------------
    // A et B (ici demo et Fatou) : une conversation privée est créée la première fois, puis réutilisée.
    const priv = await json('ngomaStartConversationWith', fatou.id)
    const priv2 = await json('ngomaStartConversationWith', fatou.id)
    check('conversation privée réutilisée', priv.id === priv2.id, { a: priv.id, b: priv2.id })
    check('conversation avec soi-même refusée', (await errOf('ngomaStartConversationWith', demo.id)) === 'INVALID_TARGET')
    check('conversation avec un utilisateur inexistant refusée', (await errOf('ngomaStartConversationWith', 999999)) === 'USER_NOT_FOUND')

    // A et B sont membres d'un groupe AVEC C : ce groupe ne doit jamais être retourné comme conversation privée.
    const shared = await json('ngomaCreateConversation', 'Groupe partagé A-B-C')
    const privShared = await json('ngomaStartConversationWith', fatou.id)
    check('groupe jamais réutilisé comme conversation privée', privShared.id !== shared.id, { groupe: shared.id, retour: privShared.id })
    check('conversation privée (2 membres) conservée', privShared.id === priv.id, { attendu: priv.id, retour: privShared.id })

    // Une nouvelle conversation privée est créée si elle n'existe pas encore : E (= Moussa) n'a aucune
    // conversation privée à deux avec demo au départ (« Équipe NGoma » comprend aussi Kofi et Fatou).
    const fresh = await json('ngomaStartConversationWith', moussa.id)
    const fresh2 = await json('ngomaStartConversationWith', moussa.id)
    check('nouvelle conversation privée (différente du groupe partagé)', fresh.id > 0 && fresh.id !== shared.id, fresh)
    check('nouvelle conversation privée réutilisée ensuite', fresh.id === fresh2.id, { a: fresh.id, b: fresh2.id })

    const group = await json('ngomaCreateConversation', 'Groupe test')
    const groupMembers = (await json('ngomaConversations')).find((c) => c.id === group.id)
    check('groupe créé et visible par son créateur', !!groupMembers)
    check('ajout de participant par un membre', (await call('ngomaAddParticipant', group.id, kofi.id)) === '{"ok":true}')
    check('doublon de participant refusé', (await errOf('ngomaAddParticipant', group.id, kofi.id)) === 'ALREADY_PARTICIPANT')
    check('participant inexistant refusé', (await errOf('ngomaAddParticipant', group.id, 999999)) === 'USER_NOT_FOUND')
    core.ngomaSetCurrentUser(awa.id)
    check('ajout par un non-membre refusé', (await errOf('ngomaAddParticipant', group.id, fatou.id)) === 'FORBIDDEN')

    // Le groupe partagé A-B-C : demo y ajoute Kofi (C), puis startConversationWith(Fatou = B, déjà membre)
    // doit renvoyer la conversation PRIVÉE A-B, jamais ce groupe à 3 membres.
    core.ngomaSetCurrentUser(demo.id)
    check('C ajouté au groupe partagé A-B-C', (await call('ngomaAddParticipant', shared.id, kofi.id)) === '{"ok":true}')
    const afterGroup = await json('ngomaStartConversationWith', fatou.id)
    check('groupe A-B-C jamais réutilisé comme conversation privée', afterGroup.id !== shared.id, { groupe: shared.id, retour: afterGroup.id })
    check('conversation privée A-B conservée', afterGroup.id === priv.id, { attendu: priv.id, retour: afterGroup.id })

    // --- Publications --------------------------------------------------------------
    // Convention ngomaPosts(userId) : 0 = fil général, -1 = connecté, > 0 = utilisateur, < -1 = invalide.
    const feed = await json('ngomaPosts', 0)
    check('fil général (0) seedé', feed.length === 5, feed.length)
    const foreign = feed.find((p) => p.authorId !== demo.id)
    check('fil général (0) contient des publications d\'autres utilisateurs', !!foreign)
    const mine = await json('ngomaPublish', 'ma publication', '', '')
    check('publication créée', mine.id > 0 && mine.mediaType == null)
    const minePosts = await json('ngomaPosts', -1)
    check('posts(-1) contient la publication du connecté', minePosts.some((p) => p.id === mine.id), minePosts.map((p) => p.id))
    check('posts(-1) ne contient que les publications du connecté', minePosts.every((p) => p.authorId === demo.id), minePosts.map((p) => p.authorId))
    check('posts(-1) ne contient aucune publication d\'un autre utilisateur', !minePosts.some((p) => p.id === foreign.id), minePosts.map((p) => p.id))
    check('posts(0) contient aussi la publication du connecté', (await json('ngomaPosts', 0)).some((p) => p.id === mine.id))
    const foreignPosts = await json('ngomaPosts', foreign.authorId)
    check(
      'posts(id positif) retourne les publications de cet utilisateur',
      foreignPosts.length > 0 && foreignPosts.every((p) => p.authorId === foreign.authorId) && foreignPosts.some((p) => p.id === foreign.id),
      foreignPosts.map((p) => p.authorId),
    )
    check('posts(99999) retourne un tableau vide', (await json('ngomaPosts', 99999)).length === 0)
    check('posts(-2) invalide', (await errOf('ngomaPosts', -2)) === 'INVALID_USER')
    check('posts(-42) invalide', (await errOf('ngomaPosts', -42)) === 'INVALID_USER')
    check('publication: modification d\'autrui refusée', (await errOf('ngomaEditPost', foreign.id, 'piratage')) === 'FORBIDDEN')
    check('publication: suppression d\'autrui refusée', (await errOf('ngomaDeletePost', foreign.id)) === 'FORBIDDEN')
    check('publication vide refusée', (await errOf('ngomaPublish', '  ', '', '')) === 'EMPTY_POST')
    const liked = await json('ngomaTogglePostLike', mine.id)
    check('j\'aime ajouté', liked.likes.includes(demo.id), liked.likes)
    const unliked = await json('ngomaTogglePostLike', mine.id)
    check('j\'aime retiré', !unliked.likes.includes(demo.id), unliked.likes)
    check('publication: sa modification acceptée', (await json('ngomaEditPost', mine.id, 'modifiée')).edited === true)
    check('publication: suppression logique', (await call('ngomaDeletePost', mine.id)) === '{"ok":true}')
    check('publication supprimée absente du fil', !(await json('ngomaPosts', 0)).some((p) => p.id === mine.id))
    check('publication supprimée absente de posts(-1)', !(await json('ngomaPosts', -1)).some((p) => p.id === mine.id))
    check('j\'aime impossible sur publication supprimée', (await errOf('ngomaTogglePostLike', mine.id)) === 'POST_NOT_FOUND')
    check('commentaires impossibles sur publication supprimée', (await errOf('ngomaComments', mine.id)) === 'POST_NOT_FOUND')

    // --- Commentaires ----------------------------------------------------------------
    const comments = await json('ngomaComments', foreign.id)
    const rootComment = comments.find((c) => c.authorId !== demo.id)
    const otherPost = (await json('ngomaPosts', 0)).find((p) => p.id !== foreign.id)
    check('commentaire: modification d\'autrui refusée', (await errOf('ngomaEditComment', rootComment.id, 'piratage')) === 'FORBIDDEN')
    check('commentaire: suppression d\'autrui refusée', (await errOf('ngomaDeleteComment', rootComment.id)) === 'FORBIDDEN')
    check('réponse à un commentaire d\'une autre publication refusée', (await errOf('ngomaAddComment', otherPost.id, 'r', rootComment.id)) === 'PARENT_NOT_FOUND')
    const myComment = await json('ngomaAddComment', foreign.id, 'mon commentaire', rootComment.id)
    check('commentaire-réponse créé', myComment.id > 0 && myComment.parentId === rootComment.id, myComment)
    check('commentaire: sa modification acceptée', (await json('ngomaEditComment', myComment.id, 'modifié')).edited === true)
    check('commentaire: suppression logique', (await json('ngomaDeleteComment', myComment.id)).deleted === true)
    check('commentaire supprimé n\'est plus aimable', (await errOf('ngomaToggleCommentLike', myComment.id)) === 'COMMENT_NOT_FOUND')

    // --- Suppression de compte : cascade complète -------------------------------------
    // Un compte dédié « Bones » possède une conversation PARTAGÉE (avec Awa et demo), une conversation
    // ORPHELINE (lui seul), une publication, un commentaire, des J'aime, des messages et des réactions.
    // On vérifie ensuite, depuis un AUTRE compte, ce qui doit disparaître et ce qui doit rester.
    const convAwaFresh = (await json('ngomaConversations')).find((c) => c.title === 'Awa Traoré')
    const bones = await json('ngomaRegister', 'Bones', 'bones@ngoma', 'h')
    check('compte témoin créé', bones.id > 0, bones)
    const bonesPost = await json('ngomaPublish', 'publication de Bones', '', '')
    const sharedBones = await json('ngomaCreateConversation', 'Groupe partagé de Bones')
    const sharedMsg = await json('ngomaSend', sharedBones.id, 'message partagé de Bones', -1, '')
    const orphanConv = await json('ngomaCreateConversation', 'Groupe orphelin de Bones')
    const orphanMsg = await json('ngomaSend', orphanConv.id, 'message orphelin', -1, '')
    check('conversations et messages de Bones créés', sharedMsg.id > 0 && orphanMsg.id > 0, { partagé: sharedBones.id, orphelin: orphanConv.id })
    check('Bones ajoute Awa au groupe partagé', (await call('ngomaAddParticipant', sharedBones.id, awa.id)) === '{"ok":true}')
    check('Bones ajoute demo au groupe partagé', (await call('ngomaAddParticipant', sharedBones.id, demo.id)) === '{"ok":true}')

    // Contenus croisés : demo publie et commente, Bones commente, aime et réagit.
    core.ngomaSetCurrentUser(demo.id)
    const demoPostCascade = await json('ngomaPublish', 'publication de demo (cascade)', '', '')
    const demoCommentCascade = await json('ngomaAddComment', demoPostCascade.id, 'commentaire de demo (cascade)', -1)
    core.ngomaSetCurrentUser(bones.id)
    const bonesComment = await json('ngomaAddComment', demoPostCascade.id, 'commentaire de Bones', -1)
    await json('ngomaTogglePostLike', demoPostCascade.id)
    await json('ngomaToggleCommentLike', demoCommentCascade.id)
    await json('ngomaReact', sharedMsg.id, '👍')
    await json('ngomaReact', orphanMsg.id, '🔥')
    core.ngomaSetCurrentUser(demo.id)
    await json('ngomaReact', sharedMsg.id, '🔥')
    core.ngomaSetCurrentUser(awa.id)
    await json('ngomaReact', sharedMsg.id, '❤️')

    // Suppression du compte : la session tombe immédiatement à zéro.
    core.ngomaSetCurrentUser(bones.id)
    await call('ngomaDeleteAccount')
    check('compte supprimé: identité à zéro', core.ngomaCurrentUserId() <= 0)

    // Vérifications depuis demo (autre compte, toujours membre du groupe partagé).
    core.ngomaSetCurrentUser(demo.id)
    check('compte supprimé', !(await json('ngomaUsers', '')).some((u) => u.id === bones.id))
    const feedAfter = await json('ngomaPosts', 0)
    check('cascade: publication du compte supprimé conservée (historique)', feedAfter.some((p) => p.id === bonesPost.id && p.authorId === bones.id), feedAfter.map((p) => p.id))
    const commentsAfter = await json('ngomaComments', demoPostCascade.id)
    check('cascade: commentaire du compte supprimé conservé (historique)', commentsAfter.some((c) => c.id === bonesComment.id && c.authorId === bones.id))
    const demoPostAfter = feedAfter.find((p) => p.id === demoPostCascade.id)
    check('cascade: J\'aime de publication du compte supprimé retiré', !demoPostAfter.likes.includes(bones.id), demoPostAfter.likes)
    const demoCommentAfter = commentsAfter.find((c) => c.id === demoCommentCascade.id)
    check('cascade: J\'aime de commentaire du compte supprimé retiré', !demoCommentAfter.likes.includes(bones.id), demoCommentAfter.likes)
    check('cascade: conversation partagée conservée', !!(await json('ngomaConversations')).find((c) => c.id === sharedBones.id))
    const sharedMsgAfter = (await json('ngomaMessages', sharedBones.id)).find((m) => m.id === sharedMsg.id)
    check('cascade: message du compte supprimé conservé (historique)', !!sharedMsgAfter && sharedMsgAfter.authorId === bones.id)
    check('cascade: réaction du compte supprimé retirée', !sharedMsgAfter.reactions['👍'], sharedMsgAfter.reactions)
    check('cascade: réactions des autres comptes conservées', (sharedMsgAfter.reactions['🔥'] ?? 0) === 1 && (sharedMsgAfter.reactions['❤️'] ?? 0) === 1, sharedMsgAfter.reactions)
    check('cascade: conversation orpheline supprimée avec ses messages', (await errOf('ngomaMessages', orphanConv.id)) === 'CONVERSATION_NOT_FOUND')

    // Awa n'est membre QUE de la conversation « Awa Traoré » (avec demo) : après sa suppression,
    // cette conversation n'a plus qu'un membre et doit rester.
    core.ngomaSetCurrentUser(awa.id)
    await call('ngomaDeleteAccount')
    check('compte supprimé: identité à zéro', core.ngomaCurrentUserId() <= 0)
    check('compte supprimé: plus de session', (await errOf('ngomaMessages', convAwaFresh.id)) === 'NO_CURRENT_USER')
    // demo reste membre de la conversation privée : elle ne doit PAS disparaître.
    core.ngomaSetCurrentUser(demo.id)
    check('conversation privée restante pour les autres membres', (await json('ngomaConversations')).some((c) => c.id === convAwaFresh.id))
    check('compte Awa supprimé', !(await json('ngomaUsers', '')).some((u) => u.id === awa.id))

    return results
  }, dbName)
}

async function main() {
  const { chromium } = await loadPlaywright()
  const dbName = `ngoma_test_${Date.now().toString(36)}`
  const browser = await chromium.launch()
  const page = await browser.newPage()
  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))
  await page.route('**/*', (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === '/bundle.mjs') return route.fulfill({ contentType: 'text/javascript', body: bundleUninst })
    // Peer dependency du bundle : dans l'application, c'est Vite qui la résout ; ici, on la sert aussi.
    if (path === '/joda.mjs') return route.fulfill({ contentType: 'text/javascript', body: jodaBundle })
    if (path.endsWith('.wasm')) return route.fulfill({ contentType: 'application/wasm', body: readFileSync(wasmPath) })
    return route.fulfill({ contentType: 'text/html', body: page_html })
  })
  await page.goto('http://localhost/api/')

  // Instantiation faite DANS la page, via evaluate : la version de Chrome pilotée par patchright isole
  // le monde des scripts de page de celui d'evaluate (les globals ne traversent pas).
  const boot = await page.evaluate(async () => {
    try {
      const m = await import('/bundle.mjs')
      const { exports } = await m.instantiate({ '@js-joda/core': await import('/joda.mjs') })
      window.__core = exports
      return { ok: true }
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) }
    }
  })
  if (!boot.ok) {
    console.error('Démarrage du core impossible :', boot.error)
    if (pageErrors.length) console.error(pageErrors.join('\n'))
    process.exit(1)
  }

  const results = await runChecks(page, dbName)
  await browser.close()

  let failed = 0
  for (const r of results) {
    if (!r.ok) failed++
    console.log(`${r.ok ? 'OK  ' : 'FAIL'}  ${r.name}${r.ok || !r.detail ? '' : `  → ${r.detail}`}`)
  }
  if (pageErrors.length) console.error('\nErreurs de page :', pageErrors.join('\n'))
  console.log(`\n${results.length - failed}/${results.length} vérifications réussies.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
