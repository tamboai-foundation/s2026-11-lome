@file:OptIn(ExperimentalJsExport::class, ExperimentalEncodingApi::class)

package ai.tambo.foundation.ngoma

import ai.tambo.foundation.ngoma.generated.registerAllTModels
import ai.tambo.foundation.ngoma.models.*
import ai.tambo.tmodeler.field.advanced.ModelField
import ai.tambo.tmodeler.field.advanced.TimeField
import ai.tambo.tmodeler.field.media.FileField
import ai.tambo.tmodeler.field.media.utils.TFile
import ai.tambo.tmodeler.ms.ext.all
import ai.tambo.tmodeler.ms.ext.delete
import ai.tambo.tmodeler.ms.ext.save
import ai.tambo.tmodeler.scheduler.TGate
import ai.tambo.tmodeler.tmodelerInit
import kotlinx.datetime.Clock
import kotlinx.datetime.Instant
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

/** Écrit une erreur dans la console du navigateur (les `println` Kotlin/Wasm ne s'y affichent pas). */
private fun jsConsoleError(text: String) {
    js("console.error(%s)", text)
}

/** Appel direct d'une fonction JavaScript globale. */
private external fun js(pattern: String, arg: String)
class NgomaError(val code: String) : Exception(code)

/**
 * Contrôleur CRUD NGoma (SI-M01) exposé à React.
 *
 * Règle TModeler 1.0.1 (exigence Foundation) :
 * - toute lecture/écriture de données se fait DANS `TGate.data { }`, avec les fonctions publiques
 *   `all()`, `save()`, `delete()`. Aucune fonction interne `i*` (isave, idelete, iget…) n'est utilisée ;
 * - `TGate.data` exécute le bloc plus tard : aucun résultat n'est renvoyé après le bloc. Il est transmis
 *   DEPUIS le bloc avec le callback reçu en paramètre ;
 * - **la règle est garantie par le compilateur** : les fonctions TModeler (`all`, `save`, `delete`)
 *   exigent un `context(TmsScope)` que seul le lambda `TGate.data { }` fournit. Toute lecture écrite
 *   hors de ce lambda ne compile pas. C'est pourquoi chaque opération ci-dessous est un bloc unique
 *   et que les fonctions d'aide ne prennent que des données DÉJÀ lues (jamais la base).
 * - une opération qui lit PUIS écrit (envoi, réaction, like, suppression en cascade, inscription, jeu
 *   de démonstration) est UN SEUL bloc : on ne suppose jamais qu'un `TGate.data` précédent est fini.
 *
 * Les identifiants sont les `_id_` locaux TModeler (Double côté JS). Les résultats sont sérialisés en
 * JSON (String) ; une erreur est `{"error":"CODE"}`.
 *
 * Les fichiers (`TFile`) vivent dans le système de fichiers virtuel TModeler, indépendant de la base :
 * ils ne passent pas par TGate, mais sont appelés uniquement depuis le thread principal.
 */
object NGomaBridge {
    const val DB_VERSION = 2
    private const val DEMO_PASSWORD_HASH = "2a97516c354b68848cdbd8f54a226a0a55b21ed138e207ad6c5cbb9c00aa5aea"
    private const val ERROR_FAILED = "OPERATION_FAILED"

    /** Vrai une fois `tmodelerInit` réussi. */
    private var ready = false

    /** Utilisateur connecté (`-1` : personne). */
    var currentUserId: Long = -1L

    // ---------------------------------------------------------------- démarrage

    /** Initialise la base (aucun accès aux données) ; le jeu de démonstration suit, dans TGate.data. */
    fun init(dbName: String): Boolean {
        if (ready) return true
        registerAllTModels()
        if (!tmodelerInit("$dbName-$DB_VERSION")) return false
        ready = true
        // Le test « table User vide ? » et le remplissage sont dans le MÊME bloc : deux démarrages
        // rapprochés ne peuvent pas insérer deux fois les données de démonstration. `TGate.data`
        // exécute les blocs dans l'ordre, donc les opérations suivantes attendent la fin du remplissage.
        TGate.data {
            try {
                if (User.tms.all().isEmpty()) {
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
                    this.joinedAt.setValue(ago((30 - i * 5) * 86_400_000L))
                }.also { User.tms.save(it) }
            }
            val me = users[0]

            fun conv(title: String, members: List<User>): Conversation {
                val c = Conversation().apply {
                    this.title_ = title
                    this.createdAt.setValue(ago(86_400_000L))
                    this.updatedAt.setValue(now())
                }
                Conversation.tms.save(c)
                members.forEach { u ->
                    ConversationParticipant().apply {
                        this.conversation_ = c
                        this.user_ = u
                        this.joinedAt.setValue(ago(86_400_000L))
                    }.also { ConversationParticipant.tms.save(it) }
                }
                return c
            }

            val c1 = conv("Awa Traoré", listOf(me, users[1]))
            val c2 = conv("Équipe NGoma", listOf(me, users[1], users[2], users[3]))
            val c3 = conv("Kofi Mensah", listOf(me, users[2]))
            val c4 = conv("Fatou Diop", listOf(me, users[3]))

            fun msg(c: Conversation, author: User, text: String, msAgo: Long) {
                Message().apply {
                    this.conversation_ = c
                    this.author_ = author
                    this.text_ = text
                    this.createdAt.setValue(ago(msAgo))
                }.also { Message.tms.save(it) }
            }

            msg(c1, users[1], "Salut ! Tu as vu le nouveau projet ?", 3_600_000)
            msg(c1, users[1], "On commence demain matin.", 3_500_000)
            msg(c2, users[2], "Bienvenue dans l'équipe NGoma.", 86_400_000)
            msg(c2, me, "Merci, content d'être là !", 86_000_000)
            msg(c3, users[2], "Tu peux m'envoyer le rapport ?", 7_200_000)
            msg(c4, users[3], "Bonne journée à tous.", 172_800_000)

            // Les messages des autres sont non lus : dernière lecture avant eux.
            for ((c, readAgo) in listOf(c1 to 3_700_000L, c3 to 7_300_000L)) {
                ConversationParticipant.tms.all()
                    .firstOrNull { refId(it.conversation) == c._id_ && refId(it.user) == me._id_ }
                    ?.let {
                        it.lastReadAt.setValue(ago(readAgo))
                        ConversationParticipant.tms.save(it)
                    }
            }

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
                    this.createdAt.setValue(ago((i + 1) * 7_200_000L))
                }.also { Post.tms.save(it) }
            }
            val likeSets = listOf(listOf(2, 3, 4), listOf(1), listOf(1, 2, 4), emptyList(), listOf(1, 2))
            posts.forEachIndexed { i, p ->
                likeSets[i].forEach { idx ->
                    PostLike().apply {
                        this.post_ = p
                        this.user_ = users[idx]
                        this.createdAt.setValue(now())
                    }.also { PostLike.tms.save(it) }
                }
            }

