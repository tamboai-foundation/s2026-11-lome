@file:OptIn(ExperimentalJsExport::class, ExperimentalEncodingApi::class)

package ai.tambo.foundation.ngoma

import ai.tambo.foundation.ngoma.generated.registerAllTModels
import ai.tambo.foundation.ngoma.models.*
import ai.tambo.tmodeler.field.advanced.ModelFieldGb
import ai.tambo.tmodeler.field.advanced.TimeField
import ai.tambo.tmodeler.field.media.FileField
import ai.tambo.tmodeler.field.media.utils.TFile
import ai.tambo.tmodeler.ms.Tms
import ai.tambo.tmodeler.ms.ext.coreBuild
import ai.tambo.tmodeler.ms.ext.filter
import ai.tambo.tmodeler.ms.ext.idelete
import ai.tambo.tmodeler.ms.ext.isave
import ai.tambo.tmodeler.ms.ext.lazy
import ai.tambo.tmodeler.tmodelerInit
import kotlinx.datetime.Clock
import kotlinx.datetime.LocalDate
import kotlinx.datetime.LocalDateTime
import kotlinx.datetime.LocalTime
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlin.io.encoding.Base64
import kotlin.io.encoding.ExperimentalEncodingApi
import kotlin.js.ExperimentalJsExport
import kotlin.js.JsExport
import kotlin.js.JsName

/**
 * Contrôleur CRUD NGoma (SI-M01) exposé à React.
 *
 * - Les identifiants sont les `_id` locaux TModeler (Double côté JS).
 * - Les résultats sont sérialisés en JSON (String) : le UI ne reçoit jamais d'objets Kotlin.
 * - Les écritures passent par `isave()` et les lectures par `lazy().filter().coreBuild()`.
 * - Les fichiers sont stockés dans le système de fichiers virtuel TModeler (`TFile`) ;
 *   React envoie/récupère les octets en base64 via `ngomaStageFile` / `ngomaReadFileBase64`.
 */
object NGomaBridge {
    const val DB_VERSION = 2
    private const val DEMO_PASSWORD_HASH = "2a97516c354b68848cdbd8f54a226a0a55b21ed138e207ad6c5cbb9c00aa5aea"

    private var ready = false
    var currentUserId: Long = -1L

    fun init(dbName: String): Boolean {
        if (ready) return true
        registerAllTModels()
        if (!tmodelerInit("$dbName-$DB_VERSION")) return false
        ready = true
        if (allOf(User.tms).isEmpty()) seedDemo()
        return true
    }

    // ---------------------------------------------------------------- helpers

