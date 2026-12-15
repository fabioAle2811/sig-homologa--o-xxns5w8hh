import React, { useState, useRef, useCallback, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  FileUp,
  FileSpreadsheet,
  FileDown,
  CheckCircle2,
  AlertCircle,
  Loader2,
  TableProperties,
  Layers,
  ArrowRight,
  Trash2,
  AlertTriangle,
  Users,
  FolderInput,
  FolderTree,
  X,
  ExternalLink,
  Sparkles,
  GitMerge,
  Wrench,
  Database,
  Boxes,
  RefreshCw,
  Briefcase,
  Landmark,
} from 'lucide-react'
import * as XLSX from 'xlsx'
import Papa from 'papaparse'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useToast } from '@/hooks/use-toast'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import pb from '@/lib/pocketbase/client'
import { ErrosImportacaoContent } from '@/pages/ErrosImportacao'
import {
  importBatch,
  clearAllInventory,
  exportFavorecidosCSV,
  clearFavorecidos,
  importFavorecidosBatch,
} from '@/services/importErros'
import { exportCargosCSV, importCargosBatch } from '@/services/cargosImport'
import type { ImportBatchSkuItem, ImportBatchGrupoItem } from '@/services/importErros'
import { fetchContasCorrentes } from '@/services/contas-pagamento'
import type { ContaPagamento } from '@/types/cadastros'
import {
  parseExtratoFile,
  type ExtratoMovement,
  type ExtratoOrigem,
  type ExtratoLineError,
} from '@/services/extratoParser'
import {
  sendImportExtrato,
  downloadExtratoCSVTemplate,
  type ExtratoImportBatchResponse,
} from '@/services/extratoImport'

type SheetType = 'skus' | 'grupos'

interface ColumnMapping {
  // SKUs mapping
  cod_chave?: string
  chave?: string
  cod_grupo?: string
  grupo?: string
  codigo?: string
  item?: string
  // 8 campos operacionais
  unidade_compra?: string
  unidade_consumo?: string
  unidade_contagem?: string
  fator_conversao_compra?: string
  fator_correcao?: string
  fator_conversao_estoque?: string
  fator_transformacao?: string
  estoque_minimo?: string
  // Grupos extra mapping
  itens_de?: string
  itens_ate?: string
  limite_itens?: string
}

interface ParsedFileData {
  sheetType: SheetType
  fileName: string
  headers: string[]
  rows: Record<string, any>[]
  mapping: ColumnMapping
  invalidCount: number
}

interface ImportPlanoContasResult {
  totalProcessed: number
  totalInserted: number
  totalSkipped: number
  errors: Array<{
    codigo: number | string
    motivo: string
  }>
}

interface BackfillSkusResult {
  totalProcessed: number
  filledFilial: number
  filledPlano: number
  alreadyHasFilial: number
  alreadyHasPlano: number
  planoNotFound: number
  updated: number
  skipped: number
  errors: Array<{
    codigo: number | string
    motivo: string
  }>
  summary: string
}

interface MigrateSkusResult {
  totalProcessed: number
  migratedToProdutos: number
  stayedInsumo: number
  correctedNatureza: number
  alreadyMigrated: number
  uncategorized: number
  errors: Array<{
    codigo: number | string
    motivo: string
  }>
  summary: string
}

