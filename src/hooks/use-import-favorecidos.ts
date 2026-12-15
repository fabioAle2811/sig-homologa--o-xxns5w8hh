import { useCallback, useMemo, useRef, useState } from 'react'
import { importFavorecidosBatch } from '@/services/importFavorecidos'
import type {
  FavorecidoImportRecord,
  ImportMapping,
  ImportResults,
  ImportStatus,
} from '@/types/importFavorecidos'
import type { TipoFavorecido, TipoPessoa } from '@/types/inventory'

/* --------------------------- constants --------------------------- */

export const BATCH_SIZE = 50
const IGNORE = 'Ignorar'

/** All user-facing field names on the `fornecedores` collection. */
export const FORNECEDOR_FIELDS: string[] = [
  'nome',
  'cnpj',
  'razao_social',
  'codigo_externo',
  'contato',
  'contato2',
  'email',
  'plano_contas_padrao',
  'tipo_pessoa',
  'tipo_favorecido',
  'documento_padrao',
  'meio_pagamento_padrao',
  'planos_contas',
  'logradouro',
  'numero',
  'complemento',
  'bairro',
  'cidade',
  'estado',
  'cep',
  'chave_pix',
  'tipo_chave_pix',
  'cod_banco',
  'banco',
  'agencia',
  'digito_agencia',
  'conta',
  'digito',
  'registrado_na_empresa',
  'codigo_do_funcionario',
  'regra_de_rateio',
  'observacao',
  'tempo_entrega_medio',
  'categoria_principal',
  'inscricao_estadual',
  'inscricao_municipal',
  'ativo',
]

/** Fixed F360 column → target field mapping. */
const FIXED_MAPPING: Record<string, string> = {
  definicao: 'tipo_favorecido',
  cpf_cnpj: 'cnpj',
  nome: 'nome',
  telefone: 'contato',
  telefone2: 'contato2',
  telefone_2: 'contato2',
  contato2: 'contato2',
  email: 'email',
  razao_social: 'razao_social',
  tipo: 'tipo_pessoa',
  logradouro: 'logradouro',
  numero: 'numero',
  complemento: 'complemento',
  bairro: 'bairro',
  cidade: 'cidade',
  estado: 'estado',
  cep: 'cep',
  plano_de_contas_padrao: 'plano_contas_padrao',
  plano_de_contas_possiveis: 'planos_contas',
  codigo_externo: 'codigo_externo',
  registrado_na_empresa: 'registrado_na_empresa',
  codigo_do_funcionario: 'codigo_do_funcionario',
  regra_de_rateio: 'regra_de_rateio',
  observacao: 'observacao',
  chave_pix: 'chave_pix',
  tipo_chave_pix: 'tipo_chave_pix',
  cod_banco: 'cod_banco',
  banco: 'banco',
  agencia: 'agencia',
  digito_agencia: 'digito_agencia',
  conta: 'conta',
  digito: 'digito',
}

const NORMALIZED_FIXED: Record<string, string> = Object.fromEntries(
  Object.entries(FIXED_MAPPING).map(([k, v]) => [normalizeKey(k), v]),
)

/* --------------------------- helpers --------------------------- */

