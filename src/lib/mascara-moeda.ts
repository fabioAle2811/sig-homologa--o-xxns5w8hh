/**
 * Helper de máscara e conversão de moeda brasileira (BRL / pt-BR).
 * Funções puras, reutilizáveis no projeto.
 */

/**
 * Converte dígitos digitados progressivamente em string formatada em Real (R$ 1.320,00 ou sem prefixo).
 * Exemplo:
 * - "1" -> "0,01"
 * - "132" -> "1,32"
 * - "13200" -> "132,00"
 * - "1320000" -> "13.200,00"
 */
export function digitsToCurrencyString(digitsStr: string, includePrefix = false): string {
  const digits = (digitsStr || '').replace(/\D/g, '')
  if (!digits) return ''
  const padded = digits.padStart(3, '0')
  const cents = padded.slice(-2)
  const integerPartRaw = padded.slice(0, -2).replace(/^0+(?=\d)/, '') || '0'
  const integerWithDots = integerPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const formatted = `${integerWithDots},${cents}`
  return includePrefix ? `R$ ${formatted}` : formatted
}

/**
 * Converte qualquer valor numérico em string formatada no padrão pt-BR (ex: "1.320,00").
 */
export function formatCurrencyValue(
  value: number | null | undefined,
  includePrefix = false,
): string {
  if (value == null || isNaN(value)) {
    return ''
  }
  const formatted = value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return includePrefix ? `R$ ${formatted}` : formatted
}

/**
 * Extrai o valor numérico (float) a partir de uma string formatada em pt-BR.
 * Exemplo:
 * - "13.200,00" -> 13200
 * - "R$ 1.320,00" -> 1320
 * - "13200" -> 13200
 * - "" -> null
 */
export function parseCurrencyInput(formattedStr: string | null | undefined): number | null {
  if (!formattedStr || typeof formattedStr !== 'string') return null
  const cleaned = formattedStr
    .replace(/[^\d,.-]/g, '')
    .replace(/\./g, '')
    .replace(',', '.')
    .trim()
  if (!cleaned) return null
  const num = parseFloat(cleaned)
  return isNaN(num) ? null : num
}

/**
 * Converte dígitos digitados progressivamente da direita para a esquerda com 3 casas decimais.
 * Exemplo:
 * - "1" -> "0,001"
 * - "16" -> "0,016"
 * - "160" -> "0,160"
 * - "1600" -> "1,600"
 * - "1600000" -> "1.600,000"
 */
export function digitsToQuantity3Decimals(digitsStr: string | number | null | undefined): {
  formatted: string
  num: number
} {
  const digits = String(digitsStr || '').replace(/\D/g, '')
  if (!digits) {
    return { formatted: '', num: 0 }
  }
  const padded = digits.padStart(4, '0')
  const decimals = padded.slice(-3)
  const integerPartRaw = padded.slice(0, -3).replace(/^0+(?=\d)/, '') || '0'
  const integerWithDots = integerPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const formatted = `${integerWithDots},${decimals}`
  const num = parseFloat(`${integerPartRaw}.${decimals}`) || 0
  return { formatted, num }
}

/**
 * Formata um número puro com 3 casas decimais no padrão pt-BR (ex: 1.6 -> "1,600", 1234.5 -> "1.234,500").
 */
export function formatQuantity3Decimals(value: number | null | undefined): string {
  if (value == null || isNaN(value)) {
    return ''
  }
  const num = typeof value === 'number' && !isNaN(value) ? value : 0
  const fixed = num.toFixed(3)
  const [intPart, decPart] = fixed.split('.')
  const isNegative = intPart.startsWith('-')
  const absInt = isNegative ? intPart.slice(1) : intPart
  const withThousands = absInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const sign = isNegative ? '-' : ''
  return `${sign}${withThousands},${decPart}`
}

/**
 * Faz parse de uma string com 3 casas decimais (pt-BR) para número float.
 */
export function parseQuantity3Decimals(formattedStr: string | null | undefined): number | null {
  if (!formattedStr || typeof formattedStr !== 'string') return null
  const trimmed = formattedStr.trim()
  if (!trimmed) return null
  const cleaned = trimmed.replace(/[^\d,.-]/g, '')
  if (!cleaned) return null

  if (cleaned.includes(',')) {
    const lastCommaIndex = cleaned.lastIndexOf(',')
    const beforeComma = cleaned.slice(0, lastCommaIndex).replace(/[.,]/g, '')
    const afterComma = cleaned.slice(lastCommaIndex + 1).replace(/[.,]/g, '')
    const num = parseFloat(`${beforeComma}.${afterComma}`)
    return isNaN(num) ? null : num
  }

  const dotCount = (cleaned.match(/\./g) || []).length
  if (dotCount > 1) {
    const num = parseFloat(cleaned.replace(/\./g, ''))
    return isNaN(num) ? null : num
  }

  const num = parseFloat(cleaned)
  return isNaN(num) ? null : num
}
