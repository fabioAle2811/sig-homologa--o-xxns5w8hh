// utilitarios — funções puras do lote: filial por CNPJ/nome, datas, moeda, peso, código de barras, busca, cálculos, contas
// (Onda 3a, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento; o LancamentoLote reexporta tudo, então quem importa de lá não muda.
import type { RawContaPagamentoItem } from '@/lib/cartao-vencimento'
import { calculateCreditCardParcelaVencimento } from '@/lib/cartao-vencimento'
import { aplicarAncorasDeVencimento } from '@/lib/parcelas-vencimento'
import type { ComboboxOption, GridLine, HeaderState } from './tipos'

/**
 * Normaliza string removendo acentos e convertendo para maiúsculas (para matching de filiais/nomes)
 */
export function normalizeTextUpper(str: string): string {
  if (!str) return ''
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim()
}

/**
 * Regra 1: Resolucao de filial por CNPJ mascarado (ex: 26 com asteriscos e final 72 -> prefixo 26, sufixo 72)
 * Se o CNPJ contiver asterisco ou tiver menos de 14 digitos apos remover pontuacao, extrai digitos iniciais e finais.
 * Retorna o registro da filial se exatamente UMA filial ativa casar (start & end). Ambiguidade ou 0 -> null.
 */
export function matchFilialByMaskedCnpj<T extends { cnpj?: string }>(
  maskedCnpjRaw: string,
  filiaisList: T[],
): T | null {
  if (!maskedCnpjRaw || !Array.isArray(filiaisList) || filiaisList.length === 0) return null
  const rawTrimmed = maskedCnpjRaw.trim()
  const cleanDigits = rawTrimmed.replace(/\D/g, '')

  const isMasked = rawTrimmed.includes('*') || (cleanDigits.length > 0 && cleanDigits.length < 14)
  if (!isMasked || cleanDigits.length === 0) return null

  // Extrai prefixo e sufixo de dígitos em torno das máscaras
  let prefix = ''
  let suffix = ''
  if (rawTrimmed.includes('*')) {
    const firstStarIdx = rawTrimmed.indexOf('*')
    const lastStarIdx = rawTrimmed.lastIndexOf('*')
    prefix = rawTrimmed.slice(0, firstStarIdx).replace(/\D/g, '')
    suffix = rawTrimmed.slice(lastStarIdx + 1).replace(/\D/g, '')
  } else {
    // Menos de 14 dígitos mas sem asterisco: divide metade prefixo, metade sufixo
    if (cleanDigits.length >= 4) {
      prefix = cleanDigits.slice(0, 2)
      suffix = cleanDigits.slice(-2)
    } else {
      prefix = cleanDigits
    }
  }

  if (!prefix && !suffix) return null

  const matches = filiaisList.filter((f) => {
    const fCnpjClean = String(f.cnpj || '').replace(/\D/g, '')
    if (fCnpjClean.length < 14) return false
    const matchPrefix = prefix ? fCnpjClean.startsWith(prefix) : true
    const matchSuffix = suffix ? fCnpjClean.endsWith(suffix) : true
    return matchPrefix && matchSuffix
  })

  return matches.length === 1 ? matches[0] : null
}

/**
 * Regra 2: Resolução de filial por nome/razão social do destinatário.
 * Normaliza (upper, sem acentos) e procura filial cujo nome OU razão social esteja contido
 * no nome do destinatário (ou vice-versa, comparando tokens significativos >= 4 letras).
 * Se exatamente uma filial casar, usa-a; ambiguidade -> null.
 */
export function matchFilialByDestinatarioNome<T extends { nome: string; razao_social?: string }>(
  destinatarioNomeRaw: string,
  filiaisList: T[],
): T | null {
  if (!destinatarioNomeRaw || !Array.isArray(filiaisList) || filiaisList.length === 0) return null
  const destNorm = normalizeTextUpper(destinatarioNomeRaw)
  if (!destNorm) return null

  // Stopwords comuns em nomes empresariais
  const stopwords = new Set([
    'LTDA',
    'EIRELI',
    'S.A.',
    'S/A',
    'SA',
    'ME',
    'EPP',
    'REST',
    'RESTAURANTE',
    'PIZZARIA',
    'BAR',
    'LANCHONETE',
    'COMERCIO',
    'SERVICOS',
    'ALIMENTOS',
    'BEBIDAS',
    'GRUPO',
    'DO',
    'DA',
    'DE',
    'E',
  ])

  const destTokens = destNorm
    .split(/[^A-Z0-9]+/)
    .filter((tok) => tok.length >= 3 && !stopwords.has(tok))

  const matches = filiaisList.filter((f) => {
    const fNomeNorm = normalizeTextUpper(f.nome || '')
    const fRazaoNorm = normalizeTextUpper(f.razao_social || '')

    // Casamento direto de substring completa
    if (fNomeNorm && (destNorm.includes(fNomeNorm) || fNomeNorm.includes(destNorm))) {
      return true
    }
    if (fRazaoNorm && (destNorm.includes(fRazaoNorm) || fRazaoNorm.includes(destNorm))) {
      return true
    }

    // Casamento por tokens chave da filial (ex: "SPAZIO", "SANTO", "DISCO", "BSIDE")
    const fTokens = `${fNomeNorm} ${fRazaoNorm}`
      .split(/[^A-Z0-9]+/)
      .filter((tok) => tok.length >= 4 && !stopwords.has(tok))

    if (fTokens.length > 0 && destTokens.length > 0) {
      const commonTokens = fTokens.filter((ft) =>
        destTokens.some((dt) => dt === ft || dt.startsWith(ft) || ft.startsWith(dt)),
      )
      if (commonTokens.length > 0) {
        return true
      }
    }

    return false
  })

  return matches.length === 1 ? matches[0] : null
}

