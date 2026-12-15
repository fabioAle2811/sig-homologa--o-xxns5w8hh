import Papa from 'papaparse'
import * as XLSX from 'xlsx'

export type ExtratoOrigem = 'OFX' | 'CSV' | 'XLSX'
export type ExtratoTipo = 'Credito' | 'Debito'

export interface ExtratoMovement {
  data: string // YYYY-MM-DD
  valor: number
  tipo: ExtratoTipo
  descricao: string
  num_documento: string
}

export interface ExtratoLineError {
  rowIndex: number
  reason: string
  raw?: any
}

export interface OfxIdentificador {
  bankId: string
  acctId: string
}

export interface ParseExtratoResult {
  origem: ExtratoOrigem
  movements: ExtratoMovement[]
  errors: ExtratoLineError[]
  /** OFX: identificação da conta no cabeçalho BANKACCTFROM (validação de titularidade no backend) */
  ofxIdentificador?: OfxIdentificador
  /** CSV do Portal iFood (conta virtual): detectado pela coluna "categoria" */
  ifoodCsv?: boolean
}

/**
 * Normaliza o valor numérico aceitando padrão PT-BR ("1.234,56", "-150,00")
 * e padrão internacional ("1234.56", "-150.00").
 */
function parseNumericValue(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  if (typeof val === 'number') {
    return isNaN(val) ? null : Math.round(val * 100) / 100
  }
  let str = String(val).trim()
  if (!str) return null

  // Remove espaços normais e nbsp
  str = str.replace(/\s+/g, '')

  // Trata parênteses como negativo: (100.50) => -100.50
  if (str.startsWith('(') && str.endsWith(')')) {
    str = '-' + str.slice(1, -1)
  }

  // Se tiver vírgula e ponto:
  // caso "1.234,56" => remove ponto e substitui vírgula por ponto
  // caso "1,234.56" => remove vírgula
  if (str.includes(',') && str.includes('.')) {
    const lastComma = str.lastIndexOf(',')
    const lastDot = str.lastIndexOf('.')
    if (lastComma > lastDot) {
      // PT-BR: 1.234,56
      str = str.replace(/\./g, '').replace(',', '.')
    } else {
      // US: 1,234.56
      str = str.replace(/,/g, '')
    }
  } else if (str.includes(',')) {
    str = str.replace(',', '.')
  }

  // Remove caracteres indesejados mantendo dígitos, ponto e sinal de menos
  str = str.replace(/[^0-9.-]/g, '')
  if (!str || str === '-' || str === '.') return null

  const num = Number(str)
  if (isNaN(num)) return null
  return Math.round(num * 100) / 100
}

/**
 * Converte DTPOSTED (YYYYMMDD ou YYYYMMDDHHMMSS...) ou strings de data diversas
 * para YYYY-MM-DD considerando America/Sao_Paulo.
 */
function parseDateToISO(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null

  // Se for objeto Date (vindo do xlsx com cellDates: true)
  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null
    // Formata usando America/Sao_Paulo
    const y = val.getFullYear()
    const m = String(val.getMonth() + 1).padStart(2, '0')
    const d = String(val.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  // Se for número serial de data do Excel
  if (typeof val === 'number') {
    try {
      const parsed = XLSX.SSF.parse_date_code(val)
      if (parsed && parsed.y && parsed.m && parsed.d) {
        const y = String(parsed.y)
        const m = String(parsed.m).padStart(2, '0')
        const d = String(parsed.d).padStart(2, '0')
        return `${y}-${m}-${d}`
      }
    } catch {
      /* intentionally ignored */
    }
  }

  let str = String(val).trim()
  if (!str) return null

  // Sufixo de fuso OFX (ex.: 20261005000000.000 seguido de offset entre colchetes,
  // que contém hífen e quebraria o match de YYYYMMDD abaixo) — remove o trecho entre colchetes
  str = str.replace(/\[[^\]]*\]/g, '').trim()
  if (!str) return null

  // Formato OFX puro: YYYYMMDD... ex. 20260401 ou 20260401120000
  const ofxMatch = str.match(/^(\d{4})(\d{2})(\d{2})/)
  if (ofxMatch && !str.includes('/') && !str.includes('-')) {
    const [, y, m, d] = ofxMatch
    const numY = Number(y)
    const numM = Number(m)
    const numD = Number(d)
    if (numM >= 1 && numM <= 12 && numD >= 1 && numD <= 31 && numY >= 1990 && numY <= 2100) {
      return `${y}-${m}-${d}`
    }
  }

  // Formato PT-BR: DD/MM/YYYY ou DD-MM-YYYY
  const brMatch = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/)
  if (brMatch) {
    const [, d, m, y] = brMatch
    const padD = d.padStart(2, '0')
    const padM = m.padStart(2, '0')
    return `${y}-${padM}-${padD}`
  }

  // Formato ISO: YYYY-MM-DD
  const isoMatch = str.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})/)
  if (isoMatch) {
    const [, y, m, d] = isoMatch
    const padM = m.padStart(2, '0')
    const padD = d.padStart(2, '0')
    return `${y}-${padM}-${padD}`
  }

  // Fallback via Date.parse
  const timestamp = Date.parse(str)
  if (!isNaN(timestamp)) {
    const dt = new Date(timestamp)
    const y = dt.getFullYear()
    const m = String(dt.getMonth() + 1).padStart(2, '0')
    const d = String(dt.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }

  return null
}