    private fun now(): LocalDateTime = Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault())
    private fun agoMs(ms: Long): LocalDateTime =
        Clock.System.now().toEpochMilliseconds().minus(ms).let {
            kotlinx.datetime.Instant.fromEpochMilliseconds(it).toLocalDateTime(TimeZone.currentSystemDefault())
        }

    private fun esc(s: String): String = buildString {
        for (c in s) when (c) {
            '\\' -> append("\\\\")
            '"' -> append("\\\"")
            '\n' -> append("\\n")
            '\r' -> append("\\r")
            '\t' -> append("\\t")
            else -> if (c.code < 32) append("\\u${c.code.toString(16).padStart(4, '0')}") else append(c)
        }
    }

    private fun js(s: String?): String = if (s == null) "null" else "\"${esc(s)}\""
    private fun jb(b: Boolean): String = if (b) "true" else "false"

    /** Extrait l'_id local d'une référence ModelField (stocké sous forme positive ou négative). */
    private fun refId(field: ModelFieldGb<*>): Long {
        val v = field.getValue() ?: return -1L
        val n = when (v) {
            is Long -> v
            is Int -> v.toLong()
            is Double -> v.toLong()
            else -> return -1L
        }
        return if (n >= 0) n else -n
    }

    private fun fileValue(field: FileField): String? {
        val v = field.getValue() ?: return null
        val raw = when (v) {
            is String -> v
            is TFile -> v.path()
            else -> return null
        }
        return raw.ifBlank { null }
    }

    /** Nom lisible d'un média : retire le préfixe de staging `media/<horodatage>-<aléa>-`. */
    private fun fileName(field: FileField): String? {
        val raw = fileValue(field) ?: return null
        val base = raw.substringAfterLast('/').substringAfterLast('\\').ifEmpty { return null }
        if (!raw.startsWith("media/")) return base
        val first = base.indexOf('-')
        val second = if (first >= 0) base.indexOf('-', first + 1) else -1
        val stamp = if (first > 0) base.substring(0, first) else ""
        return if (stamp.isNotEmpty() && stamp.all { it.isDigit() } && second > first) {
            base.substring(second + 1)
        } else {
            base
        }
    }

    private fun <T : ai.tambo.tmodeler.model.TModel<T>> allOf(tms: Tms<T>): List<T> =
        tms.with(tms.lambda).lazy().filter().coreBuild().toList()

    private fun userById(id: Long): User? = allOf(User.tms).firstOrNull { it._id_ == id }
    private fun convById(id: Long): Conversation? = allOf(Conversation.tms).firstOrNull { it._id_ == id }
    private fun messageById(id: Long): Message? = allOf(Message.tms).firstOrNull { it._id_ == id }
    private fun postById(id: Long): Post? = allOf(Post.tms).firstOrNull { it._id_ == id }
    private fun commentById(id: Long): Comment? = allOf(Comment.tms).firstOrNull { it._id_ == id }

    private fun participant(convId: Long, userId: Long): ConversationParticipant? =
        allOf(ConversationParticipant.tms).firstOrNull {
            refId(it.conversation) == convId && refId(it.user) == userId
        }

    private fun participantsOfUser(userId: Long): List<ConversationParticipant> =
        allOf(ConversationParticipant.tms).filter { refId(it.user) == userId }

    private fun ensureParticipant(convId: Long, userId: Long): ConversationParticipant {
        participant(convId, userId)?.let { return it }
        val p = ConversationParticipant().apply {
            this.conversation_ = convById(convId)!!
            this.user_ = userById(userId)!!
            this.pinned_ = false
            this.muted_ = false
            this.archived_ = false
            this.joinedAt.setValue(now())
        }
        p.isave()
        return p
    }

    private fun messagesOf(convId: Long): List<Message> =
        allOf(Message.tms).filter { refId(it.conversation) == convId }

    private fun reactionsOf(msgId: Long): List<MessageReaction> =
        allOf(MessageReaction.tms).filter { refId(it.message) == msgId }

    private fun likesOfPost(postId: Long): List<PostLike> =
        allOf(PostLike.tms).filter { refId(it.post) == postId }

    private fun commentsOf(postId: Long): List<Comment> =
        allOf(Comment.tms).filter { refId(it.post) == postId }

    private fun likesOfComment(commentId: Long): List<CommentLike> =
        allOf(CommentLike.tms).filter { refId(it.comment) == commentId }

    private fun msOf(tf: TimeField): Double {
        val v = tf.getValue()
        return when (v) {
            is LocalDateTime -> v.toInstant(TimeZone.currentSystemDefault()).toEpochMilliseconds().toDouble()
            is LocalDate -> LocalDateTime(v, LocalTime(0, 0)).toInstant(TimeZone.currentSystemDefault()).toEpochMilliseconds().toDouble()
            else -> 0.0
        }
    }

    private fun setTime(tf: TimeField, ms: Double) {
        tf.setValue(kotlinx.datetime.Instant.fromEpochMilliseconds(ms.toLong()).toLocalDateTime(TimeZone.currentSystemDefault()))
    }

    private fun lastMessageOf(convId: Long): Message? =
        messagesOf(convId).filter { !it.deleted_ }.maxByOrNull { msOf(it.createdAt) }

    private fun unreadOf(convId: Long, me: Long): Int {
        val lastRead = participant(convId, me)?.let { msOf(it.lastReadAt) } ?: 0.0
        return messagesOf(convId).count {
            !it.deleted_ && refId(it.author) != me && msOf(it.createdAt) > lastRead
        }
    }

    // ---------------------------------------------------------------- DTO → JSON

    private fun userJson(u: User): String =
        """{"id":${u._id_},"name":${js(u.name_)},"bio":${js(u.bio_)},"joinedAt":${msOf(u.joinedAt)}}"""

    private fun messageJson(m: Message): String {
        val counts = linkedMapOf<String, Int>()
        for (r in reactionsOf(m._id_)) {
            val e = r.emoji_
            if (e.isNotBlank()) counts[e] = (counts[e] ?: 0) + 1
        }
        val reactions = counts.entries.joinToString(",") { (k, v) -> "${js(k)}:$v" }
        val reply = refId(m.replyTo)
        return """{"id":${m._id_},"conversationId":${refId(m.conversation)},"authorId":${refId(m.author)},"text":${js(m.text_)},"time":${msOf(m.createdAt)},"replyToId":${if (reply > 0) reply.toString() else "null"},"edited":${jb(m.edited_)},"deleted":${jb(m.deleted_)},"attachment":${js(fileName(m.attachment))},"reactions":{$reactions}}"""
    }

    private fun conversationJson(c: Conversation, me: Long): String {
        val p = participant(c._id_, me)
        val last = lastMessageOf(c._id_)
        return """{"id":${c._id_},"title":${js(c.title_)},"unread":${unreadOf(c._id_, me)},"pinned":${jb(p?.pinned_ == true)},"muted":${jb(p?.muted_ == true)},"archived":${jb(p?.archived_ == true)},"last":${if (last == null) "null" else messageJson(last)}}"""
    }

    private fun postJson(p: Post): String {
        val likes = likesOfPost(p._id_).map { refId(it.user) }.filter { it > 0 }.joinToString(",")
        val type = p.mediaType_.ifBlank { null }
        return """{"id":${p._id_},"authorId":${refId(p.author)},"caption":${js(p.caption_)},"mediaUrl":${js(fileValue(p.media) ?: "")},"mediaType":${js(type)},"time":${msOf(p.createdAt)},"edited":${jb(p.edited_)},"likes":[$likes]}"""
    }

    private fun commentJson(c: Comment): String {
        val likes = likesOfComment(c._id_).map { refId(it.user) }.filter { it > 0 }.joinToString(",")
        val parent = refId(c.parent)
        return """{"id":${c._id_},"postId":${refId(c.post)},"authorId":${refId(c.author)},"text":${js(c.text_)},"time":${msOf(c.createdAt)},"parentId":${if (parent > 0) parent.toString() else "null"},"edited":${jb(c.edited_)},"deleted":${jb(c.deleted_)},"likes":[$likes]}"""
    }

    // ---------------------------------------------------------------- comptes

    fun register(name: String, identifier: String, passwordHash: String): String {
        val key = identifier.trim()
        if (key.isBlank()) return "{\"error\":\"IDENTIFIER_REQUIRED\"}"
        if (allOf(User.tms).any { it.identifier_.equals(key, ignoreCase = true) }) {
            return "{\"error\":\"IDENTIFIER_EXISTS\"}"
        }
        val u = User().apply {
            this.name_ = name.trim().ifBlank { "Utilisateur" }
            this.identifier_ = key
            this.passwordHash_ = passwordHash
            this.bio_ = ""
            this.joinedAt.setValue(now())
        }
        u.isave()
        currentUserId = u._id_
        return userJson(u)
    }

    fun login(identifier: String, passwordHash: String): String {
        val key = identifier.trim()
        val u = allOf(User.tms).firstOrNull { it.identifier_.equals(key, ignoreCase = true) }
            ?: return "{\"error\":\"USER_NOT_FOUND\"}"
        if (u.passwordHash_ != passwordHash) return "{\"error\":\"BAD_PASSWORD\"}"
        currentUserId = u._id_
        return userJson(u)
    }

    fun users(query: String): String {
        val q = query.trim().lowercase()
        val items = allOf(User.tms)
            .filter { it.name_.lowercase().contains(q) || it.bio_.lowercase().contains(q) }
            .joinToString(",") { userJson(it) }
        return "[$items]"
    }

    fun user(id: Long): String = userById(id)?.let(::userJson) ?: ""

    fun updateProfile(name: String, bio: String): String {
        val u = userById(currentUserId) ?: return ""
        if (name.trim().isNotBlank()) u.name_ = name.trim()
        u.bio_ = bio
        u.isave()
        return userJson(u)
    }

    fun deleteAccount(): Boolean {
        val u = userById(currentUserId) ?: return false
        // Les contenus restent pour l'historique des autres, mais les liens personnels
        // (participations, réactions, J'aime) ne doivent pas rester orphelins.
        allOf(ConversationParticipant.tms).filter { refId(it.user) == currentUserId }
            .forEach { ConversationParticipant.tms.idelete(it) }
        allOf(MessageReaction.tms).filter { refId(it.user) == currentUserId }
            .forEach { MessageReaction.tms.idelete(it) }
        allOf(PostLike.tms).filter { refId(it.user) == currentUserId }
            .forEach { PostLike.tms.idelete(it) }
        allOf(CommentLike.tms).filter { refId(it.user) == currentUserId }
            .forEach { CommentLike.tms.idelete(it) }
        User.tms.idelete(u)
        currentUserId = -1L
        return true
    }

    // ---------------------------------------------------------------- messagerie

    fun createConversation(title: String): Double {
        val c = Conversation().apply {
            this.title_ = title.trim().ifBlank { "Nouvelle conversation" }
            this.createdAt.setValue(now())
            this.updatedAt.setValue(now())
        }
        c.isave()
        if (currentUserId > 0) ensureParticipant(c._id_, currentUserId)
        return c._id_.toDouble()
    }

    fun startConversationWith(userId: Long): Double {
        val other = userById(userId) ?: return -1.0
        for (c in allOf(Conversation.tms)) {
            val members = allOf(ConversationParticipant.tms)
                .filter { refId(it.conversation) == c._id_ }
                .map { refId(it.user) }
            if (members.size == 2 && currentUserId in members && userId in members) return c._id_.toDouble()
        }
        val id = createConversation(other.name_).toLong()
        ensureParticipant(id, userId)
        return id.toDouble()
    }

    fun conversations(): String {
        val mine = participantsOfUser(currentUserId).map { refId(it.conversation) }.toSet()
        val items = allOf(Conversation.tms)
            .filter { it._id_ in mine }
            .sortedByDescending { lastMessageOf(it._id_)?.let { m -> msOf(m.createdAt) } ?: 0.0 }
            .joinToString(",") { conversationJson(it, currentUserId) }
        return "[$items]"
    }

    fun messages(conversationId: Long): String =
        messagesOf(conversationId).sortedBy { msOf(it.createdAt) }.joinToString(",") { messageJson(it) }
            .let { "[$it]" }

    fun send(conversationId: Long, text: String, replyToId: Long, attachment: String): String {
        val conv = convById(conversationId) ?: return "{\"error\":\"CONVERSATION_NOT_FOUND\"}"
        val author = userById(currentUserId) ?: return "{\"error\":\"NO_CURRENT_USER\"}"
        ensureParticipant(conversationId, currentUserId)
        val m = Message().apply {
            this.conversation_ = conv
            this.author_ = author
            this.text_ = text.trim()
            // FileField est facultatif : ne jamais lui donner une chaîne vide (isValid échouerait).
            if (attachment.isNotBlank()) this.attachment.setValue(attachment.trim())
            // RG7 : une réponse cite un message de la même conversation.
            if (replyToId > 0) {
                messageById(replyToId)
                    ?.takeIf { refId(it.conversation) == conversationId }
                    ?.let { this.replyTo_ = it }
            }
            this.createdAt.setValue(now())
            this.edited_ = false
            this.deleted_ = false
        }
        m.isave()
        conv.updatedAt.setValue(now())
        conv.isave()
        markRead(conversationId)
        return messageJson(m)
    }

    fun editMessage(messageId: Long, text: String): Boolean {
        val m = messageById(messageId) ?: return false
        if (refId(m.author) != currentUserId) return false
        m.text_ = text.trim()
        m.edited_ = true
        m.isave()
        return true
    }

    fun deleteMessage(messageId: Long): Boolean {
        val m = messageById(messageId) ?: return false
        if (refId(m.author) != currentUserId) return false
        m.deleted_ = true
        m.text_ = ""
        m.attachment.clearValue()
        m.isave()
        return true
    }

    /** Bascule la réaction de l'utilisateur courant : même emoji = retrait, sinon remplacement. */
    fun react(messageId: Long, emoji: String): Boolean {
        val m = messageById(messageId) ?: return false
        val author = userById(currentUserId) ?: return false
        val mine = reactionsOf(messageId).firstOrNull { refId(it.user) == currentUserId }
        if (mine != null) {
            if (mine.emoji_ == emoji) MessageReaction.tms.idelete(mine) else {
                mine.emoji_ = emoji
                mine.isave()
            }
            return true
        }
        MessageReaction().apply {
            this.message_ = m
            this.user_ = author
            this.emoji_ = emoji
            this.createdAt.setValue(now())
        }.isave()
        return true
    }

    fun markRead(conversationId: Long) {
        if (convById(conversationId) == null) return
        ensureParticipant(conversationId, currentUserId).let {
            it.lastReadAt.setValue(now())
            it.isave()
        }
    }

    fun setFlag(conversationId: Long, flag: String, value: Boolean) {
        if (convById(conversationId) == null) return
        ensureParticipant(conversationId, currentUserId).let {
            when (flag) {
                "pinned" -> it.pinned_ = value
                "muted" -> it.muted_ = value
                "archived" -> it.archived_ = value
            }
            it.isave()
        }
    }

    // ---------------------------------------------------------------- publications

    fun posts(userId: Long): String {
        val items = allOf(Post.tms)
            .filter { !it.deleted_ && (userId <= 0 || refId(it.author) == userId) }
            .sortedByDescending { msOf(it.createdAt) }
            .joinToString(",") { postJson(it) }
        return "[$items]"
    }

    fun publish(caption: String, mediaPath: String, mediaType: String): String {
        val author = userById(currentUserId) ?: return "{\"error\":\"NO_CURRENT_USER\"}"
        val p = Post().apply {
            this.author_ = author
            this.caption_ = caption.trim()
            if (mediaPath.isNotBlank()) this.media.setValue(mediaPath)
            this.mediaType_ = if (mediaPath.isBlank()) "" else if (mediaType == "image") "image" else "video"
            this.createdAt.setValue(now())
            this.edited_ = false
            this.deleted_ = false
        }
        p.isave()
        return postJson(p)
    }

    fun editPost(postId: Long, caption: String): Boolean {
        val p = postById(postId) ?: return false
        if (refId(p.author) != currentUserId) return false
        p.caption_ = caption.trim()
        p.edited_ = true
        p.isave()
        return true
    }

    fun deletePost(postId: Long): Boolean {
        val p = postById(postId) ?: return false
        if (refId(p.author) != currentUserId) return false
        p.deleted_ = true
        p.isave()
        return true
    }

    fun togglePostLike(postId: Long) {
        val p = postById(postId) ?: return
        val author = userById(currentUserId) ?: return
        val mine = likesOfPost(postId).firstOrNull { refId(it.user) == currentUserId }
        if (mine != null) PostLike.tms.idelete(mine)
        else PostLike().apply {
            this.post_ = p
            this.user_ = author
            this.createdAt.setValue(now())
        }.isave()
    }

    fun comments(postId: Long): String =
        commentsOf(postId).sortedBy { msOf(it.createdAt) }.joinToString(",") { commentJson(it) }
            .let { "[$it]" }

    fun addComment(postId: Long, text: String, parentId: Long) {
        val p = postById(postId) ?: return
        val author = userById(currentUserId) ?: return
        Comment().apply {
            this.post_ = p
            this.author_ = author
            this.text_ = text.trim()
            // RG7 : une réponse reste dans la publication de son commentaire parent.
            if (parentId > 0) {
                commentById(parentId)
                    ?.takeIf { refId(it.post) == postId }
                    ?.let { this.parent_ = it }
            }
            this.createdAt.setValue(now())
            this.edited_ = false
            this.deleted_ = false
        }.isave()
    }

    fun editComment(commentId: Long, text: String): Boolean {
        val c = commentById(commentId) ?: return false
        if (refId(c.author) != currentUserId) return false
        c.text_ = text.trim()
        c.edited_ = true
        c.isave()
        return true
    }

    fun deleteComment(commentId: Long): Boolean {
        val c = commentById(commentId) ?: return false
        if (refId(c.author) != currentUserId) return false
        c.deleted_ = true
        c.text_ = ""
        c.isave()
        return true
    }

    fun toggleCommentLike(commentId: Long) {
        val c = commentById(commentId) ?: return
        val author = userById(currentUserId) ?: return
        val mine = likesOfComment(commentId).firstOrNull { refId(it.user) == currentUserId }
        if (mine != null) CommentLike.tms.idelete(mine)
        else CommentLike().apply {
            this.comment_ = c
            this.user_ = author
            this.createdAt.setValue(now())
        }.isave()
    }

    // ---------------------------------------------------------------- fichiers (TFile)

    fun stageFile(path: String, base64: String, append: Boolean): Boolean = try {
        val f = TFile(path)
        f.writeBytes(Base64.decode(base64), append)
        true
    } catch (_: Throwable) {
        false
    }

    fun readFileBase64(path: String): String = try {
        val f = TFile(path)
        if (!f.exists()) "" else Base64.encode(f.readBytes())
    } catch (_: Throwable) {
        ""
    }

    fun discardFile(path: String): Boolean = try {
        TFile(path).delete()
    } catch (_: Throwable) {
        false
    }

    fun fileExists(path: String): Boolean = try {
        TFile(path).exists()
    } catch (_: Throwable) {
        false
    }

    // ---------------------------------------------------------------- jeu de démonstration

    private fun seedDemo() {
        val names = listOf("Moi", "Awa Traoré", "Kofi Mensah", "Fatou Diop", "Moussa Keita", "Aïcha Bello")
        val bios = listOf(
            "Bienvenue sur NGoma.", "Développeuse mobile, Bamako.", "Design et vidéo, Accra.",
            "Étudiante en informatique, Dakar.", "Cybersécurité.", "Passionnée de musique et de code.",
        )
        val users = names.mapIndexed { i, name ->
            User().apply {
                this.name_ = name
                this.identifier_ = if (i == 0) "demo@ngoma" else "${name.lowercase().replace(' ', '.')}@ngoma"
                this.passwordHash_ = DEMO_PASSWORD_HASH
                this.bio_ = bios[i]
                this.joinedAt.setValue(agoMs((30 - i * 5) * 86_400_000L))
            }.also { it.isave() }
        }
        currentUserId = users[0]._id_
        val me = users[0]

        fun conv(title: String, members: List<User>): Conversation = Conversation().apply outer@{
            this.title_ = title
            this.createdAt.setValue(agoMs(86_400_000L))
            this.updatedAt.setValue(now())
            this.isave()
            members.forEach { u ->
                ConversationParticipant().apply {
                    this.conversation_ = this@outer
                    this.user_ = u
                    this.joinedAt.setValue(agoMs(86_400_000L))
                }.isave()
            }
        }

        val c1 = conv("Awa Traoré", listOf(me, users[1]))
        val c2 = conv("Équipe NGoma", listOf(me, users[1], users[2], users[3]))
        val c3 = conv("Kofi Mensah", listOf(me, users[2]))
        val c4 = conv("Fatou Diop", listOf(me, users[3]))

        fun msg(c: Conversation, author: User, text: String, msAgo: Long) = Message().apply {
            this.conversation_ = c
            this.author_ = author
            this.text_ = text
            this.createdAt.setValue(agoMs(msAgo))
            this.isave()
        }

        msg(c1, users[1], "Salut ! Tu as vu le nouveau projet ?", 3_600_000)
        msg(c1, users[1], "On commence demain matin.", 3_500_000)
        msg(c2, users[2], "Bienvenue dans l'équipe NGoma.", 86_400_000)
        msg(c2, me, "Merci, content d'être là !", 86_000_000)
        msg(c3, users[2], "Tu peux m'envoyer le rapport ?", 7_200_000)
        msg(c4, users[3], "Bonne journée à tous.", 172_800_000)
        // Les messages des autres sont non lus : dernière lecture avant eux.
        ensureParticipant(c1._id_, me._id_).let { it.lastReadAt.setValue(agoMs(3_700_000L)); it.isave() }
        ensureParticipant(c3._id_, me._id_).let { it.lastReadAt.setValue(agoMs(7_300_000L)); it.isave() }

        val captions = listOf(
            "Ma première application de messagerie, étape par étape ✨",
            "Un petit tour dans les coulisses de notre équipe 🎬",
            "Astuce du jour : tester chaque écran avant de le montrer.",
            "Pourquoi on chiffre les messages ? Explication en 30 secondes.",
            "Bienvenue sur NGoma 👋",
        )
        val posts = captions.mapIndexed { i, text ->
            Post().apply {
                this.author_ = users[i + 1]
                this.caption_ = text
                this.mediaType_ = ""
                this.createdAt.setValue(agoMs((i + 1) * 7_200_000L))
                this.isave()
            }
        }
        val likeSets = listOf(listOf(2, 3, 4), listOf(1), listOf(1, 2, 4), emptyList(), listOf(1, 2))
        posts.forEachIndexed { i, p ->
            likeSets[i].forEach { idx ->
                PostLike().apply {
                    this.post_ = p
                    this.user_ = users[idx]
                    this.createdAt.setValue(now())
                }.isave()
            }
        }
        fun comment(p: Post, author: User, text: String, msAgo: Long, parent: Comment? = null) = Comment().apply {
            this.post_ = p
            this.author_ = author
            this.text_ = text
            if (parent != null) this.parent_ = parent
            this.createdAt.setValue(agoMs(msAgo))
            this.isave()
        }
        val first = posts[0]
        val c1st = comment(first, users[2], "Bravo, très clair !", 3_000_000)
        comment(first, users[3], "Merci pour le partage 🙏", 2_800_000)
        comment(first, users[1], "Merci Kofi !", 2_500_000, c1st)
    }
}

