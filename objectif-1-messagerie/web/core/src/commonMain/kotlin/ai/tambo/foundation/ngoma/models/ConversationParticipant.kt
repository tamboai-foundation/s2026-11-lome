package ai.tambo.foundation.ngoma.models

import ai.tambo.tmodeler.field.advanced.BoolField
import ai.tambo.tmodeler.field.advanced.ModelField
import ai.tambo.tmodeler.field.advanced.TimeField
import ai.tambo.tmodeler.model.TModel
import ai.tambo.tmodeler.model.TMignore
import ai.tambo.tmodeler.ms.Tms

/**
 * Participation d'un utilisateur à une conversation (association n,n porteuse d'attributs).
 *
 * Règle : un seul participant par couple (conversation, user).
 * `lastReadAt` permet de calculer le nombre de messages non lus ; aucun compteur n'est stocké.
 */
class ConversationParticipant : TModel<ConversationParticipant>() {

    var conversation = ModelField(Conversation::class)
    var user = ModelField(User::class)
    var pinned = BoolField().default(false)
    var muted = BoolField().default(false)
    var archived = BoolField().default(false)
    var lastReadAt = TimeField()
    var joinedAt = TimeField()

    @TMignore var conversation_ by conversation
    @TMignore var user_ by user
    @TMignore var pinned_ by pinned
    @TMignore var muted_ by muted
    @TMignore var archived_ by archived
    @TMignore var lastReadAt_ by lastReadAt
    @TMignore var joinedAt_ by joinedAt

    companion object {
        val tms by lazy { Tms(ConversationParticipant::class) }
    }
}
