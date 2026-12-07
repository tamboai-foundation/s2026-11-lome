# NGoma — Documentation de conception (SI-M01)

Ce dossier rassemble les livrables de conception du module **SI-M01** de NGoma
(Team Lomé, TAMBOai Foundation). Ils décrivent le système d'information, le modèle
de données et le plan de raccordement à l'interface React existante.

| Livrable | Fichier | Contenu |
|---|---|---|
| 1. Cahier de conception | [`01-cahier-conception.md`](01-cahier-conception.md) | contexte, objectifs, périmètre, acteurs, modules, règles (RG1–RG13), architecture, limites |
| 2. MCD | [`ngoma-modele-donnees.md`](ngoma-modele-donnees.md#2-mcd) | entités, attributs, identifiants, associations, cardinalités (Mermaid) |
| 3. MLD | [`ngoma-modele-donnees.md`](ngoma-modele-donnees.md#3-mld) | tables, clés primaires/étrangères, types, unicité, nullité, index |
| 4. Dictionnaire de données | [`03-dictionnaire-donnees.md`](03-dictionnaire-donnees.md) | un tableau par entité : attribut, type, obligatoire, clé, description |
| 5. Modèles TModeler | [`04-modeles-tmodeler.md`](04-modeles-tmodeler.md) | définition Kotlin, champs, relations, validation, persistance, dépendances |
| 6. Correspondance frontend | [`05-correspondance-frontend.md`](05-correspondance-frontend.md) | modèles ↔ types React/TypeScript, incohérences et corrections |
| 7. Plan d'implémentation | [`06-plan-implementation.md`](06-plan-implementation.md) | ordre de réalisation, fichiers, dépendances, tâches, critères de validation |

## Ordre de lecture conseillé

1. Lire le cahier de conception pour comprendre le périmètre et les choix.
2. Lire le MCD puis le MLD pour comprendre les données.
3. Utiliser le dictionnaire comme référence de terrain pour coder.
4. Lire les modèles TModeler et leur correspondance frontend avant de toucher au bridge.
5. Suivre le plan d'implémentation pour reproduire ou étendre le travail.

## Conventions de lecture

- **MCD** : modèle conceptuel, indépendant de la technologie.
- **MLD** : modèle relationnel, avec les colonnes réellement manipulées par TModeler.
- **`_id`** : clé primaire locale auto-incrémentée, utilisée par l'interface.
- **`id`** : identifiant serveur fourni par TModeler pour la synchronisation.
- Les dates sont stockées avec `TimeField` et exposées à React en millisecondes Unix.
- Les fichiers sont stockés avec `FileField`/`TFile`, jamais comme URL temporaire.

## État des vérifications

Les règles métier sont vérifiées automatiquement par `tests/core-rules.mjs`
(`npm run test:core`) contre le bundle Wasm réel. Les vérifications navigateur ont été
exécutées le **1er décembre 2026** sur Chromium,
avec le core Kotlin/Wasm réellement compilé. Elles couvrent : connexion démo,
inscription, restauration de session, profil, recherche, suppression de compte,
conversations, épinglage/sourdine/archivage, envoi/réponse/modification/suppression
de message, réaction, pièce jointe, publication avec ou sans média, j'aime,
commentaire/réponse, modification de légende et suppression. Les résultats détaillés
sont consignés dans le plan d'implémentation (§5).

> `tests/core-rules.mjs` est versionné (pilote `patchright` déclaré dans `package.json`).
> Les autres scripts de vérification navigateur (parcours d'écran) sont des outils de
> contrôle ponctuels et ne sont pas versionnés.