/**
 * Normaliza tipo (Credito ou Debito).
 * Se vier string explícita ("C", "CR", "CREDITO", "D", "DEB", "DEBITO"), respeita.
 * Senão, infere pelo sinal do valor: negativo => Debito, positivo => Credito.
 */
function resolveTipo(rawTipo: unknown, valor: number): ExtratoTipo {
  if (rawTipo !== undefined && rawTipo !== null && String(rawTipo).trim() !== '') {
    const str = String(rawTipo).trim().toUpperCase()
    if (
      str === 'CREDITO' ||
      str === 'CRÉDITO' ||
      str === 'C' ||
      str === 'CR' ||
      str === 'CREDIT' ||
      str === 'ENTRADA'
    ) {
      return 'Credito'
    }
    if (
      str === 'DEBITO' ||
      str === 'DÉBITO' ||
      str === 'D' ||
      str === 'DB' ||
      str === 'DEBIT' ||
      str === 'SAIDA' ||
      str === 'SAÍDA'
    ) {
      return 'Debito'
    }
  }
  return valor < 0 ? 'Debito' : 'Credito'
}

/**
 * Parser de OFX (suporta SGML 1.x/2.x e XML 3.x).
 */
function parseOfxContent(text: string): {
  movements: ExtratoMovement[]
  errors: ExtratoLineError[]
  ofxIdentificador: OfxIdentificador
} {
  const movements: ExtratoMovement[] = []
  const errors: ExtratoLineError[] = []

  // Identificação da conta no cabeçalho OFX (BANKACCTFROM): BANKID = compensação do banco,
  // ACCTID = número da conta — é o validador de titularidade (Fábio 11/10: "o validador deve
  // ser o número da conta"). Extraído tanto no caminho XML quanto no SGML.
  const extractOfxTag = (tag: string): string => {
    // Mesma tolerância do extractTag dos blocos: valor na linha seguinte, atributos e namespace
    const r = new RegExp(`<(?:[\\w.-]+:)?${tag}(?:\\s[^>]*)?>\\s*([^<\\r\\n]+)`, 'i')
    const m = text.match(r)
    return m ? m[1].trim() : ''
  }
  const ofxIdentificador = {
    bankId: extractOfxTag('BANKID'),
    acctId: extractOfxTag('ACCTID'),
  }
  // Verifica se é XML bem-formado ou se possui tag raiz com fechamento </OFX>

  const isXml = text.includes('</OFX>') || text.includes('<?xml')

  if (isXml && typeof DOMParser !== 'undefined') {
    try {
      const parser = new DOMParser()
      // Tenta extrair a parte XML se houver cabeçalhos OFX antes
      let xmlPart = text
      const ofxTagIndex = text.indexOf('<OFX>')
      if (ofxTagIndex !== -1) {
        xmlPart = text.slice(ofxTagIndex)
      }
      const xmlDoc = parser.parseFromString(xmlPart, 'text/xml')
      const parserError = xmlDoc.getElementsByTagName('parsererror')
      if (parserError.length === 0) {
        const stmtNodes = xmlDoc.getElementsByTagName('STMTTRN')
        if (stmtNodes.length > 0) {
          for (let i = 0; i < stmtNodes.length; i++) {
            const node = stmtNodes[i]
            const dtPosted = node.getElementsByTagName('DTPOSTED')[0]?.textContent || ''
            const trnAmt = node.getElementsByTagName('TRNAMT')[0]?.textContent || ''
            const fitId = node.getElementsByTagName('FITID')[0]?.textContent || ''
            const name = node.getElementsByTagName('NAME')[0]?.textContent || ''
            const memo = node.getElementsByTagName('MEMO')[0]?.textContent || ''
            const trnType = node.getElementsByTagName('TRNTYPE')[0]?.textContent || ''

            const dateIso = parseDateToISO(dtPosted)
            const valorNum = parseNumericValue(trnAmt)

            if (!dateIso || valorNum === null) {
              errors.push({
                rowIndex: i + 1,
                reason: 'data ou valor ausentes',
                raw: { dtPosted, trnAmt, fitId, memo },
              })
              continue
            }

            const tipo = resolveTipo(trnType, valorNum)
            const descricao = (name || memo || '').trim()
            const numDocumento = fitId.trim()

            movements.push({
              data: dateIso,
              valor: valorNum,
              tipo,
              descricao,
              num_documento: numDocumento,
            })
          }
          // XML não rendeu NENHUM movimento (datas/valores em formato não coberto):
          // NÃO retorna — cai pro regex SGML, que é mais tolerante (valor na linha
          // seguinte, tags com atributos/namespace). Sem isso, 380 linhas morrem juntas.
          if (movements.length > 0) {
            return { movements, errors, ofxIdentificador }
          }
          movements.length = 0
          errors.length = 0
        }
      }
    } catch (_) {
      // Fallback para SGML regex se o DOMParser falhar
    }
  }

  // Parser SGML (OFX 1.x/2.x) - extrai blocos <STMTTRN>...</STMTTRN> ou entre <STMTTRN> até próximo <STMTTRN> / </BANKTRANLIST>
  // Em SGML bancário brasileiro, tags frequentemente NÃO são fechadas (ex: <TRNAMT>-10.50 sem </TRNAMT>).
  const blockRegex = /<STMTTRN>([\s\S]*?)(?=<\/?STMTTRN>|<\/BANKTRANLIST>|$)/gi
  let match: RegExpExecArray | null
  let blockIndex = 0

  while ((match = blockRegex.exec(text)) !== null) {
    const blockContent = match[1]
    if (!blockContent.trim()) continue
    blockIndex++

    const extractTag = (tag: string): string => {
      // Procura <TAG>valor</TAG>, <TAG>valor\n, <TAG>\nvalor (valor na LINHA SEGUINTE —
      // OFX "pretty-printed" do Sicredi), tags com atributos (<TAG attr="x">) e com
      // prefixo de namespace (<ofx:TAG>).
      const r = new RegExp(`<(?:[\\w.-]+:)?${tag}(?:\\s[^>]*)?>\\s*([^<\\r\\n]+)`, 'i')
      const m = blockContent.match(r)
      return m ? m[1].trim() : ''
    }

    const dtPostedRaw = extractTag('DTPOSTED')
    const trnAmtRaw = extractTag('TRNAMT')
    const fitId = extractTag('FITID')
    const name = extractTag('NAME')
    const memo = extractTag('MEMO')
    const trnType = extractTag('TRNTYPE')

    // 1. Normalizar DTPOSTED no SGML path:
    // Pega os primeiros digitos ignorando sufixos de fuso como GMT, BR, EST.
    // Aceita 14 dígitos (YYYYMMDDHHMMSS) ou 8 dígitos (YYYYMMDD completando com 000000).
    // Converte para data válida no fuso local.
    let dateIso: string | null = null
    const dateDigitsMatch = dtPostedRaw.match(/^\s*(\d{8,14})/)
    if (dateDigitsMatch) {
      const digits = dateDigitsMatch[1]
      const y = Number(digits.slice(0, 4))
      const m = Number(digits.slice(4, 6)) - 1
      const d = Number(digits.slice(6, 8))
      let hh = 0
      let mm = 0
      let ss = 0
      if (digits.length >= 14) {
        hh = Number(digits.slice(8, 10))
        mm = Number(digits.slice(10, 12))
        ss = Number(digits.slice(12, 14))
      }
      const localDate = new Date(y, m, d, hh, mm, ss)
      if (
        !isNaN(localDate.getTime()) &&
        localDate.getFullYear() === y &&
        localDate.getMonth() === m &&
        localDate.getDate() === d
      ) {
        const padM = String(m + 1).padStart(2, '0')
        const padD = String(d).padStart(2, '0')
        dateIso = `${y}-${padM}-${padD}`
      }
    }

    // Se a normalização específica não casou, tenta fallback parseDateToISO
    if (!dateIso) {
      dateIso = parseDateToISO(dtPostedRaw)
    }

    // 2. Normalizar TRNAMT:
    // aceita sinal negativo (-) na frente e tanto vírgula quanto ponto como separador decimal.
    // parseNumericValue já suporta "-" e vírgula/ponto, mas garantimos robustez direta.
    const valorNum = parseNumericValue(trnAmtRaw)

    if (!dateIso || valorNum === null) {
      errors.push({
        rowIndex: blockIndex,
        reason: 'data ou valor ausentes',
        raw: { dtPosted: dtPostedRaw, trnAmt: trnAmtRaw, fitId, memo },
      })
      continue
    }

    const tipo = resolveTipo(trnType, valorNum)
    // 3. Fallback: memo quando não houver tag NAME
    const descricao = (name || memo || '').trim()
    const numDocumento = fitId.trim()

    movements.push({
      data: dateIso,
      valor: valorNum,
      tipo,
      descricao,
      num_documento: numDocumento,
    })
  }

  return { movements, errors, ofxIdentificador }
}