export default function Importar() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const currentTab = tabParam === 'nao-importados' ? 'nao-importados' : 'importacoes'

  const handleTabChange = (value: string) => {
    if (value === 'nao-importados') {
      setSearchParams({ tab: 'nao-importados' })
    } else {
      setSearchParams({})
    }
  }

  const { toast } = useToast()

  /* ========================================================================== */
  /* 1. SEÇÃO INSUMOS & GRUPOS                                                 */
  /* ========================================================================== */
  const skusFileInputRef = useRef<HTMLInputElement>(null)
  const gruposFileInputRef = useRef<HTMLInputElement>(null)

  const [skusData, setSkusData] = useState<ParsedFileData | null>(null)
  const [gruposData, setGruposData] = useState<ParsedFileData | null>(null)

  // Cache de mogo_tabela para dedução e preview
  const [mogoTabelaMap, setMogoTabelaMap] = useState<
    Record<string, { cod_chave: number | null; chave: string; cod_grupo: number; grupo: string }>
  >({})
  // Mapa de SKUs existentes no banco para preservar dados no preview
  const [existingSkusMap, setExistingSkusMap] = useState<
    Record<string, { cod_chave: number | null; chave: string; cod_grupo: number; grupo: string }>
  >({})

  const [importingInsumos, setImportingInsumos] = useState(false)
  const [importProgress, setImportProgress] = useState(0)
  const [importStatusText, setImportStatusText] = useState('')
  const [importSummary, setImportSummary] = useState<{
    imported: number
    updated: number
    existing: number
    errors: number
    errorList: string[]
  } | null>(null)

  // Limpar base de dados (insumos + grupos)
  const [clearOpen, setClearOpen] = useState(false)
  const [clearConfirm, setClearConfirm] = useState('')
  const [clearing, setClearing] = useState(false)
  const [clearCounts, setClearCounts] = useState<{ skus: number; grupos: number } | null>(null)

  const CONFIRM_WORD = 'APAGAR'

  // Carrega mogo_tabela (e grupos) do backend para dedução na prévia
  const loadMogoTabela = useCallback(async () => {
    try {
      let records: any[] = []
      try {
        records = await pb
          .collection('mogo_tabela')
          .getFullList({ sort: 'grupo', requestKey: null })
      } catch (_) {
        records = []
      }
      if (!records || records.length === 0) {
        try {
          records = await pb.collection('grupos').getFullList({ sort: 'grupo', requestKey: null })
        } catch (_) {
          records = []
        }
      }
      const map: Record<
        string,
        { cod_chave: number | null; chave: string; cod_grupo: number; grupo: string }
      > = {}
      for (const r of records) {
        const nome = String(r.grupo || '')
          .trim()
          .toLowerCase()
        if (nome) {
          map[nome] = {
            cod_chave:
              r.cod_chave !== undefined && r.cod_chave !== null && r.cod_chave !== ''
                ? Number(r.cod_chave)
                : null,
            chave: String(r.chave || ''),
            cod_grupo: Number(r.cod_grupo) || 0,
            grupo: String(r.grupo || ''),
          }
        }
      }
      setMogoTabelaMap(map)
      return map
    } catch (_) {
      return {}
    }
  }, [])

  // Carrega SKUs existentes para identificação no preview
  const loadExistingSkus = useCallback(async () => {
    try {
      const skus = await pb.collection('skus').getFullList({
        fields: 'codigo,cod_chave,chave,cod_grupo,grupo',
        requestKey: null,
      })
      const map: Record<
        string,
        { cod_chave: number | null; chave: string; cod_grupo: number; grupo: string }
      > = {}
      for (const s of skus) {
        if (s.codigo !== undefined && s.codigo !== null) {
          map[String(s.codigo)] = {
            cod_chave:
              s.cod_chave !== undefined && s.cod_chave !== null && s.cod_chave !== ''
                ? Number(s.cod_chave)
                : null,
            chave: String(s.chave || ''),
            cod_grupo: Number(s.cod_grupo) || 0,
            grupo: String(s.grupo || ''),
          }
        }
      }
      setExistingSkusMap(map)
      return map
    } catch (_) {
      return {}
    }
  }, [])

  // Helper de parse numérico PT-BR tolerante a vírgula
  const parseNumBR = (val: any): number | null => {
    if (val === null || val === undefined || val === '') return null
    if (typeof val === 'number') return isNaN(val) ? null : val
    let s = String(val).trim()
    if (s === '') return null
    if (s.includes(',')) {
      s = s.replace(/\./g, '').replace(',', '.')
    } else {
      const parts = s.split('.')
      if (parts.length > 2) {
        s = parts.slice(0, -1).join('') + '.' + parts[parts.length - 1]
      }
    }
    const n = Number(s)
    return isNaN(n) ? null : n
  }

  // Auto detect columns from header names
  const autoDetectMapping = (headers: string[], sheetType: SheetType): ColumnMapping => {
    const norm = (str: string) =>
      str
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '')

    const normHeaders = headers.map((h) => ({
      original: h,
      clean: norm(h),
    }))

    const findMatch = (candidates: string[]): string | undefined => {
      const match = normHeaders.find((h) => candidates.includes(h.clean))
      return match?.original
    }

    if (sheetType === 'skus') {
      return {
        cod_chave: findMatch(['codchave', 'codigochave', 'chavecod']),
        chave: findMatch(['chave', 'descrchave']),
        cod_grupo: findMatch(['codgrupo', 'codigogrupo', 'grupocod']),
        grupo: findMatch(['grupo', 'descrgrupo', 'nomegrupo']),
        codigo: findMatch(['codigo', 'cod', 'coditem', 'codigoitem']),
        item: findMatch(['item', 'nome', 'insumo', 'nomeitem', 'descricao']),
        // 8 campos operacionais com variantes
        unidade_compra: findMatch([
          'unidadecompra',
          'undcompra',
          'uncompra',
          'ucompra',
          'unidadecompras',
          'ucomp',
          'unidcompra',
        ]),
        unidade_consumo: findMatch([
          'unidadeconsumo',
          'undconsumo',
          'unconsumo',
          'uconsumo',
          'ucons',
          'unidconsumo',
        ]),
        unidade_contagem: findMatch([
          'unidadecontagem',
          'undcontagem',
          'uncontagem',
          'ucontagem',
          'ucont',
          'unidcontagem',
        ]),
        fator_conversao_compra: findMatch([
          'fatorconversaocompra',
          'fatorcompra',
          'fccompra',
          'fconversao',
          'fatorconvcompra',
        ]),
        fator_correcao: findMatch(['fatorcorrecao', 'fc', 'fcorrecao', 'fatorcor']),
        fator_conversao_estoque: findMatch([
          'fatorconversaoestoque',
          'fatorestoque',
          'fcestoque',
          'fce',
          'fatorconvestoque',
        ]),
        fator_transformacao: findMatch([
          'fatortransformacao',
          'ft',
          'ftransformacao',
          'fatortransf',
        ]),
        estoque_minimo: findMatch([
          'estoqueminimo',
          'estminimo',
          'estoquemin',
          'estmin',
          'estoqueminimo',
        ]),
      }
    } else {
      return {
        cod_chave: findMatch(['codchave', 'codigochave']),
        chave: findMatch(['chave']),
        cod_grupo: findMatch(['codgrupo', 'codigogrupo']),
        grupo: findMatch(['grupo']),
        itens_de: findMatch(['itensde', 'itemde', 'de', 'codigode']),
        itens_ate: findMatch(['itensate', 'itemate', 'ate', 'codigoate']),
        limite_itens: findMatch(['limiteitens', 'limite', 'limitedeitens', 'maxitens']),
      }
    }
  }

  // Parse raw file
  const parseFile = (file: File, sheetType: SheetType) => {
    const fileName = file.name
    const isCsv = file.name.endsWith('.csv')

    // Dispara carregamento das tabelas de apoio quando for 'skus'
    if (sheetType === 'skus') {
      loadMogoTabela()
      loadExistingSkus()
    }

    if (isCsv) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const headers = results.meta.fields || []
          const rows = results.data as Record<string, any>[]
          const mapping = autoDetectMapping(headers, sheetType)

          let invalidCount = 0
          if (sheetType === 'skus') {
            rows.forEach((r) => {
              const codeVal = mapping.codigo ? r[mapping.codigo] : null
              const itemVal = mapping.item ? r[mapping.item] : null
              if (!codeVal || !itemVal) invalidCount++
            })
          } else {
            rows.forEach((r) => {
              const codGVal = mapping.cod_grupo ? r[mapping.cod_grupo] : null
              if (!codGVal) invalidCount++
            })
          }

          const fileData: ParsedFileData = {
            sheetType,
            fileName,
            headers,
            rows,
            mapping,
            invalidCount,
          }

          if (sheetType === 'skus') setSkusData(fileData)
          else setGruposData(fileData)
        },
        error: () => {
          toast({
            title: 'Erro ao ler arquivo CSV',
            description: 'Verifique a formatação do arquivo.',
            variant: 'destructive',
          })
        },
      })
    } else {
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const buffer = e.target?.result
          const workbook = XLSX.read(buffer, { type: 'binary' })

          let targetSheetName = workbook.SheetNames[0]
          if (sheetType === 'skus') {
            const foundSKU = workbook.SheetNames.find((s) => s.toLowerCase().includes('sku'))
            if (foundSKU) targetSheetName = foundSKU
          } else {
            const foundTabela = workbook.SheetNames.find(
              (s) => s.toLowerCase().includes('tabela') || s.toLowerCase().includes('grupo'),
            )
            if (foundTabela) targetSheetName = foundTabela
          }

          const worksheet = workbook.Sheets[targetSheetName]
          const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' })

          if (jsonData.length === 0) {
            toast({
              title: 'Aba vazia',
              description: `Nenhuma linha encontrada na aba ${targetSheetName}.`,
              variant: 'destructive',
            })
            return
          }

          const headers = Object.keys(jsonData[0] || {})
          const mapping = autoDetectMapping(headers, sheetType)

          let invalidCount = 0
          if (sheetType === 'skus') {
            jsonData.forEach((r) => {
              const codeVal = mapping.codigo ? r[mapping.codigo] : null
              const itemVal = mapping.item ? r[mapping.item] : null
              if (!codeVal || !itemVal) invalidCount++
            })
          } else {
            jsonData.forEach((r) => {
              const codGVal = mapping.cod_grupo ? r[mapping.cod_grupo] : null
              if (!codGVal) invalidCount++
            })
          }

          const fileData: ParsedFileData = {
            sheetType,
            fileName,
            headers,
            rows: jsonData,
            mapping,
            invalidCount,
          }

          if (sheetType === 'skus') setSkusData(fileData)
          else setGruposData(fileData)
        } catch (_) {
          toast({
            title: 'Erro ao ler arquivo Excel',
            description: 'Certifique-se de carregar um arquivo .xlsx válido.',
            variant: 'destructive',
          })
        }
      }
      reader.readAsBinaryString(file)
    }
  }

  // Handle Insumos & Grupos Import Execution
  const runImportInsumos = async () => {
    if (!skusData && !gruposData) {
      toast({
        title: 'Nenhum arquivo selecionado',
        description: 'Carregue a planilha de SKUs ou de Grupos antes de importar.',
        variant: 'destructive',
      })
      return
    }

    setImportingInsumos(true)
    setImportProgress(0)
    setImportSummary(null)
    setImportStatusText('Preparando envio para o servidor…')

    try {
      const gruposItems: ImportBatchGrupoItem[] = gruposData
        ? gruposData.rows.map((row, idx) => {
            const map = gruposData.mapping
            return {
              cod_chave: row[map.cod_chave || 'CODChave'],
              chave: row[map.chave || 'Chave'],
              cod_grupo: row[map.cod_grupo || 'CODGrupo'],
              grupo: row[map.grupo || 'Grupo'],
              itens_de: row[map.itens_de || 'Itens de'],
              itens_ate: row[map.itens_ate || 'Itens até'],
              limite_itens: row[map.limite_itens || 'Limite de Itens'],
              _linha: idx + 2,
              _arquivo: gruposData.fileName,
            }
          })
        : []

      const skusItems: ImportBatchSkuItem[] = skusData
        ? skusData.rows.map((row, idx) => {
            const map = skusData.mapping
            const getStr = (col?: string) => {
              if (!col || row[col] === undefined || row[col] === null) return undefined
              const s = String(row[col]).trim()
              return s === '' ? undefined : s
            }
            const getNum = (col?: string) => {
              if (!col || row[col] === undefined || row[col] === null) return undefined
              return parseNumBR(row[col])
            }

            return {
              cod_chave: row[map.cod_chave || 'CODChave'],
              chave: row[map.chave || 'Chave'],
              cod_grupo: row[map.cod_grupo || 'CODGrupo'],
              grupo: row[map.grupo || 'Grupo'],
              codigo: row[map.codigo || 'Código'],
              item: row[map.item || 'Item'],
              unidade_compra: getStr(map.unidade_compra),
              unidade_consumo: getStr(map.unidade_consumo),
              unidade_contagem: getStr(map.unidade_contagem),
              fator_conversao_compra: getNum(map.fator_conversao_compra),
              fator_correcao: getNum(map.fator_correcao),
              fator_conversao_estoque: getNum(map.fator_conversao_estoque),
              fator_transformacao: getNum(map.fator_transformacao),
              estoque_minimo: getNum(map.estoque_minimo),
              _linha: idx + 2,
              _arquivo: skusData.fileName,
            }
          })
        : []

      setImportProgress(gruposData ? 20 : 30)
      setImportStatusText(
        `Enviando ${gruposItems.length} grupos e ${skusItems.length} SKUs para o servidor…`,
      )

      const result = await importBatch({ skus: skusItems, grupos: gruposItems })

      setImportProgress(90)
      setImportStatusText('Carga finalizada!')

      const totalImported = result.skus.inserted + result.grupos.inserted
      const totalUpdated = result.skus.updated + result.grupos.updated
      const totalExisting = 0
      const totalErrors = result.skus.failed + result.grupos.failed
      const errorsList = result.errors.map((er) => `Linha ${er.linha} [${er.tipo}]: ${er.motivo}`)

      setImportProgress(100)

      setImportSummary({
        imported: totalImported,
        updated: totalUpdated,
        existing: totalExisting,
        errors: totalErrors,
        errorList: errorsList,
      })

      toast({
        title: 'Importação concluída com sucesso!',
        description: `${totalImported} novos registros, ${totalUpdated} atualizados${
          totalErrors > 0 ? `, ${totalErrors} com erro (registrados em "Não Importados")` : ''
        }.`,
      })
    } catch (e: any) {
      toast({
        title: 'Falha durante importação',
        description: e?.message || 'Ocorreu um erro ao gravar no banco.',
        variant: 'destructive',
      })
    } finally {
      setImportingInsumos(false)
    }
  }

  const handleClearBase = async () => {
    setClearing(true)
    try {
      const counts = await clearAllInventory()
      setClearCounts(counts)
      toast({
        title: 'Base de dados limpa',
        description: `${counts.skus} insumos e ${counts.grupos} grupos foram removidos.`,
      })
      setClearConfirm('')
      setClearOpen(false)
    } catch (err: any) {
      toast({
        title: 'Erro ao limpar a base',
        description: err?.message || 'Não foi possível remover os registros.',
        variant: 'destructive',
      })
    } finally {
      setClearing(false)
    }
  }

  /* ========================================================================== */
  /* 2. SEÇÃO PLANO DE CONTAS                                                  */
  /* ========================================================================== */
  // 2a. Importar Plano de Contas Matriz (CSV / XLSX)
  interface PlanoMatrizRow {
    codigo: number
    nome: string
    nivel: number
    tipo: string
    natureza: string
    grupo: string
    chave_contabil: number
    chave_nome: string
    conta_pai_codigo: number | null
    conta_pai_nome: string
  }

  interface ImportPlanoMatrizResult {
    totalProcessed: number
    totalCreated: number
    totalUpdated: number
    totalSkipped: number
    totalFailed: number
    errors: string[]
  }

  interface PlanoMatrizMapping {
    codigo?: string
    nome?: string
    nivel?: string
    tipo?: string
    natureza?: string
    grupo?: string
    chave_contabil?: string
    chave_nome?: string
    conta_pai_codigo?: string
    conta_pai_nome?: string
  }

  const planoMatrizFileInputRef = useRef<HTMLInputElement>(null)
  const [planoMatrizFile, setPlanoMatrizFile] = useState<{
    fileName: string
    rows: Record<string, any>[]
    headers: string[]
    mapping: PlanoMatrizMapping
  } | null>(null)
  const [parsedPlanoMatrizRows, setParsedPlanoMatrizRows] = useState<PlanoMatrizRow[]>([])
  const [importingPlanoMatriz, setImportingPlanoMatriz] = useState(false)
  const [planoMatrizProgress, setPlanoMatrizProgress] = useState(0)
  const [planoMatrizStatusText, setPlanoMatrizStatusText] = useState('')
  const [planoMatrizResult, setPlanoMatrizResult] = useState<ImportPlanoMatrizResult | null>(null)
  const [planoMatrizError, setPlanoMatrizError] = useState<string | null>(null)

  const autoDetectPlanoMatrizMapping = (headers: string[]): PlanoMatrizMapping => {
    const norm = (str: string) =>
      str
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '')

    const normHeaders = headers.map((h) => ({
      original: h,
      clean: norm(h),
    }))

    const findMatch = (candidates: string[]): string | undefined => {
      const match = normHeaders.find((h) => candidates.includes(h.clean))
      return match?.original
    }

    return {
      codigo: findMatch(['codigodoitem', 'codigodoitem', 'coditem', 'codigo', 'cod']),
      nome: findMatch(['itemcontabil', 'nome', 'descricao', 'item', 'descricaodoitem']),
      nivel: findMatch(['nivel']),
      tipo: findMatch(['tipo']),
      natureza: findMatch(['natureza']),
      grupo: findMatch(['grupo']),
      chave_contabil: findMatch(['chavecontabil', 'codchave', 'codigochave']),
      chave_nome: findMatch(['chavenome', 'chave']),
      conta_pai_codigo: findMatch(['contapaicodigo', 'contapaicod', 'codigocontapai', 'codpai']),
      conta_pai_nome: findMatch(['contapainome', 'nomecontapai', 'contapai']),
    }
  }

  const buildPlanoMatrizRows = (
    rawRows: Record<string, any>[],
    mapping: PlanoMatrizMapping,
  ): PlanoMatrizRow[] => {
    return rawRows.map((r) => {
      const getVal = (col?: string) => (col && r[col] !== undefined ? r[col] : '')

      const rawCodigo = getVal(mapping.codigo)
      const rawNome = getVal(mapping.nome)
      const rawNivel = getVal(mapping.nivel)
      const rawTipo = getVal(mapping.tipo)
      const rawNatureza = getVal(mapping.natureza)
      const rawGrupo = getVal(mapping.grupo)
      const rawChaveContabil = getVal(mapping.chave_contabil)
      const rawChaveNome = getVal(mapping.chave_nome)
      const rawContaPaiCodigo = getVal(mapping.conta_pai_codigo)
      const rawContaPaiNome = getVal(mapping.conta_pai_nome)

      const codigoNum = Number(rawCodigo) || 0
      const nivelNum = Number(rawNivel) || 0
      const chaveContabilNum = Number(rawChaveContabil) || 0
      const contaPaiCodigoNum =
        rawContaPaiCodigo !== '' && rawContaPaiCodigo !== null && rawContaPaiCodigo !== undefined
          ? Number(rawContaPaiCodigo)
          : null

      return {
        codigo: codigoNum,
        nome: String(rawNome || '').trim(),
        nivel: nivelNum,
        tipo: String(rawTipo || '').trim(),
        natureza: String(rawNatureza || '').trim(),
        grupo: String(rawGrupo || '').trim(),
        chave_contabil: chaveContabilNum,
        chave_nome: String(rawChaveNome || '').trim(),
        conta_pai_codigo: isNaN(Number(contaPaiCodigoNum)) ? null : contaPaiCodigoNum,
        conta_pai_nome: String(rawContaPaiNome || '').trim(),
      }
    })
  }

  const parsePlanoMatrizFile = (file: File) => {
    const fileName = file.name
    const isCsv = file.name.endsWith('.csv')

    setPlanoMatrizError(null)
    setPlanoMatrizResult(null)

    if (isCsv) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const headers = (results.meta.fields || []).filter(Boolean)
          const rows = results.data as Record<string, any>[]
          const mapping = autoDetectPlanoMatrizMapping(headers)
          const parsed = buildPlanoMatrizRows(rows, mapping)

          setPlanoMatrizFile({ fileName, rows, headers, mapping })
          setParsedPlanoMatrizRows(parsed)
        },
        error: () => {
          toast({
            title: 'Erro ao ler arquivo CSV',
            description: 'Verifique a formatação do arquivo.',
            variant: 'destructive',
          })
        },
      })
    } else {
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const buffer = e.target?.result
          const workbook = XLSX.read(buffer, { type: 'binary' })

          let targetSheetName = workbook.SheetNames[0]
          const foundPlano = workbook.SheetNames.find((s) => s.toLowerCase().includes('plano'))
          if (foundPlano) {
            targetSheetName = foundPlano
          }

          const worksheet = workbook.Sheets[targetSheetName]
          const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' })

          if (jsonData.length === 0) {
            toast({
              title: 'Aba vazia',
              description: `Nenhuma linha encontrada na aba ${targetSheetName}.`,
              variant: 'destructive',
            })
            return
          }

          const headers = Object.keys(jsonData[0] || {})
          const mapping = autoDetectPlanoMatrizMapping(headers)
          const parsed = buildPlanoMatrizRows(jsonData, mapping)

          setPlanoMatrizFile({ fileName, rows: jsonData, headers, mapping })
          setParsedPlanoMatrizRows(parsed)
        } catch (_) {
          toast({
            title: 'Erro ao ler arquivo Excel',
            description: 'Certifique-se de carregar um arquivo .xlsx válido.',
            variant: 'destructive',
          })
        }
      }
      reader.readAsBinaryString(file)
    }
  }

  const handleImportPlanoMatriz = async () => {
    if (parsedPlanoMatrizRows.length === 0) {
      toast({
        title: 'Nenhum dado para importar',
        description: 'Selecione um arquivo de Plano de Contas Matriz antes de prosseguir.',
        variant: 'destructive',
      })
      return
    }

    setImportingPlanoMatriz(true)
    setPlanoMatrizProgress(15)
    setPlanoMatrizStatusText('Enviando registros para o servidor…')
    setPlanoMatrizError(null)
    setPlanoMatrizResult(null)

    try {
      setPlanoMatrizProgress(40)
      const baseUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
      const response = await fetch(`${baseUrl}/backend/v1/import-plano-matriz`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          plano: parsedPlanoMatrizRows,
        }),
      })

      setPlanoMatrizProgress(85)
      setPlanoMatrizStatusText('Processando resposta…')

      if (!response.ok) {
        let errJson: any = null
        try {
          errJson = await response.json()
        } catch {
          /* intentionally ignored */
        }
        const msg =
          errJson?.error ||
          `Falha no servidor ao importar matriz contábil (HTTP ${response.status}).`
        throw new Error(msg)
      }

      const data: ImportPlanoMatrizResult = await response.json()
      setPlanoMatrizProgress(100)
      setPlanoMatrizResult(data)

      const hasErrors = Array.isArray(data.errors) && data.errors.length > 0
      if (hasErrors) {
        toast({
          title: 'Importação do Plano Matriz concluída com avisos',
          description: `${data.totalCreated} criados, ${data.totalUpdated} atualizados e ${data.totalFailed} falharam.`,
        })
      } else {
        toast({
          title: 'Plano Matriz importado com sucesso!',
          description: `${data.totalCreated} novas contas criadas e ${data.totalUpdated} contas atualizadas.`,
        })
      }
    } catch (err: any) {
      console.error('Erro ao importar plano de contas matriz:', err)
      const errorMsg = obterMensagemErroUnificada(
        err,
        'Não foi possível concluir a importação do plano de contas matriz. Tente novamente.',
      )
      setPlanoMatrizError(errorMsg)
      toast({
        variant: 'destructive',
        title: 'Erro na importação',
        description: errorMsg,
      })
    } finally {
      setImportingPlanoMatriz(false)
    }
  }

  // 2b. Sincronizar Estrutura Básica (botão legado mantido)
  const [importingPlano, setImportingPlano] = useState(false)
  const [planoResult, setPlanoResult] = useState<ImportPlanoContasResult | null>(null)
  const [planoError, setPlanoError] = useState<string | null>(null)

  const handleImportPlanoContas = async () => {
    if (importingPlano) return

    setImportingPlano(true)
    setPlanoError(null)
    setPlanoResult(null)

    try {
      const baseUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
      const response = await fetch(`${baseUrl}/backend/v1/import-plano-contas`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      })

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const data: ImportPlanoContasResult = await response.json()
      setPlanoResult(data)

      const hasErrors = Array.isArray(data.errors) && data.errors.length > 0
      if (hasErrors) {
        toast({
          title: 'Importação do Plano de Contas concluída com avisos',
          description: `${data.totalInserted} contas importadas, ${data.totalSkipped} já existiam e ${data.errors.length} tiveram pendências.`,
        })
      } else {
        toast({
          title: 'Plano de contas importado com sucesso',
          description: `${data.totalInserted} novas contas cadastradas (${data.totalSkipped} já existiam).`,
        })
      }
    } catch (err) {
      console.error('Erro ao importar plano de contas:', err)
      const errorMsg = obterMensagemErroUnificada(
        err,
        'Não foi possível concluir a importação do plano de contas. Verifique sua conexão e tente novamente.',
      )
      setPlanoError(errorMsg)
      toast({
        variant: 'destructive',
        title: 'Erro na importação',
        description: errorMsg,
      })
    } finally {
      setImportingPlano(false)
    }
  }

  /* ========================================================================== */
  /* 3. SEÇÃO FAVORECIDOS                                                      */
  /* ========================================================================== */
  const [exportingFavorecidos, setExportingFavorecidos] = useState(false)
  const [clearFavorecidosOpen, setClearFavorecidosOpen] = useState(false)
  const [clearFavorecidosConfirm, setClearFavorecidosConfirm] = useState('')
  const [clearingFavorecidos, setClearingFavorecidos] = useState(false)
  const [clearFavorecidosCount, setClearFavorecidosCount] = useState<number | null>(null)

  const favorecidosFileInputRef = useRef<HTMLInputElement>(null)
  const [favorecidosFile, setFavorecidosFile] = useState<{
    fileName: string
    rows: Record<string, any>[]
  } | null>(null)
  const [importingFavorecidos, setImportingFavorecidos] = useState(false)
  const [importFavorecidosSummary, setImportFavorecidosSummary] = useState<{
    totalReceived: number
    created: number
    updated: number
    errors: { rowIndex: number; nome: string; reason: string }[]
  } | null>(null)

  const handleExportFavorecidos = async () => {
    setExportingFavorecidos(true)
    try {
      await exportFavorecidosCSV()
      toast({
        title: 'Exportação concluída!',
        description: 'Base de favorecidos exportada com sucesso!',
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao exportar favorecidos',
        description: err?.message || 'Não foi possível exportar a base de favorecidos.',
        variant: 'destructive',
      })
    } finally {
      setExportingFavorecidos(false)
    }
  }

  const handleClearFavorecidos = async () => {
    setClearingFavorecidos(true)
    try {
      const res = await clearFavorecidos()
      setClearFavorecidosCount(res.count)
      toast({
        title: 'Base de favorecidos limpa',
        description: `${res.count} favorecidos foram removidos com sucesso.`,
      })
      setClearFavorecidosConfirm('')
      setClearFavorecidosOpen(false)
    } catch (err: any) {
      toast({
        title: 'Erro ao limpar favorecidos',
        description: err?.message || 'Não foi possível remover os favorecidos.',
        variant: 'destructive',
      })
    } finally {
      setClearingFavorecidos(false)
    }
  }

  const parseFavorecidosFile = (file: File) => {
    const fileName = file.name
    const isCsv = file.name.endsWith('.csv')

    if (isCsv) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const rows = results.data as Record<string, any>[]
          setFavorecidosFile({ fileName, rows })
          setImportFavorecidosSummary(null)
        },
        error: () => {
          toast({
            title: 'Erro ao ler arquivo CSV de Favorecidos',
            description: 'Verifique a formatação do arquivo.',
            variant: 'destructive',
          })
        },
      })
    } else {
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const buffer = e.target?.result
          const workbook = XLSX.read(buffer, { type: 'binary' })
          const firstSheet = workbook.SheetNames[0]
          const worksheet = workbook.Sheets[firstSheet]
          const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' })

          if (jsonData.length === 0) {
            toast({
              title: 'Arquivo vazio',
              description: 'Nenhum registro encontrado no arquivo de Favorecidos.',
              variant: 'destructive',
            })
            return
          }

          setFavorecidosFile({ fileName, rows: jsonData })
          setImportFavorecidosSummary(null)
        } catch (_) {
          toast({
            title: 'Erro ao ler arquivo Excel de Favorecidos',
            description: 'Certifique-se de carregar um arquivo .xlsx válido.',
            variant: 'destructive',
          })
        }
      }
      reader.readAsBinaryString(file)
    }
  }

  const runImportFavorecidos = async () => {
    if (!favorecidosFile || favorecidosFile.rows.length === 0) {
      toast({
        title: 'Nenhum arquivo carregado',
        description: 'Selecione um arquivo de favorecidos antes de importar.',
        variant: 'destructive',
      })
      return
    }

    setImportingFavorecidos(true)
    setImportFavorecidosSummary(null)

    try {
      const res = await importFavorecidosBatch(favorecidosFile.rows)
      setImportFavorecidosSummary(res)
      toast({
        title: 'Importação de Favorecidos concluída!',
        description: `${res.created} criados, ${res.updated} atualizados${
          res.errors.length > 0 ? `, ${res.errors.length} falhas` : ''
        }.`,
      })
    } catch (err: any) {
      toast({
        title: 'Falha na importação de Favorecidos',
        description: err?.message || 'Ocorreu um erro ao importar os favorecidos.',
        variant: 'destructive',
      })
    } finally {
      setImportingFavorecidos(false)
    }
  }

  /* ========================================================================== */
  /* SEÇÃO CARGOS                                                              */
  /* ========================================================================== */
  const [exportingCargos, setExportingCargos] = useState(false)
  const cargosFileInputRef = useRef<HTMLInputElement>(null)
  const [cargosFile, setCargosFile] = useState<{
    fileName: string
    rows: Array<{
      id?: string
      nome: string
      ativo: boolean
      ordem: number
      raw: Record<string, any>
    }>
  } | null>(null)
  const [isDraggingCargos, setIsDraggingCargos] = useState(false)
  const [importingCargos, setImportingCargos] = useState(false)
  const [cargosEmptyAlert, setCargosEmptyAlert] = useState(false)
  const [cargosImportError, setCargosImportError] = useState<string | null>(null)
  const [importCargosSummary, setImportCargosSummary] = useState<{
    totalReceived: number
    created: number
    updated: number
    errors: { rowIndex: number; nome: string; reason: string }[]
  } | null>(null)

  const handleExportCargos = async () => {
    setExportingCargos(true)
    try {
      await exportCargosCSV()
      toast({
        title: 'Exportação concluída!',
        description: 'Base de cargos exportada em formato CSV com sucesso.',
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao exportar cargos',
        description: err?.message || 'Não foi possível exportar a base de cargos.',
        variant: 'destructive',
      })
    } finally {
      setExportingCargos(false)
    }
  }

  const normalizeCargoRow = (rawRow: Record<string, any>) => {
    const keys = Object.keys(rawRow)
    const findVal = (candidates: string[]) => {
      for (const key of keys) {
        const clean = key
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/[^a-z0-9]/g, '')
        if (candidates.includes(clean)) {
          return rawRow[key]
        }
      }
      return undefined
    }

    const rawNome =
      findVal(['nome', 'item', 'cargo', 'nomecargo', 'cargos', 'descricao', 'funcao']) ??
      rawRow.nome ??
      rawRow.item
    const rawId = findVal(['id', 'codigo', 'cod', 'cargoid']) ?? rawRow.id
    const rawAtivo = findVal(['ativo', 'status', 'habilitado']) ?? rawRow.ativo
    const rawOrdem = findVal(['ordem', 'posicao', 'sequencia', 'ordemexibicao']) ?? rawRow.ordem

    const nome = rawNome !== undefined && rawNome !== null ? String(rawNome).trim() : ''
    const id = rawId !== undefined && rawId !== null ? String(rawId).trim() : ''

    let ativo = true
    if (rawAtivo !== undefined && rawAtivo !== null && rawAtivo !== '') {
      if (typeof rawAtivo === 'boolean') {
        ativo = rawAtivo
      } else {
        const s = String(rawAtivo).trim().toLowerCase()
        if (
          s === 'false' ||
          s === 'não' ||
          s === 'nao' ||
          s === '0' ||
          s === 'n' ||
          s === 'no' ||
          s === 'inativo'
        ) {
          ativo = false
        }
      }
    }

    let ordem = 1
    if (rawOrdem !== undefined && rawOrdem !== null && rawOrdem !== '') {
      const s = String(rawOrdem).trim().replace(',', '.')
      const n = Number(s)
      if (!isNaN(n)) {
        ordem = n
      }
    }

    return { id, nome, ativo, ordem, raw: rawRow }
  }

  const processCargosRows = (fileName: string, rawRows: Record<string, any>[]) => {
    setCargosEmptyAlert(false)
    setCargosImportError(null)

    if (!rawRows || rawRows.length === 0) {
      setCargosEmptyAlert(true)
      toast({
        title: 'Arquivo vazio',
        description: 'Nenhum registro encontrado no arquivo de cargos.',
        variant: 'destructive',
      })
      return
    }

    const normalized = rawRows
      .map((r) => normalizeCargoRow(r))
      .filter((r) => r.nome !== '' || r.id !== '')

    if (normalized.length === 0) {
      setCargosEmptyAlert(true)
      toast({
        title: 'Arquivo sem registros úteis',
        description:
          'O arquivo não contém linhas válidas com o nome do cargo (colunas aceitas: nome, item, cargo).',
        variant: 'destructive',
      })
      return
    }

    setCargosFile({ fileName, rows: normalized })
    setImportCargosSummary(null)
  }

  const parseCargosFile = (file: File) => {
    const fileName = file.name
    const isCsv = file.name.endsWith('.csv')

    if (isCsv) {
      Papa.parse(file, {
        header: true,
        skipEmptyLines: true,
        complete: (results) => {
          const rows = (results.data as Record<string, any>[]).filter((row) =>
            Object.values(row).some(
              (val) => val !== null && val !== undefined && String(val).trim() !== '',
            ),
          )
          processCargosRows(fileName, rows)
        },
        error: () => {
          toast({
            title: 'Erro ao ler arquivo CSV de Cargos',
            description: 'Verifique a formatação do arquivo.',
            variant: 'destructive',
          })
        },
      })
    } else {
      const reader = new FileReader()
      reader.onload = (e) => {
        try {
          const buffer = e.target?.result
          const workbook = XLSX.read(buffer, { type: 'binary' })
          const firstSheet = workbook.SheetNames[0]
          const worksheet = workbook.Sheets[firstSheet]
          const jsonData = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, { defval: '' })
          processCargosRows(fileName, jsonData)
        } catch (_) {
          toast({
            title: 'Erro ao ler arquivo Excel de Cargos',
            description: 'Certifique-se de carregar um arquivo .xlsx ou .csv válido.',
            variant: 'destructive',
          })
        }
      }
      reader.readAsBinaryString(file)
    }
  }

  const runImportCargos = async () => {
    if (!cargosFile || cargosFile.rows.length === 0) {
      toast({
        title: 'Nenhum arquivo carregado',
        description: 'Selecione ou arraste um arquivo de cargos antes de importar.',
        variant: 'destructive',
      })
      return
    }

    const validRows = cargosFile.rows.filter((r) => r.nome.trim() !== '')
    if (validRows.length === 0) {
      setCargosEmptyAlert(true)
      toast({
        title: 'Arquivo sem linhas úteis',
        description: 'Nenhum cargo válido para importação. O campo "nome" é obrigatório.',
        variant: 'destructive',
      })
      return
    }

    setImportingCargos(true)
    setImportCargosSummary(null)
    setCargosImportError(null)

    try {
      const payload = cargosFile.rows.map((r) => ({
        id: r.id || undefined,
        nome: r.nome,
        ativo: r.ativo,
        ordem: r.ordem,
      }))

      const res = await importCargosBatch(payload)
      setImportCargosSummary(res)

      if (res.errors && res.errors.length > 0) {
        toast({
          title: 'Importação concluída com pendências',
          description: `${res.created} criados, ${res.updated} atualizados. ${res.errors.length} linha(s) com erro.`,
        })
      } else {
        toast({
          title: 'Importação de Cargos concluída!',
          description: `${res.created} criados, ${res.updated} atualizados com sucesso.`,
        })
      }
    } catch (_err: any) {
      const friendlyMsg = obterMensagemErroUnificada(
        _err,
        'Não foi possível importar os cargos. Tente novamente.',
      )
      setCargosImportError(friendlyMsg)
      toast({
        title: 'Falha na importação',
        description: friendlyMsg,
        variant: 'destructive',
      })
    } finally {
      setImportingCargos(false)
    }
  }

  /* ========================================================================== */
  /* SEÇÃO EXTRATO BANCÁRIO                                                     */
  /* ========================================================================== */
  const [contasCorrentes, setContasCorrentes] = useState<ContaPagamento[]>([])
  const [selectedContaId, setSelectedContaId] = useState<string>('')
  const [loadingContas, setLoadingContas] = useState(false)
  const extratoFileInputRef = useRef<HTMLInputElement>(null)
  const [extratoFile, setExtratoFile] = useState<{
    fileName: string
    origem: ExtratoOrigem
    movements: ExtratoMovement[]
    errors: ExtratoLineError[]
  } | null>(null)
  const [isDraggingExtrato, setIsDraggingExtrato] = useState(false)
  const [parsingExtrato, setParsingExtrato] = useState(false)
  const [importingExtrato, setImportingExtrato] = useState(false)
  const [extratoFormatError, setExtratoFormatError] = useState<string | null>(null)
  const [importExtratoSummary, setImportExtratoSummary] =
    useState<ExtratoImportBatchResponse | null>(null)

  // Carrega contas correntes ativas ao montar
  useEffect(() => {
    let isMounted = true
    const loadContas = async () => {
      setLoadingContas(true)
      try {
        const contas = await fetchContasCorrentes()
        if (isMounted) {
          setContasCorrentes(contas)
        }
      } catch (err) {
        console.error('Erro ao carregar contas correntes:', err)
      } finally {
        if (isMounted) setLoadingContas(false)
      }
    }
    loadContas()
    return () => {
      isMounted = false
    }
  }, [])

  const handleDownloadExtratoTemplate = () => {
    try {
      downloadExtratoCSVTemplate()
      toast({
        title: 'Modelo baixado',
        description: 'Modelo CSV de extrato bancário baixado com sucesso.',
      })
    } catch (err: any) {
      toast({
        title: 'Erro ao baixar modelo',
        description: err?.message || 'Não foi possível baixar o modelo CSV.',
        variant: 'destructive',
      })
    }
  }

  const handleExtratoFileSelect = async (file: File) => {
    setExtratoFormatError(null)
    setImportExtratoSummary(null)

    const nameLower = file.name.toLowerCase()
    const validExts = ['.ofx', '.csv', '.xlsx', '.xls']
    const hasValidExt = validExts.some((ext) => nameLower.endsWith(ext))

    if (!hasValidExt) {
      const errMsg = 'Arquivo inválido ou formato não suportado. Use .ofx, .csv ou .xlsx.'
      setExtratoFormatError(errMsg)
      toast({
        title: 'Formato não suportado',
        description: errMsg,
        variant: 'destructive',
      })
      if (extratoFileInputRef.current) extratoFileInputRef.current.value = ''
      return
    }

    setParsingExtrato(true)
    try {
      const result = await parseExtratoFile(file)
      if (result.movements.length === 0 && result.errors.length > 0) {
        const count = result.errors.length
        const countText = `${count} ${count === 1 ? 'movimento não lido' : 'movimentos não lidos'}`
        const errMsg = `O arquivo foi lido, mas nenhum movimento foi encontrado (${countText})`
        setExtratoFormatError(errMsg)
        toast({
          title: 'Erro ao ler arquivo',
          description: `O arquivo foi lido, mas nenhum movimento foi encontrado (${countText})`,
          variant: 'destructive',
        })
        setExtratoFile(null)
      } else {
        setExtratoFile({
          fileName: file.name,
          origem: result.origem,
          movements: result.movements,
          errors: result.errors,
        })
      }
    } catch (_err) {
      const errMsg = 'Arquivo inválido ou formato não suportado'
      setExtratoFormatError(errMsg)
      toast({
        title: 'Erro ao processar arquivo',
        description: errMsg,
        variant: 'destructive',
      })
      setExtratoFile(null)
    } finally {
      setParsingExtrato(false)
    }
  }

  const runImportExtrato = async () => {
    if (!selectedContaId) {
      toast({
        title: 'Conta bancária necessária',
        description: 'Selecione a conta bancária antes de importar.',
        variant: 'destructive',
      })
      return
    }

    if (!extratoFile || extratoFile.movements.length === 0) {
      toast({
        title: 'Nenhum movimento para importar',
        description: 'Carregue um extrato bancário com movimentos válidos.',
        variant: 'destructive',
      })
      return
    }

    setImportingExtrato(true)
    setExtratoFormatError(null)
    setImportExtratoSummary(null)

    try {
      const res = await sendImportExtrato(
        selectedContaId,
        extratoFile.origem,
        extratoFile.movements,
      )
      setImportExtratoSummary(res)

      toast({
        title: 'Extrato importado com sucesso',
        description: `Extrato importado com sucesso: ${res.created} criados, ${res.ignored} ignorados (duplicados), ${res.errors.length} erros`,
      })

      // Limpa arquivo, preview e contagens, mantendo a conta selecionada
      setExtratoFile(null)
      if (extratoFileInputRef.current) extratoFileInputRef.current.value = ''
    } catch (_err: any) {
      const friendlyMsg = obterMensagemErroUnificada(
        _err,
        'Não foi possível importar o extrato. Tente novamente.',
      )
      toast({
        title: 'Não foi possível importar o extrato',
        description: friendlyMsg,
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={runImportExtrato}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setImportingExtrato(false)
    }
  }

  /* ========================================================================== */
  /* 4. SEÇÃO MANUTENÇÃO / FERRAMENTAS DE MIGRAÇÃO                             */
  /* ========================================================================== */
  const [runningBackfill, setRunningBackfill] = useState(false)
  const [backfillResult, setBackfillResult] = useState<BackfillSkusResult | null>(null)
  const [backfillError, setBackfillError] = useState<string | null>(null)

  const [runningMigrate, setRunningMigrate] = useState(false)
  const [migrateResult, setMigrateResult] = useState<MigrateSkusResult | null>(null)
  const [migrateError, setMigrateError] = useState<string | null>(null)

  const handleRunBackfill = async () => {
    if (runningBackfill) return

    setRunningBackfill(true)
    setBackfillError(null)
    setBackfillResult(null)

    try {
      const baseUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
      const response = await fetch(`${baseUrl}/backend/v1/backfill-skus-filial-plano`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      })

      const data = await response.json().catch(() => null)

      if (!response.ok) {
        const errorMsg =
          (data && (data.error || data.message)) ||
          `Erro HTTP ${response.status} ao executar o preenchimento de filial e plano de contas.`
        throw new Error(errorMsg)
      }

      setBackfillResult(data as BackfillSkusResult)

      const hasErrors = Array.isArray(data.errors) && data.errors.length > 0
      if (hasErrors) {
        toast({
          title: 'Preenchimento concluído com pendências',
          description:
            data.summary || `${data.updated} atualizados com ${data.errors.length} erro(s).`,
        })
      } else {
        toast({
          title: 'Preenchimento concluído com sucesso',
          description: data.summary || `${data.updated} SKUs atualizados com sucesso.`,
        })
      }
    } catch (err: any) {
      console.error('Erro ao executar backfill de SKUs:', err)
      const message =
        err?.message ||
        'Não foi possível concluir o preenchimento de filial e plano. Verifique a conexão com o servidor.'
      setBackfillError(message)
      toast({
        variant: 'destructive',
        title: 'Falha no preenchimento',
        description: message,
      })
    } finally {
      setRunningBackfill(false)
    }
  }

  const handleRunMigrate = async () => {
    if (runningMigrate) return

    setRunningMigrate(true)
    setMigrateError(null)
    setMigrateResult(null)

    try {
      const baseUrl = (import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
      const response = await fetch(`${baseUrl}/backend/v1/migrate-skus-to-produtos`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      })

      const data = await response.json().catch(() => null)

      if (!response.ok) {
        const errorMsg =
          (data && (data.error || data.message)) ||
          `Erro HTTP ${response.status} ao executar a migração de SKUs para produtos.`
        throw new Error(errorMsg)
      }

      setMigrateResult(data as MigrateSkusResult)

      const hasErrors = Array.isArray(data.errors) && data.errors.length > 0
      if (hasErrors) {
        toast({
          title: 'Migração concluída com pendências',
          description:
            data.summary ||
            `${data.migratedToProdutos} produtos migrados com ${data.errors.length} erro(s).`,
        })
      } else {
        toast({
          title: 'Migração concluída com sucesso',
          description: data.summary || `${data.migratedToProdutos} produtos migrados com sucesso.`,
        })
      }
    } catch (err: any) {
      console.error('Erro ao executar migração de SKUs para produtos:', err)
      const message =
        err?.message ||
        'Não foi possível concluir a migração de SKUs para produtos. Verifique a conexão com o servidor.'
      setMigrateError(message)
      toast({
        variant: 'destructive',
        title: 'Falha na migração',
        description: message,
      })
    } finally {
      setRunningMigrate(false)
    }
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 pb-12">
      {/* Page Header */}
      {/* Titulo. O botao "Nao Importados" que existia aqui DUPLICAVA a aba logo
          abaixo — dois caminhos para o mesmo lugar, na mesma tela. Saíram os
          dois: ficou so a aba. */}
      <div className="border-b border-border pb-4">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          Central de Importações
        </h1>
        <p className="text-xs text-muted-foreground mt-1">
          Hub centralizado para carga de dados, sincronização de plano de contas e manutenção de
          favorecidos
        </p>
      </div>

      {/* Tabs — usam o padrao do componente (chips com contorno). Antes a tela
          forcava `bg-[#6a1228]` (vinho) na aba ativa, mas o componente ja aplica
          `data-[state=active]:text-foreground` na base e essa regra vencia: o
          resultado era texto ESCURO sobre fundo vinho, ilegivel. */}
      <Tabs value={currentTab} onValueChange={handleTabChange} className="w-full space-y-6">
        <TabsList>
          <TabsTrigger value="importacoes" className="gap-1.5">
            <FileUp className="w-3.5 h-3.5" />
            Importações
          </TabsTrigger>
          <TabsTrigger value="nao-importados" className="gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5" />
            Não Importados
          </TabsTrigger>
        </TabsList>

        <TabsContent value="importacoes" className="space-y-10 mt-0">
          {/* Acoes rapidas: faixa neutra, sem o bege/petroleo da paleta antiga.
              Botoes em 32px, primario em tinta. */}
          <div className="p-3 rounded-sm bg-card border border-border flex flex-col sm:flex-row items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-semibold text-foreground">Ações Rápidas</h3>
              <p className="text-[11px] text-muted-foreground">
                Navegue para a planilha completa ou realize uma nova carga de dados
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/insumos')}
                className="flex-1 sm:flex-none h-8 rounded-sm text-xs gap-1.5"
              >
                <TableProperties className="w-3.5 h-3.5" />
                Ver Planilha de Insumos
              </Button>
              <Button
                size="sm"
                onClick={() => navigate('/importar')}
                className="flex-1 sm:flex-none h-8 rounded-sm text-xs gap-1.5 font-medium"
              >
                <FileUp className="w-3.5 h-3.5" />
                Nova Importação
              </Button>
            </div>
          </div>

          {/* ==================================================================== */}
          {/* SEÇÃO 1: INSUMOS & GRUPOS                                            */}
          {/* ==================================================================== */}
          <section className="space-y-5" aria-labelledby="section-insumos-grupos">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-sm border border-border text-muted-foreground flex items-center justify-center">
                    <TableProperties className="w-3.5 h-3.5" />
                  </div>
                  <h2
                    id="section-insumos-grupos"
                    className="text-base font-semibold text-foreground tracking-tight"
                  >
                    Insumos &amp; Grupos
                  </h2>
                </div>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Importação da planilha do restaurante contendo o catálogo de SKUs e faixas de
                  grupos
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => setClearOpen(true)}
                className="h-7 border-destructive/40 text-destructive hover:bg-destructive/10 bg-card text-xs gap-1.5 self-start sm:self-auto"
              >
                <Trash2 className="w-3.5 h-3.5" /> Limpar Base de Insumos
              </Button>
            </div>

            {/* Upload Dropzones Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Dropzone 1: SKUS */}
              <Card className="border-[#E7E5E4] bg-white shadow-2xs">
                <CardHeader className="border-b border-border bg-muted/40 px-3 py-2">
                  <CardTitle className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <TableProperties className="w-3.5 h-3.5 text-muted-foreground" /> Planilha SKUS
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-3 space-y-3">
                  <input
                    type="file"
                    ref={skusFileInputRef}
                    accept=".csv, .xlsx, .xls"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) parseFile(file, 'skus')
                    }}
                  />

                  {!skusData ? (
                    <div
                      onClick={() => skusFileInputRef.current?.click()}
                      className="border border-dashed border-border hover:border-foreground bg-card hover:bg-muted/30 rounded-sm px-4 py-6 text-center cursor-pointer transition-colors group"
                    >
                      <FileSpreadsheet className="w-7 h-7 text-muted-foreground group-hover:text-foreground mx-auto transition-colors mb-2" />
                      <p className="text-xs font-semibold text-foreground">
                        Clique para selecionar a aba SKUS
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Formatos suportados: .xlsx, .csv
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-xl bg-[#F0F7E8] border border-[#15803D]/20 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                          <div>
                            <span className="text-xs font-bold text-[#1C1917] block">
                              {skusData.fileName}
                            </span>
                            <span className="text-[11px] text-[#78716C]">
                              {skusData.rows.length} linhas identificadas
                            </span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setSkusData(null)}
                          className="text-xs text-[#DC2626] hover:bg-white"
                        >
                          Trocar
                        </Button>
                      </div>

                      {/* Column mapping confirmation */}
                      <div className="space-y-2 pt-2 border-t border-[#E7E5E4]">
                        <span className="text-xs font-bold text-[#1C1917] uppercase tracking-wider block">
                          Mapeamento de Colunas Detectado (Chaves &amp; Identificação)
                        </span>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                          {(
                            ['codigo', 'item', 'grupo', 'cod_grupo', 'chave', 'cod_chave'] as const
                          ).map((key) => (
                            <div
                              key={key}
                              className="flex flex-col gap-1 p-2 bg-[#FAFAF9] rounded border border-[#E7E5E4]"
                            >
                              <span className="text-[10px] font-semibold text-[#78716C] uppercase flex items-center justify-between">
                                <span>{key}</span>
                                {skusData.mapping[key] && (
                                  <span className="text-[9px] text-[#15803D] font-normal">ok</span>
                                )}
                              </span>
                              <Select
                                value={skusData.mapping[key] || ''}
                                onValueChange={(val) =>
                                  setSkusData({
                                    ...skusData,
                                    mapping: { ...skusData.mapping, [key]: val },
                                  })
                                }
                              >
                                <SelectTrigger className="h-7 text-xs bg-white border-[#E7E5E4]">
                                  <SelectValue placeholder="Ausente / Selecionar" />
                                </SelectTrigger>
                                <SelectContent>
                                  {skusData.headers.map((h) => (
                                    <SelectItem key={h} value={h}>
                                      {h}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          ))}
                        </div>

                        {/* Resumo e Mapeamento dos 8 campos operacionais */}
                        {(() => {
                          const opKeys = [
                            { key: 'unidade_compra', label: 'Und. Compra' },
                            { key: 'unidade_consumo', label: 'Und. Consumo' },
                            { key: 'unidade_contagem', label: 'Und. Contagem' },
                            { key: 'fator_conversao_compra', label: 'FC Compra' },
                            { key: 'fator_correcao', label: 'Fator Correção' },
                            { key: 'fator_conversao_estoque', label: 'FC Estoque' },
                            { key: 'fator_transformacao', label: 'Fator Transf.' },
                            { key: 'estoque_minimo', label: 'Estoque Mínimo' },
                          ] as const
                          const detectedCount = opKeys.filter(
                            (k) => !!skusData.mapping[k.key],
                          ).length
                          return (
                            <div className="mt-3 pt-3 border-t border-[#E7E5E4] space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-[#1C1917] uppercase tracking-wider">
                                  Campos Operacionais (Opcionais)
                                </span>
                                <Badge
                                  variant="outline"
                                  className={
                                    detectedCount > 0
                                      ? 'bg-[#F0F7E8] text-[#15803D] border-[#15803D]/30 font-semibold text-[11px]'
                                      : 'bg-[#F5F5F4] text-[#78716C] border-[#E7E5E4] text-[11px]'
                                  }
                                >
                                  {detectedCount} de 8 campos identificados
                                </Badge>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                                {opKeys.map(({ key, label }) => (
                                  <div
                                    key={key}
                                    className={`flex flex-col gap-1 p-2 rounded border ${
                                      skusData.mapping[key]
                                        ? 'bg-[#F0F7E8]/40 border-[#15803D]/25'
                                        : 'bg-[#FAFAF9] border-[#E7E5E4]'
                                    }`}
                                  >
                                    <span
                                      className="text-[10px] font-semibold text-[#78716C] truncate"
                                      title={label}
                                    >
                                      {label}
                                    </span>
                                    <Select
                                      value={skusData.mapping[key] || ''}
                                      onValueChange={(val) =>
                                        setSkusData({
                                          ...skusData,
                                          mapping: { ...skusData.mapping, [key]: val },
                                        })
                                      }
                                    >
                                      <SelectTrigger className="h-7 text-xs bg-white border-[#E7E5E4]">
                                        <SelectValue placeholder="—" />
                                      </SelectTrigger>
                                      <SelectContent>
                                        {skusData.headers.map((h) => (
                                          <SelectItem key={h} value={h}>
                                            {h}
                                          </SelectItem>
                                        ))}
                                      </SelectContent>
                                    </Select>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Dropzone 2: Grupos (Tabela) */}
              <Card className="border-border bg-card shadow-none">
                <CardHeader className="border-b border-border bg-muted/40 px-3 py-2">
                  <CardTitle className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-muted-foreground" /> Planilha Grupos
                    (Tabela)
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-3 space-y-3">
                  <input
                    type="file"
                    ref={gruposFileInputRef}
                    accept=".csv, .xlsx, .xls"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) parseFile(file, 'grupos')
                    }}
                  />

                  {!gruposData ? (
                    <div
                      onClick={() => gruposFileInputRef.current?.click()}
                      className="border border-dashed border-border hover:border-foreground bg-card hover:bg-muted/30 rounded-sm px-4 py-6 text-center cursor-pointer transition-colors group"
                    >
                      <FileSpreadsheet className="w-7 h-7 text-muted-foreground group-hover:text-foreground mx-auto transition-colors mb-2" />
                      <p className="text-xs font-semibold text-foreground">
                        Clique para selecionar a aba Tabela
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        Formatos suportados: .xlsx, .csv
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-xl bg-[#F0F7E8] border border-[#15803D]/20 flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                          <div>
                            <span className="text-xs font-bold text-[#1C1917] block">
                              {gruposData.fileName}
                            </span>
                            <span className="text-[11px] text-[#78716C]">
                              {gruposData.rows.length} faixas de grupo identificadas
                            </span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setGruposData(null)}
                          className="text-xs text-[#DC2626] hover:bg-white"
                        >
                          Trocar
                        </Button>
                      </div>

                      {/* Column mapping */}
                      <div className="space-y-2 pt-2 border-t border-[#E7E5E4]">
                        <span className="text-xs font-bold text-[#1C1917] uppercase tracking-wider block">
                          Mapeamento de Colunas Detectado
                        </span>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          {(
                            [
                              'cod_grupo',
                              'grupo',
                              'itens_de',
                              'itens_ate',
                              'limite_itens',
                              'cod_chave',
                              'chave',
                            ] as const
                          ).map((key) => (
                            <div
                              key={key}
                              className="flex flex-col gap-1 p-2 bg-[#FAFAF9] rounded border border-[#E7E5E4]"
                            >
                              <span className="text-[10px] font-semibold text-[#78716C] uppercase">
                                {key}
                              </span>
                              <Select
                                value={gruposData.mapping[key] || ''}
                                onValueChange={(val) =>
                                  setGruposData({
                                    ...gruposData,
                                    mapping: { ...gruposData.mapping, [key]: val },
                                  })
                                }
                              >
                                <SelectTrigger className="h-7 text-xs bg-white border-[#E7E5E4]">
                                  <SelectValue placeholder="Selecione coluna" />
                                </SelectTrigger>
                                <SelectContent>
                                  {gruposData.headers.map((h) => (
                                    <SelectItem key={h} value={h}>
                                      {h}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Preview Section Insumos & Grupos */}
            {(skusData || gruposData) && (
              <Card className="border-[#E7E5E4] bg-white shadow-2xs space-y-4 p-6">
                <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
                  <div>
                    <h3 className="text-base font-bold text-[#1C1917]">
                      Pré-visualização do Conteúdo (primeiras 10 linhas)
                    </h3>
                    <p className="text-xs text-[#78716C]">
                      Verifique se os dados estão alinhados corretamente antes de confirmar a
                      gravação
                    </p>
                  </div>
                </div>

                {skusData &&
                  (() => {
                    // Cálculos de diagnóstico do lote de SKUs para a prévia
                    let gruposNaoReconhecidosCount = 0
                    const gruposNaoReconhecidosSet = new Set<string>()
                    let despesasFixasCount = 0
                    let deduzidosCount = 0
                    let preservadosCount = 0

                    skusData.rows.forEach((r) => {
                      const cod = r[skusData.mapping.codigo || 'Código']
                      const existing =
                        cod !== undefined && cod !== null ? existingSkusMap[String(cod)] : null

                      const hasCodChave = !!(
                        skusData.mapping.cod_chave && r[skusData.mapping.cod_chave]
                      )
                      const hasCodGrupo = !!(
                        skusData.mapping.cod_grupo && r[skusData.mapping.cod_grupo]
                      )
                      const grupoNome = String(r[skusData.mapping.grupo || 'Grupo'] || '').trim()
                      const matchedGrupo = grupoNome ? mogoTabelaMap[grupoNome.toLowerCase()] : null

                      let effCodChave = hasCodChave ? Number(r[skusData.mapping.cod_chave!]) : null
                      if (existing && effCodChave === null) {
                        effCodChave = existing.cod_chave
                        preservadosCount++
                      } else if (!hasCodChave && matchedGrupo) {
                        effCodChave = matchedGrupo.cod_chave
                        deduzidosCount++
                      } else if (!hasCodChave && !existing) {
                        if (grupoNome) {
                          gruposNaoReconhecidosCount++
                          gruposNaoReconhecidosSet.add(grupoNome)
                        }
                      }

                      if (effCodChave === 4000) {
                        despesasFixasCount++
                      }
                    })

                    const hasOpFields = [
                      'unidade_compra',
                      'unidade_consumo',
                      'unidade_contagem',
                      'fator_conversao_compra',
                      'fator_correcao',
                      'fator_conversao_estoque',
                      'fator_transformacao',
                      'estoque_minimo',
                    ].some((k) => !!(skusData.mapping as any)[k])

                    return (
                      <div className="space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#C2410C] uppercase tracking-wider block">
                            Aba SKUS ({skusData.rows.length} total)
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {despesasFixasCount > 0 && (
                              <Badge
                                variant="outline"
                                className="bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD]"
                              >
                                {despesasFixasCount} Despesas Fixas (4000)
                              </Badge>
                            )}
                            {deduzidosCount > 0 && (
                              <Badge
                                variant="outline"
                                className="bg-[#F0FDF4] text-[#15803D] border-[#86EFAC]"
                              >
                                {deduzidosCount} Deduzidos
                              </Badge>
                            )}
                            {preservadosCount > 0 && (
                              <Badge
                                variant="outline"
                                className="bg-[#FAF5FF] text-[#7E22CE] border-[#D8B4FE]"
                              >
                                {preservadosCount} Preservados
                              </Badge>
                            )}
                            {gruposNaoReconhecidosCount > 0 && (
                              <Badge
                                variant="outline"
                                className="bg-[#FEF2F2] text-[#DC2626] border-[#FCA5A5] flex items-center gap-1"
                              >
                                <AlertTriangle className="w-3 h-3" />
                                {gruposNaoReconhecidosCount} grupos não catalogados (
                                {gruposNaoReconhecidosSet.size} distintos)
                              </Badge>
                            )}
                          </div>
                        </div>

                        {gruposNaoReconhecidosSet.size > 0 && (
                          <Alert
                            variant="destructive"
                            className="py-2 px-3 text-xs bg-red-50/70 border-red-200"
                          >
                            <AlertCircle className="w-4 h-4 text-red-600" />
                            <AlertTitle className="text-xs font-bold text-red-900">
                              {gruposNaoReconhecidosSet.size} grupos na planilha não constam na
                              tabela oficial:
                            </AlertTitle>
                            <AlertDescription className="text-xs text-red-700 font-mono mt-1">
                              {Array.from(gruposNaoReconhecidosSet).slice(0, 8).join(', ')}
                              {gruposNaoReconhecidosSet.size > 8
                                ? ` ... (+${gruposNaoReconhecidosSet.size - 8})`
                                : ''}
                            </AlertDescription>
                          </Alert>
                        )}

                        <div className="overflow-x-auto border border-[#E7E5E4] rounded-lg">
                          <table className="w-full text-xs text-left">
                            <thead className="bg-[#F5F5F4] border-b border-[#E7E5E4] font-bold text-[#78716C]">
                              <tr>
                                <th className="p-2">Status</th>
                                <th className="p-2">Código</th>
                                <th className="p-2">Item</th>
                                <th className="p-2">Grupo (Planilha)</th>
                                <th className="p-2">CODChave</th>
                                <th className="p-2">Chave</th>
                                <th className="p-2">CODGrupo</th>
                                {hasOpFields && (
                                  <>
                                    <th className="p-2 bg-[#F0F7E8]/70 text-[#15803D]">
                                      Und C/C/C
                                    </th>
                                    <th className="p-2 bg-[#F0F7E8]/70 text-[#15803D]">
                                      Fatores / Est. Mín
                                    </th>
                                  </>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E7E5E4]">
                              {skusData.rows.slice(0, 10).map((r, i) => {
                                const cod = r[skusData.mapping.codigo || 'Código']
                                const existing =
                                  cod !== undefined && cod !== null
                                    ? existingSkusMap[String(cod)]
                                    : null

                                const rawCodChave = skusData.mapping.cod_chave
                                  ? r[skusData.mapping.cod_chave]
                                  : null
                                const rawChave = skusData.mapping.chave
                                  ? r[skusData.mapping.chave]
                                  : null
                                const rawCodGrupo = skusData.mapping.cod_grupo
                                  ? r[skusData.mapping.cod_grupo]
                                  : null
                                const rawGrupo = skusData.mapping.grupo
                                  ? r[skusData.mapping.grupo]
                                  : r['Grupo']

                                const grupoNome = String(rawGrupo || '').trim()
                                const matchedGrupo = grupoNome
                                  ? mogoTabelaMap[grupoNome.toLowerCase()]
                                  : null

                                let effCodChave =
                                  rawCodChave !== null &&
                                  rawCodChave !== undefined &&
                                  String(rawCodChave).trim() !== ''
                                    ? Number(rawCodChave)
                                    : null
                                let effChave =
                                  rawChave !== null &&
                                  rawChave !== undefined &&
                                  String(rawChave).trim() !== ''
                                    ? String(rawChave)
                                    : ''
                                let effCodGrupo =
                                  rawCodGrupo !== null &&
                                  rawCodGrupo !== undefined &&
                                  String(rawCodGrupo).trim() !== ''
                                    ? Number(rawCodGrupo)
                                    : 0

                                let origemEstrutura:
                                  | 'planilha'
                                  | 'preservado'
                                  | 'deduzido'
                                  | 'nao_catalogado' = 'planilha'

                                if (effCodChave === null && effCodGrupo === 0 && !effChave) {
                                  if (existing && (existing.cod_chave || existing.cod_grupo)) {
                                    effCodChave = existing.cod_chave
                                    effChave = existing.chave
                                    effCodGrupo = existing.cod_grupo
                                    origemEstrutura = 'preservado'
                                  } else if (matchedGrupo) {
                                    effCodChave = matchedGrupo.cod_chave
                                    effChave = matchedGrupo.chave
                                    effCodGrupo = matchedGrupo.cod_grupo
                                    origemEstrutura = 'deduzido'
                                  } else {
                                    origemEstrutura = 'nao_catalogado'
                                  }
                                }

                                const is4000 = effCodChave === 4000 || effChave === 'DESPESAS FIXAS'

                                // Campos operacionais
                                const uComp = skusData.mapping.unidade_compra
                                  ? r[skusData.mapping.unidade_compra]
                                  : ''
                                const uCons = skusData.mapping.unidade_consumo
                                  ? r[skusData.mapping.unidade_consumo]
                                  : ''
                                const uCont = skusData.mapping.unidade_contagem
                                  ? r[skusData.mapping.unidade_contagem]
                                  : ''
                                const fcComp = skusData.mapping.fator_conversao_compra
                                  ? r[skusData.mapping.fator_conversao_compra]
                                  : ''
                                const fcCorr = skusData.mapping.fator_correcao
                                  ? r[skusData.mapping.fator_correcao]
                                  : ''
                                const fcEst = skusData.mapping.fator_conversao_estoque
                                  ? r[skusData.mapping.fator_conversao_estoque]
                                  : ''
                                const ft = skusData.mapping.fator_transformacao
                                  ? r[skusData.mapping.fator_transformacao]
                                  : ''
                                const estMin = skusData.mapping.estoque_minimo
                                  ? r[skusData.mapping.estoque_minimo]
                                  : ''

                                return (
                                  <tr
                                    key={i}
                                    className={`hover:bg-[#FAFAF9] ${
                                      is4000 ? 'bg-blue-50/40 font-medium' : ''
                                    } ${origemEstrutura === 'nao_catalogado' ? 'bg-amber-50/30' : ''}`}
                                  >
                                    <td className="p-2 whitespace-nowrap">
                                      {origemEstrutura === 'deduzido' && (
                                        <Badge className="bg-[#F0FDF4] text-[#15803D] hover:bg-[#F0FDF4] border-[#86EFAC] text-[10px] px-1.5 py-0 font-normal">
                                          Deduzido
                                        </Badge>
                                      )}
                                      {origemEstrutura === 'preservado' && (
                                        <Badge className="bg-[#FAF5FF] text-[#7E22CE] hover:bg-[#FAF5FF] border-[#D8B4FE] text-[10px] px-1.5 py-0 font-normal">
                                          Preservado
                                        </Badge>
                                      )}
                                      {origemEstrutura === 'nao_catalogado' && (
                                        <Badge className="bg-[#FEF2F2] text-[#DC2626] hover:bg-[#FEF2F2] border-[#FCA5A5] text-[10px] px-1.5 py-0 font-normal">
                                          Não catalogado
                                        </Badge>
                                      )}
                                      {origemEstrutura === 'planilha' && (
                                        <Badge className="bg-[#F5F5F4] text-[#78716C] hover:bg-[#F5F5F4] border-[#E7E5E4] text-[10px] px-1.5 py-0 font-normal">
                                          Planilha
                                        </Badge>
                                      )}
                                    </td>
                                    <td className="p-2 font-mono font-bold text-[#C2410C]">
                                      {r[skusData.mapping.codigo || 'Código']}
                                    </td>
                                    <td className="p-2 font-bold">
                                      {r[skusData.mapping.item || 'Item']}
                                    </td>
                                    <td className="p-2 text-[#44403C]">{grupoNome || '—'}</td>
                                    <td className="p-2 font-mono">
                                      <span
                                        className={
                                          is4000
                                            ? 'text-blue-700 font-bold px-1.5 py-0.5 rounded bg-blue-100/70'
                                            : effCodChave === 3000
                                              ? 'text-orange-700 font-medium'
                                              : 'text-stone-700'
                                        }
                                      >
                                        {effCodChave ?? '—'}
                                      </span>
                                    </td>
                                    <td className="p-2">
                                      <span
                                        className={
                                          is4000 ? 'text-blue-800 font-bold' : 'text-stone-700'
                                        }
                                      >
                                        {effChave || '—'}
                                      </span>
                                    </td>
                                    <td className="p-2 font-mono">{effCodGrupo || '—'}</td>
                                    {hasOpFields && (
                                      <>
                                        <td className="p-2 font-mono text-[11px] text-[#44403C] whitespace-nowrap">
                                          {[uComp || '—', uCons || '—', uCont || '—'].join(' / ')}
                                        </td>
                                        <td className="p-2 font-mono text-[11px] text-[#44403C] whitespace-nowrap">
                                          FC:{fcComp || '1'} | Correç:{fcCorr || '1'} | EstMin:
                                          {estMin || '0'}
                                        </td>
                                      </>
                                    )}
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )
                  })()}

                {gruposData && (
                  <div className="space-y-2 pt-2">
                    <span className="text-xs font-bold text-[#3F6212] uppercase tracking-wider block">
                      Aba Grupos ({gruposData.rows.length} total)
                    </span>
                    <div className="overflow-x-auto border border-[#E7E5E4] rounded-lg">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#F5F5F4] border-b border-[#E7E5E4] font-bold text-[#78716C]">
                          <tr>
                            <th className="p-2">CODGrupo</th>
                            <th className="p-2">Grupo</th>
                            <th className="p-2">Itens de</th>
                            <th className="p-2">Itens até</th>
                            <th className="p-2">Limite</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E7E5E4]">
                          {gruposData.rows.slice(0, 10).map((r, i) => (
                            <tr key={i} className="hover:bg-[#FAFAF9]">
                              <td className="p-2 font-mono font-bold">
                                {r[gruposData.mapping.cod_grupo || 'CODGrupo']}
                              </td>
                              <td className="p-2 font-medium">
                                {r[gruposData.mapping.grupo || 'Grupo']}
                              </td>
                              <td className="p-2 font-mono">
                                {r[gruposData.mapping.itens_de || 'Itens de']}
                              </td>
                              <td className="p-2 font-mono">
                                {r[gruposData.mapping.itens_ate || 'Itens até']}
                              </td>
                              <td className="p-2 font-mono font-bold">
                                {r[gruposData.mapping.limite_itens || 'Limite de Itens']}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Action Trigger */}
                <div className="pt-4 border-t border-[#E7E5E4] flex flex-col sm:flex-row items-center justify-between gap-4">
                  <div className="text-xs text-[#78716C]">
                    Linhas com código já existente no banco de dados serão automaticamente
                    atualizadas (upsert idempotente). Falhas são registradas em "Não Importados".
                  </div>
                  <Button
                    onClick={runImportInsumos}
                    disabled={importingInsumos}
                    className="w-full sm:w-auto bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold h-11 px-8 shadow-sm"
                  >
                    {importingInsumos ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Importando…
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <FileUp className="w-4 h-4" /> Importar para o Sistema
                      </span>
                    )}
                  </Button>
                </div>
              </Card>
            )}

            {/* Progress & Summary Block */}
            {importingInsumos && (
              <Card className="border-[#E7E5E4] bg-white p-6 space-y-4">
                <div className="flex items-center justify-between text-xs font-bold text-[#1C1917]">
                  <span>{importStatusText}</span>
                  <span className="font-mono tabular-nums">{importProgress}%</span>
                </div>
                <Progress
                  value={importProgress}
                  className="h-2.5 bg-[#E7E5E4] [&>div]:bg-[#C2410C]"
                />
              </Card>
            )}

            {importSummary && (
              <Card className="border-[#15803D]/30 bg-[#F0F7E8] p-6 space-y-4 animate-in fade-in">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#15803D]" />
                  <div>
                    <h3 className="text-base font-bold text-[#1C1917]">
                      Resultado da Importação de Insumos
                    </h3>
                    <p className="text-xs text-[#78716C]">Processamento concluído com sucesso</p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                    <span className="text-xs text-[#78716C] uppercase font-semibold block">
                      Novos Importados
                    </span>
                    <span className="text-xl font-extrabold text-[#15803D]">
                      {importSummary.imported}
                    </span>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                    <span className="text-xs text-[#78716C] uppercase font-semibold block">
                      Atualizados
                    </span>
                    <span className="text-xl font-extrabold text-[#C2410C]">
                      {importSummary.updated}
                    </span>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                    <span className="text-xs text-[#78716C] uppercase font-semibold block">
                      Já Existentes
                    </span>
                    <span className="text-xl font-extrabold text-[#78716C]">
                      {importSummary.existing}
                    </span>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                    <span className="text-xs text-[#78716C] uppercase font-semibold block">
                      Com Erro
                    </span>
                    <span className="text-xl font-extrabold text-[#DC2626]">
                      {importSummary.errors}
                    </span>
                  </div>
                </div>

                {importSummary.errors > 0 && (
                  <div className="pt-2 flex flex-col sm:flex-row justify-end gap-3">
                    <Button
                      variant="outline"
                      onClick={() => handleTabChange('nao-importados')}
                      className="border-[#FDBA74] text-[#C2410C] hover:bg-[#FEF3EC] bg-white"
                    >
                      <AlertTriangle className="w-4 h-4 mr-2" />
                      Ver Itens Não Importados ({importSummary.errors})
                    </Button>
                    <Button
                      onClick={() => navigate('/insumos')}
                      className="bg-[#C2410C] hover:bg-[#9A3412] text-white"
                    >
                      Ver Planilha de Insumos <ArrowRight className="w-4 h-4 ml-2" />
                    </Button>
                  </div>
                )}
                {importSummary.errors === 0 && (
                  <div className="pt-2 flex justify-end gap-3">
                    <Button
                      onClick={() => navigate('/insumos')}
                      className="bg-[#C2410C] hover:bg-[#9A3412] text-white"
                    >
                      Ver Planilha de Insumos <ArrowRight className="w-4 h-4 ml-2" />
                    </Button>
                  </div>
                )}
              </Card>
            )}
          </section>

          {/* ==================================================================== */}
          {/* SEÇÃO 2: PLANO DE CONTAS                                             */}
          {/* ==================================================================== */}
          <section
            className="pt-6 border-t border-[#E7E5E4] space-y-5"
            aria-labelledby="section-plano-contas"
          >
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#F0F7E8] text-[#3F6212] flex items-center justify-center">
                  <FolderTree className="w-4 h-4" />
                </div>
                <h2
                  id="section-plano-contas"
                  className="text-xl font-bold text-[#1C1917] tracking-tight"
                >
                  Plano de Contas
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-[#78716C] mt-1">
                Sincronização e carga da estrutura oficial do plano de contas contábil no banco de
                dados
              </p>
            </div>

            {/* Card Novo: Importar Plano de Contas Matriz */}
            <Card className="border-border bg-card shadow-none overflow-hidden">
              <CardHeader className="border-b border-border bg-muted/40 px-3 py-2">
                <div>
                  <CardTitle className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-muted-foreground" /> Importar Plano
                    de Contas Matriz
                  </CardTitle>
                  <CardDescription className="text-[11px] text-muted-foreground mt-0.5">
                    Carregue a planilha da matriz contábil (.csv ou .xlsx) para cadastrar e
                    atualizar as contas nos níveis 2, 3 e 4 com resolução automática de contas pai e
                    itens analíticos.
                  </CardDescription>
                </div>
              </CardHeader>

              <CardContent className="p-6 space-y-5">
                <input
                  type="file"
                  ref={planoMatrizFileInputRef}
                  accept=".csv, .xlsx, .xls"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) parsePlanoMatrizFile(file)
                  }}
                />

                {!planoMatrizFile ? (
                  <div
                    onClick={() => planoMatrizFileInputRef.current?.click()}
                    className="border-2 border-dashed border-[#E7E5E4] hover:border-[#3F6212] bg-[#FAFAF9] hover:bg-[#F0F7E8]/50 rounded-2xl p-8 text-center cursor-pointer transition-all group"
                  >
                    <FileSpreadsheet className="w-10 h-10 text-[#A8A29E] group-hover:text-[#3F6212] mx-auto transition-colors mb-3" />
                    <p className="text-sm font-bold text-[#1C1917]">
                      Clique para selecionar a Planilha Matriz
                    </p>
                    <p className="text-xs text-[#78716C] mt-1">Formatos suportados: .csv, .xlsx</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-[#F0F7E8] border border-[#15803D]/20 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                        <div>
                          <span className="text-xs font-bold text-[#1C1917] block">
                            {planoMatrizFile.fileName}
                          </span>
                          <span className="text-[11px] text-[#78716C]">
                            {planoMatrizFile.rows.length} registros contábeis identificados
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setPlanoMatrizFile(null)
                          setParsedPlanoMatrizRows([])
                          setPlanoMatrizResult(null)
                          setPlanoMatrizError(null)
                        }}
                        className="text-xs text-[#DC2626] hover:bg-white"
                      >
                        Trocar
                      </Button>
                    </div>

                    {/* Column mapping confirmation */}
                    <div className="space-y-2 pt-2 border-t border-[#E7E5E4]">
                      <span className="text-xs font-bold text-[#1C1917] uppercase tracking-wider block">
                        Mapeamento de Colunas Detectado
                      </span>

                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2 text-xs">
                        {(
                          [
                            { key: 'codigo', label: 'codigo_do_item → codigo' },
                            { key: 'nome', label: 'item_contabil → nome' },
                            { key: 'nivel', label: 'nivel → nivel' },
                            { key: 'tipo', label: 'tipo → tipo' },
                            { key: 'natureza', label: 'natureza → natureza' },
                            { key: 'grupo', label: 'grupo → grupo' },
                            { key: 'chave_contabil', label: 'chave_contabil' },
                            { key: 'chave_nome', label: 'chave_nome' },
                            { key: 'conta_pai_codigo', label: 'conta_pai_codigo_' },
                            { key: 'conta_pai_nome', label: 'conta_pai_nome_' },
                          ] as const
                        ).map(({ key, label }) => (
                          <div
                            key={key}
                            className="flex flex-col gap-1 p-2 bg-[#FAFAF9] rounded border border-[#E7E5E4]"
                          >
                            <span
                              className="text-[10px] font-semibold text-[#78716C] uppercase truncate"
                              title={label}
                            >
                              {label}
                            </span>
                            <Select
                              value={planoMatrizFile.mapping[key] || ''}
                              onValueChange={(val) => {
                                const newMapping = { ...planoMatrizFile.mapping, [key]: val }
                                setPlanoMatrizFile({
                                  ...planoMatrizFile,
                                  mapping: newMapping,
                                })
                                const reParsed = buildPlanoMatrizRows(
                                  planoMatrizFile.rows,
                                  newMapping,
                                )
                                setParsedPlanoMatrizRows(reParsed)
                              }}
                            >
                              <SelectTrigger className="h-7 text-xs bg-white border-[#E7E5E4]">
                                <SelectValue placeholder="Selecione coluna" />
                              </SelectTrigger>
                              <SelectContent>
                                {planoMatrizFile.headers.map((h) => (
                                  <SelectItem key={h} value={h}>
                                    {h}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Preview Section Matriz (primeiras 5 linhas) */}
                {parsedPlanoMatrizRows.length > 0 && (
                  <div className="space-y-4 pt-4 border-t border-[#E7E5E4]">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-[#1C1917]">
                          Pré-visualização do Conteúdo (primeiras 5 linhas)
                        </h3>
                        <p className="text-xs text-[#78716C]">
                          Confira os dados mapeados antes de confirmar a gravação em lote
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className="bg-[#F0F7E8] text-[#3F6212] border-transparent font-semibold text-xs"
                      >
                        {parsedPlanoMatrizRows.length} linhas
                      </Badge>
                    </div>

                    <div className="overflow-x-auto border border-[#E7E5E4] rounded-lg">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#F5F5F4] border-b border-[#E7E5E4] font-bold text-[#78716C]">
                          <tr>
                            <th className="p-2">Código</th>
                            <th className="p-2">Nome / Item</th>
                            <th className="p-2">Nível</th>
                            <th className="p-2">Tipo</th>
                            <th className="p-2">Natureza</th>
                            <th className="p-2">Grupo</th>
                            <th className="p-2">Chave Contábil</th>
                            <th className="p-2">Pai Código</th>
                            <th className="p-2">Pai Nome</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E7E5E4]">
                          {parsedPlanoMatrizRows.slice(0, 5).map((r, i) => (
                            <tr key={i} className="hover:bg-[#FAFAF9]">
                              <td className="p-2 font-mono font-bold text-[#3F6212]">{r.codigo}</td>
                              <td className="p-2 font-medium">{r.nome}</td>
                              <td className="p-2 font-mono">{r.nivel}</td>
                              <td className="p-2">{r.tipo}</td>
                              <td className="p-2">{r.natureza}</td>
                              <td className="p-2">{r.grupo}</td>
                              <td className="p-2 font-mono">{r.chave_contabil}</td>
                              <td className="p-2 font-mono">{r.conta_pai_codigo || '-'}</td>
                              <td className="p-2 truncate max-w-[140px]" title={r.conta_pai_nome}>
                                {r.conta_pai_nome || '-'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Botão de Envio Importar Matriz */}
                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
                      <div className="text-xs text-[#78716C]">
                        Os registros serão ordenados por nível (2, 3 e 4) e processados com upsert
                        idempotente por código.
                      </div>
                      <Button
                        onClick={handleImportPlanoMatriz}
                        disabled={importingPlanoMatriz}
                        className="w-full sm:w-auto bg-[#3F6212] hover:bg-[#2D470D] text-white font-bold h-11 px-8 shadow-sm"
                      >
                        {importingPlanoMatriz ? (
                          <span className="flex items-center gap-2">
                            <Loader2 className="w-4 h-4 animate-spin" /> Importando Matriz…
                          </span>
                        ) : (
                          <span className="flex items-center gap-2">
                            <FileUp className="w-4 h-4" /> Importar Matriz
                          </span>
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                {/* Barra de Progresso durante a importação */}
                {importingPlanoMatriz && (
                  <div className="p-4 border border-[#E7E5E4] rounded-xl bg-[#FAFAF9] space-y-3 animate-in fade-in">
                    <div className="flex items-center justify-between text-xs font-bold text-[#1C1917]">
                      <span>{planoMatrizStatusText}</span>
                      <span className="font-mono tabular-nums">{planoMatrizProgress}%</span>
                    </div>
                    <Progress
                      value={planoMatrizProgress}
                      className="h-2.5 bg-[#E7E5E4] [&>div]:bg-[#3F6212]"
                    />
                  </div>
                )}

                {/* Alerta de erro */}
                {planoMatrizError && (
                  <Alert
                    variant="destructive"
                    className="border-red-200 bg-red-50 text-red-900 animate-in fade-in duration-200"
                  >
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                    <div className="flex-1">
                      <AlertTitle className="font-semibold text-sm">
                        Falha na Importação da Matriz
                      </AlertTitle>
                      <AlertDescription className="text-xs text-red-800 mt-1">
                        {planoMatrizError}
                      </AlertDescription>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setPlanoMatrizError(null)}
                      className="h-6 w-6 text-red-600 hover:text-red-900 hover:bg-red-100/50 shrink-0 -mr-2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </Alert>
                )}

                {/* Painel de resultado da importação da Matriz */}
                {planoMatrizResult && (
                  <div className="border border-[#E7E5E4] bg-[#FAFAF9] rounded-xl overflow-hidden animate-in fade-in duration-200">
                    <div className="p-4 border-b border-[#E7E5E4] bg-white flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                            planoMatrizResult.errors && planoMatrizResult.errors.length > 0
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-[#F0F7E8] text-[#3F6212]'
                          }`}
                        >
                          {planoMatrizResult.errors && planoMatrizResult.errors.length > 0 ? (
                            <AlertTriangle className="w-4 h-4" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-[#1C1917]">
                            Resultado da Carga da Matriz
                          </h4>
                          <p className="text-xs text-[#78716C]">
                            Plano de Contas Matriz sincronizado com sucesso
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setPlanoMatrizResult(null)}
                        className="h-7 w-7 text-[#78716C] hover:text-[#1C1917]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="p-4 space-y-4">
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">
                              Criados
                            </span>
                            <span className="text-xl font-bold text-[#3F6212] tabular-nums">
                              {planoMatrizResult.totalCreated}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-[#F0F7E8] text-[#3F6212] border-transparent font-semibold text-[11px]"
                          >
                            Novos
                          </Badge>
                        </div>

                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">
                              Atualizados
                            </span>
                            <span className="text-xl font-bold text-[#C2410C] tabular-nums">
                              {planoMatrizResult.totalUpdated}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-stone-100 text-[#C2410C] border-transparent font-medium text-[11px]"
                          >
                            Upsert
                          </Badge>
                        </div>

                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">
                              Ignorados
                            </span>
                            <span className="text-xl font-bold text-[#78716C] tabular-nums">
                              {planoMatrizResult.totalSkipped}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-stone-100 text-[#78716C] border-transparent font-medium text-[11px]"
                          >
                            Mantidos
                          </Badge>
                        </div>

                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">Falhas</span>
                            <span className="text-xl font-bold text-[#DC2626] tabular-nums">
                              {planoMatrizResult.totalFailed}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-red-100 text-[#DC2626] border-transparent font-medium text-[11px]"
                          >
                            Erros
                          </Badge>
                        </div>

                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between col-span-2 sm:col-span-1">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">Total</span>
                            <span className="text-xl font-bold text-[#1C1917] tabular-nums">
                              {planoMatrizResult.totalProcessed}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-stone-100 text-[#1C1917] border-transparent font-medium text-[11px]"
                          >
                            Linhas
                          </Badge>
                        </div>
                      </div>

                      {Array.isArray(planoMatrizResult.errors) &&
                        planoMatrizResult.errors.length > 0 && (
                          <div className="pt-3 border-t border-[#E7E5E4] space-y-2">
                            <div className="flex items-center gap-2">
                              <AlertTriangle className="w-4 h-4 text-amber-600" />
                              <span className="text-xs font-semibold text-amber-900 uppercase tracking-wide">
                                Inconsistências e Falhas ({planoMatrizResult.errors.length})
                              </span>
                            </div>
                            <div className="border border-amber-200 rounded-lg bg-amber-50/50 divide-y divide-amber-200/70 max-h-56 overflow-y-auto">
                              {planoMatrizResult.errors.map((errMsg, idx) => (
                                <div key={idx} className="p-2.5 text-xs text-amber-950 font-medium">
                                  {errMsg}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* Card Legado: Sincronizar Estrutura Contábil (mantido intacto) */}
            <Card className="border-[#E7E5E4] bg-white shadow-2xs overflow-hidden">
              <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                      <FolderInput className="w-5 h-5 text-[#3F6212]" /> Sincronizar Estrutura
                      Contábil
                    </CardTitle>
                    <CardDescription className="text-xs text-[#78716C] mt-1">
                      Executa a rotina do servidor que processa e registra todas as contas e
                      subcontas padrão.
                    </CardDescription>
                  </div>
                  <Button
                    onClick={handleImportPlanoContas}
                    disabled={importingPlano}
                    className="bg-[#2e6073] hover:bg-[#234b5a] text-[#f6f1ea] font-semibold shadow-xs shrink-0"
                  >
                    {importingPlano ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Importando…
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <FolderInput className="w-4 h-4" /> Importar Plano de Contas
                      </span>
                    )}
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-4">
                <div className="p-3.5 bg-[#FAFAF9] rounded-xl border border-[#E7E5E4] text-xs text-[#78716C] space-y-1">
                  <span className="block font-semibold text-[#1C1917]">Como funciona:</span>
                  <span>
                    As contas contábeis são registradas automaticamente na coleção com seus
                    respectivos códigos e descrições. Contas já existentes são mantidas sem
                    duplicações, garantindo idempotência.
                  </span>
                </div>

                {/* Alerta de erro da importação do Plano de Contas */}
                {planoError && (
                  <Alert
                    variant="destructive"
                    className="border-red-200 bg-red-50 text-red-900 animate-in fade-in duration-200"
                  >
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                    <div className="flex-1">
                      <AlertTitle className="font-semibold text-sm">Falha na Importação</AlertTitle>
                      <AlertDescription className="text-xs text-red-800 mt-1">
                        {planoError}
                      </AlertDescription>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setPlanoError(null)}
                      className="h-6 w-6 text-red-600 hover:text-red-900 hover:bg-red-100/50 shrink-0 -mr-2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </Alert>
                )}

                {/* Painel de resultado da importação do Plano de Contas */}
                {planoResult && (
                  <div className="border border-[#E7E5E4] bg-[#FAFAF9] rounded-xl overflow-hidden animate-in fade-in duration-200">
                    <div className="p-4 border-b border-[#E7E5E4] bg-white flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div
                          className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                            planoResult.errors && planoResult.errors.length > 0
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-[#F0F7E8] text-[#3F6212]'
                          }`}
                        >
                          {planoResult.errors && planoResult.errors.length > 0 ? (
                            <AlertTriangle className="w-4 h-4" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4" />
                          )}
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-[#1C1917]">
                            Resultado do Processamento
                          </h4>
                          <p className="text-xs text-[#78716C]">
                            Estrutura contábil sincronizada com o backend
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setPlanoResult(null)}
                        className="h-7 w-7 text-[#78716C] hover:text-[#1C1917]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="p-4 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">
                              Importados
                            </span>
                            <span className="text-xl font-bold text-[#3F6212] tabular-nums">
                              {planoResult.totalInserted}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-[#F0F7E8] text-[#3F6212] border-transparent font-semibold text-xs"
                          >
                            Novos itens
                          </Badge>
                        </div>

                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">
                              Já Existiam (Mantidos)
                            </span>
                            <span className="text-xl font-bold text-[#78716C] tabular-nums">
                              {planoResult.totalSkipped}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-stone-100 text-[#78716C] border-transparent font-medium text-xs"
                          >
                            Inalterados
                          </Badge>
                        </div>

                        <div className="p-3 rounded-lg border border-[#E7E5E4] bg-white flex items-center justify-between">
                          <div>
                            <span className="text-xs text-[#78716C] font-medium block">
                              Total Processado
                            </span>
                            <span className="text-xl font-bold text-[#1C1917] tabular-nums">
                              {planoResult.totalProcessed}
                            </span>
                          </div>
                          <Badge
                            variant="outline"
                            className="bg-stone-100 text-[#1C1917] border-transparent font-medium text-xs"
                          >
                            Total
                          </Badge>
                        </div>
                      </div>

                      {Array.isArray(planoResult.errors) && planoResult.errors.length > 0 && (
                        <div className="pt-3 border-t border-[#E7E5E4] space-y-2">
                          <div className="flex items-center gap-2">
                            <AlertTriangle className="w-4 h-4 text-amber-600" />
                            <span className="text-xs font-semibold text-amber-900 uppercase tracking-wide">
                              Pendências e Inconsistências ({planoResult.errors.length})
                            </span>
                          </div>
                          <div className="border border-amber-200 rounded-lg bg-amber-50/50 divide-y divide-amber-200/70 max-h-56 overflow-y-auto">
                            {planoResult.errors.map((err, idx) => (
                              <div
                                key={idx}
                                className="p-2.5 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-amber-900 bg-amber-100 px-1.5 py-0.5 rounded text-[11px]">
                                    Código {String(err.codigo)}
                                  </span>
                                  <span className="text-amber-950 font-medium">
                                    {err.motivo || 'Erro ao processar conta.'}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          {/* ==================================================================== */}
          {/* SEÇÃO 3: FAVORECIDOS                                                 */}
          {/* ==================================================================== */}
          <section
            className="pt-6 border-t border-[#E7E5E4] space-y-5"
            aria-labelledby="section-favorecidos"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#FEF3EC] text-[#C2410C] flex items-center justify-center">
                    <Users className="w-4 h-4" />
                  </div>
                  <h2
                    id="section-favorecidos"
                    className="text-xl font-bold text-[#1C1917] tracking-tight"
                  >
                    Favorecidos
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-[#78716C] mt-1">
                  Ferramentas de exportação, limpeza e carga em lote para manutenção dos
                  fornecedores e clientes
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/importar-favorecidos')}
                  className="border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4] text-xs"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5 text-[#3F6212]" />
                  Assistente Passo a Passo (F360)
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate('/consolidar-favorecidos')}
                  className="border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4] text-xs"
                >
                  <GitMerge className="w-3.5 h-3.5 mr-1.5 text-[#C2410C]" />
                  Consolidar Duplicatas
                </Button>
              </div>
            </div>

            {/* 3 Cards Grid */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Card 1: Exportar Template */}
              <Card className="border-[#E7E5E4] bg-white shadow-2xs flex flex-col justify-between">
                <div>
                  <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 pb-3">
                    <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                      <FileDown className="w-5 h-5 text-[#C2410C]" /> 1. Exportar Template
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-5 space-y-3">
                    <p className="text-xs text-[#78716C]">
                      Baixe a base completa de favorecidos em formato CSV para editar no Excel.
                    </p>
                    <div className="p-3 bg-[#FAFAF9] rounded-xl border border-[#E7E5E4] text-[11px] text-[#78716C] space-y-1">
                      <span className="block font-semibold text-[#1C1917]">
                        Inclui todas as colunas:
                      </span>
                      <span>
                        IDs, perfis resolvidos, dados bancários, fiscais e operacionais com
                        UTF-8/BOM.
                      </span>
                    </div>
                  </CardContent>
                </div>
                <div className="p-5 pt-0">
                  <Button
                    onClick={handleExportFavorecidos}
                    disabled={exportingFavorecidos}
                    className="w-full bg-[#2e6073] hover:bg-[#234b5a] text-[#f6f1ea] font-bold h-10 shadow-sm text-xs"
                  >
                    {exportingFavorecidos ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Exportando…
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <FileDown className="w-4 h-4" /> Baixar CSV dos Favorecidos
                      </span>
                    )}
                  </Button>
                </div>
              </Card>

              {/* Card 2: Limpar Base */}
              <Card className="border-[#E7E5E4] bg-white shadow-2xs flex flex-col justify-between">
                <div>
                  <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 pb-3">
                    <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                      <Trash2 className="w-5 h-5 text-[#DC2626]" /> 2. Limpar Base de Favorecidos
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-5 space-y-3">
                    <p className="text-xs text-[#78716C]">
                      Apague todos os favorecidos do sistema antes de reimportar a base tratada.
                    </p>
                    <div className="p-3 bg-[#FEE2E2]/60 rounded-xl border border-[#FCA5A5]/60 text-[11px] text-[#991B1B] space-y-1">
                      <span className="block font-semibold">Operação irreversível:</span>
                      <span>
                        Limpa em lote a coleção <code className="font-mono">fornecedores</code> em
                        uma única chamada.
                      </span>
                    </div>
                  </CardContent>
                </div>
                <div className="p-5 pt-0">
                  <Button
                    variant="outline"
                    onClick={() => setClearFavorecidosOpen(true)}
                    className="w-full border-[#FCA5A5] text-[#DC2626] hover:bg-[#FEE2E2] bg-white font-bold h-10 shadow-sm text-xs"
                  >
                    <Trash2 className="w-4 h-4 mr-2" /> Limpar Favorecidos
                  </Button>
                </div>
              </Card>

              {/* Card 3: Importar Base Tratada */}
              <Card className="border-[#E7E5E4] bg-white shadow-2xs flex flex-col justify-between">
                <div>
                  <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 pb-3">
                    <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                      <FileUp className="w-5 h-5 text-[#C2410C]" /> 3. Importar Favorecidos
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-5 space-y-3">
                    <p className="text-xs text-[#78716C]">
                      Carregue o arquivo CSV tratado para atualizar a base de favorecidos.
                    </p>

                    <input
                      type="file"
                      ref={favorecidosFileInputRef}
                      accept=".csv, .xlsx, .xls"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        if (file) parseFavorecidosFile(file)
                      }}
                    />

                    {!favorecidosFile ? (
                      <div
                        onClick={() => favorecidosFileInputRef.current?.click()}
                        className="border-2 border-dashed border-[#E7E5E4] hover:border-[#C2410C] bg-[#FAFAF9] hover:bg-[#FEF3EC]/50 rounded-xl p-5 text-center cursor-pointer transition-all group"
                      >
                        <FileSpreadsheet className="w-7 h-7 text-[#A8A29E] group-hover:text-[#C2410C] mx-auto transition-colors mb-2" />
                        <p className="text-xs font-bold text-[#1C1917]">
                          Clique para selecionar CSV ou Excel
                        </p>
                        <p className="text-[11px] text-[#78716C] mt-0.5">.csv, .xlsx</p>
                      </div>
                    ) : (
                      <div className="p-3 rounded-xl bg-[#F0F7E8] border border-[#15803D]/20 flex items-center justify-between">
                        <div className="flex items-center gap-2.5">
                          <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0" />
                          <div className="min-w-0">
                            <span className="text-xs font-bold text-[#1C1917] block truncate max-w-[140px]">
                              {favorecidosFile.fileName}
                            </span>
                            <span className="text-[11px] text-[#78716C]">
                              {favorecidosFile.rows.length} linhas
                            </span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setFavorecidosFile(null)
                            setImportFavorecidosSummary(null)
                          }}
                          className="text-xs text-[#DC2626] hover:bg-white h-7 px-2"
                        >
                          Trocar
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </div>
                <div className="p-5 pt-0">
                  <Button
                    onClick={runImportFavorecidos}
                    disabled={!favorecidosFile || importingFavorecidos}
                    className="w-full bg-[#2e6073] hover:bg-[#234b5a] text-[#f6f1ea] font-bold h-10 shadow-sm text-xs"
                  >
                    {importingFavorecidos ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Importando…
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <FileUp className="w-4 h-4" /> Importar Favorecidos
                      </span>
                    )}
                  </Button>
                </div>
              </Card>
            </div>

            {/* Preview do Arquivo de Favorecidos */}
            {favorecidosFile && (
              <Card className="border-[#E7E5E4] bg-white shadow-2xs space-y-4 p-6">
                <div className="flex items-center justify-between border-b border-[#E7E5E4] pb-3">
                  <div>
                    <h3 className="text-base font-bold text-[#1C1917]">
                      Pré-visualização dos Favorecidos (primeiras 10 linhas)
                    </h3>
                    <p className="text-xs text-[#78716C]">
                      {favorecidosFile.rows.length} favorecidos prontos para importação / upsert
                      dinâmico
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-[#E7E5E4] rounded-lg">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#F5F5F4] border-b border-[#E7E5E4] font-bold text-[#78716C]">
                      <tr>
                        <th className="p-2">Nome</th>
                        <th className="p-2">CNPJ / CPF</th>
                        <th className="p-2">Tipo Pessoa</th>
                        <th className="p-2">Perfis</th>
                        <th className="p-2">Ativo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E7E5E4]">
                      {favorecidosFile.rows.slice(0, 10).map((r, i) => (
                        <tr key={i} className="hover:bg-[#FAFAF9]">
                          <td className="p-2 font-bold text-[#1C1917]">{r.nome || '—'}</td>
                          <td className="p-2 font-mono">{r.cnpj || '—'}</td>
                          <td className="p-2">{r.tipo_pessoa || 'PJ'}</td>
                          <td className="p-2">
                            <span className="inline-block px-2 py-0.5 rounded-full bg-[#FEF3EC] text-[#C2410C] font-semibold text-[11px]">
                              {r.perfis || r.perfis_display || '—'}
                            </span>
                          </td>
                          <td className="p-2">
                            {String(r.ativo).toLowerCase() === 'não' ||
                            String(r.ativo).toLowerCase() === 'false' ||
                            r.ativo === false ? (
                              <span className="text-[#DC2626] font-semibold">Não</span>
                            ) : (
                              <span className="text-[#15803D] font-semibold">Sim</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {/* Resultado da Importação de Favorecidos */}
            {importFavorecidosSummary && (
              <Card className="border-[#15803D]/30 bg-[#F0F7E8] p-6 space-y-4 animate-in fade-in">
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="w-6 h-6 text-[#15803D]" />
                  <div>
                    <h3 className="text-base font-bold text-[#1C1917]">
                      Resultado da Importação de Favorecidos
                    </h3>
                    <p className="text-xs text-[#78716C]">
                      Lote processado com {importFavorecidosSummary.totalReceived} registros
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
                  <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                    <span className="text-xs text-[#78716C] uppercase font-semibold block">
                      Novos Criados
                    </span>
                    <span className="text-xl font-extrabold text-[#15803D]">
                      {importFavorecidosSummary.created}
                    </span>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                    <span className="text-xs text-[#78716C] uppercase font-semibold block">
                      Atualizados (Upsert)
                    </span>
                    <span className="text-xl font-extrabold text-[#C2410C]">
                      {importFavorecidosSummary.updated}
                    </span>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                    <span className="text-xs text-[#78716C] uppercase font-semibold block">
                      Com Falha
                    </span>
                    <span className="text-xl font-extrabold text-[#DC2626]">
                      {importFavorecidosSummary.errors.length}
                    </span>
                  </div>
                </div>

                {importFavorecidosSummary.errors.length > 0 && (
                  <div className="p-3 bg-white rounded-lg border border-[#FCA5A5] space-y-2">
                    <span className="text-xs font-bold text-[#DC2626] block">
                      Detalhes dos Erros:
                    </span>
                    <ul className="text-xs text-[#78716C] list-disc list-inside space-y-1 max-h-40 overflow-y-auto">
                      {importFavorecidosSummary.errors.map((err, idx) => (
                        <li key={idx}>
                          Linha {err.rowIndex} ({err.nome || 'sem nome'}): {err.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div className="pt-2 flex justify-end">
                  <Button
                    onClick={() => navigate('/fornecedores')}
                    className="bg-[#C2410C] hover:bg-[#9A3412] text-white"
                  >
                    Ir para Favorecidos <ArrowRight className="w-4 h-4 ml-2" />
                  </Button>
                </div>
              </Card>
            )}
          </section>

          {/* ==================================================================== */}
          {/* SEÇÃO 4: CARGOS (CADASTROS)                                          */}
          {/* ==================================================================== */}
          <section
            className="pt-6 border-t border-[#E7E5E4] space-y-5"
            aria-labelledby="section-cargos"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#FEF3EC] text-[#C2410C] flex items-center justify-center">
                    <Briefcase className="w-4 h-4" />
                  </div>
                  <h2
                    id="section-cargos"
                    className="text-xl font-bold text-[#1C1917] tracking-tight"
                  >
                    Cargos
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-[#78716C] mt-1">
                  Exportação e importação em lote para gerenciamento e alimentação da coleção de
                  cargos
                </p>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => navigate('/cadastros')}
                className="border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#F5F5F4] text-xs self-start sm:self-auto"
              >
                <ExternalLink className="w-3.5 h-3.5 mr-1.5 text-[#C2410C]" />
                Gerenciar em Cadastros
              </Button>
            </div>

            {/* Card: Exportar / Importar Cargos */}
            <Card className="border-[#E7E5E4] bg-white shadow-2xs">
              <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                      <Briefcase className="w-5 h-5 text-[#C2410C]" /> Exportar / Importar Cargos
                    </CardTitle>
                    <CardDescription className="text-xs text-[#78716C] mt-1">
                      Exporte o modelo em CSV ou envie planilhas .csv e .xlsx para alimentar e
                      atualizar os cargos no sistema.
                    </CardDescription>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportCargos}
                    disabled={exportingCargos}
                    className="border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#FEF3EC] hover:text-[#C2410C] font-semibold text-xs shrink-0"
                  >
                    {exportingCargos ? (
                      <span className="flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Exportando…
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5">
                        <FileDown className="w-3.5 h-3.5 text-[#C2410C]" /> Baixar CSV de Cargos
                      </span>
                    )}
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="p-6 space-y-5">
                {/* Orientações */}
                <div className="p-3.5 bg-[#FAFAF9] rounded-xl border border-[#E7E5E4] text-xs text-[#78716C] space-y-1">
                  <span className="block font-semibold text-[#1C1917]">
                    Mapeamento tolerante de colunas:
                  </span>
                  <span>
                    Aceita colunas <code className="font-mono text-[#C2410C]">nome</code> ou{' '}
                    <code className="font-mono text-[#C2410C]">item</code> (obrigatório),{' '}
                    <code className="font-mono">ativo</code> (Sim/Não, 1/0 ou true/false) e{' '}
                    <code className="font-mono">ordem</code> (numérico, default 1). O processamento
                    é idempotente e busca por ID ou por nome.
                  </span>
                </div>

                {/* Input Oculto */}
                <input
                  type="file"
                  ref={cargosFileInputRef}
                  accept=".csv, .xlsx, .xls"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) parseCargosFile(file)
                  }}
                />

                {/* Dropzone com Suporte a Drag & Drop */}
                {!cargosFile ? (
                  <div
                    onClick={() => cargosFileInputRef.current?.click()}
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setIsDraggingCargos(true)
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setIsDraggingCargos(false)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setIsDraggingCargos(false)
                      const f = e.dataTransfer.files?.[0]
                      if (f) parseCargosFile(f)
                    }}
                    className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-all group ${
                      isDraggingCargos
                        ? 'border-[#C2410C] bg-[#FEF3EC]'
                        : 'border-[#E7E5E4] hover:border-[#C2410C] bg-[#FAFAF9] hover:bg-[#FEF3EC]/50'
                    }`}
                  >
                    <FileSpreadsheet
                      className={`w-10 h-10 mx-auto transition-colors mb-3 ${
                        isDraggingCargos
                          ? 'text-[#C2410C]'
                          : 'text-[#A8A29E] group-hover:text-[#C2410C]'
                      }`}
                    />
                    <p className="text-sm font-bold text-[#1C1917]">
                      Arraste e solte o arquivo aqui ou clique para selecionar
                    </p>
                    <p className="text-xs text-[#78716C] mt-1">Formatos suportados: .csv, .xlsx</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-[#F0F7E8] border border-[#15803D]/20 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                        <div>
                          <span className="text-xs font-bold text-[#1C1917] block">
                            {cargosFile.fileName}
                          </span>
                          <span className="text-[11px] text-[#78716C]">
                            {cargosFile.rows.length} cargo(s) pronto(s) para importação
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setCargosFile(null)
                          setImportCargosSummary(null)
                          setCargosEmptyAlert(false)
                          setCargosImportError(null)
                          if (cargosFileInputRef.current) cargosFileInputRef.current.value = ''
                        }}
                        className="text-xs text-[#DC2626] hover:bg-white"
                      >
                        Trocar arquivo
                      </Button>
                    </div>

                    {/* Tabela de pré-visualização das primeiras 10 linhas */}
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-bold text-[#1C1917]">
                            Pré-visualização dos Cargos (primeiras 10 linhas)
                          </h4>
                          <p className="text-xs text-[#78716C]">
                            Confira os dados mapeados antes de confirmar o envio
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className="bg-[#F0F7E8] text-[#15803D] border-transparent font-semibold text-xs"
                        >
                          {cargosFile.rows.length} linhas
                        </Badge>
                      </div>

                      <div className="overflow-x-auto border border-[#E7E5E4] rounded-lg">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-[#F5F5F4] border-b border-[#E7E5E4] font-bold text-[#78716C]">
                            <tr>
                              <th className="p-2 w-16">Linha</th>
                              <th className="p-2">Nome do Cargo</th>
                              <th className="p-2 w-28">Ativo</th>
                              <th className="p-2 w-24">Ordem</th>
                              <th className="p-2 w-28">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E7E5E4]">
                            {cargosFile.rows.slice(0, 10).map((r, i) => {
                              const hasName = r.nome.trim() !== ''
                              return (
                                <tr
                                  key={i}
                                  className={
                                    hasName ? 'hover:bg-[#FAFAF9]' : 'bg-red-50/60 hover:bg-red-50'
                                  }
                                >
                                  <td className="p-2 font-mono text-[#78716C]">{i + 1}</td>
                                  <td className="p-2 font-bold text-[#1C1917]">
                                    {r.nome || (
                                      <span className="text-[#DC2626] italic font-normal">
                                        [Nome ausente]
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-2">
                                    {r.ativo ? (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0F7E8] text-[#15803D]">
                                        Sim
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FEE2E2] text-[#DC2626]">
                                        Não
                                      </span>
                                    )}
                                  </td>
                                  <td className="p-2 font-mono">{r.ordem}</td>
                                  <td className="p-2">
                                    {hasName ? (
                                      <span className="text-[#15803D] font-medium text-[11px]">
                                        Válido
                                      </span>
                                    ) : (
                                      <span className="text-[#DC2626] font-semibold text-[11px]">
                                        Inválido
                                      </span>
                                    )}
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>

                      {/* Botão de Envio Importar Cargos */}
                      <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
                        <p className="text-xs text-[#78716C]">
                          Cargos existentes com o mesmo nome serão atualizados (status e ordem).
                        </p>
                        <Button
                          onClick={runImportCargos}
                          disabled={importingCargos}
                          className="w-full sm:w-auto bg-[#C2410C] hover:bg-[#9A3412] text-white font-bold h-11 px-8 shadow-sm text-xs"
                        >
                          {importingCargos ? (
                            <span className="flex items-center gap-2">
                              <Loader2 className="w-4 h-4 animate-spin" /> Importando cargos...
                            </span>
                          ) : (
                            <span className="flex items-center gap-2">
                              <FileUp className="w-4 h-4" /> Importar Cargos
                            </span>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Alerta de arquivo sem linhas úteis */}
                {cargosEmptyAlert && (
                  <Alert
                    variant="destructive"
                    className="border-red-200 bg-red-50 text-red-900 animate-in fade-in duration-200"
                  >
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                    <div className="flex-1">
                      <AlertTitle className="font-semibold text-sm">
                        Arquivo sem linhas úteis
                      </AlertTitle>
                      <AlertDescription className="text-xs text-red-800 mt-1">
                        Não foram encontrados cargos válidos no arquivo carregado. Certifique-se de
                        que a planilha possui a coluna "nome" ou "item" preenchida.
                      </AlertDescription>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setCargosEmptyAlert(false)}
                      className="h-6 w-6 text-red-600 hover:text-red-900 hover:bg-red-100/50 shrink-0 -mr-2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </Alert>
                )}

                {/* Alerta de erro amigável em PT-BR */}
                {cargosImportError && (
                  <Alert
                    variant="destructive"
                    className="border-red-200 bg-red-50 text-red-900 animate-in fade-in duration-200"
                  >
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                    <div className="flex-1">
                      <AlertTitle className="font-semibold text-sm">Erro na Importação</AlertTitle>
                      <AlertDescription className="text-xs text-red-800 mt-1">
                        {cargosImportError}
                      </AlertDescription>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setCargosImportError(null)}
                      className="h-6 w-6 text-red-600 hover:text-red-900 hover:bg-red-100/50 shrink-0 -mr-2"
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </Alert>
                )}

                {/* Painel de Resultado da Importação de Cargos */}
                {importCargosSummary && (
                  <div className="border border-[#15803D]/30 bg-[#F0F7E8] rounded-xl p-5 space-y-4 animate-in fade-in duration-200">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="w-6 h-6 text-[#15803D]" />
                        <div>
                          <h4 className="text-base font-bold text-[#1C1917]">
                            Resultado da Importação de Cargos
                          </h4>
                          <p className="text-xs text-[#78716C]">
                            Lote processado com {importCargosSummary.totalReceived} registro(s)
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => setImportCargosSummary(null)}
                        className="h-7 w-7 text-[#78716C] hover:text-[#1C1917]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                        <span className="text-xs text-[#78716C] uppercase font-semibold block">
                          Novos Criados
                        </span>
                        <span className="text-xl font-extrabold text-[#15803D]">
                          {importCargosSummary.created}
                        </span>
                      </div>
                      <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                        <span className="text-xs text-[#78716C] uppercase font-semibold block">
                          Atualizados (Upsert)
                        </span>
                        <span className="text-xl font-extrabold text-[#C2410C]">
                          {importCargosSummary.updated}
                        </span>
                      </div>
                      <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                        <span className="text-xs text-[#78716C] uppercase font-semibold block">
                          Com Falha
                        </span>
                        <span className="text-xl font-extrabold text-[#DC2626]">
                          {importCargosSummary.errors.length}
                        </span>
                      </div>
                    </div>

                    {importCargosSummary.errors.length > 0 && (
                      <div className="p-3 bg-white rounded-lg border border-[#FCA5A5] space-y-2">
                        <span className="text-xs font-bold text-[#DC2626] block">
                          Linhas com Erro ({importCargosSummary.errors.length}):
                        </span>
                        <ul className="text-xs text-[#78716C] list-disc list-inside space-y-1 max-h-40 overflow-y-auto">
                          {importCargosSummary.errors.map((err, idx) => (
                            <li key={idx} className="text-red-900">
                              Linha {err.rowIndex} ({err.nome || 'sem nome'}): {err.reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="pt-2 flex justify-end">
                      <Button
                        onClick={() => navigate('/cadastros')}
                        className="bg-[#C2410C] hover:bg-[#9A3412] text-white text-xs"
                      >
                        Ver Cargos em Cadastros <ArrowRight className="w-4 h-4 ml-1.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          {/* ==================================================================== */}
          {/* SEÇÃO 5: MANUTENÇÃO & FERRAMENTAS DE MIGRAÇÃO                         */}
          {/* ==================================================================== */}
          <section
            className="pt-6 border-t border-[#E7E5E4] space-y-5"
            aria-labelledby="section-manutencao"
          >
            <div>
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#FEF3EC] text-[#C2410C] flex items-center justify-center">
                  <Wrench className="w-4 h-4" />
                </div>
                <h2
                  id="section-manutencao"
                  className="text-xl font-bold text-[#1C1917] tracking-tight"
                >
                  Manutenção &amp; Ferramentas de Migração
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-[#78716C] mt-1">
                Rotinas do servidor para enriquecimento de cadastros, vinculação contábil e migração
                estrutural de catálogo
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Card 1: Preencher filial e plano de contas */}
              <Card className="border-[#E7E5E4] bg-white shadow-2xs flex flex-col justify-between">
                <div>
                  <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                          <Database className="w-5 h-5 text-[#C2410C]" /> Preencher Filial e Plano
                          de Contas
                        </CardTitle>
                        <CardDescription className="text-xs text-[#78716C] mt-1">
                          Vincula automaticamente a <strong>Matriz GSD</strong> e mapeia a conta
                          contábil pai (nível 3) para todos os SKUs ativos que ainda não possuem
                          essas informações.
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-5 space-y-4">
                    <div className="p-3.5 bg-[#FAFAF9] rounded-xl border border-[#E7E5E4] text-xs text-[#78716C] space-y-1">
                      <span className="block font-semibold text-[#1C1917]">
                        Comportamento idempotente:
                      </span>
                      <span>
                        SKUs que já possuem filial ou plano de contas associados são mantidos
                        intactos. Apenas os campos vazios são enriquecidos com base no código do
                        grupo.
                      </span>
                    </div>

                    {/* Erro */}
                    {backfillError && (
                      <Alert
                        variant="destructive"
                        className="border-red-200 bg-red-50 text-red-900 animate-in fade-in duration-200"
                      >
                        <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                        <div className="flex-1">
                          <AlertTitle className="font-semibold text-sm">
                            Falha na Execução
                          </AlertTitle>
                          <AlertDescription className="text-xs text-red-800 mt-1">
                            {backfillError}
                          </AlertDescription>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setBackfillError(null)}
                          className="h-6 w-6 text-red-600 hover:text-red-900 hover:bg-red-100/50 shrink-0 -mr-2"
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </Alert>
                    )}

                    {/* Resultado */}
                    {backfillResult && (
                      <div className="border border-[#E7E5E4] bg-[#FAFAF9] rounded-xl overflow-hidden animate-in fade-in duration-200 space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3 border-b border-[#E7E5E4] pb-3">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-7 h-7 rounded-md flex items-center justify-center ${
                                backfillResult.errors && backfillResult.errors.length > 0
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-[#F0F7E8] text-[#15803D]'
                              }`}
                            >
                              {backfillResult.errors && backfillResult.errors.length > 0 ? (
                                <AlertTriangle className="w-4 h-4" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4" />
                              )}
                            </div>
                            <div>
                              <h4 className="text-xs font-bold text-[#1C1917]">
                                Resultado do Preenchimento
                              </h4>
                              <p className="text-[11px] text-[#78716C]">{backfillResult.summary}</p>
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setBackfillResult(null)}
                            className="h-6 w-6 text-[#78716C] hover:text-[#1C1917]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Filial Preenchida
                            </span>
                            <span className="text-base font-bold text-[#15803D] tabular-nums">
                              {backfillResult.filledFilial}
                            </span>
                          </div>
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Plano Preenchido
                            </span>
                            <span className="text-base font-bold text-[#3F6212] tabular-nums">
                              {backfillResult.filledPlano}
                            </span>
                          </div>
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Atualizados
                            </span>
                            <span className="text-base font-bold text-[#C2410C] tabular-nums">
                              {backfillResult.updated}
                            </span>
                          </div>
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Inalterados
                            </span>
                            <span className="text-base font-bold text-[#78716C] tabular-nums">
                              {backfillResult.skipped}
                            </span>
                          </div>
                        </div>

                        {backfillResult.planoNotFound > 0 && (
                          <div className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded border border-amber-200">
                            Aviso: {backfillResult.planoNotFound} SKU(s) não tiveram conta
                            correspondente encontrada no Plano de Contas.
                          </div>
                        )}

                        {Array.isArray(backfillResult.errors) &&
                          backfillResult.errors.length > 0 && (
                            <div className="pt-2 border-t border-[#E7E5E4] space-y-1.5">
                              <span className="text-[11px] font-semibold text-red-900 block uppercase">
                                Erros registrados ({backfillResult.errors.length}):
                              </span>
                              <div className="border border-red-200 rounded-lg bg-red-50/50 divide-y divide-red-200 max-h-40 overflow-y-auto">
                                {backfillResult.errors.map((err, idx) => (
                                  <div
                                    key={idx}
                                    className="p-2 text-xs flex items-center justify-between gap-2"
                                  >
                                    <span className="font-mono font-bold text-red-900 bg-red-100 px-1.5 py-0.5 rounded text-[11px]">
                                      Código {String(err.codigo)}
                                    </span>
                                    <span className="text-red-950 text-[11px] flex-1">
                                      {err.motivo || 'Erro desconhecido'}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                      </div>
                    )}
                  </CardContent>
                </div>

                <div className="p-5 pt-0">
                  <Button
                    onClick={handleRunBackfill}
                    disabled={runningBackfill}
                    className="w-full bg-[#2e6073] hover:bg-[#2e6073]/90 text-[#f6f1ea] font-bold h-10 shadow-sm text-xs"
                  >
                    {runningBackfill ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Executando preenchimento…
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Database className="w-4 h-4" /> Preencher filial e plano de contas
                      </span>
                    )}
                  </Button>
                </div>
              </Card>

              {/* Card 2: Migrar SKUs para Produtos */}
              <Card className="border-[#E7E5E4] bg-white shadow-2xs flex flex-col justify-between">
                <div>
                  <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 p-5">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                          <Boxes className="w-5 h-5 text-[#2e6073]" /> Migrar SKUs para Produtos
                        </CardTitle>
                        <CardDescription className="text-xs text-[#78716C] mt-1">
                          Converte SKUs classificados como Produção/Revenda em registros oficiais de{' '}
                          <strong>Produtos</strong>, mantendo os Insumos na base com a natureza
                          correta.
                        </CardDescription>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="p-5 space-y-4">
                    <div className="p-3.5 bg-[#FAFAF9] rounded-xl border border-[#E7E5E4] text-xs text-[#78716C] space-y-1">
                      <span className="block font-semibold text-[#1C1917]">
                        Como a migração funciona:
                      </span>
                      <span>
                        Analisa a <code className="font-mono">sub_natureza</code> dos SKUs: itens de
                        produção e revenda viram produtos (e o SKU original é desativado); itens de
                        matéria-prima e consumo têm a natureza confirmada como Insumo.
                      </span>
                    </div>

                    {/* Erro */}
                    {migrateError && (
                      <Alert
                        variant="destructive"
                        className="border-red-200 bg-red-50 text-red-900 animate-in fade-in duration-200"
                      >
                        <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                        <div className="flex-1">
                          <AlertTitle className="font-semibold text-sm">
                            Falha na Migração
                          </AlertTitle>
                          <AlertDescription className="text-xs text-red-800 mt-1">
                            {migrateError}
                          </AlertDescription>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setMigrateError(null)}
                          className="h-6 w-6 text-red-600 hover:text-red-900 hover:bg-red-100/50 shrink-0 -mr-2"
                        >
                          <X className="w-3.5 h-3.5" />
                        </Button>
                      </Alert>
                    )}

                    {/* Resultado */}
                    {migrateResult && (
                      <div className="border border-[#E7E5E4] bg-[#FAFAF9] rounded-xl overflow-hidden animate-in fade-in duration-200 space-y-3 p-4">
                        <div className="flex items-start justify-between gap-3 border-b border-[#E7E5E4] pb-3">
                          <div className="flex items-center gap-2.5">
                            <div
                              className={`w-7 h-7 rounded-md flex items-center justify-center ${
                                migrateResult.errors && migrateResult.errors.length > 0
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-[#F0F7E8] text-[#15803D]'
                              }`}
                            >
                              {migrateResult.errors && migrateResult.errors.length > 0 ? (
                                <AlertTriangle className="w-4 h-4" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4" />
                              )}
                            </div>
                            <div>
                              <h4 className="text-xs font-bold text-[#1C1917]">
                                Resultado da Migração
                              </h4>
                              <p className="text-[11px] text-[#78716C]">{migrateResult.summary}</p>
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setMigrateResult(null)}
                            className="h-6 w-6 text-[#78716C] hover:text-[#1C1917]"
                          >
                            <X className="w-3.5 h-3.5" />
                          </Button>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center text-xs">
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Migrados p/ Produtos
                            </span>
                            <span className="text-base font-bold text-[#15803D] tabular-nums">
                              {migrateResult.migratedToProdutos}
                            </span>
                          </div>
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Mantidos Insumo
                            </span>
                            <span className="text-base font-bold text-[#3F6212] tabular-nums">
                              {migrateResult.stayedInsumo}
                            </span>
                          </div>
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Natureza Corrigida
                            </span>
                            <span className="text-base font-bold text-[#C2410C] tabular-nums">
                              {migrateResult.correctedNatureza}
                            </span>
                          </div>
                          <div className="p-2.5 bg-white rounded-lg border border-[#E7E5E4]">
                            <span className="text-[10px] text-[#78716C] uppercase font-semibold block">
                              Já Migrados
                            </span>
                            <span className="text-base font-bold text-[#78716C] tabular-nums">
                              {migrateResult.alreadyMigrated}
                            </span>
                          </div>
                        </div>

                        {migrateResult.uncategorized > 0 && (
                          <div className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded border border-amber-200">
                            Aviso: {migrateResult.uncategorized} SKU(s) sem sub-natureza reconhecida
                            não foram alterados.
                          </div>
                        )}

                        {Array.isArray(migrateResult.errors) && migrateResult.errors.length > 0 && (
                          <div className="pt-2 border-t border-[#E7E5E4] space-y-1.5">
                            <span className="text-[11px] font-semibold text-red-900 block uppercase">
                              Erros registrados ({migrateResult.errors.length}):
                            </span>
                            <div className="border border-red-200 rounded-lg bg-red-50/50 divide-y divide-red-200 max-h-40 overflow-y-auto">
                              {migrateResult.errors.map((err, idx) => (
                                <div
                                  key={idx}
                                  className="p-2 text-xs flex items-center justify-between gap-2"
                                >
                                  <span className="font-mono font-bold text-red-900 bg-red-100 px-1.5 py-0.5 rounded text-[11px]">
                                    Código {String(err.codigo)}
                                  </span>
                                  <span className="text-red-950 text-[11px] flex-1">
                                    {err.motivo || 'Erro desconhecido'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </CardContent>
                </div>

                <div className="p-5 pt-0">
                  <Button
                    onClick={handleRunMigrate}
                    disabled={runningMigrate}
                    className="w-full bg-[#2e6073] hover:bg-[#2e6073]/90 text-[#f6f1ea] font-bold h-10 shadow-sm text-xs"
                  >
                    {runningMigrate ? (
                      <span className="flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Executando migração…
                      </span>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Boxes className="w-4 h-4" /> Migrar SKUs para Produtos
                      </span>
                    )}
                  </Button>
                </div>
              </Card>
            </div>
          </section>

          {/* ==================================================================== */}
          {/* SEÇÃO 6: EXTRATO BANCÁRIO                                             */}
          {/* ==================================================================== */}
          <section
            className="pt-6 border-t border-[#E7E5E4] space-y-5"
            aria-labelledby="section-extrato-bancario"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] text-[#2563EB] flex items-center justify-center">
                    <Landmark className="w-4 h-4" />
                  </div>
                  <h2
                    id="section-extrato-bancario"
                    className="text-xl font-bold text-[#1C1917] tracking-tight"
                  >
                    Extrato Bancário
                  </h2>
                </div>
                <p className="text-xs sm:text-sm text-[#78716C] mt-1">
                  Importação de movimentações bancárias para alimentação e conciliação do extrato
                </p>
              </div>
            </div>

            {/* Card: Importar Extrato Bancário */}
            <Card className="border-[#E7E5E4] bg-white shadow-2xs">
              <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                      <Landmark className="w-5 h-5 text-[#2563EB]" /> Importar Extrato Bancário
                    </CardTitle>
                    <CardDescription className="text-xs text-[#78716C] mt-1">
                      Selecione a conta corrente e envie o extrato em formato OFX, CSV ou XLSX.
                    </CardDescription>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleDownloadExtratoTemplate}
                      className="border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#EFF6FF] hover:text-[#2563EB] font-semibold text-xs shrink-0 min-h-[44px]"
                    >
                      <FileDown className="w-3.5 h-3.5 mr-1.5 text-[#2563EB]" /> Baixar modelo CSV
                    </Button>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-6 space-y-5">
                {/* Seletor de Conta Bancária */}
                <div className="space-y-2">
                  <label
                    htmlFor="conta-bancaria-select"
                    className="text-xs font-bold text-[#1C1917] block"
                  >
                    Conta bancária <span className="text-[#DC2626]">*</span>
                  </label>
                  <div className="max-w-md">
                    <Select
                      value={selectedContaId}
                      onValueChange={(val) => {
                        setSelectedContaId(val)
                        setExtratoFormatError(null)
                      }}
                      disabled={loadingContas || parsingExtrato || importingExtrato}
                    >
                      <SelectTrigger
                        id="conta-bancaria-select"
                        className="min-h-[44px] text-xs bg-white border-[#E7E5E4] focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                        aria-label="Conta bancária"
                      >
                        <SelectValue
                          placeholder={
                            loadingContas
                              ? 'Carregando contas correntes...'
                              : 'Selecione a conta (Conta Corrente)'
                          }
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {contasCorrentes.map((c) => (
                          <SelectItem key={c.id} value={c.id} className="text-xs min-h-[40px]">
                            {c.nome} {c.banco ? `(${c.banco})` : ''}
                          </SelectItem>
                        ))}
                        {contasCorrentes.length === 0 && !loadingContas && (
                          <div className="p-2 text-xs text-[#78716C] italic text-center">
                            Nenhuma Conta Corrente ativa encontrada
                          </div>
                        )}
                      </SelectContent>
                    </Select>
                  </div>
                  {!selectedContaId && (
                    <p className="text-[11px] text-[#78716C]">
                      Selecione primeiro a conta bancária para habilitar o envio do arquivo.
                    </p>
                  )}
                </div>

                {/* Input Oculto */}
                <input
                  type="file"
                  ref={extratoFileInputRef}
                  accept=".ofx, .csv, .xlsx, .xls"
                  className="hidden"
                  disabled={!selectedContaId || parsingExtrato || importingExtrato}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) handleExtratoFileSelect(file)
                  }}
                />

                {/* Dropzone com Suporte a Drag & Drop */}
                {!extratoFile ? (
                  <div
                    onClick={() => {
                      if (!selectedContaId) {
                        toast({
                          title: 'Selecione a conta bancária',
                          description:
                            'Escolha uma conta corrente antes de enviar o arquivo de extrato.',
                        })
                        return
                      }
                      if (!parsingExtrato && !importingExtrato) {
                        extratoFileInputRef.current?.click()
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (selectedContaId && !parsingExtrato && !importingExtrato) {
                        setIsDraggingExtrato(true)
                      }
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setIsDraggingExtrato(false)
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      setIsDraggingExtrato(false)
                      if (!selectedContaId) {
                        toast({
                          title: 'Selecione a conta bancária',
                          description:
                            'Escolha uma conta corrente antes de enviar o arquivo de extrato.',
                        })
                        return
                      }
                      const f = e.dataTransfer.files?.[0]
                      if (f) handleExtratoFileSelect(f)
                    }}
                    className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all ${
                      !selectedContaId
                        ? 'border-[#E7E5E4] bg-[#FAFAF9] opacity-60 cursor-not-allowed'
                        : isDraggingExtrato
                          ? 'border-[#2563EB] bg-[#EFF6FF] cursor-pointer'
                          : 'border-[#E7E5E4] hover:border-[#2563EB] bg-[#FAFAF9] hover:bg-[#EFF6FF]/40 cursor-pointer group'
                    }`}
                  >
                    {parsingExtrato ? (
                      <div className="py-4 space-y-2">
                        <Loader2 className="w-10 h-10 mx-auto text-[#2563EB] animate-spin" />
                        <p className="text-sm font-bold text-[#1C1917]">
                          Lendo arquivo de extrato...
                        </p>
                        <p className="text-xs text-[#78716C]">
                          Processando movimentações bancárias
                        </p>
                      </div>
                    ) : (
                      <>
                        <FileSpreadsheet
                          className={`w-10 h-10 mx-auto transition-colors mb-3 ${
                            isDraggingExtrato
                              ? 'text-[#2563EB]'
                              : 'text-[#A8A29E] group-hover:text-[#2563EB]'
                          }`}
                        />
                        <p className="text-sm font-bold text-[#1C1917]">
                          Arraste o extrato aqui ou clique para selecionar
                        </p>
                        <p className="text-xs text-[#78716C] mt-1">
                          Formatos aceitos: OFX, CSV, XLSX
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="p-3.5 rounded-xl bg-[#F0F7E8] border border-[#15803D]/20 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                        <div>
                          <span className="text-xs font-bold text-[#1C1917] block">
                            {extratoFile.fileName}
                          </span>
                          <span className="text-[11px] text-[#78716C]">
                            {extratoFile.movements.length} movimentos lidos (formato{' '}
                            {extratoFile.origem})
                            {extratoFile.errors.length > 0 &&
                              ` • ${extratoFile.errors.length} linha(s) com pendência`}
                          </span>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={importingExtrato}
                        onClick={() => {
                          setExtratoFile(null)
                          setImportExtratoSummary(null)
                          setExtratoFormatError(null)
                          if (extratoFileInputRef.current) extratoFileInputRef.current.value = ''
                        }}
                        className="text-xs text-[#DC2626] hover:bg-white min-h-[44px]"
                      >
                        Trocar arquivo
                      </Button>
                    </div>

                    {/* Tabela de pré-visualização dos primeiros 10 movimentos */}
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="text-sm font-bold text-[#1C1917]">
                            Pré-visualização do Extrato (primeiras 10 movimentações)
                          </h4>
                          <p className="text-xs text-[#78716C]">
                            {extratoFile.movements.length} movimentos lidos
                          </p>
                        </div>
                        <Badge
                          variant="outline"
                          className="bg-[#EFF6FF] text-[#2563EB] border-transparent font-semibold text-xs"
                        >
                          {extratoFile.movements.length} movimentos lidos
                        </Badge>
                      </div>

                      <div className="overflow-x-auto border border-[#E7E5E4] rounded-lg">
                        <table className="w-full text-xs text-left">
                          <thead className="bg-[#F5F5F4] border-b border-[#E7E5E4] font-bold text-[#78716C]">
                            <tr>
                              <th className="p-2 w-12">#</th>
                              <th className="p-2 w-28">Data</th>
                              <th className="p-2 w-28">Valor</th>
                              <th className="p-2 w-24">Tipo</th>
                              <th className="p-2">Descrição</th>
                              <th className="p-2 w-32">Documento</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#E7E5E4]">
                            {extratoFile.movements.slice(0, 10).map((m, idx) => (
                              <tr key={idx} className="hover:bg-[#FAFAF9]">
                                <td className="p-2 font-mono text-[#78716C]">{idx + 1}</td>
                                <td className="p-2 font-mono text-[#1C1917]">{m.data}</td>
                                <td
                                  className={`p-2 font-mono font-semibold ${
                                    m.tipo === 'Credito' ? 'text-[#15803D]' : 'text-[#DC2626]'
                                  }`}
                                >
                                  {m.valor.toLocaleString('pt-BR', {
                                    style: 'currency',
                                    currency: 'BRL',
                                  })}
                                </td>
                                <td className="p-2">
                                  {m.tipo === 'Credito' ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#F0F7E8] text-[#15803D]">
                                      Crédito
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[#FEE2E2] text-[#DC2626]">
                                      Débito
                                    </span>
                                  )}
                                </td>
                                <td
                                  className="p-2 text-[#1C1917] max-w-xs truncate"
                                  title={m.descricao}
                                >
                                  {m.descricao || '—'}
                                </td>
                                <td className="p-2 font-mono text-[#78716C]">
                                  {m.num_documento || '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Linhas com erro de parse se houver */}
                      {extratoFile.errors.length > 0 && (
                        <div className="p-3 bg-[#FEF3EC] rounded-lg border border-[#FDBA74] text-xs text-[#9A3412] space-y-1">
                          <span className="font-bold block">
                            Linhas ignoradas na leitura ({extratoFile.errors.length}):
                          </span>
                          <ul className="list-disc list-inside space-y-0.5 max-h-28 overflow-y-auto">
                            {extratoFile.errors.slice(0, 5).map((e, i) => (
                              <li key={i}>
                                Linha {e.rowIndex}: {e.reason}
                              </li>
                            ))}
                            {extratoFile.errors.length > 5 && (
                              <li className="font-semibold italic">
                                ... e mais {extratoFile.errors.length - 5} linha(s) com falha.
                              </li>
                            )}
                          </ul>
                        </div>
                      )}

                      {/* Botão de Envio Importar Extrato */}
                      <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-4">
                        <p className="text-xs text-[#78716C]">
                          Movimentações duplicadas na conta selecionada serão identificadas e
                          ignoradas automaticamente.
                        </p>
                        <Button
                          onClick={runImportExtrato}
                          disabled={
                            !selectedContaId || !extratoFile || importingExtrato || parsingExtrato
                          }
                          className="w-full sm:w-auto bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold h-11 px-8 shadow-sm text-xs min-h-[44px] focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                        >
                          {importingExtrato ? (
                            <span className="flex items-center gap-2">
                              <Loader2 className="w-4 h-4 animate-spin" /> Importando...
                            </span>
                          ) : (
                            <span className="flex items-center gap-2">
                              <FileUp className="w-4 h-4" /> Importar {extratoFile.movements.length}{' '}
                              movimentos
                            </span>
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Alerta de erro de formato */}
                {extratoFormatError && (
                  <Alert
                    variant="destructive"
                    className="border-red-200 bg-red-50 text-red-900 animate-in fade-in duration-200"
                  >
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                    <div className="flex-1">
                      <AlertTitle className="font-semibold text-sm">Formato Inválido</AlertTitle>
                      <AlertDescription className="text-xs text-red-800 mt-1">
                        {extratoFormatError}
                      </AlertDescription>
                    </div>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Fechar erro de formato"
                      onClick={() => setExtratoFormatError(null)}
                      className="h-6 w-6 text-red-600 hover:text-red-900 hover:bg-red-100/50 shrink-0 -mr-2 min-h-[24px] min-w-[24px]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </Button>
                  </Alert>
                )}

                {/* Painel de Resultado da Importação de Extrato */}
                {importExtratoSummary && (
                  <div className="border border-[#2563EB]/30 bg-[#EFF6FF] rounded-xl p-5 space-y-4 animate-in fade-in duration-300">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="w-6 h-6 text-[#2563EB]" />
                        <div>
                          <h4 className="text-base font-bold text-[#1C1917]">
                            Resultado da Importação do Extrato
                          </h4>
                          <p className="text-xs text-[#78716C]">
                            Lote processado com {importExtratoSummary.totalReceived} movimento(s)
                            recebido(s)
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Fechar resumo de importação"
                        onClick={() => setImportExtratoSummary(null)}
                        className="h-7 w-7 text-[#78716C] hover:text-[#1C1917] min-h-[44px] min-w-[44px]"
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                        <span className="text-xs text-[#78716C] uppercase font-semibold block">
                          Criados
                        </span>
                        <span className="text-xl font-extrabold text-[#15803D]">
                          {importExtratoSummary.created}
                        </span>
                      </div>
                      <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                        <span className="text-xs text-[#78716C] uppercase font-semibold block">
                          Ignorados (Duplicados)
                        </span>
                        <span className="text-xl font-extrabold text-[#D97706]">
                          {importExtratoSummary.ignored}
                        </span>
                      </div>
                      <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] text-center">
                        <span className="text-xs text-[#78716C] uppercase font-semibold block">
                          Erros
                        </span>
                        <span className="text-xl font-extrabold text-[#DC2626]">
                          {
                            importExtratoSummary.errors.filter((e) => e.reason !== 'duplicado')
                              .length
                          }
                        </span>
                      </div>
                    </div>

                    {importExtratoSummary.errors.length > 0 && (
                      <div className="p-3 bg-white rounded-lg border border-[#E7E5E4] space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-[#1C1917] block">
                            Detalhes do processamento ({importExtratoSummary.errors.length}):
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleTabChange('nao-importados')}
                            className="text-xs text-[#2563EB] hover:text-[#1D4ED8] hover:bg-[#EFF6FF] h-7"
                          >
                            Ver em Não Importados <ArrowRight className="w-3.5 h-3.5 ml-1" />
                          </Button>
                        </div>
                        <ul className="text-xs text-[#78716C] list-disc list-inside space-y-1 max-h-36 overflow-y-auto">
                          {importExtratoSummary.errors.slice(0, 10).map((err, idx) => (
                            <li
                              key={idx}
                              className={
                                err.reason === 'duplicado' ? 'text-amber-800' : 'text-red-900'
                              }
                            >
                              Linha {err.rowIndex}: {err.reason}
                            </li>
                          ))}
                          {importExtratoSummary.errors.length > 10 && (
                            <li className="font-semibold italic text-[#78716C]">
                              ... e mais {importExtratoSummary.errors.length - 10} linha(s).
                            </li>
                          )}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          </section>

          {/* ==================================================================== */}
          {/* MODAIS DE CONFIRMAÇÃO                                                */}
          {/* ==================================================================== */}

          {/* Modal: Limpar Favorecidos */}
          <AlertDialog
            open={clearFavorecidosOpen}
            onOpenChange={(o) => {
              setClearFavorecidosOpen(o)
              if (!o) {
                setClearFavorecidosConfirm('')
                setClearFavorecidosCount(null)
              }
            }}
          >
            <AlertDialogContent className="bg-white border border-[#E7E5E4] max-w-md">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-lg font-bold text-[#1C1917] flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-[#DC2626]" />
                  Limpar Base de Favorecidos
                </AlertDialogTitle>
                <AlertDialogDescription className="text-sm text-[#78716C] space-y-3 text-left">
                  <span className="block">
                    Esta ação vai <strong className="text-[#DC2626]">
                      apagar permanentemente
                    </strong>{' '}
                    todos os registros da coleção de favorecidos (
                    <code className="font-mono">fornecedores</code>).
                  </span>
                  <span className="block">
                    Esta operação não pode ser desfeita. Use-a apenas para fazer uma reimportação do
                    zero.
                  </span>
                  {clearFavorecidosCount !== null && (
                    <span className="block p-2 rounded bg-[#F0F7E8] border border-[#15803D]/30 text-xs text-[#15803D] font-medium">
                      Base limpa: {clearFavorecidosCount} favorecidos removidos.
                    </span>
                  )}
                  <span className="block">
                    Para confirmar, digite{' '}
                    <strong className="text-[#1C1917]">{CONFIRM_WORD}</strong> abaixo:
                  </span>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <Input
                value={clearFavorecidosConfirm}
                onChange={(e) => setClearFavorecidosConfirm(e.target.value)}
                placeholder={`Digite ${CONFIRM_WORD}`}
                className="bg-[#FAFAF9] border-[#E7E5E4] font-mono uppercase"
                disabled={clearingFavorecidos}
              />
              <AlertDialogFooter>
                <AlertDialogCancel
                  className="border-[#E7E5E4] text-[#78716C]"
                  disabled={clearingFavorecidos}
                >
                  Cancelar
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault()
                    if (clearFavorecidosConfirm.trim().toUpperCase() === CONFIRM_WORD) {
                      handleClearFavorecidos()
                    }
                  }}
                  disabled={
                    clearingFavorecidos ||
                    clearFavorecidosConfirm.trim().toUpperCase() !== CONFIRM_WORD
                  }
                  className="bg-[#DC2626] hover:bg-[#B91C1C] text-white"
                >
                  {clearingFavorecidos ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Limpando…
                    </span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <Trash2 className="w-4 h-4" /> Apagar Tudo
                    </span>
                  )}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/* Modal: Limpar Base de Dados de Insumos */}
          <AlertDialog
            open={clearOpen}
            onOpenChange={(o) => {
              setClearOpen(o)
              if (!o) {
                setClearConfirm('')
                setClearCounts(null)
              }
            }}
          >
            <AlertDialogContent className="bg-white border border-[#E7E5E4] max-w-md">
              <AlertDialogHeader>
                <AlertDialogTitle className="text-lg font-bold text-[#1C1917] flex items-center gap-2">
                  <AlertTriangle className="w-5 h-5 text-[#DC2626]" />
                  Limpar Base de Dados
                </AlertDialogTitle>
                <AlertDialogDescription className="text-sm text-[#78716C] space-y-3 text-left">
                  <span className="block">
                    Esta ação vai <strong className="text-[#DC2626]">
                      apagar permanentemente
                    </strong>{' '}
                    todos os registros das coleções de insumos:
                  </span>
                  <span className="block p-3 rounded-lg bg-[#FEE2E2] border border-[#FCA5A5] text-xs text-[#1C1917]">
                    • Todos os insumos da coleção <code className="font-mono">skus</code>
                    <br />• Todos os grupos da coleção <code className="font-mono">grupos</code>
                  </span>
                  <span className="block">
                    Esta operação não pode ser desfeita. Use-a apenas para fazer uma reimportação do
                    zero.
                  </span>
                  {clearCounts && (
                    <span className="block p-2 rounded bg-[#F0F7E8] border border-[#15803D]/30 text-xs text-[#15803D] font-medium">
                      Base limpa: {clearCounts.skus} insumos e {clearCounts.grupos} grupos
                      removidos.
                    </span>
                  )}
                  <span className="block">
                    Para confirmar, digite{' '}
                    <strong className="text-[#1C1917]">{CONFIRM_WORD}</strong> abaixo:
                  </span>
                </AlertDialogDescription>
              </AlertDialogHeader>
              <Input
                value={clearConfirm}
                onChange={(e) => setClearConfirm(e.target.value)}
                placeholder={`Digite ${CONFIRM_WORD}`}
                className="bg-[#FAFAF9] border-[#E7E5E4] font-mono uppercase"
                disabled={clearing}
              />
              <AlertDialogFooter>
                <AlertDialogCancel className="border-[#E7E5E4] text-[#78716C]" disabled={clearing}>
                  Cancelar
                </AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault()
                    if (clearConfirm.trim().toUpperCase() === CONFIRM_WORD) {
                      handleClearBase()
                    }
                  }}
                  disabled={clearing || clearConfirm.trim().toUpperCase() !== CONFIRM_WORD}
                  className="bg-[#DC2626] hover:bg-[#B91C1C] text-white"
                >
                  {clearing ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Limpando…
                    </span>
                  ) : (
                    <span className="flex items-center gap-2">
                      <Trash2 className="w-4 h-4" /> Apagar Tudo
                    </span>
                  )}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </TabsContent>

        <TabsContent value="nao-importados" className="mt-0">
          <ErrosImportacaoContent embedded={true} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