// ---------------------------------------------------------------- exports JS

@JsExport @JsName("ngomaInit")
fun ngomaInit(dbName: String): Boolean = try { NGomaBridge.init(dbName) } catch (_: Throwable) { false }

@JsExport @JsName("ngomaSetCurrentUser")
fun ngomaSetCurrentUser(id: Double) { NGomaBridge.currentUserId = id.toLong() }

@JsExport @JsName("ngomaCurrentUserId")
fun ngomaCurrentUserId(): Double = NGomaBridge.currentUserId.toDouble()

@JsExport @JsName("ngomaRegister")
fun ngomaRegister(name: String, identifier: String, passwordHash: String): String = NGomaBridge.register(name, identifier, passwordHash)

@JsExport @JsName("ngomaLogin")
fun ngomaLogin(identifier: String, passwordHash: String): String = NGomaBridge.login(identifier, passwordHash)

@JsExport @JsName("ngomaLogout")
fun ngomaLogout() { NGomaBridge.currentUserId = -1L }

@JsExport @JsName("ngomaUsers")
fun ngomaUsers(query: String): String = NGomaBridge.users(query)

@JsExport @JsName("ngomaUser")
fun ngomaUser(id: Double): String = NGomaBridge.user(id.toLong())

@JsExport @JsName("ngomaUpdateProfile")
fun ngomaUpdateProfile(name: String, bio: String): String = NGomaBridge.updateProfile(name, bio)