/**
 * Localiza cabeçalho correspondente usando sinônimos tolerantes.
 */
function findColumnHeader(headers: string[], synonyms: string[]): string | undefined {
  const normHeaders = headers.map((h) => ({
    original: h,
    normalized: h
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, ''),
  }))

  for (const syn of synonyms) {
    const normSyn = syn
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '')
    const found = normHeaders.find(
      (h) => h.normalized === normSyn || h.normalized.includes(normSyn),
    )
    if (found) return found.original
  }
  return undefined
}

/**
 * Converte linhas genéricas (de CSV ou XLSX) em movimentos e erros.
 */
function processGenericRows(rows: Record<string, any>[]): {
  movements: ExtratoMovement[]
  errors: ExtratoLineError[]
} {
  const movements: ExtratoMovement[] = []
  const errors: ExtratoLineError[] = []

  if (!rows || rows.length === 0) {
    return { movements, errors }
  }

  // Detecta colunas a partir do primeiro registro
  const headers = Object.keys(rows[0] || {})

  const dateHeader = findColumnHeader(headers, [
    'data',
    'date',
    'datamov',
    'datalancamento',
    'lancamento',
    'dt',
  ])
  const valHeader = findColumnHeader(headers, ['valor', 'amount', 'value', 'valormov', 'val'])
  const descHeader = findColumnHeader(headers, [
    'descricao',
    'description',
    'historico',
    'memo',
    'detalhe',
    'narrativa',
  ])
  const docHeader = findColumnHeader(headers, [
    'numdocumento',
    'document',
    'numero',
    'ndocumento',
    'doc',
    'fitid',
  ])
  const tipoHeader = findColumnHeader(headers, ['tipo', 'type', 'natureza', 'operacao'])

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || {}
    const rowIndex = i + 2 // Linha 1 é o cabeçalho

    const rawDate = dateHeader ? row[dateHeader] : undefined
    const rawVal = valHeader ? row[valHeader] : undefined
    const rawDesc = descHeader ? row[descHeader] : ''
    const rawDoc = docHeader ? row[docHeader] : ''
    const rawTipo = tipoHeader ? row[tipoHeader] : undefined

    const dateIso = parseDateToISO(rawDate)
    const valorNum = parseNumericValue(rawVal)

    if (!dateIso || valorNum === null) {
      errors.push({
        rowIndex,
        reason: 'data ou valor ausentes',
        raw: row,
      })
      continue
    }

    const tipo = resolveTipo(rawTipo, valorNum)
    const descricao = String(rawDesc ?? '').trim()
    const numDocumento = String(rawDoc ?? '').trim()

    movements.push({
      data: dateIso,
      valor: valorNum,
      tipo,
      descricao,
      num_documento: numDocumento,
    })
  }

  return { movements, errors }
}

