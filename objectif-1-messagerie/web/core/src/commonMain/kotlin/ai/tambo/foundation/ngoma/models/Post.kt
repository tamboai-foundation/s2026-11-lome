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
 * Publication du fil vidéo : légende, photo ou vidéo facultative.
 *
 * `media` est un média TModeler et `mediaType` vaut `image`, `video` ou est vide.
 * Une publication sans média est acceptée (légende seule).
 */
class Post : TModel<Post>() {

    var author = ModelField(User::class)
    var caption = TextField().default("")
    var media = FileField()
    var mediaType = TextField().default("")
    var createdAt = TimeField()
    var edited = BoolField().default(false)
    var deleted = BoolField().default(false)

    @TMignore var author_ by author
    @TMignore var caption_ by caption
    @TMignore var media_ by media
    @TMignore var mediaType_ by mediaType
    @TMignore var createdAt_ by createdAt
    @TMignore var edited_ by edited
    @TMignore var deleted_ by deleted

    companion object {
        val tms by lazy { Tms(Post::class) }
    }
}
