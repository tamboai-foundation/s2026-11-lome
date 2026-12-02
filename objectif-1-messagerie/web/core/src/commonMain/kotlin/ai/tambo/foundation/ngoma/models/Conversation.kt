package ai.tambo.foundation.ngoma.models

import ai.tambo.tmodeler.field.advanced.TimeField
import ai.tambo.tmodeler.field.common.TextField
import ai.tambo.tmodeler.model.TModel
import ai.tambo.tmodeler.model.TMignore
import ai.tambo.tmodeler.ms.Tms

/**
 * Conversation de messagerie.
 *
 * Les préférences propres à chaque membre (épinglage, sourdine, archivage, dernière lecture)
 * sont portées par [ConversationParticipant], pas par la conversation.
 */
class Conversation : TModel<Conversation>() {

    var title = TextField().default("")
    var createdAt = TimeField()
    var updatedAt = TimeField()

    @TMignore var title_ by title
    @TMignore var createdAt_ by createdAt
    @TMignore var updatedAt_ by updatedAt

    companion object {
        val tms by lazy { Tms(Conversation::class) }
    }
}