/**
 * Detecta formato por extensão e conteúdo e executa a extração.
 */
export async function parseExtratoFile(file: File): Promise<ParseExtratoResult> {
  const nameLower = file.name.toLowerCase()
  const isOfxExt = nameLower.endsWith('.ofx')
  const isCsvExt = nameLower.endsWith('.csv')
  const isXlsxExt = nameLower.endsWith('.xlsx') || nameLower.endsWith('.xls')

  // Se extensão for OFX ou se detectado pelo conteúdo
  if (isOfxExt) {
    const text = await file.text()
    const parsed = parseOfxContent(text)
    return {
      origem: 'OFX',
      movements: parsed.movements,
      errors: parsed.errors,
      ofxIdentificador: parsed.ofxIdentificador,
    }
  }

  if (isCsvExt) {
    return new Promise((resolve) => {
      Papa.parse<Record<string, any>>(file, {
        header: true,
        skipEmptyLines: 'greedy',
        dynamicTyping: false,
        complete: (results) => {
          const parsed = processGenericRows(results.data)
          // CSV do Portal iFood (conta virtual): colunas "data da transação" + "categoria",
          // valor sempre positivo com direção na categoria. Sinalizado p/ o backend aplicar
          // o de-para por categoria (mesmo do hook extrato_ifood_ingest).
          const metaFields = (results.meta?.fields || []).map((f) => String(f).trim().toLowerCase())
          const isIfoodCsv =
            metaFields.includes('data da transação') &&
            metaFields.includes('categoria') &&
            metaFields.includes('valor')
          resolve({
            origem: 'CSV',
            movements: parsed.movements,
            errors: parsed.errors,
            ifoodCsv: isIfoodCsv,
          })
        },
        error: (err) => {
          resolve({
            origem: 'CSV',
            movements: [],
            errors: [{ rowIndex: 1, reason: `data ou valor ausentes (${err.message})` }],
          })
        },
      })
    })
  }

  if (isXlsxExt) {
    const buffer = await file.arrayBuffer()
    const workbook = XLSX.read(buffer, { type: 'array', cellDates: true })
    const firstSheetName = workbook.SheetNames[0]
    if (!firstSheetName) {
      return {
        origem: 'XLSX',
        movements: [],
        errors: [{ rowIndex: 1, reason: 'data ou valor ausentes (planilha vazia)' }],
      }
    }
    const worksheet = workbook.Sheets[firstSheetName]
    const rawData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, {
      defval: '',
      raw: false,
    })
    const parsed = processGenericRows(rawData)
    return {
      origem: 'XLSX',
      movements: parsed.movements,
      errors: parsed.errors,
    }
  }

  // Se a extensão não deu match direto, tenta ler texto para conferir se tem tags OFX
  try {
    const sampleText = await file.text()
    if (sampleText.includes('<OFX>') || sampleText.includes('<STMTTRN>')) {
      const parsed = parseOfxContent(sampleText)
      return {
        origem: 'OFX',
        movements: parsed.movements,
        errors: parsed.errors,
        ofxIdentificador: parsed.ofxIdentificador,
      }
    }
  } catch {
    /* intentionally ignored */
  }

  // Fallback para CSV
  return new Promise((resolve) => {
    Papa.parse<Record<string, any>>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      dynamicTyping: false,
      complete: (results) => {
        const parsed = processGenericRows(results.data)
        resolve({
          origem: 'CSV',
          movements: parsed.movements,
          errors: parsed.errors,
        })
      },
      error: () => {
        resolve({
          origem: 'CSV',
          movements: [],
          errors: [{ rowIndex: 1, reason: 'Arquivo invalido ou formato nao suportado' }],
        })
      },
    })
  })
}

