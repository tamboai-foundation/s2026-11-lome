package ai.tambo.foundation.ngoma.models

import ai.tambo.tmodeler.field.advanced.BoolField
import ai.tambo.tmodeler.field.advanced.ModelField
import ai.tambo.tmodeler.field.advanced.TimeField
import ai.tambo.tmodeler.field.common.TextField
import ai.tambo.tmodeler.field.media.FileField
import ai.tambo.tmodeler.model.TModel
import ai.tambo.tmodeler.model.TMignore
import ai.tambo.tmodeler.ms.Tms

/**
 * Message d'une conversation.
 *
 * `replyTo` référence le message cité (même conversation, éventuellement vide).
 * `attachment` est un média TModeler (jamais une URL temporaire).
 * La suppression est logique : le contenu reste en base avec `deleted = true`.
 */
class Message : TModel<Message>() {

    var conversation = ModelField(Conversation::class)
    var author = ModelField(User::class)
    var text = TextField().default("")
    var attachment = FileField()
    var replyTo = ModelField(Message::class)
    var createdAt = TimeField()
    var edited = BoolField().default(false)
    var deleted = BoolField().default(false)

    @TMignore var conversation_ by conversation
    @TMignore var author_ by author
    @TMignore var text_ by text
    @TMignore var attachment_ by attachment
    @TMignore var replyTo_ by replyTo
    @TMignore var createdAt_ by createdAt
    @TMignore var edited_ by edited
    @TMignore var deleted_ by deleted

    companion object {
        val tms by lazy { Tms(Message::class) }
    }
}