            fun comment(p: Post, author: User, text: String, msAgo: Long, parent: Comment? = null): Comment {
                val c = Comment().apply {
                    this.post_ = p
                    this.author_ = author
                    this.text_ = text
                    if (parent != null) this.parent_ = parent
                    this.createdAt.setValue(ago(msAgo))
                }
                Comment.tms.save(c)
                return c
            }

            val first = posts[0]
            val firstComment = comment(first, users[2], "Bravo, très clair !", 3_000_000)
            comment(first, users[3], "Merci pour le partage 🙏", 2_800_000)
            comment(first, users[1], "Merci Kofi !", 2_500_000, firstComment)

            // Aucune session n'est ouverte par le seed : F1-16 exige une identité explicite.
            // L'application restaure elle-même la session (`ngomaSetCurrentUser`) ou affiche l'écran
            // de connexion. Laisser `currentUserId = me._id_` ici rendait l'annuaire lisible sans
            // session dès le premier démarrage (défaut démontré par les tests de sécurité).

                }
            } catch (t: Throwable) {
                consoleError("seedDemo", t)
            }
        }
        return true
    }

    // ---------------------------------------------------------------- infrastructure TGate

    /**
     * Transmet le JSON produit par [body] à [reply]. Appelé depuis un bloc `TGate.data` : c'est ce
     * bloc qui fournit le contexte TModeler, [body] en hérite. Une exception devient
     * `{"error":"OPERATION_FAILED"}` : jamais un faux succès.
     */
    private fun finish(reply: (String) -> Unit, body: () -> String) {
        val json = try {
            body()
        } catch (e: NgomaError) {
            errorJson(e.code)
        } catch (t: Throwable) {
            consoleError("TGate.data", t)
            errorJson(ERROR_FAILED)
        }
        try {
            reply(json)
        } catch (t: Throwable) {
            consoleError("callback", t)
        }
    }

    // ---------------------------------------------------------------- helpers purs

    private fun now(): LocalDateTime = Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault())

    private fun ago(ms: Long): LocalDateTime =
        Instant.fromEpochMilliseconds(Clock.System.now().toEpochMilliseconds() - ms)
            .toLocalDateTime(TimeZone.currentSystemDefault())

    private fun errorJson(code: String): String = "{\"error\":\"$code\"}"

    /** Trace l'erreur dans la console du navigateur ET dans la sortie standard (diagnostic). */
    private fun consoleError(where: String, t: Throwable) {
        val text = "NGoma [$where]: ${t::class.simpleName}: ${t.message ?: t}"
        println(text)
        jsConsoleError(text)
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
    private fun refId(field: ModelField<*>): Long {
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

    /**
     * Millisecondes epoch d'un TimeField.
     * En 1.0.1, `getValue()` renvoie la valeur SÉRIALISÉE : une chaîne ISO-8601 locale
     * (`2026-12-03T13:30:10.418`, sans fuseau). `LocalDateTime`/`LocalDate` restent acceptés.
     */
    private fun msOf(tf: TimeField): Double {
        val v = tf.getValue() ?: return 0.0
        return when (v) {
            is LocalDateTime -> v.toInstant(TimeZone.currentSystemDefault()).toEpochMilliseconds().toDouble()
            is LocalDate -> LocalDateTime(v, LocalTime(0, 0))
                .toInstant(TimeZone.currentSystemDefault()).toEpochMilliseconds().toDouble()
            is String -> {
                val raw = v.trim().replace(' ', 'T')
                val withTime = if (raw.length <= 10) "${raw}T00:00:00" else raw
                // `Instant.parse` exige un fuseau : la valeur TModeler est locale, on la traite en UTC.
                val iso = if (withTime.endsWith("Z") || withTime.contains('+') || withTime.lastIndexOf('-') > 10) {
                    withTime
                } else {
                    "${withTime}Z"
                }
                try {
                    Instant.parse(iso).toEpochMilliseconds().toDouble()
                } catch (t: Throwable) {
                    0.0
                }
            }
            else -> 0.0
        }
    }

    private fun userJson(u: User): String =
        """{"id":${u._id_},"name":${js(u.name_)},"bio":${js(u.bio_)},"joinedAt":${msOf(u.joinedAt)}}"""

    private fun messageJson(m: Message, reactions: List<MessageReaction>): String {
        val counts = linkedMapOf<String, Int>()
        for (r in reactions) {
            if (refId(r.message) != m._id_) continue
            val e = r.emoji_
            if (e.isNotBlank()) counts[e] = (counts[e] ?: 0) + 1
        }
        val map = counts.entries.joinToString(",") { (k, v) -> "${js(k)}:$v" }
        val reply = refId(m.replyTo)
        return """{"id":${m._id_},"conversationId":${refId(m.conversation)},"authorId":${refId(m.author)},"text":${js(m.text_)},"time":${msOf(m.createdAt)},"replyToId":${if (reply > 0) reply.toString() else "null"},"edited":${jb(m.edited_)},"deleted":${jb(m.deleted_)},"attachment":${js(fileName(m.attachment))},"reactions":{$map}}"""
    }

    private fun postJson(p: Post, likes: List<PostLike>): String {
        val ids = likes.filter { refId(it.post) == p._id_ }
            .map { refId(it.user) }.filter { it > 0 }.joinToString(",")
        val type = p.mediaType_.ifBlank { null }
        return """{"id":${p._id_},"authorId":${refId(p.author)},"caption":${js(p.caption_)},"mediaUrl":${js(fileValue(p.media) ?: "")},"mediaType":${js(type)},"time":${msOf(p.createdAt)},"edited":${jb(p.edited_)},"likes":[$ids]}"""
    }

    private fun commentJson(c: Comment, likes: List<CommentLike>): String {
        val ids = likes.filter { refId(it.comment) == c._id_ }
            .map { refId(it.user) }.filter { it > 0 }.joinToString(",")
        val parent = refId(c.parent)
        return """{"id":${c._id_},"postId":${refId(c.post)},"authorId":${refId(c.author)},"text":${js(c.text_)},"time":${msOf(c.createdAt)},"parentId":${if (parent > 0) parent.toString() else "null"},"edited":${jb(c.edited_)},"deleted":${jb(c.deleted_)},"likes":[$ids]}"""
    }

    private fun conversationJson(
        c: Conversation,
        me: Long,
        participants: List<ConversationParticipant>,
        messages: List<Message>,
        reactions: List<MessageReaction>,
    ): String {
        val p = participants.firstOrNull { refId(it.conversation) == c._id_ && refId(it.user) == me }
        val mine = messages.filter { refId(it.conversation) == c._id_ }
        val last = mine.filter { !it.deleted_ }.maxByOrNull { msOf(it.createdAt) }
        val lastRead = p?.let { msOf(it.lastReadAt) } ?: 0.0
        val unread = mine.count { !it.deleted_ && refId(it.author) != me && msOf(it.createdAt) > lastRead }
        return """{"id":${c._id_},"title":${js(c.title_)},"unread":$unread,"pinned":${jb(p?.pinned_ == true)},"muted":${jb(p?.muted_ == true)},"archived":${jb(p?.archived_ == true)},"last":${if (last == null) "null" else messageJson(last, reactions)}}"""
    }

    // ---------------------------------------------------------------- comptes

    /**
     * Inscription : crée le compte, vérifie l'unicité de l'identifiant puis ouvre la session du nouveau
     * compte. `currentUserId` n'est fixé qu'APRÈS une écriture réussie : il n'y a pas de faux succès,
     * et le bridge TS vérifie que l'identité ainsi ouverte correspond bien à l'utilisateur retourné.
     */
    fun register(name: String, identifier: String, passwordHash: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val key = identifier.trim()
        if (key.isBlank()) throw NgomaError("IDENTIFIER_REQUIRED")
        val users = User.tms.all()
        if (users.any { it.identifier_.equals(key, ignoreCase = true) }) throw NgomaError("IDENTIFIER_EXISTS")
        val u = User().apply {
            this.name_ = name.trim().ifBlank { "Utilisateur" }
            this.identifier_ = key
            this.passwordHash_ = passwordHash
            this.bio_ = ""
            this.joinedAt.setValue(now())
        }
        User.tms.save(u)
        currentUserId = u._id_
        userJson(u)
    }
    }

    fun login(identifier: String, passwordHash: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val key = identifier.trim()
        val u = User.tms.all().firstOrNull { it.identifier_.equals(key, ignoreCase = true) }
            ?: throw NgomaError("USER_NOT_FOUND")
        if (u.passwordHash_ != passwordHash) throw NgomaError("BAD_PASSWORD")
        currentUserId = u._id_
        userJson(u)
    }
    }

    /**
     * Annuaire des utilisateurs. La session est OBLIGATOIRE : l'annuaire n'est pas une donnée
     * publique. La restauration de session (`tmodeler.restoreSession`) pose l'identité avec
     * `ngomaSetCurrentUser` AVANT d'appeler cette fonction, ce qui la rend compatible.
     */
    fun users(query: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        requireCurrentUser(User.tms.all())
        val q = query.trim().lowercase()
        "[" + User.tms.all()
            .filter { it.name_.lowercase().contains(q) || it.bio_.lowercase().contains(q) }
            .joinToString(",") { userJson(it) } + "]"
    }
    }

    /**
     * L'utilisateur [id], ou `null` s'il n'existe pas (session obsolète).
     * La session est obligatoire, comme pour [users] : une session obsolète est refusée par
     * `requireCurrentUser`, et le pont efface alors l'identité locale.
     */
    fun user(id: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        requireCurrentUser(User.tms.all())
        User.tms.all().firstOrNull { it._id_ == id }?.let { userJson(it) } ?: "null"
    }
    }

    fun updateProfile(name: String, bio: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val u = requireCurrentUser(User.tms.all())
        if (name.trim().isNotBlank()) u.name_ = name.trim()
        u.bio_ = bio
        User.tms.save(u)
        userJson(u)
    }
    }

    /**
     * Supprime le compte et tous les liens personnels ; les contenus (messages, publications) restent
     * pour l'historique des autres. Tout se fait dans le même bloc TGate.
     * Les conversations privées devenues sans membre sont supprimées : aucune ligne orpheline.
     */
    fun deleteAccount(reply: (String) -> Unit) = TGate.data { finish(reply) {
        val mine = listOf(requireCurrentUser(User.tms.all()))
        val me = mine[0]._id_
        ConversationParticipant.tms.delete(
            true,
            ConversationParticipant.tms.all().filter { refId(it.user) == me },
        )
        MessageReaction.tms.delete(true, MessageReaction.tms.all().filter { refId(it.user) == me })
        PostLike.tms.delete(true, PostLike.tms.all().filter { refId(it.user) == me })
        CommentLike.tms.delete(true, CommentLike.tms.all().filter { refId(it.user) == me })
        User.tms.delete(true, mine)
        // Les conversations qui n'ont plus aucun membre n'ont plus de sens : on les retire avec leurs
        // messages. Celles qui gardent d'autres membres restent intactes (historique des autres).
        val remaining = ConversationParticipant.tms.all().map { refId(it.conversation) }.toSet()
        val orphans = Conversation.tms.all().filter { it._id_ !in remaining }
        if (orphans.isNotEmpty()) {
            val orphanIds = orphans.map { it._id_ }.toSet()
            MessageReaction.tms.delete(true, MessageReaction.tms.all().filter { refId(it.message) in orphanIds })
            Message.tms.delete(true, Message.tms.all().filter { refId(it.conversation) in orphanIds })
            Conversation.tms.delete(true, orphans)
        }
        currentUserId = -1L
        """{"ok":true}"""
    }
    }

    // ---------------------------------------------------------------- messagerie

    fun conversations(reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        val participants = ConversationParticipant.tms.all()
        val messages = Message.tms.all()
        val reactions = MessageReaction.tms.all()
        val mine = participants.filter { refId(it.user) == me }.map { refId(it.conversation) }.toSet()
        val items = Conversation.tms.all()
            .filter { it._id_ in mine }
            .sortedByDescending { c ->
                messages.filter { refId(it.conversation) == c._id_ && !it.deleted_ }
                    .maxOfOrNull { msOf(it.createdAt) } ?: 0.0
            }
            .joinToString(",") { conversationJson(it, me, participants, messages, reactions) }
        "[$items]"
    }
    }

    fun messages(conversationId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        requireConversation(Conversation.tms.all(), conversationId)
        // Sans cette ligne, n'importe qui pouvait lire un fil privé en connaissant son _id.
        requireParticipant(ConversationParticipant.tms.all(), conversationId, me)
        val reactions = MessageReaction.tms.all()
        "[" + Message.tms.all()
            .filter { refId(it.conversation) == conversationId }
            .sortedBy { msOf(it.createdAt) }
            .joinToString(",") { messageJson(it, reactions) } + "]"
    }
    }

    /**
     * Construit la participation d'un utilisateur sans toucher à la base : l'appelant l'enregistre
     * depuis le bloc TGate où il lit la conversation et l'utilisateur.
     */
    private fun newParticipant(conv: Conversation, user: User): ConversationParticipant =
        ConversationParticipant().apply {
            this.conversation_ = conv
            this.user_ = user
            this.pinned_ = false
            this.muted_ = false
            this.archived_ = false
            this.joinedAt.setValue(now())
        }

    // ---------------------------------------------------------------- autorisations
    //
    // Ces fonctions ne lisent PAS la base : elles ne prennent que des données DÉJÀ lues dans le bloc
    // TGate courant (voir l'en-tête : `all`/`save`/`delete` exigent un contexte fourni par TGate.data).
    // Elles centralisent les règles, pour qu'un junior n'ait pas à les recopier ni à les oublier.

    /** Utilisateur courant, qui doit être positif ET exister dans la base, sinon `NO_CURRENT_USER`. */
    private fun requireCurrentUser(users: List<User>): User {
        val id = currentUserId
        if (id <= 0) throw NgomaError("NO_CURRENT_USER")
        return users.firstOrNull { it._id_ == id } ?: throw NgomaError("NO_CURRENT_USER")
    }

    /** Conversation existante, sinon `CONVERSATION_NOT_FOUND`. */
    private fun requireConversation(conversations: List<Conversation>, conversationId: Long): Conversation =
        conversations.firstOrNull { it._id_ == conversationId } ?: throw NgomaError("CONVERSATION_NOT_FOUND")

    /**
     * Participation réelle de [userId] à [conversationId], sinon `FORBIDDEN`.
     * Une opération n'inscrit JAMAIS un utilisateur de force : c'est exactement la faille corrigée par F1-16.
     */
    private fun requireParticipant(
        participants: List<ConversationParticipant>,
        conversationId: Long,
        userId: Long,
    ): ConversationParticipant = participants.firstOrNull {
        refId(it.conversation) == conversationId && refId(it.user) == userId
    } ?: throw NgomaError("FORBIDDEN")

    /** Message existant, sinon `MESSAGE_NOT_FOUND`. */
    private fun requireMessage(messages: List<Message>, messageId: Long): Message =
        messages.firstOrNull { it._id_ == messageId } ?: throw NgomaError("MESSAGE_NOT_FOUND")

    fun send(conversationId: Long, text: String, replyToId: Long, attachment: String, reply: (String) -> Unit) =
        TGate.data {
            finish(reply) {
            val author = requireCurrentUser(User.tms.all())
            val me = author._id_
            val conv = requireConversation(Conversation.tms.all(), conversationId)
            // Appartenance obligatoire : aucun envoi, donc aucune participation, n'est créé « au passage ».
            val participation = requireParticipant(ConversationParticipant.tms.all(), conversationId, me)
            val body = text.trim()
            // RG : un message doit avoir un texte ou une pièce jointe (jamais un message vide).
            if (body.isEmpty() && attachment.isBlank()) throw NgomaError("EMPTY_MESSAGE")

            val messages = Message.tms.all()
            // RG7 : une réponse cite un message de la MÊME conversation. Une référence invalide est une
            // erreur explicite, jamais ignorée en silence.
            val replyTo = if (replyToId > 0) {
                messages.firstOrNull { it._id_ == replyToId && refId(it.conversation) == conversationId }
                    ?: throw NgomaError("REPLY_NOT_FOUND")
            } else null

            val m = Message().apply {
                this.conversation_ = conv
                this.author_ = author
                this.text_ = body
                // FileField est facultatif : ne jamais lui donner une chaîne vide (isValid échouerait).
                if (attachment.isNotBlank()) this.attachment.setValue(attachment.trim())
                if (replyTo != null) this.replyTo_ = replyTo
                this.createdAt.setValue(now())
                this.edited_ = false
                this.deleted_ = false
            }
            Message.tms.save(m)

            conv.updatedAt.setValue(now())
            Conversation.tms.save(conv)

            // L'expéditeur a lu jusqu'à son propre message.
            participation.lastReadAt.setValue(now())
            ConversationParticipant.tms.save(participation)

            messageJson(m, MessageReaction.tms.all())
            }
        }

    fun editMessage(messageId: Long, text: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        val m = requireMessage(Message.tms.all(), messageId)
        // Appartenance : on ne modifie que dans une conversation dont on est membre…
        requireParticipant(ConversationParticipant.tms.all(), refId(m.conversation), me)
        // …et que son propre message (contrôle d'auteur réel, pas seulement d'interface).
        if (refId(m.author) != me) throw NgomaError("FORBIDDEN")
        if (m.deleted_) throw NgomaError("MESSAGE_DELETED")
        if (text.trim().isEmpty() && fileValue(m.attachment) == null) throw NgomaError("EMPTY_MESSAGE")
        m.text_ = text.trim()
        m.edited_ = true
        Message.tms.save(m)
        messageJson(m, MessageReaction.tms.all())
    }
    }

    fun deleteMessage(messageId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        val m = requireMessage(Message.tms.all(), messageId)
        requireParticipant(ConversationParticipant.tms.all(), refId(m.conversation), me)
        if (refId(m.author) != me) throw NgomaError("FORBIDDEN")
        // Suppression logique : le message reste en base pour les citations et les autres membres.
        m.deleted_ = true
        m.text_ = ""
        m.attachment.clearValue()
        Message.tms.save(m)
        messageJson(m, MessageReaction.tms.all())
    }
    }

    /** Bascule la réaction de l'utilisateur courant : même emoji = retrait, sinon remplacement. */
    fun react(messageId: Long, emoji: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val author = requireCurrentUser(User.tms.all())
        val me = author._id_
        val m = requireMessage(Message.tms.all(), messageId)
        // Appartenance d'abord : un non-membre reçoit FORBIDDEN, et ne peut donc pas réagir.
        requireParticipant(ConversationParticipant.tms.all(), refId(m.conversation), me)
        if (m.deleted_) throw NgomaError("MESSAGE_DELETED")
        if (emoji.isBlank()) throw NgomaError("EMPTY_EMOJI")
        val reactions = MessageReaction.tms.all()
        val mine = reactions.firstOrNull { refId(it.message) == messageId && refId(it.user) == me }
        if (mine != null) {
            if (mine.emoji_ == emoji) {
                MessageReaction.tms.delete(true, listOf(mine))
            } else {
                mine.emoji_ = emoji
                MessageReaction.tms.save(mine)
            }
        } else {
            MessageReaction().apply {
                this.message_ = m
                this.user_ = author
                this.emoji_ = emoji
                this.createdAt.setValue(now())
            }.also { MessageReaction.tms.save(it) }
        }
        messageJson(m, MessageReaction.tms.all())
    }
    }

    fun markRead(conversationId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        requireConversation(Conversation.tms.all(), conversationId)
        // Seul un membre existant peut marquer lu : aucune participation créée pour la circonstance.
        val p = requireParticipant(ConversationParticipant.tms.all(), conversationId, me)
        p.lastReadAt.setValue(now())
        ConversationParticipant.tms.save(p)
        """{"ok":true}"""
    }
    }

    fun setFlag(conversationId: Long, flag: String, value: Boolean, reply: (String) -> Unit) = TGate.data { finish(reply) {
        if (flag != "pinned" && flag != "muted" && flag != "archived") throw NgomaError("UNKNOWN_FLAG")
        val me = requireCurrentUser(User.tms.all())._id_
        requireConversation(Conversation.tms.all(), conversationId)
        // Un utilisateur ne modifie que SES préférences : la participation doit déjà exister.
        val p = requireParticipant(ConversationParticipant.tms.all(), conversationId, me)
        when (flag) {
            "pinned" -> p.pinned_ = value
            "muted" -> p.muted_ = value
            "archived" -> p.archived_ = value
        }
        ConversationParticipant.tms.save(p)
        """{"ok":true}"""
    }
    }

    /**
     * Crée une conversation de groupe vide (le créateur en est le seul membre).
     * Aucun autre utilisateur n'est ajouté : pour discuter à deux, utiliser `startConversationWith`.
     */
    fun createConversation(title: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())
        val c = Conversation().apply {
            this.title_ = title.trim().ifBlank { "Nouvelle conversation" }
            this.createdAt.setValue(now())
            this.updatedAt.setValue(now())
        }
        Conversation.tms.save(c)
        newParticipant(c, me).also { ConversationParticipant.tms.save(it) }
        """{"id":${c._id_}}"""
    }
    }

    fun startConversationWith(userId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())
        if (userId == me._id_) throw NgomaError("INVALID_TARGET")
        val other = User.tms.all().firstOrNull { it._id_ == userId } ?: throw NgomaError("USER_NOT_FOUND")
        // Réutilise UNIQUEMENT une conversation privée : exactement DEUX membres, l'appelant et la cible.
        // Une conversation de groupe qui contient aussi ces deux personnes ne doit jamais être retournée
        // (elle resterait un groupe à plusieurs membres) : on exige donc la cardinalité exacte de 2.
        val participants = ConversationParticipant.tms.all()
        for (c in Conversation.tms.all()) {
            val members = participants.filter { refId(it.conversation) == c._id_ }.map { refId(it.user) }.toSet()
            if (members.size == 2 && me._id_ in members && userId in members) {
                return@finish """{"id":${c._id_}}"""
            }
        }
        val c = Conversation().apply {
            this.title_ = other.name_
            this.createdAt.setValue(now())
            this.updatedAt.setValue(now())
        }
        Conversation.tms.save(c)
        newParticipant(c, me).also { ConversationParticipant.tms.save(it) }
        newParticipant(c, other).also { ConversationParticipant.tms.save(it) }
        """{"id":${c._id_}}"""
    }
    }

    /**
     * Ajoute un membre à une conversation existante (futur écran Participants).
     *
     * Règle métier F1-16 (volontairement simple, aucun système de rôles pour ce périmètre) :
     * - l'appelant doit être un MEMBRE déjà existant de la conversation ; sinon `FORBIDDEN`
     *   (un non-membre ne peut donc jamais s'ajouter, ni ajouter quelqu'un, dans un fil étranger) ;
     * - la cible doit être un utilisateur EXISTANT ; sinon `USER_NOT_FOUND` ;
     * - un utilisateur ne peut pas être ajouté deux fois ; sinon `ALREADY_PARTICIPANT`.
     * Tout membre peut ajouter tout utilisateur : le rôle « administrateur » est hors périmètre F1-16.
     */
    fun addParticipant(conversationId: Long, userId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())
        requireConversation(Conversation.tms.all(), conversationId)
        val participants = ConversationParticipant.tms.all()
        requireParticipant(participants, conversationId, me._id_)
        val target = User.tms.all().firstOrNull { it._id_ == userId } ?: throw NgomaError("USER_NOT_FOUND")
        participants.firstOrNull { refId(it.conversation) == conversationId && refId(it.user) == userId }
            ?.let { throw NgomaError("ALREADY_PARTICIPANT") }
        val conv = requireConversation(Conversation.tms.all(), conversationId)
        newParticipant(conv, target).also { ConversationParticipant.tms.save(it) }
        """{"ok":true}"""
    }
    }

    // ---------------------------------------------------------------- publications

    /**
     * Publications, selon la convention de [userId] :
     * - `0` : fil général (toutes les publications non supprimées) ;
     * - `-1` : publications de l'utilisateur connecté ;
     * - `id > 0` : publications de cet utilisateur (tableau vide si l'identifiant est inconnu) ;
     * - `id < -1` : `INVALID_USER`.
     * La session est obligatoire dans tous les cas (`NO_CURRENT_USER`).
     */
    fun posts(userId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        if (userId < -1) throw NgomaError("INVALID_USER")
        val authorId = when (userId) {
            0L -> null
            -1L -> me
            else -> userId
        }
        val likes = PostLike.tms.all()
        "[" + Post.tms.all()
            .filter { !it.deleted_ && (authorId == null || refId(it.author) == authorId) }
            .sortedByDescending { msOf(it.createdAt) }
            .joinToString(",") { postJson(it, likes) } + "]"
    }
    }

    fun publish(caption: String, mediaPath: String, mediaType: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val author = requireCurrentUser(User.tms.all())
        val text = caption.trim()
        if (text.isEmpty() && mediaPath.isBlank()) throw NgomaError("EMPTY_POST")
        val p = Post().apply {
            this.author_ = author
            this.caption_ = text
            if (mediaPath.isNotBlank()) this.media.setValue(mediaPath)
            this.mediaType_ = if (mediaPath.isBlank()) "" else if (mediaType == "image") "image" else "video"
            this.createdAt.setValue(now())
            this.edited_ = false
            this.deleted_ = false
        }
        Post.tms.save(p)
        postJson(p, PostLike.tms.all())
    }
    }

    fun editPost(postId: Long, caption: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        val p = Post.tms.all().firstOrNull { it._id_ == postId && !it.deleted_ }
            ?: throw NgomaError("POST_NOT_FOUND")
        if (refId(p.author) != me) throw NgomaError("FORBIDDEN")
        if (caption.trim().isEmpty() && fileValue(p.media) == null) throw NgomaError("EMPTY_POST")
        p.caption_ = caption.trim()
        p.edited_ = true
        Post.tms.save(p)
        postJson(p, PostLike.tms.all())
    }
    }

    fun deletePost(postId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        val p = Post.tms.all().firstOrNull { it._id_ == postId && !it.deleted_ }
            ?: throw NgomaError("POST_NOT_FOUND")
        if (refId(p.author) != me) throw NgomaError("FORBIDDEN")
        p.deleted_ = true
        Post.tms.save(p)
        """{"ok":true}"""
    }
    }

    fun togglePostLike(postId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val author = requireCurrentUser(User.tms.all())
        val me = author._id_
        // Une publication supprimée n'est plus un contenu actif : plus de j'aime possible.
        val p = Post.tms.all().firstOrNull { it._id_ == postId && !it.deleted_ }
            ?: throw NgomaError("POST_NOT_FOUND")
        val likes = PostLike.tms.all()
        val mine = likes.firstOrNull { refId(it.post) == postId && refId(it.user) == me }
        if (mine != null) {
            PostLike.tms.delete(true, listOf(mine))
        } else {
            PostLike().apply {
                this.post_ = p
                this.user_ = author
                this.createdAt.setValue(now())
            }.also { PostLike.tms.save(it) }
        }
        postJson(p, PostLike.tms.all())
    }
    }

    fun comments(postId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        requireCurrentUser(User.tms.all())
        Post.tms.all().firstOrNull { it._id_ == postId && !it.deleted_ } ?: throw NgomaError("POST_NOT_FOUND")
        val likes = CommentLike.tms.all()
        "[" + Comment.tms.all()
            .filter { refId(it.post) == postId }
            .sortedBy { msOf(it.createdAt) }
            .joinToString(",") { commentJson(it, likes) } + "]"
    }
    }

    fun addComment(postId: Long, text: String, parentId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val author = requireCurrentUser(User.tms.all())
        // Chaque commentaire est GET (confirmé par les tests) : le parent est lu dans la même liste.
        val comments = Comment.tms.all()
        val p = Post.tms.all().firstOrNull { it._id_ == postId && !it.deleted_ }
            ?: throw NgomaError("POST_NOT_FOUND")
        if (text.trim().isEmpty()) throw NgomaError("EMPTY_COMMENT")
        // RG7 : une réponse reste dans la publication de son commentaire parent. Une référence
        // invalide est une erreur explicite (plus jamais ignorée en silence).
        val parent = if (parentId > 0) {
            comments.firstOrNull { it._id_ == parentId && refId(it.post) == postId && !it.deleted_ }
                ?: throw NgomaError("PARENT_NOT_FOUND")
        } else null
        val c = Comment().apply {
            this.post_ = p
            this.author_ = author
            this.text_ = text.trim()
            if (parent != null) this.parent_ = parent
            this.createdAt.setValue(now())
            this.edited_ = false
            this.deleted_ = false
        }
        Comment.tms.save(c)
        commentJson(c, CommentLike.tms.all())
    }
    }

    fun editComment(commentId: Long, text: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        val c = Comment.tms.all().firstOrNull { it._id_ == commentId && !it.deleted_ }
            ?: throw NgomaError("COMMENT_NOT_FOUND")
        if (refId(c.author) != me) throw NgomaError("FORBIDDEN")
        if (text.trim().isEmpty()) throw NgomaError("EMPTY_COMMENT")
        c.text_ = text.trim()
        c.edited_ = true
        Comment.tms.save(c)
        commentJson(c, CommentLike.tms.all())
    }
    }

    fun deleteComment(commentId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val me = requireCurrentUser(User.tms.all())._id_
        val c = Comment.tms.all().firstOrNull { it._id_ == commentId && !it.deleted_ }
            ?: throw NgomaError("COMMENT_NOT_FOUND")
        if (refId(c.author) != me) throw NgomaError("FORBIDDEN")
        c.deleted_ = true
        c.text_ = ""
        Comment.tms.save(c)
        commentJson(c, CommentLike.tms.all())
    }
    }

    fun toggleCommentLike(commentId: Long, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val author = requireCurrentUser(User.tms.all())
        val me = author._id_
        val c = Comment.tms.all().firstOrNull { it._id_ == commentId && !it.deleted_ }
            ?: throw NgomaError("COMMENT_NOT_FOUND")
        val likes = CommentLike.tms.all()
        val mine = likes.firstOrNull { refId(it.comment) == commentId && refId(it.user) == me }
        if (mine != null) {
            CommentLike.tms.delete(true, listOf(mine))
        } else {
            CommentLike().apply {
                this.comment_ = c
                this.user_ = author
                this.createdAt.setValue(now())
            }.also { CommentLike.tms.save(it) }
        }
        commentJson(c, CommentLike.tms.all())
    }
    }

    // ---------------------------------------------------------------- notes (démo TModeler)

    fun createNote(title: String, content: String, reply: (String) -> Unit) = TGate.data { finish(reply) {
        val note = Note().apply {
            this.title_ = title
            this.content_ = content
        }
        Note.tms.save(note)
        """{"id":${note._id_}}"""
    }
    }

    fun noteCount(reply: (String) -> Unit) = TGate.data {
        finish(reply) { """{"count":${Note.tms.all().size}}""" }
    }

    // ---------------------------------------------------------------- fichiers (TFile)
    //
    // Le système de fichiers virtuel TModeler n'est pas la base : pas de TGate ici. Ces fonctions sont
    // appelées uniquement depuis le thread principal (appels JS synchrones).

    fun stageFile(path: String, base64: String, append: Boolean): Boolean = try {
        TFile(path).writeBytes(Base64.decode(base64), append)
        true
    } catch (t: Throwable) {
        println("NGoma stageFile: ${t.message ?: t}")
        false
    }

    fun readFileBase64(path: String): String = try {
        val f = TFile(path)
        if (!f.exists()) "" else Base64.encode(f.readBytes())
    } catch (t: Throwable) {
        println("NGoma readFileBase64: ${t.message ?: t}")
        ""
    }

    fun discardFile(path: String): Boolean = try {
        TFile(path).delete()
    } catch (t: Throwable) {
        println("NGoma discardFile: ${t.message ?: t}")
        false
    }

    fun fileExists(path: String): Boolean = try {
        TFile(path).exists()
    } catch (t: Throwable) {
        false
    }
}