/**
 * Normaliza descrição de movimento para geração de dedupe consistente entre fontes:
 * Uppercase, sem acentos (diacríticos) e colapsa múltiplos espaços em branco.
 */
export function normalizeDescricao(descricao: string | null | undefined): string {
  if (!descricao) return ''
  let s = String(descricao).toUpperCase()
  if (typeof s.normalize === 'function') {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  }
  return s.replace(/\s+/g, ' ').trim()
}

/**
 * Calcula o hash determinístico de dedupe para um movimento de extrato bancário.
 * Normalização robusta:
 * - Conta bancária (id)
 * - Data no formato YYYY-MM-DD
 * - Valor absoluto (Math.abs(valor).toFixed(2)) para colidir transações OFX (-186.72) e F360 (+186.72)
 * - Tipo normalizado (Credito ou Debito) para prevenir colisão entre entradas e saídas de mesmo valor
 * - Descrição em uppercase, sem acentos e com espaços colapsados
 * - Número de documento limpo
 */
export function computeExtratoHash(
  contaId: string,
  dataStr: string,
  valorNum: number,
  tipo: string,
  descricao: string,
  numDocumento?: string,
): string {
  const cId = String(contaId || '').trim()
  const dtStr = String(dataStr || '')
    .trim()
    .slice(0, 10)
  const valAbs = Math.abs(Number(valorNum || 0)).toFixed(2)
  const tip = String(tipo || '').trim()
  const descNorm = normalizeDescricao(descricao)
  const docClean = String(numDocumento || '').trim()

  return [cId, dtStr, valAbs, tip, descNorm, docClean].join('|')
}
