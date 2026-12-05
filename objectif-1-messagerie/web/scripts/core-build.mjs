// Construit la bibliothèque Kotlin/Wasm de production, quel que soit le terminal (Windows / macOS / Linux).
// L'ancien script « cd core && gradlew.bat … » échoue sous npm/Windows : npm lance la commande avec
// `cmd /c`, qui ne sait pas résoudre `gradlew.bat` dans un sous-dossier. On passe donc par ce script :
//   node scripts/core-build.mjs
import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const core = join(root, 'core')
const gradlew = process.platform === 'win32' ? join(core, 'gradlew.bat') : join(core, 'gradlew')

const result = spawnSync(`"${gradlew}"`, [':wasmJsBrowserProductionLibraryDistribution'], {
  cwd: core,
  stdio: 'inherit',
  shell: process.platform === 'win32',
})

if (result.error) {
  console.error(`Impossible de lancer ${gradlew} :`, result.error.message)
  process.exit(1)
}
process.exit(result.status ?? 1)
