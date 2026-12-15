import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const errorsFilePath = path.resolve(__dirname, '../src/services/errors.ts')

if (!fs.existsSync(errorsFilePath)) {
  console.error(`[check-errors-export] ERRO CRÍTICO: Arquivo não encontrado: ${errorsFilePath}`)
  process.exit(1)
}

const content = fs.readFileSync(errorsFilePath, 'utf-8')

// Verifica se a exportação de getFriendlyErrorMessage existe como função
// Padrões aceitos:
// 1. export function getFriendlyErrorMessage(...)
// 2. export const getFriendlyErrorMessage = (...) =>
// 3. export const getFriendlyErrorMessage = function(...)
// 4. export { ... getFriendlyErrorMessage ... }
const functionDeclRegex = /export\s+function\s+getFriendlyErrorMessage\b/
const constFnRegex =
  /export\s+const\s+getFriendlyErrorMessage\s*=\s*(?:async\s*)?(?:\([^)]*\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>/
const constRegularFnRegex = /export\s+const\s+getFriendlyErrorMessage\s*=\s*(?:async\s*)?function\b/
const namedExportRegex = /export\s*\{[^}]*\bgetFriendlyErrorMessage\b[^}]*\}/

const hasExport =
  functionDeclRegex.test(content) ||
  constFnRegex.test(content) ||
  constRegularFnRegex.test(content) ||
  namedExportRegex.test(content)

if (!hasExport) {
  console.error(
    '[check-errors-export] ERRO DE BUILD: O arquivo src/services/errors.ts não exporta a função obrigatória "getFriendlyErrorMessage". ' +
      'Este check protege a superfície pública de mensagens de erro consumida pelas páginas usuarios e cadastros. ' +
      'A ausência desta exportação causa quebra em runtime (ErrorBoundary em /usuarios e /cadastros). ' +
      'Por favor, declare e exporte a função getFriendlyErrorMessage em src/services/errors.ts antes de compilar.',
  )
  process.exit(1)
}

// Se for named export, verificar que a função está definida no arquivo ou reexportada de outro módulo
if (
  namedExportRegex.test(content) &&
  !functionDeclRegex.test(content) &&
  !constFnRegex.test(content) &&
  !constRegularFnRegex.test(content)
) {
  const isDefinedOrReexported =
    /function\s+getFriendlyErrorMessage\b/.test(content) ||
    /const\s+getFriendlyErrorMessage\s*=/.test(content) ||
    /let\s+getFriendlyErrorMessage\s*=/.test(content) ||
    /export\s*\{[^}]*\bgetFriendlyErrorMessage\b[^}]*\}\s*from\b/.test(content)

  if (!isDefinedOrReexported) {
    console.error(
      '[check-errors-export] ERRO DE BUILD: "getFriendlyErrorMessage" está nomeada na cláusula de exportação, mas não está definida nem reexportada em src/services/errors.ts. ' +
        'Este check protege a superfície pública de mensagens de erro consumida pelas páginas usuarios e cadastros.',
    )
    process.exit(1)
  }
}

console.log(
  `[check-errors-export] OK: ${errorsFilePath} (src/services/errors.ts) exporta getFriendlyErrorMessage corretamente.`,
)
process.exit(0)