// ---------------------------------------------------------------- exports JS
//
// Contrat : chaque opération asynchrone reçoit un callback `(String) -> Unit` appelé UNE fois, depuis
// le bloc TGate.data, avec le JSON du résultat (ou {"error":"CODE"}).

@JsExport @JsName("ngomaInit")
fun ngomaInit(dbName: String): Boolean = try {
    NGomaBridge.init(dbName)
} catch (t: Throwable) {
    println("NGoma init: ${t.message ?: t}")
    false
}

@JsExport @JsName("ngomaSetCurrentUser")
fun ngomaSetCurrentUser(id: Double) { NGomaBridge.currentUserId = id.toLong() }

@JsExport @JsName("ngomaCurrentUserId")
fun ngomaCurrentUserId(): Double = NGomaBridge.currentUserId.toDouble()

@JsExport @JsName("ngomaRegister")
fun ngomaRegister(name: String, identifier: String, passwordHash: String, done: (String) -> Unit) =
    NGomaBridge.register(name, identifier, passwordHash, done)

@JsExport @JsName("ngomaLogin")
fun ngomaLogin(identifier: String, passwordHash: String, done: (String) -> Unit) =
    NGomaBridge.login(identifier, passwordHash, done)

@JsExport @JsName("ngomaLogout")
fun ngomaLogout() { NGomaBridge.currentUserId = -1L }

