package ai.tambo.foundation.ngoma.models

import ai.tambo.tmodeler.field.advanced.TimeField
import ai.tambo.tmodeler.field.common.TextField
import ai.tambo.tmodeler.model.TModel
import ai.tambo.tmodeler.model.TMignore
import ai.tambo.tmodeler.ms.Tms

/**
 * Compte utilisateur NGoma.
 *
 * `identifier` (email ou téléphone) sert à la connexion et doit être unique.
 * `passwordHash` reçoit l'empreinte calculée par le bridge, jamais le mot de passe en clair.
 * `_id` (clé locale) et `id` (identifiant serveur) sont fournis par TModel.
 */
class User : TModel<User>() {

    var name = TextField().default("")
    var identifier = TextField().default("").unique().notNull()
    var passwordHash = TextField().default("")
    var bio = TextField().default("")
    var joinedAt = TimeField()

    @TMignore var name_ by name
    @TMignore var identifier_ by identifier
    @TMignore var passwordHash_ by passwordHash
    @TMignore var bio_ by bio
    @TMignore var joinedAt_ by joinedAt

    companion object {
        val tms by lazy { Tms(User::class) }
    }
}