export function getTodayString(): string {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getFutureDateString(daysAhead: number): string {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDaysToDateString(baseDateStr: string, days: number): string {
  const [yearStr, monthStr, dayStr] = baseDateStr.slice(0, 10).split('-')
  const y = parseInt(yearStr, 10)
  const m = parseInt(monthStr, 10) - 1
  const d = parseInt(dayStr, 10)
  const date = new Date(y, m, d)
  date.setDate(date.getDate() + days)
  const resYear = date.getFullYear()
  const resMonth = String(date.getMonth() + 1).padStart(2, '0')
  const resDay = String(date.getDate()).padStart(2, '0')
  return `${resYear}-${resMonth}-${resDay}`
}

export function daysBetween(dateStrA: string, dateStrB: string): number {
  const dA = new Date(dateStrA.slice(0, 10))
  const dB = new Date(dateStrB.slice(0, 10))
  const diffTime = Math.abs(dB.getTime() - dA.getTime())
  return Math.round(diffTime / (1000 * 60 * 60 * 24))
}

/**
 * CHANGE 1: Helpers de formatação com separadores de milhar (ponto) e decimais (vírgula)
 */
export function formatCurrency(val: number | null | undefined): string {
  const num = typeof val === 'number' && !isNaN(val) ? val : 0
  const fixed = num.toFixed(2)
  const [intPart, decPart] = fixed.split('.')
  const isNegative = intPart.startsWith('-')
  const absInt = isNegative ? intPart.slice(1) : intPart
  const withThousands = absInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const prefix = isNegative ? '-R$ ' : 'R$ '
  return `${prefix}${withThousands},${decPart}`
}

export function formatWeight(val: number | null | undefined): string {
  const num = typeof val === 'number' && !isNaN(val) ? val : 0
  const fixed = num.toFixed(3)
  const [intPart, decPart] = fixed.split('.')
  const isNegative = intPart.startsWith('-')
  const absInt = isNegative ? intPart.slice(1) : intPart
  const withThousands = absInt.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const sign = isNegative ? '-' : ''
  return `${sign}${withThousands},${decPart}`
}

/**
 * Helpers para formatação de moeda brasileira (BRL)
 */
export function formatCurrencyBR(value: number | null | undefined): string {
  if (value == null || isNaN(value)) {
    return ''
  }
  return formatCurrency(value)
}

export function parseCurrencyBR(formattedStr: string): number | null {
  if (!formattedStr || typeof formattedStr !== 'string') return null
  const trimmed = formattedStr.trim()
  if (!trimmed) return null
  // Extrai apenas dígitos, vírgulas, pontos e sinal de menos
  const cleaned = trimmed.replace(/[^\d,.-]/g, '')
  if (!cleaned) return null

  // Se houver vírgula(s), trata a última vírgula como decimal e remove todos os pontos/outras vírgulas
  if (cleaned.includes(',')) {
    const lastCommaIndex = cleaned.lastIndexOf(',')
    const beforeComma = cleaned.slice(0, lastCommaIndex).replace(/[.,]/g, '')
    const afterComma = cleaned.slice(lastCommaIndex + 1).replace(/[.,]/g, '')
    const num = parseFloat(`${beforeComma}.${afterComma}`)
    return isNaN(num) ? null : num
  }

  // Se não houver vírgula mas houver ponto(s), se houver apenas um ponto com 1 ou 2 casas, pode ser decimal, ou se houver múltiplos pontos é milhar
  const dotCount = (cleaned.match(/\./g) || []).length
  if (dotCount > 1) {
    const num = parseFloat(cleaned.replace(/\./g, ''))
    return isNaN(num) ? null : num
  }

  const num = parseFloat(cleaned)
  return isNaN(num) ? null : num
}

/**
 * Expressão simples para calculadora (+, -, *, /, x)
 * - Aceita dígitos, ponto decimal, vírgula decimal e operadores: *, x, /, +, -
 * - Normaliza vírgula decimal para ponto
 * - Suporta uma expressão com APENAS UM operador (ex: "12*1.5", "651.84+15.50", "36/2", "20-2")
 * - Número puro sem operador -> retorna o número diretamente
 * - Com operador -> faz split no operador, faz parse de ambos os lados, executa operação e retorna resultado
 * - Entrada inválida (caracteres não numéricos além de operadores), vazia ou só espaços -> retorna null
 */
export function parseExpression(input: string): number | null {
  if (!input || typeof input !== 'string') return null
  const trimmed = input.trim()
  if (!trimmed) return null

  // Normalizar vírgulas para pontos
  // Validar se tem apenas dígitos, pontos e no máximo um dos operadores (*, x, X, /, +, -)
  // Notar: o sinal de '-' pode ser operador se houver algo antes, ou número negativo
  // Os operadores permitidos são *, x, X, /, +, -
  const normalized = trimmed.replace(/,/g, '.')

  // Verificar caracteres permitidos: dígitos, '.', operadores (*, x, X, /, +, -) e espaços
  if (!/^[0-9.\s*xX/+-]+$/.test(normalized)) {
    return null
  }

  // Encontrar operadores na string
  // Operadores: *, x, X, /
  // Para + e -, se estiver no início (ex: +5 ou -5), pode ser sinal; mas a spec diz:
  // "Supports a single expression with ONE operator only (e.g., '12*1.5', '651.84+15.50', '36/2', '20-2'). Do NOT support parentheses, exponentiation, or chained operations ('2+3*4' is NOT supported — keep it simple)
  // Plain number with no operator → return the parsed number directly
  // Contains an operator → split on the operator, parse both sides as numbers, apply the operation, return the result
  // Invalid input (non-numeric chars other than operators), empty, or whitespace-only → return null"

  // Procurar operador binário (não o sinal no índice 0)
  // Vamos inspecionar operadores: '*', 'x', 'X', '/', '+' ou '-' (que não esteja no índice 0)
  const operatorMatches: Array<{ op: string; index: number }> = []

  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i]
    if (char === '*' || char === '/' || char === 'x' || char === 'X' || char === '+') {
      operatorMatches.push({ op: char.toLowerCase(), index: i })
    } else if (char === '-' && i > 0) {
      // '-' só conta como operador se não estiver no início
      operatorMatches.push({ op: '-', index: i })
    }
  }

  // Caso 1: Sem operadores -> Plain number
  if (operatorMatches.length === 0) {
    // Validar se é um número válido simples
    const cleanNum = normalized.replace(/\s+/g, '')
    // Deve ser um número com no máximo um ponto decimal
    if (!/^-?\d+(\.\d+)?$/.test(cleanNum)) {
      return null
    }
    const val = parseFloat(cleanNum)
    return isNaN(val) ? null : val
  }

  // Caso 2: Exatamente UM operador
  if (operatorMatches.length === 1) {
    const { op, index } = operatorMatches[0]
    const leftPart = normalized.slice(0, index).trim()
    const rightPart = normalized.slice(index + 1).trim()

    // Ambas as partes devem ser números válidos com no máximo um ponto decimal cada
    if (!/^-?\d+(\.\d+)?$/.test(leftPart) || !/^-?\d+(\.\d+)?$/.test(rightPart)) {
      return null
    }

    const leftNum = parseFloat(leftPart)
    const rightNum = parseFloat(rightPart)

    if (isNaN(leftNum) || isNaN(rightNum)) {
      return null
    }

    let result: number
    switch (op) {
      case '+':
        result = leftNum + rightNum
        break
      case '-':
        result = leftNum - rightNum
        break
      case '*':
      case 'x':
        result = leftNum * rightNum
        break
      case '/':
        if (rightNum === 0) return null // Divisão por zero
        result = leftNum / rightNum
        break
      default:
        return null
    }

    if (!isFinite(result) || isNaN(result)) return null
    return Math.round(result * 10000) / 10000 // Limpar precisão de ponto flutuante IEEE
  }

  // Caso 3: Mais de 1 operador -> Não suportado (retorna null conforme spec)
  return null
}

export function digitsToCurrencyString(digitsStr: string): { formatted: string; num: number } {
  const digits = String(digitsStr || '').replace(/\D/g, '')
  if (!digits) {
    return { formatted: '', num: 0 }
  }
  const padded = digits.padStart(3, '0')
  const cents = padded.slice(-2)
  const integerPartRaw = padded.slice(0, -2).replace(/^0+(?=\d)/, '') || '0'
  const integerWithDots = integerPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  const formatted = `R$ ${integerWithDots},${cents}`
  const num = parseFloat(`${integerPartRaw}.${cents}`) || 0
  return { formatted, num }
}

/**
 * Helpers para formatação de peso em kg com 3 casas decimais (gramas precision)
 */
export function formatWeightBR(value: number | null | undefined): string {
  if (value == null || isNaN(value)) {
    return ''
  }
  return formatWeight(value)
}

/**
 * Calcula o peso convertido a partir da quantidade do XML e do fator de conversão.
 * Regras:
 * - quantidade ausente/vazia/não-numérica (ou <= 0) => tratar como 1
 * - fator ausente/vazio/não-numérico/zero (ou <= 0) => tratar como 1
 * - caso contrário => multiplicar quantidade × fator
 */
export function calcularPesoConvertido(
  quantidadeRaw: number | string | null | undefined,
  fatorRaw: number | string | null | undefined,
): number {
  const qNum =
    typeof quantidadeRaw === 'number'
      ? quantidadeRaw
      : parseFloat(String(quantidadeRaw ?? '').replace(',', '.'))
  const quantidade = !isNaN(qNum) && qNum > 0 ? qNum : 1

  const fNum =
    typeof fatorRaw === 'number' ? fatorRaw : parseFloat(String(fatorRaw ?? '').replace(',', '.'))
  const fator = !isNaN(fNum) && fNum > 0 ? fNum : 1

  const peso = quantidade * fator
  return Math.round(peso * 1000) / 1000
}