@JsExport @JsName("ngomaUsers")
fun ngomaUsers(query: String, done: (String) -> Unit) = NGomaBridge.users(query, done)

@JsExport @JsName("ngomaUser")
fun ngomaUser(id: Double, done: (String) -> Unit) = NGomaBridge.user(id.toLong(), done)

@JsExport @JsName("ngomaUpdateProfile")
fun ngomaUpdateProfile(name: String, bio: String, done: (String) -> Unit) =
    NGomaBridge.updateProfile(name, bio, done)

@JsExport @JsName("ngomaDeleteAccount")
fun ngomaDeleteAccount(done: (String) -> Unit) = NGomaBridge.deleteAccount(done)

@JsExport @JsName("ngomaConversations")
fun ngomaConversations(done: (String) -> Unit) = NGomaBridge.conversations(done)

@JsExport @JsName("ngomaMessages")
fun ngomaMessages(conversationId: Double, done: (String) -> Unit) =
    NGomaBridge.messages(conversationId.toLong(), done)

@JsExport @JsName("ngomaSend")
fun ngomaSend(conversationId: Double, text: String, replyToId: Double, attachment: String, done: (String) -> Unit) =
    NGomaBridge.send(conversationId.toLong(), text, replyToId.toLong(), attachment, done)

@JsExport @JsName("ngomaEditMessage")
fun ngomaEditMessage(messageId: Double, text: String, done: (String) -> Unit) =
    NGomaBridge.editMessage(messageId.toLong(), text, done)