@JsExport @JsName("ngomaDeleteAccount")
fun ngomaDeleteAccount(): Boolean = NGomaBridge.deleteAccount()

@JsExport @JsName("ngomaConversations")
fun ngomaConversations(): String = NGomaBridge.conversations()

@JsExport @JsName("ngomaMessages")
fun ngomaMessages(conversationId: Double): String = NGomaBridge.messages(conversationId.toLong())

@JsExport @JsName("ngomaSend")
fun ngomaSend(conversationId: Double, text: String, replyToId: Double, attachment: String): String =
    NGomaBridge.send(conversationId.toLong(), text, replyToId.toLong(), attachment)

@JsExport @JsName("ngomaEditMessage")
fun ngomaEditMessage(messageId: Double, text: String): Boolean = NGomaBridge.editMessage(messageId.toLong(), text)

@JsExport @JsName("ngomaDeleteMessage")
fun ngomaDeleteMessage(messageId: Double): Boolean = NGomaBridge.deleteMessage(messageId.toLong())

@JsExport @JsName("ngomaReact")
fun ngomaReact(messageId: Double, emoji: String): Boolean = NGomaBridge.react(messageId.toLong(), emoji)

@JsExport @JsName("ngomaMarkRead")
fun ngomaMarkRead(conversationId: Double) = NGomaBridge.markRead(conversationId.toLong())

