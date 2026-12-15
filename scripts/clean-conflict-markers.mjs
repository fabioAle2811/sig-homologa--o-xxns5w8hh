import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const targetFile = path.resolve(__dirname, '../src/pages/Lancamentos.tsx')

if (!fs.existsSync(targetFile)) {
  console.error(`[clean-markers] File not found: ${targetFile}`)
  process.exit(1)
}

const content = fs.readFileSync(targetFile, 'utf-8')
const lines = content.split('\n')

let removedCount = 0
const keptLines = []

for (let i = 0; i < lines.length; i++) {
  const line = lines[i]
  const trimmed = line.trim()
  if (
    trimmed === '=======' ||
    trimmed.startsWith('<<<<<<<') ||
    trimmed.startsWith('>>>>>>>') ||
    trimmed === '<<<<<<<' ||
    trimmed === '>>>>>>>' ||
    /^={7,}$/.test(trimmed) ||
    /^<{7,}/.test(trimmed) ||
    /^>{7,}/.test(trimmed)
  ) {
    removedCount++
  } else {
    keptLines.push(line)
  }
}

fs.writeFileSync(targetFile, keptLines.join('\n'), 'utf-8')
console.log(
  `[clean-markers] Scan complete. Removed ${removedCount} conflict marker lines. Kept ${keptLines.length} lines.`,
)