@JsExport @JsName("ngomaDeleteMessage")
fun ngomaDeleteMessage(messageId: Double, done: (String) -> Unit) =
    NGomaBridge.deleteMessage(messageId.toLong(), done)

@JsExport @JsName("ngomaReact")
fun ngomaReact(messageId: Double, emoji: String, done: (String) -> Unit) =
    NGomaBridge.react(messageId.toLong(), emoji, done)

@JsExport @JsName("ngomaMarkRead")
fun ngomaMarkRead(conversationId: Double, done: (String) -> Unit) =
    NGomaBridge.markRead(conversationId.toLong(), done)

@JsExport @JsName("ngomaSetFlag")
fun ngomaSetFlag(conversationId: Double, flag: String, value: Boolean, done: (String) -> Unit) =
    NGomaBridge.setFlag(conversationId.toLong(), flag, value, done)

@JsExport @JsName("ngomaCreateConversation")
fun ngomaCreateConversation(title: String, done: (String) -> Unit) =
    NGomaBridge.createConversation(title, done)

@JsExport @JsName("ngomaStartConversationWith")
fun ngomaStartConversationWith(userId: Double, done: (String) -> Unit) =
    NGomaBridge.startConversationWith(userId.toLong(), done)

@JsExport @JsName("ngomaAddParticipant")
fun ngomaAddParticipant(conversationId: Double, userId: Double, done: (String) -> Unit) =
    NGomaBridge.addParticipant(conversationId.toLong(), userId.toLong(), done)

