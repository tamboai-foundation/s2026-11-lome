package ai.tambo.foundation.ngoma.models

import ai.tambo.tmodeler.field.advanced.ModelField
import ai.tambo.tmodeler.field.advanced.TimeField
import ai.tambo.tmodeler.field.common.TextField
import ai.tambo.tmodeler.model.TModel
import ai.tambo.tmodeler.model.TMignore
import ai.tambo.tmodeler.ms.Tms

/**
 * Réaction d'un utilisateur à un message (association n,n porteuse de l'emoji).
 *
 * Règle : une seule réaction par couple (message, user). L'interface remplace la réaction
 * existante au lieu d'en créer une seconde.
 */
class MessageReaction : TModel<MessageReaction>() {

    var message = ModelField(Message::class)
    var user = ModelField(User::class)
    var emoji = TextField().default("")
    var createdAt = TimeField()

    @TMignore var message_ by message
    @TMignore var user_ by user
    @TMignore var emoji_ by emoji
    @TMignore var createdAt_ by createdAt

    companion object {
        val tms by lazy { Tms(MessageReaction::class) }
    }
}
