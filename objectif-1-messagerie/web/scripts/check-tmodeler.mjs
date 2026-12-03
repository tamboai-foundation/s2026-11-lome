// Vérifie qu'aucune fonction interne TModeler (isave, idelete, iget…) n'est utilisée dans le projet.
// Exigence Foundation : seules les fonctions publiques (all/save/delete) dans TGate.data sont permises.
//
//   node scripts/check-tmodeler.mjs
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const SKIP = new Set(['node_modules', 'dist', 'build', '.git', '.gradle', 'src/core', '.vite'])

// Appels de méthode commençant par « i » suivis d'une majuscule : isave(, idelete(, igetById(, ilist(…
const FORBIDDEN = /\.\s*i(save|delete|get|getById|getByIds|getByKey|getByKeys|list|find|all|load|count)\s*\(/g

const files = []
function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else if (/\.(kt|kts|ts|tsx)$/.test(entry)) files.push(full)
  }
}
walk(ROOT)

const findings = []
for (const file of files) {
  const text = readFileSync(file, 'utf8')
  text.split('\n').forEach((line, i) => {
    for (const match of line.matchAll(FORBIDDEN)) {
      findings.push(`${relative(ROOT, file)}:${i + 1}: ${match[0]} → ${line.trim()}`)
    }
  })
}

if (findings.length > 0) {
  console.error('Appels TModeler interdits détectés :')
  findings.forEach((f) => console.error('  ' + f))
  process.exit(1)
}

console.log(`OK — ${files.length} fichiers analysés, aucun appel TModeler interne (i*) trouvé.`)