@JsExport @JsName("ngomaPosts")
fun ngomaPosts(userId: Double, done: (String) -> Unit) = NGomaBridge.posts(userId.toLong(), done)

@JsExport @JsName("ngomaPublish")
fun ngomaPublish(caption: String, mediaPath: String, mediaType: String, done: (String) -> Unit) =
    NGomaBridge.publish(caption, mediaPath, mediaType, done)

@JsExport @JsName("ngomaEditPost")
fun ngomaEditPost(postId: Double, caption: String, done: (String) -> Unit) =
    NGomaBridge.editPost(postId.toLong(), caption, done)

@JsExport @JsName("ngomaDeletePost")
fun ngomaDeletePost(postId: Double, done: (String) -> Unit) =
    NGomaBridge.deletePost(postId.toLong(), done)

@JsExport @JsName("ngomaTogglePostLike")
fun ngomaTogglePostLike(postId: Double, done: (String) -> Unit) =
    NGomaBridge.togglePostLike(postId.toLong(), done)

@JsExport @JsName("ngomaComments")
fun ngomaComments(postId: Double, done: (String) -> Unit) = NGomaBridge.comments(postId.toLong(), done)

@JsExport @JsName("ngomaAddComment")
fun ngomaAddComment(postId: Double, text: String, parentId: Double, done: (String) -> Unit) =
    NGomaBridge.addComment(postId.toLong(), text, parentId.toLong(), done)