export function parseWeightBR(formattedStr: string): number | null {
  if (!formattedStr || typeof formattedStr !== 'string') return null
  const trimmed = formattedStr.trim()
  if (!trimmed) return null
  const cleaned = trimmed.replace(/[^\d,.-]/g, '')
  if (!cleaned) return null

  // Se houver vírgula(s), trata a última vírgula como decimal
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

export function digitsToWeightString(digitsStr: string): { formatted: string; num: number } {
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
 * Anexa ou atualiza o sufixo "Código de Barras: <dígitos>" na descrição/histórico do lançamento.
 * - Se barcodeDigits estiver vazio: remove qualquer menção existente a "Código de Barras: ..."
 * - Se barcodeDigits estiver preenchido: atualiza se já existir ou anexa no final
 * - Respeita o limite máximo de 200 caracteres da descrição
 */
// Barcode helper
export function applyBarcodeToDescricao(desc: string, barcodeDigits: string): string {
  const cleanedDigits = String(barcodeDigits || '')
    .replace(/\D/g, '')
    .slice(0, 60)
  const BARCODE_REGEX = /\s*(?:-|–|—)?\s*Código de Barras:\s*\d+/gi
  const baseDesc = (desc || '').replace(BARCODE_REGEX, '').trim()

  if (!cleanedDigits) {
    return baseDesc.slice(0, 200)
  }

  const suffix = `Código de Barras: ${cleanedDigits}`
  if (!baseDesc) {
    return suffix.slice(0, 200)
  }

  const combined = `${baseDesc} - ${suffix}`
  return combined.slice(0, 200)
}

/**
 * Extrai dígitos de código de barras eventualmente presentes em uma descrição de lançamento.
 */
export function extractBarcodeFromDescricao(desc: string): string {
  if (!desc) return ''
  const match = desc.match(/Código de Barras:\s*(\d+)/i)
  return match ? match[1] : ''
}

/**
 * Predicado centralizado de rascunho de importação NF-e.
 * Avalia o contexto do lote como um todo: se a flag isDraftEdit estiver ativa,
 * se a origem guardada for importação de NF-e, se o header/envelope indicar rascunho,
 * ou se qualquer linha/registro tiver origem_importacao === 'importacao-automatica-nfe'
 * ou aguardando_aprovacao === true.
 */
export function isDraftRecord(context: {
  isDraftEdit?: boolean
  draftOrigemImportacao?: string | null
  origem_importacao?: string | null
  aguardando_aprovacao?: boolean | null
  validado?: boolean | null
  records?: Array<{
    origem_importacao?: string | null
    aguardando_aprovacao?: boolean | null
    validado?: boolean | null
  }>
  lines?: Array<{
    origem_importacao?: string | null
    aguardando_aprovacao?: boolean | null
    validado?: boolean | null
  }>
}): boolean {
  // Se o contexto ou registro já é explicitamente validado (validado === true e aguardando_aprovacao !== true),
  // NUNCA deve ser tratado como rascunho pendente de aprovação.
  if (context.validado === true && context.aguardando_aprovacao !== true) {
    return false
  }

  // Se foram passados registros e TODOS eles já estão validados e nenhum está aguardando_aprovacao, NÃO é rascunho
  if (
    context.records &&
    context.records.length > 0 &&
    context.records.every((r) => r.validado === true && r.aguardando_aprovacao !== true)
  ) {
    return false
  }

  // Se foram passadas linhas e TODAS elas já estão validadas e nenhuma está aguardando_aprovacao, NÃO é rascunho
  if (
    context.lines &&
    context.lines.length > 0 &&
    context.lines.every((l) => l.validado === true && l.aguardando_aprovacao !== true)
  ) {
    return false
  }

  if (context.isDraftEdit) return true
  if (context.aguardando_aprovacao === true) return true

  // Para origem_importacao === 'importacao-automatica-nfe', só é rascunho se não for validado
  if (context.draftOrigemImportacao === 'importacao-automatica-nfe') {
    if (context.validado === true) return false
    return true
  }
  if (context.origem_importacao === 'importacao-automatica-nfe') {
    if (context.validado === true) return false
    return true
  }

  if (
    context.records &&
    context.records.some(
      (r) =>
        r.aguardando_aprovacao === true ||
        (r.origem_importacao === 'importacao-automatica-nfe' && r.validado !== true),
    )
  ) {
    return true
  }
  if (
    context.lines &&
    context.lines.some(
      (l) =>
        l.aguardando_aprovacao === true ||
        (l.origem_importacao === 'importacao-automatica-nfe' && l.validado !== true),
    )
  ) {
    return true
  }
  return false
}

/**
 * Normaliza uma string para busca sem acentos e em minúsculas
 */
export function normalizeSearchText(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

/**
 * Verifica se a busca dá match no início de alguma palavra de um texto.
 * Palavras são separadas por espaços ou pontuação não alfanumérica.
 */
export function matchesWordStart(text: string, search: string): boolean {
  if (!text || !search) return false
  const norm = normalizeSearchText(text)
  if (norm.startsWith(search)) return true
  // Match em início de qualquer palavra subsequente (ex: "São Paulo", "Ilson - Favorecido")
  const words = norm.split(/[\s/\\-_,.;:()[\]{}]+/)
  return words.some((w) => w.startsWith(search))
}

/**
 * Filtra e ordena as opções por relevância:
 * 1. Matches no início de palavra primeiro (label, searchText ou sublabel)
 * 2. Substring no meio do texto depois
 * 3. Empates mantêm a ordenação original (estável)
 */
export function filterAndRankOptions(
  options: ComboboxOption[],
  searchQuery: string,
): ComboboxOption[] {
  const search = normalizeSearchText(searchQuery)
  if (!search) return options

  // FIX 11/11/2026: a busca filtrava por substring CONTÍGUA da frase inteira — digitar
  // "elen de so" não encontrava "Elen Sousa de Seoane" (o "de" não é contíguo), e o
  // combobox anunciava "Nenhum favorecido encontrado" com o favorecido existindo.
  // Agora cada palavra da busca precisa aparecer em algum campo, em QUALQUER ordem.
  // Para busca de uma palavra só o comportamento é idêntico ao anterior.
  const palavrasBusca = search.split(/\s+/).filter(Boolean)

  const results: Array<{ option: ComboboxOption; tier: number; originalIndex: number }> = []

  for (let i = 0; i < options.length; i++) {
    const opt = options[i]
    const lblNorm = normalizeSearchText(opt.label || '')
    const searchTxtNorm = normalizeSearchText(opt.searchText || '')
    const subNorm = normalizeSearchText(opt.sublabel || '')
    const campos = [lblNorm, searchTxtNorm, subNorm]

    const matchesSubstring = palavrasBusca.every((palavra) =>
      campos.some((campo) => campo.includes(palavra)),
    )

    if (!matchesSubstring) {
      continue
    }

    // Tier 0 exige TODAS as palavras no início de alguma palavra de algum campo.
    const isWordStart = palavrasBusca.every(
      (palavra) =>
        matchesWordStart(opt.label || '', palavra) ||
        matchesWordStart(opt.searchText || '', palavra) ||
        matchesWordStart(opt.sublabel || '', palavra),
    )

    // Tier 0: match no início de palavra
    // Tier 1: substring no meio do texto
    const tier = isWordStart ? 0 : 1

    results.push({
      option: opt,
      tier,
      originalIndex: i,
    })
  }

  // Ordenação estável: tier menor primeiro; se mesmo tier, mantém a ordem original
  results.sort((a, b) => {
    if (a.tier !== b.tier) {
      return a.tier - b.tier
    }
    return a.originalIndex - b.originalIndex
  })

  return results.map((r) => r.option)
}

/**
 * CHANGE 1: Cálculo invertido de $/Kg a partir do $ Total (input)
 * Fórmula:
 * - If Peso is greater than 0: $/Kg equals $ Total divided by Peso
 * - If Peso is 0 and Qtd is greater than 0: $/Kg equals $ Total divided by Qtd
 * - If both Peso and Qtd are 0: $/Kg equals 0
 */
export function calculateValorKg(
  valorTotalNum: number,
  pesoRaw: string | number,
  qtdRaw: number | string,
  /** FCCE do item — quantas unidades de CONSUMO há em 1 de compra. */
  fatorConversao?: number | null,
  /** A unidade declarada na linha é a de consumo? Se sim, não converte. */
  unidadeLinhaEhConsumo?: boolean,
): number {
  if (valorTotalNum <= 0) return 0
  const p =
    typeof pesoRaw === 'number'
      ? pesoRaw
      : (parseWeightBR(String(pesoRaw || '')) ??
        parseFloat(String(pesoRaw || '').replace(',', '.')))
  const q = typeof qtdRaw === 'number' ? qtdRaw : parseFloat(String(qtdRaw || '').replace(',', '.'))
  const hasPeso = !isNaN(p) && p > 0
  const hasQtd = !isNaN(q) && q > 0

  // ETAPA 2 (Fábio, 17/11/2026): O FCCE NÃO ENTRA NO CUSTO.
  //
  // O custo é sempre `valor ÷ peso_total`, sem fator. Ponto.
  //
  // Histórico do porquê: o FCCE participava de duas contas ao mesmo tempo —
  // quantidade e custo — e as duas divergiam. O Pote PVC (1 CX x R$ 90,10,
  // FCCE 144) gravou R$ 90,10/un em vez de R$ 0,63 e o Kardex mostrou
  // R$ 12.974,40. A Embalagem 1500ml (já em Unid, FCCE 100) só não quebrou
  // porque alguém comparou a unidade antes.
  //
  // Os parâmetros `fatorConversao` e `unidadeLinhaEhConsumo` seguem na
  // assinatura para não quebrar os chamadores, mas o cálculo os IGNORA.
  void fatorConversao
  void unidadeLinhaEhConsumo

  if (hasPeso) {
    return Math.round((valorTotalNum / p) * 100) / 100
  }
  if (hasQtd) {
    return Math.round((valorTotalNum / q) * 100) / 100
  }
  return 0
}

/**
 * Retorna $/Kg formatado como moeda com 2 casas decimais usando formatCurrencyBR,
 * ou '—' se inputs vazios / peso e qtd zerados / total zerado.
 */
export function getFormattedValorKg(
  valorTotalNum: number,
  pesoRaw: string | number,
  qtdRaw: number | string,
): string {
  const p =
    typeof pesoRaw === 'number'
      ? pesoRaw
      : (parseWeightBR(String(pesoRaw || '')) ??
        parseFloat(String(pesoRaw || '').replace(',', '.')))
  const q = typeof qtdRaw === 'number' ? qtdRaw : parseFloat(String(qtdRaw || '').replace(',', '.'))
  const hasPeso = !isNaN(p) && p > 0
  const hasQtd = !isNaN(q) && q > 0

  if (!hasPeso && !hasQtd) {
    return '—'
  }
  if (valorTotalNum <= 0) {
    return '—'
  }

  const calculated = calculateValorKg(valorTotalNum, p, q)
  return calculated > 0 ? formatCurrency(calculated) : '—'
}

// Deprecated alias for backwards compatibility
export const calculateValorKgUnid = (
  qtdRaw: number | string,
  pesoRaw: string | number,
  _unitNum: number,
  lineTotal: number,
): string => {
  return getFormattedValorKg(lineTotal, pesoRaw, qtdRaw)
}

export const calculateLineTotal = (
  _qtdRaw: number | string,
  _pesoRaw: string | number,
  unitNum: number,
): number => {
  return unitNum
}

/**
 * Helpers para conversão e validação de Data de Vencimento (dd/mm/aaaa <-> yyyy-mm-dd)
 */
export function isoToBRDate(isoStr: string | null | undefined): string {
  if (!isoStr || typeof isoStr !== 'string') return ''
  const clean = isoStr.trim().slice(0, 10)
  const parts = clean.split('-')
  if (parts.length === 3) {
    const [y, m, d] = parts
    if (y.length === 4 && m.length === 2 && d.length === 2) {
      return `${d}/${m}/${y}`
    }
  }
  return ''
}

// NOVO (Passo 1, 04/11) — variante de exibição com ano curto (DD/MM/YY).
// Alimenta os campos *_display do cabeçalho do lote (Competência e Vcto),
// alinhando com o padrão do grid de parcelas. A máscara de digitação e o
// brToIsoDate continuam aceitando 2 OU 4 dígitos.
export function isoToBRDateShort(isoStr: string | null | undefined): string {
  const full = isoToBRDate(isoStr)
  if (!full) return ''
  return full.slice(0, 6) + full.slice(8)
}

/**
 * Formata data ISO (YYYY-MM-DD) para dd/mm/aa (ano 2 dígitos).
 */
export function formatIsoToDateShort(isoStr: string | null | undefined): string {
  if (!isoStr || typeof isoStr !== 'string') return ''
  const clean = isoStr.trim().slice(0, 10)
  const parts = clean.split('-')
  if (parts.length === 3) {
    const [y, m, d] = parts
    if (y.length === 4 && m.length === 2 && d.length === 2) {
      return `${d}/${m}/${y.slice(-2)}`
    }
  }
  return ''
}

/**
 * Máscara dd/mm/aa enquanto o usuário digita (filtra dígitos, máx 6 dígitos).
 */
export function maskDateShort(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 6)
  if (!digits) return ''
  if (digits.length <= 2) {
    return digits
  }
  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

/**
 * Parser de dd/mm/aa (ou dd/mm/aaaa) para ISO YYYY-MM-DD.
 * Ano 2 dígitos: 00–49 => 2000+s, 50–99 => 1900s.
 * Retorna null se incompleta ou inválida (mês 01-12, dia válido no mês).
 */
export function parseDateShort(text: string | null | undefined): string | null {
  if (!text || typeof text !== 'string') return null
  const clean = text.trim()
  const match = clean.match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/)
  if (!match) return null
  const d = parseInt(match[1], 10)
  const m = parseInt(match[2], 10)
  let y = parseInt(match[3], 10)

  if (match[3].length === 2) {
    y = expandTwoDigitYear(y)
  }

  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null

  const daysInMonth = new Date(y, m, 0).getDate()
  if (d > daysInMonth) return null

  const dd = String(d).padStart(2, '0')
  const mm = String(m).padStart(2, '0')
  return `${y}-${mm}-${dd}`
}

export function expandTwoDigitYear(twoDigits: string | number): number {
  const num = typeof twoDigits === 'number' ? twoDigits : parseInt(String(twoDigits), 10)
  if (isNaN(num)) return NaN
  return num >= 0 && num <= 49 ? 2000 + num : 1900 + num
}

export function brToIsoDate(brStr: string | null | undefined): string | null {
  if (!brStr || typeof brStr !== 'string') return null
  const clean = brStr.trim()
  const match = clean.match(/^(\d{2})\/(\d{2})\/(\d{2}|\d{4})$/)
  if (!match) return null
  const d = parseInt(match[1], 10)
  const m = parseInt(match[2], 10)
  let y = parseInt(match[3], 10)

  if (match[3].length === 2) {
    y = expandTwoDigitYear(y)
  }

  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return null

  // Validar dias reais do mês incluindo bissextos
  const daysInMonth = new Date(y, m, 0).getDate()
  if (d > daysInMonth) return null

  const dd = String(d).padStart(2, '0')
  const mm = String(m).padStart(2, '0')
  return `${y}-${mm}-${dd}`
}

/**
 * Formata máscara dd/mm/aaaa enquanto o usuário digita
 */
export function formatBRDateMask(value: string): string {
  const digits = value.replace(/\D/g, '').slice(0, 8)
  if (!digits) return ''
  if (digits.length <= 2) {
    return digits
  }
  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}/${digits.slice(2)}`
  }
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`
}

export function createEmptyGridLine(): GridLine {
  return {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
    conta: '',
    favorecido: '',
    qtd: 1, // Qtd default 1 (the number 1, not the string "1")
    unidade_medida: '',
    peso_total: '',
    peso_total_num: 0,
    valor_total: '',
    valor_total_num: 0,
    valor_peso_kg_num: 0,
    vencimento: '',
    vencimento_display: '',
    vencimento_auto: false,
    manualEdited: false,
    tipo_mov: 'Nao Gera XML',
    aponta_folha: false,
    destino: '',
    descricao: '',
    ativo: true,
  }
}

export function getInitialHeaderState(initialVencimento?: string): HeaderState {
  const todayIso = getTodayString()
  const vcto = initialVencimento ? initialVencimento.slice(0, 10) : ''
  return {
    favorecido: '',
    data: todayIso,
    data_display: isoToBRDateShort(todayIso),
    documento: '',
    filial: '',
    natureza: 'Debito',
    tipo: '',
    conta_pagamento: '',
    recorrencia: 'Nao se repete',
    num_parcelas: '2',
    primeiro_vencimento: vcto || '',
    intervalo_dias: '30',
    conciliado: false,
    nf_assinada: false,
    conferente_id: '',
    codigo_barras: '',
    transf_mogo: 'Pendente',
    aponta_folha: false,
    vencimento_lote: vcto,
    vencimento_lote_display: vcto ? isoToBRDate(vcto) : '',
    parcelas_xml: [],
  }
}

// Helper to extract relation ID safely
export function extractRelationId(val: unknown): string {
  if (!val) return ''
  if (typeof val === 'string') return val
  if (typeof val === 'object' && val !== null && 'id' in val) {
    return String((val as { id: unknown }).id || '')
  }
  return ''
}

export interface RawFilialItem {
  id: string
  nome: string
  conta_padrao?: string
}

export interface FormaPgtoItem {
  id?: string
  nome: string
  contas_compativeis?: string[]
}

/**
 * Filtra opções de conta de pagamento com base na filial selecionada e na forma de pagamento selecionada.
 * Se nenhuma filial estiver selecionada, não restringe por filial (comportamento permissivo).
 */
export function filterContasPagamento(
  rawContas: RawContaPagamentoItem[],
  selectedFilialNome: string,
  rawFiliaisList: RawFilialItem[],
  selectedFormaNome: string,
  formasPgtoList: FormaPgtoItem[],
  formasPgtoError?: boolean,
): {
  filteredContas: RawContaPagamentoItem[]
  selectedFilialId: string | null
  allowedContaIds: string[] | null
} {
  const safeRawContas = Array.isArray(rawContas) ? rawContas : []

  // 1. Resolver filial selecionada para obter seu ID
  let selectedFilialId: string | null = null
  const cleanFilialNome = (selectedFilialNome || '').trim()
  if (cleanFilialNome && Array.isArray(rawFiliaisList) && rawFiliaisList.length > 0) {
    const filialNorm = cleanFilialNome
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
    // Resolução de filial: primeiro correspondência exata (evita que "Spazio Santo Disco" case com "Santo Disco"),
    // depois prefixo/sufixo seguro se necessário
    // FILIAL PELO ID PRIMEIRO (17/12/2026): o seletor do modal guarda o id da filial;
    // a busca só por nome nunca casava e a conta padrão/filtro por filial falhavam em silêncio.
    const matched =
      rawFiliaisList.find((f) => Boolean(f) && f.id === cleanFilialNome) ||
      rawFiliaisList.find((f) => {
        const fNorm = String(f.nome || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        return fNorm === filialNorm
      }) ||
      rawFiliaisList.find((f) => {
        const fNorm = String(f.nome || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        return fNorm.startsWith(filialNorm) || filialNorm.startsWith(fNorm)
      }) ||
      rawFiliaisList.find((f) => {
        const fNorm = String(f.nome || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        return fNorm.includes(filialNorm) || filialNorm.includes(fNorm)
      })
    if (matched) {
      selectedFilialId = matched.id
    }
  }

  // 2. Filtrar por filial se filial estiver selecionada
  const contasPorFilial = selectedFilialId
    ? safeRawContas.filter((c) => Array.isArray(c.filiais) && c.filiais.includes(selectedFilialId!))
    : safeRawContas

  // 3. Resolver allowedContaIds pela Forma de Pagamento
  let allowedContaIds: string[] | null = null
  const cleanFormaNome = (selectedFormaNome || '').trim()

  if (cleanFormaNome && Array.isArray(formasPgtoList) && formasPgtoList.length > 0) {
    const matchedForma = formasPgtoList.find((f) => {
      if (!f || !f.nome) return false
      const fNome = String(f.nome)
      return (
        fNome.toLowerCase() === cleanFormaNome.toLowerCase() ||
        fNome
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') ===
          cleanFormaNome
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
      )
    })

    if (
      matchedForma &&
      Array.isArray(matchedForma.contas_compativeis) &&
      matchedForma.contas_compativeis.length > 0
    ) {
      allowedContaIds = matchedForma.contas_compativeis
    }
  } else if (formasPgtoError && cleanFormaNome) {
    const tipoLower = cleanFormaNome.toLowerCase()
    let fallbackFilter: ((conta: { id: string; nome: string; tipo: string }) => boolean) | null =
      null
    if (tipoLower.includes('pix')) {
      fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'pix'
    } else if (tipoLower.includes('dinheiro')) {
      fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'dinheiro'
    } else if (tipoLower.includes('credito') || tipoLower.includes('crédito')) {
      fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'cartao credito'
    } else if (tipoLower.includes('debito') || tipoLower.includes('débito')) {
      fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'cartao debito'
    } else if (tipoLower.includes('boleto')) {
      fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'conta corrente'
    }
    if (fallbackFilter) {
      allowedContaIds = safeRawContas.filter(fallbackFilter).map((c) => c.id)
    }
  }

  const filteredContas = allowedContaIds
    ? contasPorFilial.filter((c) => c && c.id && allowedContaIds!.includes(c.id))
    : contasPorFilial

  return {
    filteredContas,
    selectedFilialId,
    allowedContaIds,
  }
}

/**
 * Calcula o próximo valor de conta_pagamento ao trocar de filial no cabeçalho do lote.
 * - Se a conta atual não pertence à nova filial, limpa a conta (retorna '').
 * - Se a nova filial tiver conta_padrao e esta for compatível com a Forma de Pgto selecionada, herda a conta_padrao.
 */
export function resolvePendingFavorecidoOption(
  typedText: string,
  options: ComboboxOption[],
): ComboboxOption | null {
  const trimmed = (typedText || '').trim()
  if (!trimmed) return null
  const normTyped = normalizeSearchText(trimmed)

  // 1. Exact match on label or searchText
  const exact = options.find((opt) => {
    const normLabel = normalizeSearchText(opt.label || '')
    const normSearch = opt.searchText ? normalizeSearchText(opt.searchText) : ''
    return normLabel === normTyped || normSearch === normTyped
  })
  if (exact) return exact

  // 2. Unique case-insensitive match (inclusion)
  const candidates = options.filter((opt) => {
    const normLabel = normalizeSearchText(opt.label || '')
    const normSearch = opt.searchText ? normalizeSearchText(opt.searchText) : ''
    return normLabel.includes(normTyped) || normSearch.includes(normTyped)
  })
  if (candidates.length === 1) {
    return candidates[0]
  }

  return null
}

export function resolveNextContaOnFilialChange(
  currentContaId: string,
  newFilialNome: string,
  rawFiliaisList: RawFilialItem[],
  rawContasList: RawContaPagamentoItem[],
  currentFormaNome: string,
  formasPgtoList: FormaPgtoItem[],
  formasPgtoError?: boolean,
): string {
  let targetFilialRecord: RawFilialItem | undefined
  const cleanFilialNome = (newFilialNome || '').trim()
  if (cleanFilialNome && Array.isArray(rawFiliaisList) && rawFiliaisList.length > 0) {
    const filialNorm = cleanFilialNome
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
    // FILIAL PELO ID PRIMEIRO (17/12/2026): o seletor do modal guarda o id da filial;
    // a busca só por nome nunca casava e a conta padrão/filtro por filial falhavam em silêncio.
    targetFilialRecord =
      rawFiliaisList.find((f) => Boolean(f) && f.id === cleanFilialNome) ||
      rawFiliaisList.find((f) => {
        const fNorm = String(f.nome || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        return fNorm === filialNorm
      }) ||
      rawFiliaisList.find((f) => {
        const fNorm = String(f.nome || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        return fNorm.startsWith(filialNorm) || filialNorm.startsWith(fNorm)
      }) ||
      rawFiliaisList.find((f) => {
        const fNorm = String(f.nome || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        return fNorm.includes(filialNorm) || filialNorm.includes(fNorm)
      })
  }

  const newFilialId = targetFilialRecord?.id

  // 1. Validar se a conta atual pertence à nova filial
  let currentContaBelongsToNewFilial = false
  if (currentContaId && newFilialId && Array.isArray(rawContasList)) {
    const currentConta = rawContasList.find((c) => c && c.id === currentContaId)
    currentContaBelongsToNewFilial = Boolean(
      currentConta &&
      Array.isArray(currentConta.filiais) &&
      currentConta.filiais.includes(newFilialId),
    )
  }

  let nextConta = currentContaBelongsToNewFilial ? currentContaId : ''

  // 2. Herdar conta_padrao se existir e for compatível com a forma de pagamento
  const candidateContaPadraoId = targetFilialRecord?.conta_padrao
  if (candidateContaPadraoId) {
    const cleanForma = (currentFormaNome || '').trim()
    let allowedContaIds: string[] | null = null

    if (cleanForma && Array.isArray(formasPgtoList) && formasPgtoList.length > 0) {
      const matchedForma = formasPgtoList.find((f) => {
        if (!f || !f.nome) return false
        const fNome = String(f.nome)
        return (
          fNome.toLowerCase() === cleanForma.toLowerCase() ||
          fNome
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') ===
            cleanForma
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
        )
      })

      if (
        matchedForma &&
        Array.isArray(matchedForma.contas_compativeis) &&
        matchedForma.contas_compativeis.length > 0
      ) {
        allowedContaIds = matchedForma.contas_compativeis
      }
    } else if (formasPgtoError && cleanForma) {
      const tipoLower = cleanForma.toLowerCase()
      let fallbackFilter: ((conta: { id: string; nome: string; tipo: string }) => boolean) | null =
        null
      if (tipoLower.includes('pix')) {
        fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'pix'
      } else if (tipoLower.includes('dinheiro')) {
        fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'dinheiro'
      } else if (tipoLower.includes('credito') || tipoLower.includes('crédito')) {
        fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'cartao credito'
      } else if (tipoLower.includes('debito') || tipoLower.includes('débito')) {
        fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'cartao debito'
      } else if (tipoLower.includes('boleto')) {
        fallbackFilter = (c) => String(c?.tipo || '').toLowerCase() === 'conta corrente'
      }
      if (fallbackFilter) {
        allowedContaIds = rawContasList.filter(fallbackFilter).map((c) => c.id)
      }
    }

    const isCompatible =
      allowedContaIds === null || allowedContaIds.includes(candidateContaPadraoId)

    if (isCompatible) {
      nextConta = candidateContaPadraoId
    }
  }

  return nextConta
}

/**
 * Resolve a conta de pagamento que entra AUTOMATICAMENTE ao escolher a Forma Pgto
 * (Fábio, 07/12/2026: "deixa vazio, só herda quando compatível").
 *
 * Herda a `conta_padrao` da filial SÓ quando ela é explicitamente compatível com a
 * forma escolhida, isto é, quando a forma tem `contas_compativeis` e a conta está
 * nela. Sem lista de compatibilidade, sem conta padrão, ou conta de outra filial →
 * devolve '' e o campo fica vazio para escolha manual. NUNCA chuta uma conta: uma
 * conta errada gravada em silêncio é pior que um campo vazio.
 */
export function resolveContaPadraoParaForma(
  filialNome: string,
  formaNome: string,
  rawFiliaisList: RawFilialItem[],
  rawContasList: RawContaPagamentoItem[],
  formasPgtoList: FormaPgtoItem[],
  formasPgtoError?: boolean,
): string {
  const cleanFilial = (filialNome || '').trim()
  const cleanForma = (formaNome || '').trim()
  if (!cleanFilial || !cleanForma) return ''

  const norm = (v: string) =>
    String(v || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()

  const filiais = Array.isArray(rawFiliaisList) ? rawFiliaisList : []
  const filialNorm = norm(cleanFilial)
  // Filial pelo id primeiro (17/12/2026): o modal guarda o id; o nome fica para chamadas antigas.
  const targetFilial =
    filiais.find((f) => Boolean(f) && f.id === cleanFilial) ||
    filiais.find((f) => norm(String(f?.nome || '')) === filialNorm) ||
    filiais.find((f) => {
      const fNorm = norm(String(f?.nome || ''))
      return fNorm.startsWith(filialNorm) || filialNorm.startsWith(fNorm)
    })
  const contaPadraoId = targetFilial?.conta_padrao
  if (!contaPadraoId) return ''

  // A conta padrão precisa existir e pertencer à filial selecionada
  const contas = Array.isArray(rawContasList) ? rawContasList : []
  const contaPadrao = contas.find((c) => c && c.id === contaPadraoId)
  if (!contaPadrao) return ''
  if (
    targetFilial?.id &&
    Array.isArray(contaPadrao.filiais) &&
    !contaPadrao.filiais.includes(targetFilial.id)
  ) {
    return ''
  }

  // E precisa estar na lista de contas compatíveis da forma
  const { allowedContaIds } = filterContasPagamento(
    contas,
    cleanFilial,
    filiais,
    cleanForma,
    Array.isArray(formasPgtoList) ? formasPgtoList : [],
    formasPgtoError,
  )
  if (!allowedContaIds || !allowedContaIds.includes(contaPadraoId)) return ''

  return contaPadraoId
}

// ---------------------------------------------------------------------------
// Contas que aceitam lançamento — critério ÚNICO (16/12/2026).
// Usado pelo modal de lote e pelo filtro "Item (Plano de Contas)" da tela de
// Lançamentos, para que os dois nunca divirjam. Uma conta aceita lançamento quando:
//   1. está ativa;
//   2. não é totalizadora (não é conta_pai de nenhuma conta ATIVA), em qualquer nível;
//   3. não está com habilita_lancamentos === false (o gate do backend recusa essas).
// ---------------------------------------------------------------------------
export interface ContaPlanoRegistro {
  id: string
  nome?: unknown
  codigo?: unknown
  conta_pai?: unknown
  ativo?: unknown
  habilita_lancamentos?: unknown
}

export function idsContasComFilhosAtivos(
  registros: ReadonlyArray<ContaPlanoRegistro>,
): Set<string> {
  const ids = new Set<string>()
  for (const r of registros) {
    if (r.ativo) {
      const pai = extractRelationId(r.conta_pai)
      if (pai) ids.add(pai)
    }
  }
  return ids
}

export function contaAceitaLancamento(
  registro: ContaPlanoRegistro,
  idsComFilhosAtivos: Set<string>,
): boolean {
  return (
    Boolean(registro.ativo) &&
    !idsComFilhosAtivos.has(registro.id) &&
    registro.habilita_lancamentos !== false
  )
}

/** Caminho "Avô > Pai > Conta" subindo por conta_pai (mesma regra de buildPlanoContaCaminho). */
export function caminhoContaPlano(
  porId: ReadonlyMap<string, ContaPlanoRegistro>,
  id: string,
): string {
  const alvo = porId.get(id)
  if (!alvo) return ''
  const partes: string[] = [String(alvo.nome || '').trim()]
  const visitados = new Set<string>([id])
  let paiId = extractRelationId(alvo.conta_pai)
  let passos = 0
  while (paiId && porId.has(paiId) && passos < 20) {
    if (visitados.has(paiId)) break
    passos++
    visitados.add(paiId)
    const pai = porId.get(paiId)!
    partes.unshift(String(pai.nome || '').trim())
    paiId = extractRelationId(pai.conta_pai)
  }
  return partes.join(' > ')
}

/** Opção de combobox de uma conta: nome, caminho completo, código como selo. */
export function opcaoContaPlano(
  porId: ReadonlyMap<string, ContaPlanoRegistro>,
  registro: ContaPlanoRegistro,
): ComboboxOption {
  const nome = String(registro.nome || '').trim()
  const codigo =
    typeof registro.codigo === 'number' ? registro.codigo : Number(registro.codigo || 0)
  const caminho = caminhoContaPlano(porId, registro.id)
  return {
    value: registro.id,
    label: nome,
    sublabel: caminho || nome,
    searchText: `${codigo} ${nome}`.trim(),
    badge: codigo > 0 ? String(codigo) : undefined,
  }
}

/** Todas as contas que aceitam lançamento, já ordenadas pelo caminho (pt-BR). */
export function opcoesContasLancaveis(
  registros: ReadonlyArray<ContaPlanoRegistro>,
): ComboboxOption[] {
  const porId = new Map<string, ContaPlanoRegistro>()
  for (const r of registros) porId.set(r.id, r)
  const comFilhos = idsContasComFilhosAtivos(registros)
  const opcoes = registros
    .filter((r) => contaAceitaLancamento(r, comFilhos))
    .map((r) => opcaoContaPlano(porId, r))
    .filter((o) => Boolean(o.value && o.label))
  opcoes.sort((a, b) => (a.sublabel || a.label).localeCompare(b.sublabel || b.label, 'pt-BR'))
  return opcoes
}

// ---------------------------------------------------------------------------
// Vencimentos da grade a partir do Vcto do cabeçalho (16/12/2026).
// Parcela 1 = Vcto; as seguintes pela fatura do cartão (mesmo dia nos meses
// seguintes) quando há dia de vencimento de cartão, senão pelo intervalo do lote
// (30 = passo mensal com fim de mês ajustado). Recebe o NÚMERO de cada entrada da
// grade — em edição há uma entrada por registro (item x parcela), repetindo números.
// ---------------------------------------------------------------------------
export function vencimentosDaGradePeloVcto(
  numeros: ReadonlyArray<number>,
  vctoIso: string,
  intervaloDias: number | string,
  diaVencimentoCartao: number | null,
): string[] {
  const base = String(vctoIso || '').slice(0, 10)
  if (!base) return numeros.map(() => '')
  const maior = numeros.reduce((m, n) => Math.max(m, Number(n) || 1), 1)
  const cascata = aplicarAncorasDeVencimento({
    total: maior,
    vencimentoCabecalho: base,
    intervaloDias,
    ancoras: [],
  })
  return numeros.map((n) => {
    const numero = Number(n) || 1
    if (numero <= 1) return base
    if (diaVencimentoCartao && diaVencimentoCartao > 0) {
      return calculateCreditCardParcelaVencimento(base, diaVencimentoCartao, numero)
    }
    return cascata[numero - 1] || base
  })
}

/**
 * VALOR DIGITADO NA LINHA DA PARCELA, COM VÁRIOS ITENS (Fábio, 18/12/2026).
 *
 * Com mais de um item, a grade mostra UMA linha por parcela com a SOMA dos
 * itens, mas cada item tem o seu registro naquela parcela. Antes, o valor
 * digitado ia inteiro para o registro do 1º item e os outros mantinham a sua
 * parte: NF 161241 (5 itens), trocar 335,72 por 335,71 fazia a parcela virar
 * 613,34 (335,71 + 277,63 dos outros quatro).
 *
 * Agora o total digitado é repartido entre os registros da parcela na
 * proporção que cada um já tinha; sem base (tudo zero), em partes iguais. Os
 * centavos são distribuídos pelo maior resto, então a soma fecha exata no
 * valor digitado.
 */
export function repartirValorDaParcela(valoresAtuais: number[], novoTotal: number): number[] {
  const n = valoresAtuais.length
  if (n === 0) return []
  const alvo = Math.max(0, Math.round((Number(novoTotal) || 0) * 100))
  if (n === 1) return [alvo / 100]
  const bases = valoresAtuais.map((v) => Math.max(0, Number(v) || 0))
  const somaBase = bases.reduce((a, b) => a + b, 0)
  const pesos = somaBase > 0 ? bases.map((b) => b / somaBase) : bases.map(() => 1 / n)
  const brutos = pesos.map((p) => p * alvo)
  const centavos = brutos.map((b) => Math.floor(b))
  let sobra = alvo - centavos.reduce((a, b) => a + b, 0)
  const ordem = brutos
    .map((b, i) => ({ i, resto: b - Math.floor(b), base: bases[i] }))
    .sort((a, b) => b.resto - a.resto || b.base - a.base || a.i - b.i)
  for (let k = 0; sobra > 0 && k < ordem.length; k++, sobra--) {
    centavos[ordem[k].i] += 1
  }
  return centavos.map((c) => c / 100)
}

/**
 * PARCELAS DO LOTE COM VÁRIOS ITENS: TABELA QUE FECHA NAS DUAS SOMAS (Fábio, 18/12/2026).
 *
 * O salvar repartia cada item pelas parcelas e arredondava item a item; a sobra
 * ficava na última parcela de cada item. As linhas (itens) fechavam, mas as
 * colunas (parcelas) não: NF 161241, parcelas digitadas 335,71 x 3 gravavam
 * 335,72 / 335,72 / 335,69 — cinco arredondamentos para cima somados.
 *
 * Aqui a tabela item x parcela é montada em centavos: cada célula é a parte
 * proporcional arredondada para baixo, e os centavos que faltam são dados às
 * células de maior resto, respeitando ao mesmo tempo o que falta em cada linha
 * e em cada coluna (busca de caminho aumentante quando a escolha gulosa trava).
 * Resultado: cada linha soma o total do item, cada coluna soma o total da
 * parcela, e nenhuma célula fica a mais de 1 centavo da proporção exata.
 *
 * Se a soma das parcelas difere da soma dos itens (tolerância da trava de 100%),
 * a diferença vai para a última parcela — os itens mandam. Devolve null quando
 * não há base (soma das parcelas zero).
 */
export function montarTabelaItensParcelas(
  totaisItens: number[],
  totaisParcelas: number[],
): number[][] | null {
  const linhas = totaisItens.map((v) => Math.max(0, Math.round((Number(v) || 0) * 100)))
  const colunas = totaisParcelas.map((v) => Math.max(0, Math.round((Number(v) || 0) * 100)))
  const nL = linhas.length
  const nC = colunas.length
  if (nL === 0 || nC === 0) return null
  const somaL = linhas.reduce((a, b) => a + b, 0)
  let somaC = colunas.reduce((a, b) => a + b, 0)
  if (somaC <= 0) return null
  // Os itens mandam: a diferença (centavos da tolerância) vai para a última parcela.
  if (somaC !== somaL) {
    colunas[nC - 1] = Math.max(0, colunas[nC - 1] + (somaL - somaC))
    somaC = colunas.reduce((a, b) => a + b, 0)
    if (somaC !== somaL || somaC <= 0) return null
  }
  const tabela: number[][] = []
  const extra: boolean[][] = []
  const restos: { i: number; j: number; r: number }[] = []
  const faltaL = [...linhas]
  const faltaC = [...colunas]
  for (let i = 0; i < nL; i++) {
    tabela.push([])
    extra.push([])
    for (let j = 0; j < nC; j++) {
      const bruto = (linhas[i] * colunas[j]) / somaC
      const piso = Math.floor(bruto + 1e-9)
      tabela[i].push(piso)
      extra[i].push(false)
      faltaL[i] -= piso
      faltaC[j] -= piso
      const r = bruto - piso
      if (r > 1e-9) restos.push({ i, j, r })
    }
  }
  restos.sort((a, b) => b.r - a.r || a.i - b.i || a.j - b.j)
  for (const { i, j } of restos) {
    if (faltaL[i] > 0 && faltaC[j] > 0) {
      tabela[i][j] += 1
      extra[i][j] = true
      faltaL[i] -= 1
      faltaC[j] -= 1
    }
  }
  // Se a gulosa travou, caminho aumentante: linha com falta -> ... -> coluna com falta,
  // alternando célula livre (ganha 1) e célula já acrescida (devolve 1).
  const podeReceber = (i: number, j: number) => {
    const bruto = (linhas[i] * colunas[j]) / somaC
    return !extra[i][j] && bruto - Math.floor(bruto + 1e-9) > 1e-9
  }
  let guarda = nL * nC + 5
  while (faltaL.some((f) => f > 0) && guarda-- > 0) {
    const origem = faltaL.findIndex((f) => f > 0)
    const vindoDaColuna: (number | null)[] = Array(nC).fill(null)
    const vindoDaLinha: (number | null)[] = Array(nL).fill(null)
    const fila: number[] = [origem]
    const visitadaL = new Set<number>([origem])
    let destino = -1
    while (fila.length && destino < 0) {
      const i = fila.shift() as number
      for (let j = 0; j < nC && destino < 0; j++) {
        if (vindoDaColuna[j] !== null || !podeReceber(i, j)) continue
        vindoDaColuna[j] = i
        if (faltaC[j] > 0) {
          destino = j
          break
        }
        for (let k = 0; k < nL; k++) {
          if (!visitadaL.has(k) && extra[k][j]) {
            visitadaL.add(k)
            vindoDaLinha[k] = j
            fila.push(k)
          }
        }
      }
    }
    if (destino < 0) return null
    let j = destino
    for (;;) {
      const i = vindoDaColuna[j] as number
      tabela[i][j] += 1
      extra[i][j] = true
      if (i === origem) break
      const jAnterior = vindoDaLinha[i] as number
      tabela[i][jAnterior] -= 1
      extra[i][jAnterior] = false
      j = jAnterior
    }
    faltaL[origem] -= 1
    faltaC[destino] -= 1
  }
  if (faltaL.some((f) => f !== 0) || faltaC.some((f) => f !== 0)) return null
  return tabela.map((linha) => linha.map((c) => c / 100))
}

// CAMPOS LIBERADOS EM REGISTRO PAGO OU CONCILIADO (decisão do dono, 19/12/2026: "vale o aviso").
// O aviso amarelo da tela promete editar Histórico, Conta, Nº NF, NF Assinada, Conferente e
// Competência (e, em lote de vendas, Vencimento e Conta de Pagamento). O salvar grava só esses
// campos no registro pago, e só quando algum deles mudou — sem mudança, o registro nem é tocado.
export const CAMPOS_LIBERADOS_EM_PAGO = [
  'descricao',
  'conta',
  'documento',
  'nf_assinada',
  'conferente_id',
  'data_competencia',
] as const
export const CAMPOS_LIBERADOS_EM_PAGO_VENDAS = [
  ...CAMPOS_LIBERADOS_EM_PAGO,
  'vencimento',
  'conta_pagamento',
] as const

function normalizarCampoLiberado(campo: string, valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  if (typeof valor === 'boolean') return valor ? 'true' : ''
  const texto = String(valor).trim()
  if (campo === 'data_competencia' || campo === 'vencimento') return texto.slice(0, 10)
  return texto
}

/** Só os campos liberados que mudaram em relação ao registro atual; null se nenhum mudou. */
export function alteracoesLiberadasEmPago(
  proposto: Record<string, unknown>,
  atual: Record<string, unknown>,
  campos: readonly string[],
): Record<string, unknown> | null {
  const mudou: Record<string, unknown> = {}
  for (const campo of campos) {
    if (!(campo in proposto)) continue
    if (
      normalizarCampoLiberado(campo, proposto[campo]) !==
      normalizarCampoLiberado(campo, atual[campo])
    ) {
      mudou[campo] = proposto[campo] === undefined ? null : proposto[campo]
    }
  }
  return Object.keys(mudou).length > 0 ? mudou : null
}

// CALCULADORA "ATINGIR TOTAL DA NF" (decisões do dono, 19/12/2026).
// Redistribui a meta entre os itens pela PROPORÇÃO ATUAL de cada um, em centavos: cada item
// vai ao centavo mais próximo da sua proporção e a diferença de arredondamento vai inteira
// para o MAIOR item (empate: o primeiro). Assim, NF 1 centavo abaixo da grade muda só o maior
// item em 1 centavo. Item com valor zero continua zero. Caso extremo (diferença maior que o
// maior item, só com valores de centavos): reparte pelos maiores restos. Devolve null sem
// base (soma zero) ou meta inválida. A soma do resultado é exatamente a meta.
export function distribuirMetaProporcional(valores: number[], meta: number): number[] | null {
  const metaC = Math.round((Number(meta) || 0) * 100)
  const baseC = valores.map((v) => Math.max(0, Math.round((Number(v) || 0) * 100)))
  const totalC = baseC.reduce((a, b) => a + b, 0)
  if (metaC <= 0 || totalC <= 0) return null
  const exatos = baseC.map((b) => (metaC * b) / totalC)
  let maior = 0
  for (let i = 1; i < baseC.length; i++) if (baseC[i] > baseC[maior]) maior = i
  const novosC = exatos.map((x) => Math.round(x))
  novosC[maior] += metaC - novosC.reduce((a, b) => a + b, 0)
  if (novosC[maior] < 0) {
    const pisos = exatos.map((x) => Math.floor(x))
    let sobra = metaC - pisos.reduce((a, b) => a + b, 0)
    const ordem = exatos
      .map((x, i) => ({ i, resto: x - Math.floor(x) }))
      .sort((a, b) => b.resto - a.resto || a.i - b.i)
    for (const { i } of ordem) {
      if (sobra <= 0) break
      pisos[i] += 1
      sobra -= 1
    }
    return pisos.map((c) => c / 100)
  }
  return novosC.map((c) => c / 100)
}