function normalizeKey(s: string): string {
  return (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function isDash(v: unknown): boolean {
  return v === '—' || v === '–' || v === '-'
}

function toText(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (isDash(v)) return ''
  const s = String(v).trim()
  if (isDash(s)) return ''
  return s
}

function onlyDigits(s: string): string {
  return (s || '').replace(/\D/g, '')
}

const TIPO_FAVORECIDO_VALUES: TipoFavorecido[] = ['Fornecedor', 'Cliente', 'Ambos']
const TIPO_PESSOA_VALUES: TipoPessoa[] = ['PF', 'PJ']

function inferTipoPessoa(cnpj: string): TipoPessoa {
  const d = onlyDigits(cnpj)
  if (d.length === 11) return 'PF'
  return 'PJ'
}

/**
 * Transforms a raw parsed row into a FavorecidoImportRecord using the
 * current column mapping. Applies all the documented data transformations.
 */
export function transformRow(
  row: Record<string, unknown>,
  mapping: ImportMapping,
): FavorecidoImportRecord {
  const get = (targetField: string): string => {
    const sourceCol = Object.keys(mapping).find((k) => mapping[k] === targetField)
    if (!sourceCol) return ''
    return toText(row[sourceCol])
  }

  const nome = get('nome')
  const cnpj = get('cnpj')

  // tipo_pessoa
  let tipoPessoaRaw = get('tipo_pessoa')
  let tipoPessoa: TipoPessoa
  if (TIPO_PESSOA_VALUES.includes(tipoPessoaRaw as TipoPessoa)) {
    tipoPessoa = tipoPessoaRaw as TipoPessoa
  } else {
    tipoPessoa = inferTipoPessoa(cnpj)
  }

  // tipo_favorecido
  const tipoFavRaw = get('tipo_favorecido')
  const tipoFavorecido: TipoFavorecido = TIPO_FAVORECIDO_VALUES.includes(
    tipoFavRaw as TipoFavorecido,
  )
    ? (tipoFavRaw as TipoFavorecido)
    : 'Fornecedor'

  // planos_contas: split by semicolon
  const planosSourceCol = Object.keys(mapping).find((k) => mapping[k] === 'planos_contas')
  const planosRaw = planosSourceCol ? toText(row[planosSourceCol]) : ''
  const planos_contas: string[] = planosRaw
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p !== '' && !isDash(p))

  // ativo: true unless explicitly false
  const ativoSourceCol = Object.keys(mapping).find((k) => mapping[k] === 'ativo')
  let ativo = true
  if (ativoSourceCol) {
    const v = row[ativoSourceCol]
    if (v === false || v === 'false' || v === 'False' || v === 'FALSE' || v === 0) {
      ativo = false
    }
  }

  return {
    nome,
    cnpj,
    razao_social: get('razao_social'),
    codigo_externo: get('codigo_externo'),
    contato: get('contato'),
    contato2: get('contato2'),
    email: get('email'),
    plano_contas_padrao: get('plano_contas_padrao'),
    tipo_pessoa: tipoPessoa,
    tipo_favorecido: tipoFavorecido,
    documento_padrao: '',
    meio_pagamento_padrao: '',
    planos_contas,
    logradouro: get('logradouro'),
    numero: get('numero'),
    complemento: get('complemento'),
    bairro: get('bairro'),
    cidade: get('cidade'),
    estado: get('estado'),
    cep: get('cep'),
    chave_pix: get('chave_pix'),
    tipo_chave_pix: get('tipo_chave_pix'),
    cod_banco: get('cod_banco'),
    banco: get('banco'),
    agencia: get('agencia'),
    digito_agencia: get('digito_agencia'),
    conta: get('conta'),
    digito: get('digito'),
    registrado_na_empresa: get('registrado_na_empresa'),
    codigo_do_funcionario: get('codigo_do_funcionario'),
    regra_de_rateio: get('regra_de_rateio'),
    observacao: get('observacao'),
    ativo,
    // fields explicitly nulled per spec
    tempo_entrega_medio: null,
    categoria_principal: null,
    inscricao_estadual: null,
    inscricao_municipal: null,
  }
}

function buildAutoMapping(columns: string[]): ImportMapping {
  const mapping: ImportMapping = {}
  for (const col of columns) {
    const target = NORMALIZED_FIXED[normalizeKey(col)]
    mapping[col] = target || IGNORE
  }
  return mapping
}

/* --------------------------- hook --------------------------- */

export interface UseImportFavorecidosReturn {
  currentStep: number
  parsedColumns: string[]
  parsedData: Record<string, unknown>[]
  mapping: ImportMapping
  previewData: FavorecidoImportRecord[]
  totalRecords: number
  processedRecords: number
  currentBatch: number
  totalBatches: number
  results: ImportResults
  importStatus: ImportStatus
  parseStatus: 'idle' | 'parsing' | 'done' | 'error'
  parseError: string | null
  fileName: string | null
  pausedBatch: number | null
  pauseError: string | null
  startImport: () => Promise<void>
  resetImport: () => void
  parseFile: (file: File) => Promise<void>
  setMapping: (mapping: ImportMapping) => void
  goToStep: (step: number) => void
  retryBatch: () => Promise<void>
  cancelImport: () => void
}

export function useImportFavorecidos(): UseImportFavorecidosReturn {
  const [currentStep, setCurrentStep] = useState<number>(1)
  const [parsedColumns, setParsedColumns] = useState<string[]>([])
  const [parsedData, setParsedData] = useState<Record<string, unknown>[]>([])
  const [mapping, setMappingState] = useState<ImportMapping>({})
  const [importStatus, setImportStatus] = useState<ImportStatus>('idle')
  const [parseStatus, setParseStatus] = useState<'idle' | 'parsing' | 'done' | 'error'>('idle')
  const [parseError, setParseError] = useState<string | null>(null)
  const [fileName, setFileName] = useState<string | null>(null)
  const [processedRecords, setProcessedRecords] = useState<number>(0)
  const [currentBatch, setCurrentBatch] = useState<number>(0)
  const [totalBatches, setTotalBatches] = useState<number>(0)
  const [results, setResults] = useState<ImportResults>({ created: 0, updated: 0, errors: [] })
  const [pausedBatch, setPausedBatch] = useState<number | null>(null)
  const [pauseError, setPauseError] = useState<string | null>(null)

  // Refs for the async import loop so retry/cancel can read latest state.
  const cancelledRef = useRef<boolean>(false)
  const pausedRef = useRef<boolean>(false)

  const totalRecords = parsedData.length

  const previewData = useMemo<FavorecidoImportRecord[]>(() => {
    if (parsedData.length === 0) return []
    return parsedData.slice(0, 10).map((row) => transformRow(row, mapping))
  }, [parsedData, mapping])

  const setMapping = useCallback((next: ImportMapping) => {
    setMappingState(next)
  }, [])

  const goToStep = useCallback((step: number) => {
    setCurrentStep(step)
  }, [])

  const resetImport = useCallback(() => {
    cancelledRef.current = false
    pausedRef.current = false
    setCurrentStep(1)
    setParsedColumns([])
    setParsedData([])
    setMappingState({})
    setImportStatus('idle')
    setParseStatus('idle')
    setParseError(null)
    setFileName(null)
    setProcessedRecords(0)
    setCurrentBatch(0)
    setTotalBatches(0)
    setResults({ created: 0, updated: 0, errors: [] })
    setPausedBatch(null)
    setPauseError(null)
  }, [])

  const parseFile = useCallback(async (file: File) => {
    setParseStatus('parsing')
    setParseError(null)

    const name = file.name.toLowerCase()
    if (!name.endsWith('.xlsx')) {
      setParseStatus('error')
      setParseError('Arquivo inválido. Selecione um arquivo .xlsx')
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      setParseStatus('error')
      setParseError('Arquivo muito grande. Máximo 10 MB')
      return
    }

    try {
      const XLSX = await import('xlsx')
      const buffer = await file.arrayBuffer()
      const workbook = XLSX.read(buffer, { type: 'array' })
      const firstSheetName = workbook.SheetNames[0]
      if (!firstSheetName) {
        setParseStatus('error')
        setParseError('Não foi possível ler o arquivo. Verifique se é um Excel válido (.xlsx).')
        return
      }
      const worksheet = workbook.Sheets[firstSheetName]
      const rows = XLSX.utils.sheet_to_json<unknown[]>(worksheet, {
        header: 1,
        defval: '',
        blankrows: false,
      })

      if (rows.length === 0) {
        setParseStatus('error')
        setParseError('Não foi possível ler o arquivo. Verifique se é um Excel válido (.xlsx).')
        return
      }

      const headerRow = (rows[0] as unknown[]).map((h) =>
        h === null || h === undefined ? '' : String(h).trim(),
      )
      const dataRows = rows.slice(1) as unknown[][]
      const objects: Record<string, unknown>[] = dataRows.map((arr) => {
        const obj: Record<string, unknown> = {}
        headerRow.forEach((key, idx) => {
          if (key === '') return
          obj[key] = arr[idx]
        })
        return obj
      })

      const cols = headerRow.filter((c) => c !== '')
      setParsedColumns(cols)
      setParsedData(objects)
      setMappingState(buildAutoMapping(cols))
      setFileName(file.name)
      setParseStatus('done')
      setCurrentStep(2)
    } catch (err) {
      console.error(err)
      setParseStatus('error')
      setParseError('Não foi possível ler o arquivo. Verifique se é um Excel válido (.xlsx).')
    }
  }, [])

  /**
   * Runs the import starting from a specific batch index (1-based).
   * Handles retry-once and pause-on-failure semantics.
   */
  const runFromBatch = useCallback(
    async (startBatch: number) => {
      if (parsedData.length === 0) return

      const allRecords = parsedData.map((row) => transformRow(row, mapping))
      const total = allRecords.length
      const batches = Math.ceil(total / BATCH_SIZE)
      setTotalBatches(batches)

      cancelledRef.current = false
      pausedRef.current = false
      setImportStatus('loading')
      setCurrentStep(4)

      // Resume accumulated results if any.
      let created = results.created
      let updated = results.updated
      let errors = results.errors

      for (let b = startBatch; b <= batches; b++) {
        if (cancelledRef.current) break
        if (pausedRef.current) break

        setCurrentBatch(b)
        const startIdx = (b - 1) * BATCH_SIZE
        const batchRecords = allRecords.slice(startIdx, startIdx + BATCH_SIZE)

        const sendOnce = async (): Promise<void> => {
          const res = await importFavorecidosBatch(batchRecords)
          created += res.created
          updated += res.updated
          errors = errors.concat(res.errors)
          setResults({ created, updated, errors })
          setProcessedRecords(Math.min(startIdx + batchRecords.length, total))
        }

        try {
          await sendOnce()
        } catch (firstErr) {
          // Retry once after 2 seconds.
          if (cancelledRef.current) break
          await new Promise<void>((resolve) => setTimeout(resolve, 2000))
          if (cancelledRef.current) break
          try {
            await sendOnce()
          } catch (secondErr) {
            if (cancelledRef.current) break
            pausedRef.current = true
            setPausedBatch(b)
            setPauseError('Erro ao importar lote ' + b + '. Deseja tentar novamente ou cancelar?')
            setImportStatus('error')
            return
          }
        }
      }

      if (cancelledRef.current) {
        // Cancelled — proceed to results with partial data.
        setImportStatus('success')
        setCurrentStep(5)
        return
      }
      if (pausedRef.current) {
        // Stay paused (step 4 with pause UI).
        return
      }

      // Completed naturally.
      setImportStatus('success')
      setCurrentBatch(batches)
      setProcessedRecords(total)
      setCurrentStep(5)
    },
    [parsedData, mapping, results],
  )

  const startImport = useCallback(async () => {
    setResults({ created: 0, updated: 0, errors: [] })
    setProcessedRecords(0)
    setCurrentBatch(0)
    setPausedBatch(null)
    setPauseError(null)
    await runFromBatch(1)
  }, [runFromBatch])

  const retryBatch = useCallback(async () => {
    if (pausedBatch === null) return
    const resumeFrom = pausedBatch
    setPausedBatch(null)
    setPauseError(null)
    pausedRef.current = false
    await runFromBatch(resumeFrom)
  }, [pausedBatch, runFromBatch])

  const cancelImport = useCallback(() => {
    cancelledRef.current = true
    pausedRef.current = false
    setPausedBatch(null)
    setPauseError(null)
    setImportStatus('success')
    setCurrentStep(5)
  }, [])

  return {
    currentStep,
    parsedColumns,
    parsedData,
    mapping,
    previewData,
    totalRecords,
    processedRecords,
    currentBatch,
    totalBatches,
    results,
    importStatus,
    parseStatus,
    parseError,
    fileName,
    pausedBatch,
    pauseError,
    startImport,
    resetImport,
    parseFile,
    setMapping,
    goToStep,
    retryBatch,
    cancelImport,
  }
}