@JsExport @JsName("ngomaEditComment")
fun ngomaEditComment(commentId: Double, text: String, done: (String) -> Unit) =
    NGomaBridge.editComment(commentId.toLong(), text, done)

@JsExport @JsName("ngomaDeleteComment")
fun ngomaDeleteComment(commentId: Double, done: (String) -> Unit) =
    NGomaBridge.deleteComment(commentId.toLong(), done)

@JsExport @JsName("ngomaToggleCommentLike")
fun ngomaToggleCommentLike(commentId: Double, done: (String) -> Unit) =
    NGomaBridge.toggleCommentLike(commentId.toLong(), done)

@JsExport @JsName("ngomaStageFile")
fun ngomaStageFile(path: String, base64: String, append: Boolean): Boolean =
    NGomaBridge.stageFile(path, base64, append)

@JsExport @JsName("ngomaReadFileBase64")
fun ngomaReadFileBase64(path: String): String = NGomaBridge.readFileBase64(path)

@JsExport @JsName("ngomaDiscardFile")
fun ngomaDiscardFile(path: String): Boolean = NGomaBridge.discardFile(path)

@JsExport @JsName("ngomaFileExists")
fun ngomaFileExists(path: String): Boolean = NGomaBridge.fileExists(path)

// Conservés pour compatibilité avec src/lib/tm.ts et l'écran de démonstration Note.
@JsExport @JsName("ngomaCreateNote")
fun ngomaCreateNote(title: String, content: String, done: (String) -> Unit) =
    NGomaBridge.createNote(title, content, done)

@JsExport @JsName("ngomaNoteCount")
fun ngomaNoteCount(done: (String) -> Unit) = NGomaBridge.noteCount(done)