@JsExport @JsName("ngomaSetFlag")
fun ngomaSetFlag(conversationId: Double, flag: String, value: Boolean) =
    NGomaBridge.setFlag(conversationId.toLong(), flag, value)

@JsExport @JsName("ngomaCreateConversation")
fun ngomaCreateConversation(title: String): Double = NGomaBridge.createConversation(title)

@JsExport @JsName("ngomaStartConversationWith")
fun ngomaStartConversationWith(userId: Double): Double = NGomaBridge.startConversationWith(userId.toLong())

@JsExport @JsName("ngomaPosts")
fun ngomaPosts(userId: Double): String = NGomaBridge.posts(userId.toLong())

@JsExport @JsName("ngomaPublish")
fun ngomaPublish(caption: String, mediaPath: String, mediaType: String): String =
    NGomaBridge.publish(caption, mediaPath, mediaType)

@JsExport @JsName("ngomaEditPost")
fun ngomaEditPost(postId: Double, caption: String): Boolean = NGomaBridge.editPost(postId.toLong(), caption)

@JsExport @JsName("ngomaDeletePost")
fun ngomaDeletePost(postId: Double): Boolean = NGomaBridge.deletePost(postId.toLong())

@JsExport @JsName("ngomaTogglePostLike")
fun ngomaTogglePostLike(postId: Double) = NGomaBridge.togglePostLike(postId.toLong())

@JsExport @JsName("ngomaComments")
fun ngomaComments(postId: Double): String = NGomaBridge.comments(postId.toLong())

@JsExport @JsName("ngomaAddComment")
fun ngomaAddComment(postId: Double, text: String, parentId: Double) =
    NGomaBridge.addComment(postId.toLong(), text, parentId.toLong())

@JsExport @JsName("ngomaEditComment")
fun ngomaEditComment(commentId: Double, text: String): Boolean = NGomaBridge.editComment(commentId.toLong(), text)

@JsExport @JsName("ngomaDeleteComment")
fun ngomaDeleteComment(commentId: Double): Boolean = NGomaBridge.deleteComment(commentId.toLong())

@JsExport @JsName("ngomaToggleCommentLike")
fun ngomaToggleCommentLike(commentId: Double) = NGomaBridge.toggleCommentLike(commentId.toLong())

@JsExport @JsName("ngomaStageFile")
fun ngomaStageFile(path: String, base64: String, append: Boolean): Boolean = NGomaBridge.stageFile(path, base64, append)

@JsExport @JsName("ngomaReadFileBase64")
fun ngomaReadFileBase64(path: String): String = NGomaBridge.readFileBase64(path)

@JsExport @JsName("ngomaDiscardFile")
fun ngomaDiscardFile(path: String): Boolean = NGomaBridge.discardFile(path)

@JsExport @JsName("ngomaFileExists")
fun ngomaFileExists(path: String): Boolean = NGomaBridge.fileExists(path)

// Conservés pour compatibilité avec src/lib/tm.ts et l'écran de démonstration Note.
@JsExport @JsName("ngomaCreateNote")
fun ngomaCreateNote(title: String, content: String): Double {
    val note = ai.tambo.foundation.ngoma.models.Note().apply {
        this.title_ = title
        this.content_ = content
    }
    note.isave()
    return note._id_.toDouble()
}

@JsExport @JsName("ngomaNoteCount")
fun ngomaNoteCount(): Double = NGomaBridge.run {
    ai.tambo.tmodeler.ms.Tms(ai.tambo.foundation.ngoma.models.Note::class).let { tms ->
        tms.with(tms.lambda).lazy().filter().coreBuild().size.toDouble()
    }
}
