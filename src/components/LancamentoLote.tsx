import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useId,
  Suspense,
  lazy,
} from 'react'
import { useSearchParams } from 'react-router-dom'
import ReactDOM from 'react-dom'
import { ParcelasEditor } from '@/components/lote/ParcelasEditor'
import { CustoMedioCell } from '@/components/lote/CustoMedioCell'
import { aplicarAncorasDeVencimento } from '@/lib/parcelas-vencimento'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Skeleton } from '@/components/ui/skeleton'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { RateioBloco } from './RateioBloco'
import { RecorrenciaSelect } from '@/components/RecorrenciaSelect'
import {
  validarPercentuaisRateio as validarSomaPercentuais,
  criarLancamentoRateio,
  FILIAIS_RATEIO_MAPEAMENTO,
  type FilialRateio,
} from '@/services/lancamentosRateio'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import {
  useCreateLancamento,
  useUpdateLancamento,
  useDeleteLancamento,
} from '@/hooks/use-lancamentos'
import {
  findPossibleDuplicates,
  invalidateSummaryCache,
  salvarLoteAtomico,
  type PossibleDuplicateMatch,
  type PossibleDuplicatePayload,
} from '@/services/lancamentos'
import { fetchPlanoContasForCompromissos, buildPlanoContaCaminho } from '@/services/compromissos'
import useRealtime from '@/hooks/use-realtime'
import { fetchFormasPgto } from '@/services/formas-pgto'
import type { FormaPgto } from '@/types/cadastros'
import type { PlanoContaItem } from '@/types/compromissos'
import type { RecordModel } from 'pocketbase'
import { ChevronDown, ChevronUp, Check, X } from 'lucide-react'

import {
  invalidateModalPlanoContasCache,
  subscribeModalPlanoContasInvalidation,
} from '@/lib/cache-invalidations'
export { invalidateModalPlanoContasCache }

// Cache em memória compartilhado do plano de contas para o modal de lançamentos (TTL reduzido para 60s)
let modalPlanoContasCache: { items: RecordModel[]; timestamp: number } | null = null
const MODAL_PLANO_CACHE_TTL = 60 * 1000 // 60 segundos

// Inscreve a limpeza do cache local no centralizador de invalidações
subscribeModalPlanoContasInvalidation(() => {
  modalPlanoContasCache = null
})

// Invalidações de cache por favorecido vivem em módulo folha (quebra o ciclo
// de importação LancamentoLote ↔ pages/Favorecidos). Re-exports de compatibilidade.
export {
  invalidateFavorecidoFormaCache,
  invalidateFavorecidoFilialCache,
} from '@/lib/favorecido-cache'
import {
  invalidateFavorecidoFilialCache,
  setGlobalFavorecidoFormaCache,
  clearGlobalFavorecidoFormaCacheIfCurrent,
  favorecidoFilialCache,
  type FavorecidoFormaCacheEntry,
} from '@/lib/favorecido-cache'

async function fetchLastFilialByFavorecido(favorecidoId: string): Promise<string | null> {
  if (!favorecidoId) return null
  if (favorecidoFilialCache.has(favorecidoId)) {
    return favorecidoFilialCache.get(favorecidoId) ?? null
  }
  try {
    const res = await pb.collection('lancamentos').getList(1, 1, {
      filter: `favorecido = "${favorecidoId}" && filial != ""`,
      sort: '-created',
      requestKey: null,
    })
    const filial = res.items[0]?.filial ? String(res.items[0].filial).trim() : null
    favorecidoFilialCache.set(favorecidoId, filial)
    return filial
  } catch {
    return null
  }
}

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

/**
 * Regra 4: Fallback de filial por histórico buscando termos do favorecido na descrição de lançamentos.
 * Deriva os termos do favorecido resolvido (nome e/ou razao_social, primeiros tokens significativos >= 4 letras).
 * Executa UMA consulta em lancamentos com filtro OR (~), sort -created, pegando o primeiro com filial preenchida.
 */
async function fetchLastFilialByFavorecidoDescricao(
  favorecidoRecord: { nome?: string; razao_social?: string } | null,
): Promise<string | null> {
  if (!favorecidoRecord) return null
  const stopwords = new Set([
    'LTDA',
    'EIRELI',
    'S.A.',
    'S/A',
    'SA',
    'ME',
    'EPP',
    'DISTRIBUICAO',
    'DISTRIBUIDORA',
    'SERVICOS',
    'COMERCIO',
    'BRASIL',
    'METROPOLITANA',
    'PAULO',
    'SAO',
    'CIA',
    'COMPANHIA',
  ])

  const rawFull = `${favorecidoRecord.nome || ''} ${favorecidoRecord.razao_social || ''}`
  const tokens = rawFull
    .split(/[^A-Za-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4 && !stopwords.has(t.toUpperCase()))

  // Pega os primeiros tokens únicos significativos (máximo 3 para não estourar filtro)
  const uniqueTokens: string[] = []
  for (const t of tokens) {
    const tNorm = t.toLowerCase()
    if (!uniqueTokens.some((u) => u.toLowerCase() === tNorm)) {
      uniqueTokens.push(t)
    }
    if (uniqueTokens.length >= 3) break
  }

  if (uniqueTokens.length === 0) return null

  const orFilters = uniqueTokens.map((t) => `descricao ~ "${t.replace(/"/g, '\\"')}"`).join(' || ')
  const finalFilter = `filial != "" && (${orFilters})`

  try {
    const res = await pb.collection('lancamentos').getList(1, 1, {
      filter: finalFilter,
      sort: '-created',
      requestKey: null,
    })
    return res.items[0]?.filial ? String(res.items[0].filial).trim() : null
  } catch (err) {
    console.warn('[LancamentoLote] Erro ao buscar filial por termos na descrição:', err)
    return null
  }
}

async function getCachedPlanoContasModal(forceRefresh = false): Promise<RecordModel[]> {
  const now = Date.now()

  // Se não foi forçado e o cache existe e ainda não venceu o TTL, verifica se houve alguma atualização recente no plano de contas
  if (
    !forceRefresh &&
    modalPlanoContasCache &&
    now - modalPlanoContasCache.timestamp < MODAL_PLANO_CACHE_TTL &&
    modalPlanoContasCache.items.length > 0
  ) {
    let isStale = false
    try {
      const recentList = await pb.collection('plano_contas_itens').getList<RecordModel>(1, 1, {
        sort: '-updated',
        fields: 'id,updated',
        requestKey: null,
      })
      if (recentList.items.length > 0 && recentList.items[0].updated) {
        const lastUpdatedMs = new Date(recentList.items[0].updated).getTime()
        if (!isNaN(lastUpdatedMs) && lastUpdatedMs > modalPlanoContasCache.timestamp) {
          isStale = true
        }
      }
    } catch (checkErr) {
      // Se falhar a verificação de frescura, degrada silenciosamente para o cache em memória existente
      console.warn(
        '[LancamentoLote] Falha ao verificar frescura do cache do plano de contas:',
        checkErr,
      )
    }

    if (!isStale) {
      return modalPlanoContasCache.items
    }
  }

  let records: RecordModel[] = []
  try {
    // 13/11/2026 — `expand` REMOVIDO. Media 160-470ms por chamada contra 80-90ms
    // sem ele, e NADA que ele trazia era usado:
    //   · conta_pai.nome → já resolvido por `recordsById` no legend abaixo
    //   · unidade_padrao → `unidade_padrao_sigla`/`_nome` são GRAVADOS no mapa e
    //                      nunca LIDOS (medido no bundle: 1 ocorrência cada,
    //                      ambas no próprio map.set)
    records = await pb.collection('plano_contas_itens').getFullList<RecordModel>({
      filter: 'ativo = true',
      sort: 'codigo',
      requestKey: null,
    })
  } catch (semExpandErr) {
    console.warn('[LancamentoLote] Erro ao buscar itens do plano de contas:', semExpandErr)
    records = []
  }
  modalPlanoContasCache = { items: records, timestamp: now }
  return records
}
import {
  FILIAIS,
  type LancamentoFiliais,
  type TipoLancamento,
  type LancamentoCreate,
  type LancamentoUpdate,
} from '@/types/lancamentos'
import {
  Plus,
  Trash2,
  Loader2,
  Info,
  Upload,
  Copy,
  FileText,
  Pencil,
  Lock,
  Image as ImageIcon,
  AlertTriangle,
  CheckCircle2,
  UserCheck,
} from 'lucide-react'
// FavorecidoDialog carregado SOB DEMANDA (lazy): remove o último import estático
// LancamentoLote → pages/Favorecidos (página inteira de 168KB dentro do chunk de
// /lancamentos), elimina qualquer ciclo residual de inicialização entre os módulos
// e separa o chunk no build. A movimentação física do diálogo para um arquivo
// próprio é inviável aqui (Favorecidos.tsx excede o limite de escrita das
// ferramentas — já documentado). Comportamento do diálogo inalterado.
const FavorecidoDialogImpl = lazy(() =>
  import('@/pages/Favorecidos').then((m) => ({ default: m.FavorecidoDialog })),
)

/** Envolve o diálogo em Suspense mantendo o mesmo nome/ponto de uso de antes. */
export function FavorecidoDialog(props: React.ComponentProps<typeof FavorecidoDialogImpl>) {
  return (
    <Suspense fallback={null}>
      <FavorecidoDialogImpl {...props} />
    </Suspense>
  )
}
import { favorecidosService } from '@/services/favorecidos'
import * as tiposFavorecidoService from '@/services/tiposFavorecido'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import { avaliarDataAtipica } from '@/lib/data-atipica'
import { conferirPayloadsContraGrade, mensagemDivergenciaParcelas } from '@/lib/parcelamento-guard'
import {
  addMonthsClamped,
  calculateCreditCardVencimento,
  calculateCreditCardParcelaVencimento,
  recalculateFollowingInstallments,
  calculateInstallmentCascade,
  type RawContaPagamentoItem,
  type InstallmentCascadeParams,
  type InstallmentLineInput,
  type ComputedParcela,
} from '@/lib/cartao-vencimento'
export {
  addMonthsClamped,
  calculateCreditCardVencimento,
  calculateCreditCardParcelaVencimento,
  recalculateFollowingInstallments,
  calculateInstallmentCascade,
  type RawContaPagamentoItem,
  type InstallmentCascadeParams,
  type InstallmentLineInput,
  type ComputedParcela,
}
import type { Favorecido, FavorecidoCreateInput } from '@/types/favorecidos'
import type { TipoFavorecido } from '@/types/tiposFavorecido'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from '@/components/ui/alert-dialog'
import { ToastAction } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

export interface ComboboxOption {
  value: string
  label: string
  sublabel?: string
  searchText?: string
  color?: string
  badge?: string
}

export interface LancamentoLoteProps {
  open: boolean
  onClose: () => void
  editLoteId: string | null
  duplicateLoteId?: string | null
  editSeriesId?: string | null
  editSeriesFrom?: string | null
  autoImport?: 'xml' | 'pdf'
  defaultTipoLancamento?: string
  defaultFavorecidoId?: string
  defaultPlanoContaId?: string
  defaultDescricao?: string
  defaultValor?: number
  defaultVencimento?: string
  compromissoId?: string
  onSavedCompromisso?: () => void
}

export interface GridLine {
  id: string
  conta: string // plano_contas_itens id
  /**
   * Item de estoque vinculado à linha (SKU ou Produto).
   *
   * CORREÇÃO 12/11/2026: a linha só carregava `conta` e o vínculo ao item se
   * perdia. Ao escolher a conta, o código buscava o SKU correspondente apenas
   * para pré-preencher Unidade e Qtd — e depois descartava o id. O lançamento
   * era gravado com `conta` correta e `sku` vazio, então o motor de estoque e
   * o Kardex não tinham o que baixar (caso NF 19652 / Caixa de Pizza 35cm).
   */
  sku?: string // skus.id (quando a conta aponta para um insumo)
  produto?: string // produtos.id (quando a conta aponta para um produto)
  favorecido?: string // opcional por linha (fornecedores id)
  qtd: number | string
  unidade_medida: string // unidades_medida id
  peso_total: string // formatted string with 3 decimal places e.g. "1,234" or "1.234,567"
  peso_total_num: number // underlying raw numeric value
  valor_total: string // formatted currency string typed by user e.g. "R$ 1.250,00"
  valor_total_num: number // underlying raw numeric value of $ Total input
  valor_peso_kg_num: number // calculated per-unit/per-kg cost
  /** Razão valor/peso GRAVADA no registro (campo `valor_peso_kg` da base).
   *  Não é o custo calculado da linha: é a chave que identifica o item entre as
   *  parcelas. Dois itens diferentes podem ter a MESMA descrição no mesmo lote
   *  (Giro Sicredi: amortização R$ 4.088,87 e juros R$ 1.706,88) e só esta
   *  razão os separa — o `valor` fatia, porque a última parcela arredonda. */
  valor_peso_kg_gravado?: number
  vencimento: string // ISO date string "yyyy-mm-dd" or empty ""
  vencimento_display: string // formatted display string "dd/mm/aaaa" or empty ""
  vencimento_auto: boolean // true if auto-calculated from credit card cycle
  manualEdited?: boolean // true if user manually edited Data Vcto for this line
  tipo_mov: string // 'Nao Gera XML' | 'Gera XML'
  /** APONTAMENTO DE RH (Fábio, 07/12/2026): a marca é por OCORRÊNCIA, como o
   *  Emitir XML. Só aparece quando o favorecido tem perfil. Aditiva: a linha
   *  continua no financeiro e passa a constar no livro de apontamentos. */
  aponta_folha?: boolean
  destino: string // auto-filled with header Filial on save
  descricao: string // histórico, max 200 chars
  validado?: boolean
  aguardando_aprovacao?: boolean
  origem_importacao?: string
  /** Índice da ocorrência quando a recorrência é "Mais de uma vez".
   *  Casa os itens da MESMA parcela (ex.: amortização + juros): permite
   *  editar/excluir o par junto e travar a parcela já paga. */
  parcelaAtual?: number | null
  /** Total de parcelas da série. */
  numParcelas?: number | null
  /** id do registro de origem na base (null em linha nova). */
  registroId?: string | null
  /** Mapa parcela → id do registro de origem (parcela 1 quando não parcelado). Liga cada
   *  par linha × parcela ao registro que ele substitui na gravação atômica (15/12/2026). */
  registrosPorParcela?: Record<number, string>
  /** true quando a PARCELA (não só a linha) está liquidada — o par trava junto. */
  parcelaLiquidada?: boolean
  ativo?: boolean
  // Metadados do XML para aprendizado de-para (Mudanças 3 e 4)
  codigo_xml?: string
  descricao_xml?: string
  fornecedor_id?: string
  unidade_xml?: string
  conta_aprendida?: boolean
}

interface HeaderState {
  favorecido: string
  data: string
  data_display: string
  documento: string
  filial: LancamentoFiliais | ''
  natureza: 'Debito' | 'Credito'
  tipo: string
  conta_pagamento: string
  recorrencia: 'Nao se repete' | 'Mais de uma vez' | 'Sempre'
  // Conditional for "Mais de uma vez"
  num_parcelas: string
  primeiro_vencimento: string
  intervalo_dias: string
  // Secondary row
  conciliado: boolean
  nf_assinada: boolean
  conferente_id: string
  codigo_barras: string
  transf_mogo: 'Pendente' | 'Confirmado' | 'Erro'
  aponta_folha?: boolean
  vencimento_lote: string // ISO date string "yyyy-mm-dd"
  vencimento_lote_display: string // "dd/mm/aaaa"
  parcelas_xml?: Array<{
    numero: string
    vencimento: string
    valor: number
  }>
}

function getTodayString(): string {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getFutureDateString(daysAhead: number): string {
  const d = new Date()
  d.setDate(d.getDate() + daysAhead)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function addDaysToDateString(baseDateStr: string, days: number): string {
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

function daysBetween(dateStrA: string, dateStrB: string): number {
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
function normalizeSearchText(str: string): string {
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
function matchesWordStart(text: string, search: string): boolean {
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
 * Custom accessible Combobox component built with plain React + Tailwind.
 * Supports:
 * - Dropdown opens on focus, all options visible, first highlighted
 * - Real-time case-insensitive substring search (label & searchText)
 * - Arrow navigation with wrapping
 * - Enter selects highlighted, closes dropdown, triggers onAutoAdvance if provided
 * - Escape closes and restores previous selection
 * - Tab with dropdown open selects highlighted and advances naturally
 * - Blur selects if typed text matches an option exactly, else restores previous value (never clears)
 * - Mouse click selects and retains input focus without auto-advance
 * - Compact grid mode with upward/downward flip detection
 * - ARIA: role="combobox", aria-expanded, aria-activedescendant, aria-controls, listbox with role="listbox", role="option"
 */
export interface SimpleComboboxProps {
  id?: string
  value: string
  onChange: (val: string) => void
  options: ComboboxOption[]
  placeholder?: string
  loading?: boolean
  loadingMessage?: string
  emptyStateMessage?: string // used when options array is empty (e.g. Conta de Pgto without Forma)
  noResultsMessage?: string // used when filter produces zero matches
  errorMessage?: string
  disabled?: boolean
  compact?: boolean
  className?: string
  triggerClassName?: string
  hasError?: boolean
  ariaLabel?: string
  onAutoAdvance?: () => void
  onSearchChange?: (text: string) => void
  onResetSearch?: () => void
  searchDebounceMs?: number
  clearable?: boolean
  tabIndex?: number
  flipUp?: boolean
  gridColumnWidth?: boolean
  isGridLine?: boolean
  autoOpenOnFocus?: boolean
  onPendingTextChange?: (text: string) => void
}

export const SimpleCombobox = React.forwardRef<HTMLInputElement, SimpleComboboxProps>(
  function SimpleCombobox(
    {
      id,
      value,
      onChange,
      options,
      placeholder = 'Selecione...',
      loading = false,
      loadingMessage = 'Carregando...',
      emptyStateMessage = 'Nenhuma opção disponível',
      noResultsMessage = 'Nenhum resultado',
      errorMessage,
      disabled = false,
      compact = false,
      className,
      triggerClassName,
      hasError = false,
      ariaLabel,
      onAutoAdvance,
      onSearchChange,
      onResetSearch,
      searchDebounceMs = 300,
      clearable = false,
      tabIndex = 0,
      flipUp = false,
      gridColumnWidth = false,
      isGridLine = false,
      autoOpenOnFocus = true,
      onPendingTextChange,
    },
    ref,
  ) {
    const generatedId = useId()
    const inputId = id || generatedId
    const listboxId = `${inputId}-listbox`

    const internalInputRef = useRef<HTMLInputElement | null>(null)
    const listboxRef = useRef<HTMLUListElement | null>(null)
    const containerRef = useRef<HTMLDivElement | null>(null)
    const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    // Merge forwarded ref and internal ref
    const setInputRef = useCallback(
      (node: HTMLInputElement | null) => {
        internalInputRef.current = node
        if (typeof ref === 'function') {
          ref(node)
        } else if (ref) {
          ;(ref as React.MutableRefObject<HTMLInputElement | null>).current = node
        }
      },
      [ref],
    )

    const [isOpen, setIsOpen] = useState(false)
    const [inputValue, setInputValue] = useState('')
    const [isTyping, setIsTyping] = useState(false)
    const [hasInteracted, setHasInteracted] = useState(false)
    const [highlightedIndex, setHighlightedIndex] = useState(0)
    const [openUpward, setOpenUpward] = useState(flipUp)
    const [portalCoords, setPortalCoords] = useState<{
      top: number | null
      bottom: number | null
      left: number
      width: number
      maxHeight: number
      placement: 'down' | 'up'
    } | null>(null)
    const dropdownContainerRef = useRef<HTMLDivElement | null>(null)

    // Find current selected option
    const selectedOption = useMemo(() => {
      if (!value) return null
      return options.find((o) => o.value === value) || null
    }, [options, value])

    // Filter valid options defensively: drop entries without value or label
    const validOptions = useMemo(() => {
      if (!Array.isArray(options)) return []
      return options.filter((o) =>
        Boolean(
          o &&
          typeof o.value === 'string' &&
          o.value.trim() !== '' &&
          typeof o.label === 'string' &&
          o.label.trim() !== '',
        ),
      )
    }, [options])

    // Substring search filtering with relevance ranking:
    // Matches at word start first (tier 0), then substring elsewhere (tier 1). Ties preserve initial order.
    const filteredOptions = useMemo(() => {
      if (!isTyping || !inputValue.trim()) {
        return validOptions
      }
      return filterAndRankOptions(validOptions, inputValue)
    }, [validOptions, inputValue, isTyping])

    // Ref to hold onPendingTextChange callback
    const onPendingTextChangeRef = useRef(onPendingTextChange)
    useEffect(() => {
      onPendingTextChangeRef.current = onPendingTextChange
    }, [onPendingTextChange])

    // Ref to hold the latest onSearchChange callback without triggering re-runs
    const onSearchChangeRef = useRef(onSearchChange)
    useEffect(() => {
      onSearchChangeRef.current = onSearchChange
    }, [onSearchChange])

    // Update display when value changes externally and user is not typing
    useEffect(() => {
      if (!isTyping) {
        setInputValue(selectedOption ? selectedOption.label : '')
      }
    }, [value, selectedOption, isTyping])

    // Notify parent about pending typed text if callback provided
    useEffect(() => {
      if (onPendingTextChange) {
        onPendingTextChange(isTyping ? inputValue : '')
      }
    }, [inputValue, isTyping, onPendingTextChange])

    // Debounced search callback for server-side searches (e.g. Fornecedores)
    useEffect(() => {
      if (!onSearchChangeRef.current || !isTyping) return
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
      }
      searchTimerRef.current = setTimeout(() => {
        if (onSearchChangeRef.current) {
          onSearchChangeRef.current(inputValue)
        }
      }, searchDebounceMs)
      return () => {
        if (searchTimerRef.current) {
          clearTimeout(searchTimerRef.current)
          searchTimerRef.current = null
        }
      }
    }, [inputValue, isTyping, searchDebounceMs])

    // Ensure highlighted index stays within bounds when filtered options change
    useEffect(() => {
      if (filteredOptions.length === 0) {
        setHighlightedIndex(-1)
      } else {
        setHighlightedIndex(0)
      }
    }, [filteredOptions])

    // Ref to track if highlight was triggered by keyboard navigation vs mouse hover
    const highlightTriggerRef = useRef<'keyboard' | 'mouse' | 'other'>('other')

    // Scroll highlighted item into view inside listbox ONLY when highlight came from keyboard
    useEffect(() => {
      if (!isOpen || highlightedIndex < 0 || !listboxRef.current) return
      if (highlightTriggerRef.current === 'mouse') {
        // Reset trigger and skip scrolling: mouse hover should visually highlight but NOT scroll
        highlightTriggerRef.current = 'other'
        return
      }
      highlightTriggerRef.current = 'other'
      const activeElement = listboxRef.current.children[highlightedIndex] as HTMLElement | undefined
      if (activeElement && typeof activeElement.scrollIntoView === 'function') {
        activeElement.scrollIntoView({ block: 'nearest' })
      }
    }, [highlightedIndex, isOpen])

    // Update portal coordinates for positioning relative to trigger
    const updatePortalPosition = useCallback(() => {
      const inputEl = internalInputRef.current || containerRef.current
      if (!inputEl) return
      const rect = inputEl.getBoundingClientRect()
      const dropdownMaxHeight = 320
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      // Abre para cima só quando o espaço abaixo do campo é realmente insuficiente (<120px) e acima há mais espaço.
      const openAbove = flipUp || (spaceBelow < 120 && spaceAbove > spaceBelow)

      let computedWidth = rect.width
      if (isGridLine) {
        // Width calculation: Math.max(rect.width, 250) for Item, rect.width for others (Unid, Gera XML)
        // When placeholder is "Selecionar item..." or ariaLabel includes "Item", or minWidth is large
        const isItemColumn =
          rect.width >= 180 || (ariaLabel && ariaLabel.toLowerCase().includes('item'))
        computedWidth = isItemColumn ? Math.max(rect.width, 250) : rect.width
      }

      // Ancoragem: abaixo do input usa `top`; acima usa `bottom` (colado na borda superior do input),
      // assim a caixa cresce para cima a partir do campo, sem depender de uma altura presumida.
      const availableSpace = Math.max(120, (openAbove ? spaceAbove : spaceBelow) - 12)
      setPortalCoords({
        top: openAbove ? null : rect.bottom + 4,
        bottom: openAbove ? window.innerHeight - rect.top + 4 : null,
        left: rect.left,
        width: computedWidth,
        maxHeight: Math.min(dropdownMaxHeight, availableSpace),
        placement: openAbove ? 'up' : 'down',
      })
    }, [isGridLine, ariaLabel, flipUp])

    // Flip detection (downward vs upward) for non-portal fallback
    const checkDropdownFlip = useCallback(() => {
      if (flipUp) {
        setOpenUpward(true)
        return
      }
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      const dropdownHeight = 320
      if (spaceBelow < dropdownHeight && spaceAbove > spaceBelow) {
        setOpenUpward(true)
      } else {
        setOpenUpward(false)
      }
    }, [flipUp])

    const openDropdown = useCallback(() => {
      if (disabled || errorMessage) return
      updatePortalPosition()
      if (!isGridLine) {
        checkDropdownFlip()
      }

      // Clear any pending debounce search timer so stale searches don't run
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
        searchTimerRef.current = null
      }

      // If server search was used, notify parent to reset search results to full list
      if (onResetSearch) {
        onResetSearch()
      }

      setIsOpen(true)
      setIsTyping(false)
      setHasInteracted(false)
      setInputValue(selectedOption ? selectedOption.label : '')

      // Highlight currently selected item if present, else 0
      const currIdx = selectedOption
        ? validOptions.findIndex((o) => o.value === selectedOption.value)
        : 0
      setHighlightedIndex(currIdx >= 0 ? currIdx : 0)
    }, [
      disabled,
      errorMessage,
      isGridLine,
      updatePortalPosition,
      checkDropdownFlip,
      selectedOption,
      validOptions,
      onResetSearch,
    ])
    const closeDropdown = useCallback(() => {
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
        searchTimerRef.current = null
      }
      setIsOpen(false)
      setIsTyping(false)
      setHasInteracted(false)
      setInputValue(selectedOption ? selectedOption.label : '')
      if (onPendingTextChangeRef.current) {
        onPendingTextChangeRef.current('')
      }
    }, [selectedOption])

    const selectOptionByIndex = useCallback(
      (idx: number, autoAdvance: boolean) => {
        const option = filteredOptions[idx]
        if (option) {
          onChange(option.value)
          setInputValue(option.label)
        }
        setIsOpen(false)
        setIsTyping(false)
        if (onPendingTextChangeRef.current) {
          onPendingTextChangeRef.current('')
        }
        if (autoAdvance && onAutoAdvance) {
          // Delay briefly to allow state updates to settle before focus moves
          setTimeout(() => {
            onAutoAdvance()
          }, 20)
        }
      },
      [filteredOptions, onChange, onAutoAdvance],
    )

    const handleFocus = useCallback(() => {
      if (!isOpen && autoOpenOnFocus) {
        openDropdown()
      }
      // Select all text on focus (both Tab and click) so typing immediately replaces/searches
      if (internalInputRef.current) {
        const inputEl = internalInputRef.current
        // Use requestAnimationFrame + immediate select to ensure reliable text selection
        inputEl.select()
        requestAnimationFrame(() => {
          if (inputEl === document.activeElement) {
            inputEl.select()
          }
        })
      }
    }, [isOpen, autoOpenOnFocus, openDropdown])

    const handleBlur = useCallback(
      (e: React.FocusEvent<HTMLInputElement>) => {
        // If relatedTarget is inside our own container, do not close yet (e.g. clicked an option or scrollbar)
        if (containerRef.current && containerRef.current.contains(e.relatedTarget as Node)) {
          return
        }

        // Blur behavior: if typed text matches an option exactly (case-insensitive), select it
        // Else restore previous value. NEVER clear the field on blur.
        if (isTyping) {
          const typed = inputValue.trim().toLowerCase()
          if (typed) {
            const exactMatch = validOptions.find(
              (o) =>
                o.label.trim().toLowerCase() === typed ||
                (o.searchText && o.searchText.trim().toLowerCase() === typed),
            )
            if (exactMatch) {
              onChange(exactMatch.value)
              setInputValue(exactMatch.label)
              setIsOpen(false)
              setIsTyping(false)
              if (onPendingTextChangeRef.current) {
                onPendingTextChangeRef.current('')
              }
              return
            }
          }
        }
        closeDropdown()
      },
      [isTyping, inputValue, validOptions, onChange, closeDropdown],
    )

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (disabled) return

        if (e.key === 'ArrowDown') {
          e.preventDefault()
          if (!isOpen) {
            highlightTriggerRef.current = 'keyboard'
            openDropdown()
            setHasInteracted(true)
            return
          }
          if (filteredOptions.length === 0) return
          setHasInteracted(true)
          highlightTriggerRef.current = 'keyboard'
          setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length)
          return
        }

        if (e.key === 'ArrowUp') {
          e.preventDefault()
          if (!isOpen) {
            highlightTriggerRef.current = 'keyboard'
            openDropdown()
            setHasInteracted(true)
            return
          }
          if (filteredOptions.length === 0) return
          setHasInteracted(true)
          highlightTriggerRef.current = 'keyboard'
          setHighlightedIndex(
            (prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length,
          )
          return
        }

        if (e.key === 'Enter') {
          if (isOpen && highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
            e.preventDefault()
            selectOptionByIndex(highlightedIndex, true)
          } else if (!isOpen) {
            // Dropdown closed -> enter advances
            if (onAutoAdvance) {
              e.preventDefault()
              onAutoAdvance()
            }
          }
          return
        }

        if (e.key === 'Tab') {
          if (
            isOpen &&
            hasInteracted &&
            highlightedIndex >= 0 &&
            highlightedIndex < filteredOptions.length
          ) {
            // Tab with dropdown open AND user actively interacted (typed or arrow keys): select highlighted and naturally advance
            const option = filteredOptions[highlightedIndex]
            if (option) {
              onChange(option.value)
              setInputValue(option.label)
            }
            setIsOpen(false)
            setIsTyping(false)
            setHasInteracted(false)
            // Allow default tab behavior to advance focus
          } else {
            // Merely passing through or non-interacted Tab: close dropdown without changing value, let focus advance naturally
            closeDropdown()
          }
          return
        }

        if (e.key === 'Escape') {
          e.preventDefault()
          closeDropdown()
          return
        }
      },
      [
        disabled,
        isOpen,
        filteredOptions,
        highlightedIndex,
        openDropdown,
        selectOptionByIndex,
        onAutoAdvance,
        onChange,
        closeDropdown,
      ],
    )

    const handleInputChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value
        setInputValue(val)
        if (onPendingTextChangeRef.current) {
          onPendingTextChangeRef.current(val)
        }
        setIsTyping(true)
        setHasInteracted(true)
        if (!isOpen) {
          updatePortalPosition()
          if (!isGridLine) {
            checkDropdownFlip()
          }
          setIsOpen(true)
        }
      },
      [isOpen, isGridLine, updatePortalPosition, checkDropdownFlip],
    )

    const handleOptionMouseDown = useCallback(
      (idx: number, e: React.MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        // Mouse click/mousedown on option: select and KEEP focus in the field
        selectOptionByIndex(idx, false)
        if (internalInputRef.current) {
          internalInputRef.current.focus()
        }
      },
      [selectOptionByIndex],
    )

    const handleClear = useCallback(
      (e: React.MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        onChange('')
        setInputValue('')
        setIsTyping(false)
        if (internalInputRef.current) {
          internalInputRef.current.focus()
        }
        openDropdown()
      },
      [onChange, openDropdown],
    )

    // Close when clicking outside; reposition on scroll and resize
    useEffect(() => {
      if (!isOpen) return

      const handleClickOutside = (event: MouseEvent) => {
        const targetNode = event.target as Node
        if (containerRef.current && containerRef.current.contains(targetNode)) {
          return
        }
        if (listboxRef.current && listboxRef.current.contains(targetNode)) {
          return
        }
        if (dropdownContainerRef.current && dropdownContainerRef.current.contains(targetNode)) {
          return
        }
        // Check if click target is inside any option or dropdown element
        if (
          targetNode instanceof Element &&
          (targetNode.closest('[role="listbox"]') ||
            targetNode.closest('[role="option"]') ||
            targetNode.closest('[data-simple-combobox-dropdown]'))
        ) {
          return
        }
        closeDropdown()
      }

      const handleScrollOrResize = () => {
        updatePortalPosition()
      }

      document.addEventListener('mousedown', handleClickOutside)

      // Listener de scroll e resize: reposiciona dropdown em vez de fechar
      window.addEventListener('resize', handleScrollOrResize)
      let scrollContainer: HTMLElement | null = null
      if (containerRef.current) {
        scrollContainer = (containerRef.current.closest('.overflow-x-auto') ||
          containerRef.current.closest('.overflow-y-auto')) as HTMLElement | null
        if (scrollContainer) {
          scrollContainer.addEventListener('scroll', handleScrollOrResize, { passive: true })
        }
        window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true })
      }

      return () => {
        document.removeEventListener('mousedown', handleClickOutside)
        window.removeEventListener('resize', handleScrollOrResize)
        if (scrollContainer) {
          scrollContainer.removeEventListener('scroll', handleScrollOrResize)
        }
        window.removeEventListener('scroll', handleScrollOrResize, { capture: true })
      }
    }, [isOpen, closeDropdown, updatePortalPosition])

    // Error state fallback to plain text input
    if (errorMessage) {
      return (
        <div className={cn('relative w-full', className)}>
          <Input
            id={inputId}
            ref={setInputRef}
            type="text"
            readOnly
            value={errorMessage}
            disabled={disabled}
            className={cn(
              'min-h-[44px] text-xs bg-red-50 text-red-700 border-red-300',
              triggerClassName,
            )}
            aria-label={ariaLabel || 'Erro ao carregar'}
          />
        </div>
      )
    }

    const activeDescendantId =
      isOpen && highlightedIndex >= 0 ? `${inputId}-option-${highlightedIndex}` : undefined

    return (
      <div ref={containerRef} className={cn('relative w-full text-stone-900', className)}>
        {/* Combobox Input Trigger */}
        <div className="relative w-full flex items-center">
          {/* Leading color dot if selected and not typing */}
          {!isTyping && selectedOption?.color && (
            <span
              className="absolute left-3 w-2.5 h-2.5 rounded-full shrink-0 pointer-events-none z-10"
              style={{ backgroundColor: selectedOption.color }}
              aria-hidden="true"
            />
          )}

          <input
            id={inputId}
            ref={setInputRef}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-haspopup="listbox"
            aria-controls={listboxId}
            aria-activedescendant={activeDescendantId}
            aria-autocomplete="list"
            aria-label={ariaLabel}
            tabIndex={tabIndex}
            disabled={disabled}
            placeholder={loading && !inputValue ? loadingMessage : placeholder}
            value={inputValue}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onClick={(e) => {
              if (!isOpen) {
                openDropdown()
              }
              // If user clicked into already focused input without selection, don't clobber cursor unless whole text was clicked
            }}
            autoComplete="off"
            spellCheck={false}
            className={cn(
              'w-full bg-white text-xs border border-stone-200 rounded-md transition-colors placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
              'focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary',
              compact ? 'h-9 px-2' : 'min-h-[44px] px-3',
              !isTyping && selectedOption?.color ? 'pl-8' : '',
              clearable && value ? 'pr-12' : 'pr-8',
              hasError && 'border-red-500 focus:ring-red-400 focus:border-red-500',
              disabled && 'bg-stone-100 text-stone-400 cursor-not-allowed',
              triggerClassName,
            )}
          />

          {/* Action buttons (Clear and Dropdown arrow) */}
          <div className="absolute right-2 flex items-center gap-1 pointer-events-none text-stone-400">
            {clearable && !disabled && value && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Limpar campo"
                onClick={handleClear}
                className="pointer-events-auto p-1 hover:text-stone-700 rounded transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <ChevronDown
              className={cn(
                'w-4 h-4 transition-transform duration-150',
                isOpen && 'rotate-180 text-primary',
              )}
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Dropdown Menu (Listbox) */}
        {isOpen &&
          !disabled &&
          (() => {
            const content = (
              <div
                ref={dropdownContainerRef}
                data-simple-combobox-dropdown="true"
                style={{
                  position: 'fixed',
                  top: portalCoords && portalCoords.top !== null ? portalCoords.top : 'auto',
                  bottom:
                    portalCoords && portalCoords.bottom !== null ? portalCoords.bottom : 'auto',
                  left: portalCoords ? portalCoords.left : 0,
                  width: portalCoords ? portalCoords.width : 'auto',
                  minWidth: portalCoords ? portalCoords.width : '100%',
                  zIndex: 9999,
                  backgroundColor: '#ffffff',
                  border: '1px solid #e7e5e4',
                  borderRadius: '0.375rem',
                  boxShadow:
                    '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)',
                  maxHeight: portalCoords ? `${portalCoords.maxHeight}px` : '320px',
                  overflowY: 'auto',
                  pointerEvents: 'auto',
                }}
                className={cn(
                  'bg-white border border-stone-200 rounded-md shadow-md overflow-hidden',
                  isGridLine ? '' : gridColumnWidth ? 'w-full min-w-full' : 'w-full',
                )}
                onMouseDown={(e) => {
                  // Prevent input blur when clicking inside dropdown background or scrollbar
                  e.preventDefault()
                }}
              >
                {loading ? (
                  <div className="p-3 text-xs text-stone-500 text-center flex items-center justify-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    <span>{loadingMessage}</span>
                  </div>
                ) : validOptions.length === 0 ? (
                  <div className="p-3 text-xs text-stone-400 text-center italic">
                    {emptyStateMessage}
                  </div>
                ) : filteredOptions.length === 0 ? (
                  <div className="p-3 text-xs text-stone-400 text-center italic">
                    {noResultsMessage}
                  </div>
                ) : (
                  <ul
                    id={listboxId}
                    ref={listboxRef}
                    role="listbox"
                    tabIndex={-1}
                    className="py-1 text-xs focus:outline-none bg-white"
                  >
                    {filteredOptions.map((opt, idx) => {
                      const isHighlighted = idx === highlightedIndex
                      const isSelected = opt.value === value

                      return (
                        <li
                          key={`${opt.value}-${idx}`}
                          id={`${inputId}-option-${idx}`}
                          role="option"
                          aria-selected={isSelected}
                          onMouseDown={(e) => handleOptionMouseDown(idx, e)}
                          onClick={(e) => {
                            // Prevent unneeded click processing since onMouseDown already handled selection
                            e.preventDefault()
                            e.stopPropagation()
                          }}
                          onMouseEnter={() => {
                            highlightTriggerRef.current = 'mouse'
                            setHighlightedIndex(idx)
                          }}
                          className={cn(
                            'flex items-center justify-between px-3 py-2 cursor-pointer select-none transition-colors min-h-[38px]',
                            isHighlighted
                              ? 'bg-orange-50 text-orange-950 font-medium'
                              : 'text-stone-700 hover:bg-stone-50',
                            isSelected && !isHighlighted && 'bg-stone-50/70 font-semibold',
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0 pr-2">
                            {opt.color && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: opt.color }}
                                aria-hidden="true"
                              />
                            )}
                            <div className="truncate">
                              <span className="truncate">{opt.label}</span>
                              {opt.sublabel && (
                                <span className="block text-[10px] text-stone-400 truncate font-normal">
                                  {opt.sublabel}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {opt.badge && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-stone-100 text-stone-600 font-normal">
                                {opt.badge}
                              </span>
                            )}
                            {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )

            if (typeof document !== 'undefined') {
              return ReactDOM.createPortal(content, document.body)
            }
            return content
          })()}
      </div>
    )
  },
)
SimpleCombobox.displayName = 'SimpleCombobox'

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

function createEmptyGridLine(): GridLine {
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

function getInitialHeaderState(initialVencimento?: string): HeaderState {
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
    const matched =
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
    targetFilialRecord =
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
  const targetFilial =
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

export function LancamentoLote({
  open,
  onClose,
  editLoteId,
  duplicateLoteId,
  editSeriesId,
  editSeriesFrom,
  autoImport,
  defaultTipoLancamento,
  defaultFavorecidoId,
  defaultPlanoContaId,
  defaultDescricao,
  defaultValor,
  defaultVencimento,
  compromissoId,
  onSavedCompromisso,
}: LancamentoLoteProps) {
  const [searchParams] = useSearchParams()
  const useEditorV2 = searchParams.get('parcelas') === 'v2'

  const [header, setHeader] = useState<HeaderState>(() => getInitialHeaderState(defaultVencimento))
  const [lines, setLines] = useState<GridLine[]>([createEmptyGridLine()])
  const [favorecidoMode, setFavorecidoMode] = useState<'unico' | 'multiplos'>('unico')
  const [headerErrors, setHeaderErrors] = useState<Record<string, string>>({})
  const [lineErrors, setLineErrors] = useState<Record<string, Record<string, string>>>({})
  const [informacoesAdicionaisOpen, setInformacoesAdicionaisOpen] = useState<boolean>(false)

  // Rateio controlado
  const [rateioAtivo, setRateioAtivo] = useState<boolean>(false)

  // ESPELHO do Qtd/Peso (Fábio, 15/11/2026) — cache de SKUs com o FCCE e a
  // unidade de consumo, para a grade mostrar `120 Unid = 5,400 Kg` ao lado do
  // campo. A conta do plano só guarda origem_id; esses dois campos vivem no SKU.
  const skuEspelhoRef = useRef<
    Map<string, { fator_conversao_compra: number | null; unidade_consumo: string | null }>
  >(new Map())

  useEffect(() => {
    if (!open) return
    let vivo = true
    void (async () => {
      try {
        const lista = await pb.collection('skus').getFullList({
          filter: 'ativo = true',
          fields: 'id,fator_conversao_compra,unidade_consumo',
          requestKey: null,
        })
        if (!vivo) return
        const m = new Map<
          string,
          { fator_conversao_compra: number | null; unidade_consumo: string | null }
        >()
        for (const s of lista) {
          m.set(String(s.id), {
            fator_conversao_compra:
              typeof s.fator_conversao_compra === 'number' ? s.fator_conversao_compra : null,
            unidade_consumo: s.unidade_consumo ? String(s.unidade_consumo) : null,
          })
        }
        skuEspelhoRef.current = m
      } catch (err) {
        console.warn('[LancamentoLote] espelho: falha ao carregar SKUs:', err)
      }
    })()
    return () => {
      vivo = false
    }
  }, [open])
  const [rateioPercentuais, setRateioPercentuais] = useState<Record<string, number>>({})
  const [isRateioParcelaEdit, setIsRateioParcelaEdit] = useState<boolean>(false)
  // Hospedeiro do quadro de parcelas na coluna da esquerda, ao lado do rateio.
  // O bloco continua declarado no painel, mas é renderizado neste nó via portal.
  const [parcelasHost, setParcelasHost] = useState<HTMLDivElement | null>(null)
  // Host da grade de parcelas NA EDIÇÃO (10/12/2026).
  // Na criação o card vai para `parcelasHost` (dentro do bloco de rateio).
  // Na edição esse bloco não existe, então o host precisa de um ref próprio:
  // usar o MESMO setter nos dois lugares fazia o React alternar entre dois
  // elementos (um de 5px e outro com o card) e a grade nunca aparecia.
  const [parcelasHostEdicao, setParcelasHostEdicao] = useState<HTMLDivElement | null>(null)
  // 13/11/2026 — dois blocos que empurravam a grade saem da coluna esquerda e passam
  // a viver no espaço morto abaixo de "Resumo do Lançamento" (277 x 329px).
  // Nada do cabeçalho muda: os 8 campos seguem em uma linha, com as larguras originais.
  const [conferenciaHost, setConferenciaHost] = useState<HTMLDivElement | null>(null)
  const [parcelasCamposHost, setParcelasCamposHost] = useState<HTMLDivElement | null>(null)

  // LOTE RATEADO É SOMENTE LEITURA (Fábio, 16/11/2026).
  //
  // Um lote rateado é um MESTRE com o valor total + FILHOS com as partes por
  // filial. Editar pela tela comum apaga e recria os filhos SEM
  // `origem_rateio`, e o mestre continua ativo com o total — o valor DOBRA.
  // Provado: rateio de R$ 100 terminou com R$ 200 ativos.
  //
  // Rateio é decisão de ORIGEM: para alterar, exclua e refaça.
  const [loteRateado, setLoteRateado] = useState(false)

  // Estado para indicar feedback visual de erro na expressão (shake/borda vermelha por 300ms)
  // Chave: `${lineId}_peso` ou `${lineId}_valor_total`
  const [expressionErrors, setExpressionErrors] = useState<Record<string, boolean>>({})

  const triggerExpressionError = useCallback((key: string) => {
    setExpressionErrors((prev) => ({ ...prev, [key]: true }))
    setTimeout(() => {
      setExpressionErrors((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    }, 300)
  }, [])

  // Options states
  const [formasPgto, setFormasPgto] = useState<FormaPgto[]>([])
  const [loadingFormasPgto, setLoadingFormasPgto] = useState<boolean>(false)
  const [formasPgtoError, setFormasPgtoError] = useState<boolean>(false)

  const [favorecidosOptions, setFavorecidosOptions] = useState<ComboboxOption[]>([])
  const defaultFavorecidosOptionsRef = useRef<ComboboxOption[]>([])
  const [loadingFavorecidos, setLoadingFavorecidos] = useState<boolean>(false)
  const [favorecidosTotalCount, setFavorecidosTotalCount] = useState<number>(0)
  const [extraFavorecidoOption, setExtraFavorecidoOption] = useState<ComboboxOption | null>(null)
  const [extraLineFavorecidoOptions, setExtraLineFavorecidoOptions] = useState<
    Map<string, ComboboxOption>
  >(new Map())
  const knownFavorecidosRef = useRef<Map<string, ComboboxOption>>(new Map())
  const fetchingFavorecidoIdsRef = useRef<Set<string>>(new Set())

  // Favorecido inline dialog state
  const [favorecidoDialogOpen, setFavorecidoDialogOpen] = useState<boolean>(false)
  const [favorecidoDialogMode, setFavorecidoDialogMode] = useState<'create' | 'edit'>('create')
  const [favorecidoEditingRecord, setFavorecidoEditingRecord] = useState<Favorecido | null>(null)
  const [favorecidoDialogTargetField, setFavorecidoDialogTargetField] = useState<'header' | string>(
    'header',
  )
  const [favorecidoIsSubmitting, setFavorecidoIsSubmitting] = useState<boolean>(false)
  const [favorecidoIsLoadingRecord, setFavorecidoIsLoadingRecord] = useState<boolean>(false)
  const [tiposFavorecidoList, setTiposFavorecidoList] = useState<TipoFavorecido[]>([])
  const tiposFavorecidoMap = useMemo(() => {
    const map = new Map<string, TipoFavorecido>()
    for (const t of tiposFavorecidoList) {
      if (t && t.id) {
        map.set(t.id, t)
      }
    }
    return map
  }, [tiposFavorecidoList])

  const [rawContasPagamento, setRawContasPagamento] = useState<
    Array<{
      id: string
      nome: string
      tipo: string
      dia_vencimento?: number
      dia_fechamento?: number
      filiais?: string[]
    }>
  >([])
  const [loadingContasPagamento, setLoadingContasPagamento] = useState<boolean>(false)
  const [extraContaPagamentoOption, setExtraContaPagamentoOption] = useState<ComboboxOption | null>(
    null,
  )

  const [conferentesOptions, setConferentesOptions] = useState<ComboboxOption[]>([])
  const [loadingConferentes, setLoadingConferentes] = useState<boolean>(false)
  const [extraConferenteOption, setExtraConferenteOption] = useState<ComboboxOption | null>(null)

  const [filiaisOptions, setFiliaisOptions] = useState<string[]>([...FILIAIS])
  const [rawFiliais, setRawFiliais] = useState<
    Array<{
      id: string
      nome: string
      conta_padrao?: string
      cor_identificacao?: string
    }>
  >([])
  const [loadingFiliais, setLoadingFiliais] = useState<boolean>(false)

  const resolveFilialIdFromLabel = useCallback(
    (label: string | null | undefined): string | null => {
      if (!label) return null
      const trimmed = label.trim()
      if (!trimmed) return null

      // PASSO 2: ANTES de qualquer comparação de nome, consultar o novo mapeamento rótulo->nome oficial.
      // Quando o rótulo está mapeado, resolver o id buscando o NOME OFICIAL exato na coleção de filiais.
      // PASSO 3: O resolver NUNCA resolve por correspondência parcial ou por prefixo de nome.
      // Se o nome oficial mapeado não existir na coleção, retornar null (vazio) em vez de adivinhar filial parecida.
      const nomeOficialMapeado = FILIAIS_RATEIO_MAPEAMENTO[trimmed as FilialRateio]
      if (nomeOficialMapeado) {
        const hitOficial = rawFiliais.find((f) => f.nome === nomeOficialMapeado)
        return hitOficial?.id ?? null
      }

      // Fallback atual quando o rótulo não estiver no mapeamento:
      // id cru, nome exato, nome case/trim-insensitive, nome normalizado
      const norm = (s: string) =>
        s
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
      const target = norm(trimmed)
      const hit = rawFiliais.find(
        (f) =>
          f.id === trimmed ||
          f.nome === trimmed ||
          f.nome.toLowerCase().trim() === trimmed.toLowerCase() ||
          norm(f.nome) === target,
      )
      return hit?.id ?? null
    },
    [rawFiliais],
  )

  const [unidadesMedidaOptions, setUnidadesMedidaOptions] = useState<ComboboxOption[]>([])
  const [loadingUnidadesMedida, setLoadingUnidadesMedida] = useState<boolean>(false)

  const [planoContasOptions, setPlanoContasOptions] = useState<ComboboxOption[]>([])
  const [loadingPlanoContas, setLoadingPlanoContas] = useState<boolean>(false)
  const [planoContasMap, setPlanoContasMap] = useState<
    Map<
      string,
      {
        nome: string
        codigo: number
        unidade_padrao?: string
        unidade_padrao_sigla?: string
        unidade_padrao_nome?: string
        secao?: string
        origem_tipo?: string
        origem_id?: string
        habilita_recorrencia: boolean
        habilita_lancamentos?: boolean | null
        apura_custo_medio?: boolean
        comportamento_item?: string | null
      }
    >
  >(new Map())

  // Cache favorecidoId -> ids de planos_contas
  // Estrutura do Map: favorecidoId => { status: 'loading' | 'loaded' | 'error', ids: string[] }
  const [favorecidoPlanosCache, setFavorecidoPlanosCache] = useState<
    Map<string, { status: 'loading' | 'loaded' | 'error'; ids: string[] }>
  >(new Map())
  const favorecidoPlanosCacheRef = useRef<
    Map<string, { status: 'loading' | 'loaded' | 'error'; ids: string[] }>
  >(new Map())
  useEffect(() => {
    favorecidoPlanosCacheRef.current = favorecidoPlanosCache
  }, [favorecidoPlanosCache])

  // Cache favorecidoId -> forma padrão (meio_pagamento_padrao)
  const favorecidoFormaCache = useRef<Map<string, FavorecidoFormaCacheEntry>>(new Map())

  useEffect(() => {
    setGlobalFavorecidoFormaCache(favorecidoFormaCache.current)
    return () => {
      clearGlobalFavorecidoFormaCacheIfCurrent(favorecidoFormaCache.current)
    }
  }, [])

  const invalidateLocalFavorecidoFormaCache = useCallback((favorecidoId?: string) => {
    if (favorecidoId) {
      favorecidoFormaCache.current.delete(favorecidoId)
    } else {
      favorecidoFormaCache.current.clear()
    }
  }, [])

  const formasPgtoRef = useRef<FormaPgto[]>([])
  useEffect(() => {
    formasPgtoRef.current = formasPgto
  }, [formasPgto])

  const fetchFavorecidoFormaPgto = useCallback(
    async (favorecidoId: string, target: 'header' | { lineId: string }): Promise<string | null> => {
      const id = (favorecidoId || '').trim()
      if (!id) return null

      // Se o usuário já interagiu manualmente com o campo Forma de Pgto, NÃO sobrescrever
      if (target === 'header' && userInteractedTipoRef.current) {
        return null
      }

      const cached = favorecidoFormaCache.current.get(id)
      if (cached && cached.status === 'loaded') {
        if (cached.formaNome) {
          if (target === 'header' && !userInteractedTipoRef.current) {
            setHeader((prev) => ({ ...prev, tipo: cached.formaNome! }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.tipo
              return copy
            })
          }
        }
        return cached.formaNome
      }

      favorecidoFormaCache.current.set(id, {
        formaPgtoId: cached?.formaPgtoId ?? null,
        formaNome: cached?.formaNome ?? null,
        status: 'loading',
      })

      try {
        const rec = await pb.collection('fornecedores').getOne(id, {
          fields: 'id,meio_pagamento_padrao',
          requestKey: null,
        })
        const meioPagamentoPadrao = rec?.meio_pagamento_padrao
          ? extractRelationId(rec.meio_pagamento_padrao)
          : null

        let resolvedNome: string | null = null
        if (meioPagamentoPadrao) {
          let list = formasPgtoRef.current
          if (!list || list.length === 0) {
            try {
              const fetched = await fetchFormasPgto()
              if (Array.isArray(fetched)) {
                list = fetched.filter((f) => f.ativo !== false)
                formasPgtoRef.current = list
              }
            } catch {
              // fallback
            }
          }
          const match = list.find((f) => f.id === meioPagamentoPadrao)
          if (match && match.nome) {
            resolvedNome = match.nome
          }
        }

        favorecidoFormaCache.current.set(id, {
          formaPgtoId: meioPagamentoPadrao,
          formaNome: resolvedNome,
          status: 'loaded',
        })

        if (resolvedNome) {
          if (target === 'header' && !userInteractedTipoRef.current) {
            setHeader((prev) => ({ ...prev, tipo: resolvedNome! }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.tipo
              return copy
            })
          }
        }

        return resolvedNome
      } catch (err) {
        console.warn('[LancamentoLote] Erro ao buscar forma padrão do favorecido:', id, err)
        favorecidoFormaCache.current.set(id, {
          formaPgtoId: cached?.formaPgtoId ?? null,
          formaNome: cached?.formaNome ?? null,
          status: 'error',
        })
        toast({
          variant: 'destructive',
          title: 'Não foi possível carregar as formas de pagamento',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => fetchFavorecidoFormaPgto(id, target)}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
        return null
      }
    },
    [],
  )

  const fetchFavorecidoPlanosContas = useCallback(async (favorecidoId: string) => {
    const id = (favorecidoId || '').trim()
    if (!id) return

    setFavorecidoPlanosCache((prev) => {
      const existing = prev.get(id)
      const next = new Map(prev)
      next.set(id, {
        status: 'loading',
        ids: existing?.ids ?? [],
      })
      return next
    })

    try {
      const rec = await pb.collection('fornecedores').getOne(id, {
        fields: 'id,planos_contas',
        requestKey: null,
      })
      const planosContas = Array.isArray(rec.planos_contas) ? rec.planos_contas : []
      setFavorecidoPlanosCache((prev) => {
        const next = new Map(prev)
        next.set(id, {
          status: 'loaded',
          ids: planosContas,
        })
        return next
      })
    } catch (err) {
      console.warn('[LancamentoLote] Erro ao buscar planos_contas do favorecido:', id, err)
      setFavorecidoPlanosCache((prev) => {
        const existing = prev.get(id)
        const next = new Map(prev)
        next.set(id, {
          status: 'error',
          ids: existing?.ids ?? [],
        })
        return next
      })
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar as contas do favorecido',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => fetchFavorecidoPlanosContas(id)}>
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [])

  // Realtime subscription na coleção plano_contas_itens: qualquer evento de create/update/delete invalida/zera o cache imediatamente
  useRealtime(
    'plano_contas_itens',
    useCallback(() => {
      invalidateModalPlanoContasCache()
      if (open) {
        // Se o modal estiver aberto no momento, recarrega as opções de contas na hora
        loadOptions()
      }
    }, [open]),
  )

  // Loading states
  const [loadingEditData, setLoadingEditData] = useState<boolean>(false)
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [isVctoLoteAuto, setIsVctoLoteAuto] = useState<boolean>(false)
  const [isSeriesEmpty, setIsSeriesEmpty] = useState<boolean>(false)
  const [isLiquidado, setIsLiquidado] = useState<boolean>(false)

  // Draft state (aguardando_aprovacao = true / origem_importacao = "importacao-automatica-nfe")
  const [isDraftEdit, setIsDraftEdit] = useState<boolean>(false)
  const [draftSummary, setDraftSummary] = useState<{
    documento: string
    data: string
    chave_acesso: string
    valor: number
  } | null>(null)
  const draftOrigemImportacaoRef = useRef<string | null>(null)

  // Track existing IDs for edit mode replacement
  const existingRecordIdsRef = useRef<string[]>([])
  // FASE 1 (Fábio, 16/11/2026) — GUARDA DO LOTE SUJO.
  // Guarda se o lote em edição trouxe registros com naturezas OPOSTAS (crédito +
  // débito) ou mais de um registro para o mesmo fato. O Fábio proibiu: "as duas
  // ocorrências não podem estar juntas em um movimento — um é Crédito e outro é
  // Débito, e quando agrupadas conflitam com a Natureza do lançamento".
  // Com o filtro `ativo = true` na carga, a faxina resolve o caso dos inativos;
  // esta guarda cobre o que sobra: lote legítimo-mas-misto (ex.: venda + desconto
  // de funcionário empilhados antes do fix de 14/11).
  const loteNaturezaMistaRef = useRef<boolean>(false)
  // Mapeia os registros originais carregados para edição (id -> { conta }) para preservação cirúrgica no delete
  const existingRecordsMapRef = useRef<Map<string, { conta: string }>>(new Map())
  // RETRY IDEMPOTENTE (Fábio, 21/11/2026) — IDs criados na tentativa corrente.
  // O toast de falha de exclusão oferece "Tentar novamente", que chama
  // `commitPayloads` outra vez com a MESMA lista. Sem esta guarda, a segunda
  // passada recriaria os registros e a nota dobraria de novo. Zerado a cada
  // nova tentativa que NÃO seja repetição da mesma lista.
  const commitCreatedIdsRef = useRef<string[]>([])
  // Armazena o estado de liquidação original e lote_id dos registros carregados para edição
  const originalRecordsMapRef = useRef<
    Map<
      string,
      {
        liquidado?: boolean
        data_liquidacao?: string | null
        conta_liquidacao?: string | null
        valor_liquidacao?: number | null
        tipo_origem?: string | null
        lote_id?: string | null
        is_rateio_master?: boolean
        valor?: number | null
        vencimento?: string | null
        data_competencia?: string | null
      }
    >
  >(new Map())
  // Armazena registro mestre de rateio pré-existente (se houver) para preservação de vínculos na edição
  const existingRateioMasterRecordRef = useRef<Record<string, unknown> | null>(null)
  // GRAVAÇÃO ATÔMICA (15/12/2026): true quando a abertura não consegue ligar cada par
  // linha × parcela a UM registro (dois registros na mesma posição, ou lote parcelado aberto
  // registro a registro). Aí o salvamento segue pelo caminho antigo.
  const mapaRegistrosAmbiguoRef = useRef(false)
  const existingRecorrenciaIdRef = useRef<string | null>(null)
  // Armazena IDs originais de cada linha para o modo de série (update sequencial por id)
  const seriesLineIdsMapRef = useRef<Map<string, string>>(new Map())
  // Favorecido gravado de cada registro original carregado (id do registro original -> favorecido do registro)
  const originalFavorecidoByRecordIdRef = useRef<Map<string, string>>(new Map())
  const currentLoteIdRef = useRef<string>('')
  const userInteractedTipoRef = useRef<boolean>(false)
  const userInteractedFilialRef = useRef<boolean>(false)
  // Marca se a conta de pagamento atual foi posta AUTOMATICAMENTE por mim (herança
  // da conta padrão). Só nesse caso a troca de forma pode substituí-la: conta
  // escolhida à mão pelo Fábio nunca é sobrescrita.
  const contaHerdadaRef = useRef<boolean>(false)

  // Tracking refs for auto-advance order
  const filialRef = useRef<HTMLButtonElement | null>(null)
  const quandoDataRef = useRef<HTMLInputElement | null>(null)
  const formaPgtoRef = useRef<HTMLInputElement | null>(null)
  const contaPgtoRef = useRef<HTMLInputElement | null>(null)
  const dataVctoLoteRef = useRef<HTMLInputElement | null>(null)
  const favorecidoRef = useRef<HTMLInputElement | null>(null)
  const conferenteRef = useRef<HTMLInputElement | null>(null)

  // XML & PDF Import states & refs
  const [chaveAcessoLote, setChaveAcessoLote] = useState<string | null>(null)
  const [informacoesComplementaresLote, setInformacoesComplementaresLote] = useState<string | null>(
    null,
  )
  const [isTopFiscalExpanded, setIsTopFiscalExpanded] = useState<boolean>(false)
  const [isBottomFiscalExpanded, setIsBottomFiscalExpanded] = useState<boolean>(false)
  const importedEnvelopeRef = useRef<NFeImportResult | null>(null)
  const [isImportingXml, setIsImportingXml] = useState<boolean>(false)
  const [isImportingPdf, setIsImportingPdf] = useState<boolean>(false)
  const [showReplaceDialog, setShowReplaceDialog] = useState<boolean>(false)
  const [pendingXmlText, setPendingXmlText] = useState<string | null>(null)
  const [pendingPdfDataUrl, setPendingPdfDataUrl] = useState<string | null>(null)
  const [pendingReplaceType, setPendingReplaceType] = useState<'xml' | 'pdf'>('xml')

  // Print upload states
  const [printFile, setPrintFile] = useState<File | null>(null)
  const [printPreview, setPrintPreview] = useState<string | null>(null)
  const [printError, setPrintError] = useState<string | null>(null)
  const printFileInputRef = useRef<HTMLInputElement | null>(null)

  // Possible duplicates modal states
  const [showDuplicatesDialog, setShowDuplicatesDialog] = useState<boolean>(false)
  const [duplicateMatches, setDuplicateMatches] = useState<PossibleDuplicateMatch[]>([])
  const [duplicateTotalCount, setDuplicateTotalCount] = useState<number>(0)
  const pendingPayloadsToSaveRef = useRef<LancamentoCreate[] | null>(null)

  // Duplicate NF Shock Warning states (aviso de choque de NF com rascunho automático ativo)
  const [showNfeShockDialog, setShowNfeShockDialog] = useState<boolean>(false)
  const [nfeShockMatch, setNfeShockMatch] = useState<{
    documento: string
    favorecidoNome: string
    valor: number
    parcela: string
    data: string
  } | null>(null)
  const pendingFavorecidoTextRef = useRef<{ header: string; lines: Map<string, string> }>({
    header: '',
    lines: new Map(),
  })
  const xmlFileInputRef = useRef<HTMLInputElement | null>(null)
  const pdfFileInputRef = useRef<HTMLInputElement | null>(null)
  const dialogScrollContainerRef = useRef<HTMLDivElement | null>(null)
  // Guard refs for modal open transitions and edit fetch cancellation
  const prevOpenRef = useRef<boolean>(false)
  const editFetchCancelledRef = useRef<boolean>(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  // Guard 1: Separação em-voo vs totalmente concluído
  const inFlightIdRef = useRef<string | null>(null)
  const fullyLoadedIdRef = useRef<string | null>(null)

  // Grid line elements refs: map of key `${lineId}_${field}` to element
  const gridLineRefs = useRef<Map<string, HTMLElement>>(new Map())
  const setGridRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) {
      gridLineRefs.current.set(key, el)
    } else {
      gridLineRefs.current.delete(key)
    }
  }, [])

  // Print upload helpers & validation
  const validateAndSetPrintFile = useCallback((file: File) => {
    setPrintError(null)
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      setPrintError('Formato inválido. Use PNG, JPEG ou WebP')
      return
    }
    const maxSizeBytes = 5 * 1024 * 1024 // 5 MiB
    if (file.size > maxSizeBytes) {
      setPrintError('Arquivo muito grande. Máximo 5 MiB')
      return
    }
    setPrintFile((prev) => {
      return file
    })
    setPrintPreview((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev)
      }
      return URL.createObjectURL(file)
    })
  }, [])

  const handleRemovePrint = useCallback(() => {
    if (printPreview) {
      URL.revokeObjectURL(printPreview)
    }
    setPrintFile(null)
    setPrintPreview(null)
    setPrintError(null)
    if (printFileInputRef.current) {
      printFileInputRef.current.value = ''
    }
  }, [printPreview])

  const handlePrintPaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            e.preventDefault()
            validateAndSetPrintFile(file)
            break
          }
        }
      }
    },
    [validateAndSetPrintFile],
  )

  const handlePrintDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.stopPropagation()
      const files = e.dataTransfer?.files
      if (files && files.length > 0) {
        validateAndSetPrintFile(files[0])
      }
    },
    [validateAndSetPrintFile],
  )

  const handlePrintDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  // Auto-advance helper: header -> Header sequence -> first grid line Item
  // Grid line sequence: item -> secao (read-only skip) -> unid -> qtd -> peso -> valor_total -> valor_kg (read-only skip) -> descricao -> tipo_mov (toggle no grupo de ações) -> remove -> next line item
  const focusField = useCallback((el: HTMLElement | null | undefined): boolean => {
    if (el) {
      el.focus()
      return true
    }
    return false
  }, [])

  const advanceFromHeader = useCallback(
    (
      currentField:
        | 'filial'
        | 'quando'
        | 'forma'
        | 'conta'
        | 'dataVcto'
        | 'favorecido'
        | 'conferente',
    ) => {
      switch (currentField) {
        case 'filial':
          focusField(quandoDataRef.current)
          break
        case 'quando':
          focusField(formaPgtoRef.current)
          break
        case 'forma':
          focusField(contaPgtoRef.current)
          break
        case 'conta':
          focusField(dataVctoLoteRef.current)
          break
        case 'dataVcto':
          focusField(favorecidoRef.current)
          break
        case 'favorecido':
          focusField(conferenteRef.current)
          break
        case 'conferente': {
          const firstLine = lines[0]
          if (firstLine) {
            focusField(gridLineRefs.current.get(`${firstLine.id}_item`))
          }
          break
        }
      }
    },
    [focusField, lines, favorecidoMode],
  )

  const advanceGridField = useCallback(
    (
      lineId: string,
      field:
        | 'item'
        | 'favorecido'
        | 'secao'
        | 'unid'
        | 'qtd'
        | 'peso'
        | 'valor_total'
        | 'tipo_mov'
        | 'aponta_folha'
        | 'descricao'
        | 'remove',
    ) => {
      const lineIdx = lines.findIndex((l) => l.id === lineId)
      if (lineIdx === -1) return
      if (field === 'tipo_mov') {
        // tipo_mov virou toggle no grupo de ações, depois do campo de Descrição:
        // Tab/Enter a partir da descrição segue para o toggle e depois para remover
        if (focusField(gridLineRefs.current.get(`${lineId}_tipo_mov`))) {
          return
        }
        focusField(gridLineRefs.current.get(`${lineId}_remove`))
        return
      }

      switch (field) {
        case 'item':
          // item -> favorecido (se multiplos) ou unid (se unico)
          if (favorecidoMode === 'multiplos') {
            focusField(gridLineRefs.current.get(`${lineId}_favorecido`))
          } else {
            focusField(gridLineRefs.current.get(`${lineId}_unid`))
          }
          break
        case 'favorecido':
          // favorecido -> unid (secao is read-only)
          focusField(gridLineRefs.current.get(`${lineId}_unid`))
          break
        case 'unid':
          // unid -> qtd
          focusField(gridLineRefs.current.get(`${lineId}_qtd`))
          break
        case 'qtd':
          // qtd -> peso
          focusField(gridLineRefs.current.get(`${lineId}_peso`))
          break
        case 'peso':
          // peso -> valor_total
          focusField(gridLineRefs.current.get(`${lineId}_valor_total`))
          break
        case 'valor_total':
          // valor_total -> tipo_mov (toggle no grupo de ações, após a descrição)
          focusField(gridLineRefs.current.get(`${lineId}_tipo_mov`))
          break
        case 'descricao':
          // descricao -> tipo_mov (toggle no grupo de ações)
          focusField(gridLineRefs.current.get(`${lineId}_tipo_mov`))
          break
        case 'remove': {
          // remove -> next line's item or stays if last line
          if (lineIdx < lines.length - 1) {
            const nextLine = lines[lineIdx + 1]
            focusField(gridLineRefs.current.get(`${nextLine.id}_item`))
          }
          break
        }
      }
    },
    [focusField, lines],
  )

  // Blindagem de edição para lançamentos liquidados/conciliados
  const isEditingExisting = Boolean(editLoteId && !duplicateLoteId) || Boolean(editSeriesId)
  const isSingleItemEdit =
    Boolean(isRateioParcelaEdit) ||
    Boolean(
      editLoteId &&
      !duplicateLoteId &&
      !editSeriesId &&
      lines.length === 1 &&
      existingRecordIdsRef.current.length === 1,
    )
  // Lote rateado: trava a edição inteira (ver comentário do estado acima).
  const isLockedRateio = loteRateado

  const isLockedByStatus = isEditingExisting && (isLiquidado || header.conciliado || isLockedRateio)

  // TRAVA POR PARCELA (Fábio, 16/11/2026).
  //
  // A liquidação é POR PARCELA, não por linha: amortização e juros da parcela
  // 31 liquidam juntos (medido: 0 parcelas mistas em 13 lotes). Desliquidar
  // exige Desconciliação/Desliquidação — que são proteções externas. Aqui a
  // edição respeita o mesmo: linha de parcela liquidada não se altera nem se
  // exclui. Sem isso, o usuário apagaria metade de uma parcela paga.
  const linhaTravadaPorParcela = (line: GridLine) => Boolean(line.parcelaLiquidada)

  // IDENTIDADE DA LINHA DO GRID (Fábio, 09/12/2026).
  //
  // Mesma régua hierárquica da leitura do lote, para que a lixeira ache todas
  // as parcelas do item: sku -> produto -> codigo_xml -> descricao + valor.
  // O `valor` é o discriminador que separa os dois itens do mesmo lote com a
  // MESMA descrição (Giro Sicredi: amortização de R$ 4.088,87 e juros de
  // R$ 1.706,88). Sem ele, excluir um apagaria os dois.
  const identidadeDaLinhaDoGrid = (line: GridLine): string => {
    const sku = typeof line.sku === 'string' ? line.sku.trim() : ''
    if (sku) return `sku:${sku}`
    const produto = typeof line.produto === 'string' ? line.produto.trim() : ''
    if (produto) return `prod:${produto}`
    const codigoXml = typeof line.codigo_xml === 'string' ? line.codigo_xml.trim() : ''
    if (codigoXml) return `cod:${codigoXml}`
    const desc = (line.descricao || '').trim().toLowerCase()
    // O discriminador é `valor_peso_kg` gravado, NÃO o valor da linha: a última
    // parcela arredonda (R$ 3.583,37 contra 3.583,33) e o valor FATIAVA o item
    // em dois — medido, com valor só 50 de 71 lotes separavam certo; com a
    // razão gravada, 68 de 71. Sem ela (linha nova, sem base), cai no valor.
    const vpkg =
      typeof line.valor_peso_kg_gravado === 'number'
        ? Math.round(line.valor_peso_kg_gravado * 100) / 100
        : null
    const valor = vpkg !== null ? vpkg : Math.round((Number(line.valor_total_num) || 0) * 100) / 100
    if (!desc && !valor) return ''
    return `dv:${desc}|${valor}`
  }

  /**
   * Dados de conversão de uma linha: FCCE do item e se a unidade declarada na
   * linha já é a de consumo. (Fábio, 16/11/2026)
   *
   * É o que permite o custo sair por unidade de CONSUMO sem quebrar os casos em
   * que a linha já está em consumo (Embalagem 1500ml lançada em Unid com
   * FCCE 100 — converter de novo multiplicaria por 100).
   */
  const itemDaConta = (contaId: string): { id: string; tipo: 'sku' | 'produto' | '' } => {
    if (!contaId) return { id: '', tipo: '' }
    const info = planoContasMap.get(contaId) as
      | { origem_id?: string | null; origem_tipo?: string }
      | undefined
    const id = String(info?.origem_id || '').trim()
    const tipoBruto = String(info?.origem_tipo || '').trim()
    if (!id) return { id: '', tipo: '' }
    if (tipoBruto === 'insumo') return { id, tipo: 'sku' }
    if (tipoBruto === 'produto') return { id, tipo: 'produto' }
    return { id: '', tipo: '' }
  }

  const conversaoDaLinha = (line: GridLine) => {
    const info = planoContasMap.get(line.conta) as
      | { origem_id?: string | null; origem_tipo?: string }
      | undefined
    const sk =
      info?.origem_id && String(info.origem_tipo || '') === 'insumo'
        ? skuEspelhoRef.current.get(String(info.origem_id))
        : undefined
    const unidConsumo = String(sk?.unidade_consumo || '')
      .trim()
      .toLowerCase()
    const unidLinhaId = String(line.unidade_medida || '').trim()
    const siglaLinha = (unidadesMedidaOptions.find((u) => u.value === unidLinhaId)?.label || '')
      .trim()
      .toLowerCase()
    // ETAPA 2 (Fábio, 17/11/2026): o FCCE NÃO entra no custo.
    //
    // O fator continua sendo lido e usado para CONVERTER QUANTIDADE (Etapa 3
    // desliga isso também), mas o custo por unidade passa a ser sempre
    // `valor ÷ peso_total`, sem multiplicar por fator nenhum.
    //
    // Motivo: o FCCE participava de DUAS contas (quantidade e custo) e isso
    // gerou todas as distorções de 15–17/11 — Pote PVC a R$ 90,10/un quando o
    // certo era R$ 0,63; Kardex com R$ 12.974,40 em vez de R$ 90,72.
    return {
      fator: typeof sk?.fator_conversao_compra === 'number' ? sk.fator_conversao_compra : 1,
      linhaEhConsumo: Boolean(unidConsumo) && Boolean(siglaLinha) && siglaLinha === unidConsumo,
      // Custo nunca converte: ver `calculateValorKg`.
      converterCusto: false,
    }
  }

  // PAGINAÇÃO DA GRADE (Fábio, 16/11/2026).
  // Um empréstimo de 48 parcelas x 2 itens gera 96 linhas — a grade fica
  // inavegável. Acima de 24 parcelas, mostra uma faixa de ocorrências no topo
  // e renderiza só a página escolhida. Linhas novas (sem parcela) ficam sempre
  // visíveis, para o usuário não "perder" o que acabou de adicionar.
  const PARCELAS_POR_PAGINA = 24
  const [paginaParcelas, setPaginaParcelas] = useState(1)

  const parcelasDisponiveis = useMemo(() => {
    const set = new Set<number>()
    for (const l of lines) {
      if (typeof l.parcelaAtual === 'number' && l.parcelaAtual > 0) set.add(l.parcelaAtual)
    }
    return Array.from(set).sort((a, b) => a - b)
  }, [lines])

  const totalPaginasParcelas = Math.max(
    1,
    Math.ceil(parcelasDisponiveis.length / PARCELAS_POR_PAGINA),
  )

  const precisaPaginacao = parcelasDisponiveis.length > PARCELAS_POR_PAGINA

  // Linhas que pertencem à página atual (ou que não têm parcela).
  const linesVisiveis = useMemo(() => {
    if (!precisaPaginacao) return lines
    const inicio = (paginaParcelas - 1) * PARCELAS_POR_PAGINA
    const faixa = new Set(parcelasDisponiveis.slice(inicio, inicio + PARCELAS_POR_PAGINA))
    return lines.filter(
      (l) => typeof l.parcelaAtual !== 'number' || l.parcelaAtual <= 0 || faixa.has(l.parcelaAtual),
    )
  }, [lines, precisaPaginacao, paginaParcelas, parcelasDisponiveis])
  const isVendasLote = (() => {
    const rawLoteId = String(currentLoteIdRef.current || editLoteId || '').trim()
    if (!rawLoteId) return false
    return (
      rawLoteId.startsWith('liq-recebiveis-') ||
      rawLoteId.startsWith('dre-vendas-') ||
      rawLoteId.startsWith('ifood-') ||
      rawLoteId.startsWith('banco-vendas-')
    )
  })()

  // Combined options for Formas de Pagamento combobox
  const formasPgtoComboboxOptions = useMemo<ComboboxOption[]>(() => {
    if (formasPgtoError && !loadingFormasPgto) {
      return []
    }
    const safeFormas = Array.isArray(formasPgto) ? formasPgto : []
    return safeFormas
      .filter((f) => typeof f?.nome === 'string' && f.nome.trim() !== '')
      .map((f) => ({
        value: f.nome.trim(),
        label: f.nome.trim(),
        color: f.cor ? f.cor.trim() : undefined,
        searchText: f.nome.trim(),
      }))
  }, [formasPgto, formasPgtoError, loadingFormasPgto])

  // Gera XML (tipo_mov): os dois únicos valores armazenados pelo toggle —
  // mesmos valores já usados pelo select anterior, sem mudar a representação
  type TipoMovValor = 'Gera XML' | 'Nao Gera XML'

  // Gera XML (tipo_mov): mapeamento dos valores legados para o estado do toggle
  // — qualquer valor que representava gerar XML => ligado; 'Nao Gera XML' (mostrado
  // como "Não Gera") e qualquer outro valor legado => desligado. Não altera o
  // campo armazenado nem sua representação.
  const parseXmlFlag = useCallback((raw: unknown): boolean => {
    const valor = typeof raw === 'string' ? raw.trim() : ''
    return valor === 'Gera XML'
  }, [])

  // Filiais Combobox Options
  const filiaisComboboxOptions = useMemo<ComboboxOption[]>(() => {
    const records = Array.isArray(rawFiliais) ? rawFiliais : []
    if (records.length > 0) {
      return records
        .filter(
          (f) =>
            f &&
            typeof f.id === 'string' &&
            f.id.trim() !== '' &&
            typeof f.nome === 'string' &&
            f.nome.trim() !== '',
        )
        .map((f) => ({
          value: f.id.trim(),
          label: f.nome.trim(),
          searchText: f.nome.trim(),
        }))
    }
    const list = Array.isArray(filiaisOptions) ? filiaisOptions : []
    return list
      .filter((f) => typeof f === 'string' && f.trim() !== '')
      .map((f) => ({
        value: f.trim(),
        label: f.trim(),
        searchText: f.trim(),
      }))
  }, [rawFiliais, filiaisOptions])

  // Hooks
  const { mutateAsync: createLancamentoMutateAsync } = useCreateLancamento()
  const { mutateAsync: deleteLancamentoMutateAsync } = useDeleteLancamento()
  const { mutate: updateLancamentoMutate } = useUpdateLancamento()

  // DESTINO do apontamento, derivado do PERFIL do favorecido (Fábio, 07/12).
  // Não é escolha manual: o hook do backend regrava no save. Aqui é só uma
  // prévia para a tela — e o backend é a autoridade final.
  const [apontaFolhaDestino, setApontaFolhaDestino] = useState<string>('')
  /** O seletor por ocorrência só existe quando o favorecido tem perfil. */
  const favorecidoTemPerfilApontamento = apontaFolhaDestino !== ''
  const destinoApontamento = apontaFolhaDestino
  useEffect(() => {
    let cancelado = false
    const fid = String(header.favorecido || '').trim()
    if (!fid) {
      setApontaFolhaDestino('')
      return
    }
    pb.collection('fornecedores')
      .getOne(fid, { fields: 'id,isFuncionario,perfis_display', requestKey: null })
      .then((f) => {
        if (cancelado) return
        const isFunc = f.isFuncionario === true
        const isFree = String(f.perfis_display || '').indexOf('Freelancer') !== -1
        setApontaFolhaDestino(!isFunc && !isFree ? '' : isFunc ? 'funcionario' : 'freelancer')
      })
      .catch(() => {
        if (!cancelado) setApontaFolhaDestino('')
      })
    return () => {
      cancelado = true
    }
  }, [header.favorecido])

  // Load select options
  const loadOptions = useCallback(
    async (optionsConfig?: {
      forcePlanoContasRefresh?: boolean
    }): Promise<{
      filiais: Array<{
        id: string
        nome: string
        conta_padrao?: string
        cor_identificacao?: string
      }>
    }> => {
      // Filiais
      setLoadingFiliais(true)
      let loadedFiliaisList: Array<{
        id: string
        nome: string
        conta_padrao?: string
        cor_identificacao?: string
      }> = []
      const filiaisPromise = pb
        .collection('filiais')
        .getFullList({ filter: 'ativa != false', sort: 'nome', requestKey: null })
        .then((records) => {
          const rawList = Array.isArray(records) ? records : []
          if (rawList.length > 0) {
            const filiaisData = rawList.map((r) => ({
              id: r.id,
              nome: String(r.nome || '').trim(),
              conta_padrao: extractRelationId(r.conta_padrao) || undefined,
              cor_identificacao:
                typeof r.cor_identificacao === 'string' ? r.cor_identificacao : undefined,
            }))
            setRawFiliais(filiaisData)
            const names = filiaisData.map((r) => r.nome).filter(Boolean)
            setFiliaisOptions(names.length > 0 ? names : [...FILIAIS])
            loadedFiliaisList = filiaisData
            return filiaisData
          } else {
            setRawFiliais([])
            setFiliaisOptions([])
            return []
          }
        })
        .catch((err) => {
          console.warn('Erro ao carregar filiais:', err)
          // Fallback to FILIAIS constant
          setFiliaisOptions([...FILIAIS])
          return []
        })
        .finally(() => setLoadingFiliais(false))

      // 0. Formas de Pagamento
      setLoadingFormasPgto(true)
      setFormasPgtoError(false)
      fetchFormasPgto()
        .then((records) => {
          const rawList = Array.isArray(records) ? records : []
          const activeList = rawList
            .filter((f) => f.ativo !== false)
            .sort((a, b) => {
              const ordemA = typeof a.ordem === 'number' ? a.ordem : 0
              const ordemB = typeof b.ordem === 'number' ? b.ordem : 0
              if (ordemA !== ordemB) {
                return ordemA - ordemB
              }
              return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')
            })
          setFormasPgto(activeList)

          // Se houver favorecido no header e forma padrão ainda não resolvida, tenta pré-preencher
          setHeader((prev) => {
            if (!userInteractedTipoRef.current && prev.favorecido) {
              const cached = favorecidoFormaCache.current.get(prev.favorecido)
              if (cached?.formaPgtoId) {
                const matched = activeList.find((f) => f.id === cached.formaPgtoId)
                if (matched && matched.nome) {
                  cached.formaNome = matched.nome
                  return { ...prev, tipo: matched.nome }
                }
              }
            }
            if (!userInteractedTipoRef.current && !prev.tipo && activeList.length > 0) {
              return { ...prev, tipo: activeList[0].nome }
            }
            return prev
          })
        })
        .catch((err) => {
          console.warn('Erro ao carregar formas de pagamento:', err)
          setFormasPgtoError(true)
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar formas de pagamento',
            description: 'Não foi possível carregar as formas de pagamento.',
            action: (
              <ToastAction altText="Tentar novamente" onClick={() => loadOptions()}>
                Tentar novamente
              </ToastAction>
            ),
          })
        })
        .finally(() => setLoadingFormasPgto(false))

      // 1. Fornecedores (CHANGE 1: fields nome,cnpj, limit 50, server-side search if > 50)
      setLoadingFavorecidos(true)
      pb.collection('fornecedores')
        .getList(1, 50, {
          filter: 'ativo = true',
          sort: 'nome',
          fields: 'id,nome,cnpj',
          requestKey: null,
        })
        .then((res) => {
          setFavorecidosTotalCount(res.totalItems || 0)
          const opts: ComboboxOption[] = (Array.isArray(res.items) ? res.items : [])
            .map((r) => {
              const nome = String(r?.nome || '').trim()
              const cnpj = String(r?.cnpj || '').trim()
              return {
                value: r.id,
                label: nome,
                sublabel: cnpj || undefined,
                searchText: `${nome} ${cnpj}`.trim(),
              }
            })
            .filter((o) => Boolean(o.value && o.label))
          defaultFavorecidosOptionsRef.current = opts
          setFavorecidosOptions(opts)
        })
        .catch((err) => {
          console.warn('Erro ao carregar favorecidos:', err)
          toast({
            variant: 'destructive',
            title: 'Erro',
            description: 'Erro ao carregar favorecidos',
          })
        })
        .finally(() => setLoadingFavorecidos(false))

      // Carregar tipos de favorecido para o FavorecidoDialog
      tiposFavorecidoService
        .list()
        .then((tipos) => {
          setTiposFavorecidoList(Array.isArray(tipos) ? tipos : [])
        })
        .catch((err) => {
          console.warn('Erro ao carregar tipos de favorecido:', err)
        })

      // 2. Contas de pagamento
      setLoadingContasPagamento(true)
      pb.collection('contas_pagamento')
        .getFullList({ filter: 'ativo = true', sort: 'nome', requestKey: null })
        .then((records) => {
          const items = (Array.isArray(records) ? records : []).map((r) => {
            const rawFiliaisField = r?.filiais
            const filiaisIds: string[] = Array.isArray(rawFiliaisField)
              ? rawFiliaisField.map((f: unknown) => extractRelationId(f)).filter(Boolean)
              : rawFiliaisField
                ? [extractRelationId(rawFiliaisField)].filter(Boolean)
                : []
            return {
              id: r.id,
              nome: String(r?.nome || '').trim(),
              tipo: String(r?.tipo || '').trim(),
              dia_vencimento:
                typeof r?.dia_vencimento === 'number'
                  ? r.dia_vencimento
                  : Number(r?.dia_vencimento || 0),
              dia_fechamento:
                typeof r?.dia_fechamento === 'number'
                  ? r.dia_fechamento
                  : Number(r?.dia_fechamento || 0),
              filiais: filiaisIds,
            }
          })
          setRawContasPagamento(items)
        })
        .catch((err) => {
          console.warn('Erro ao carregar contas de pagamento:', err)
        })
        .finally(() => setLoadingContasPagamento(false))

      // 3. Conferentes
      setLoadingConferentes(true)
      pb.collection('conferentes')
        .getFullList({
          filter: 'ativo != false && habilitado != false',
          sort: 'nome',
          requestKey: null,
        })
        .then((records) => {
          const opts: ComboboxOption[] = (Array.isArray(records) ? records : [])
            .map((r) => {
              const nome = String(r?.nome || '').trim()
              return {
                value: r.id,
                label: nome,
                searchText: nome,
              }
            })
            .filter((o) => Boolean(o.value && o.label))
          setConferentesOptions(opts)
        })
        .catch((err) => {
          console.warn('Erro ao carregar conferentes:', err)
        })
        .finally(() => setLoadingConferentes(false))

      // 4. Unidades de medida (exibir apenas sigla em uma linha)
      setLoadingUnidadesMedida(true)
      pb.collection('unidades_medida')
        .getFullList({ filter: 'ativo != false', sort: 'sigla,nome', requestKey: null })
        .then((records) => {
          const opts: ComboboxOption[] = (Array.isArray(records) ? records : [])
            .map((r) => {
              const nome = String(r?.nome || '').trim()
              const sigla = String(r?.sigla || '').trim()
              const displayLabel = sigla || nome
              return {
                value: r.id,
                label: displayLabel,
                searchText: `${sigla} ${nome}`.trim(),
              }
            })
            .filter((o) => Boolean(o.value && o.label))
          setUnidadesMedidaOptions(opts)
        })
        .catch((err) => {
          console.warn('Erro ao carregar unidades de medida:', err)
          toast({
            variant: 'destructive',
            title: 'Erro',
            description: 'Erro ao carregar unidades de medida',
          })
        })
        .finally(() => setLoadingUnidadesMedida(false))

      // 5. Plano de Contas Itens (com cache em memória para abertura rápida do modal)
      setLoadingPlanoContas(true)
      try {
        const records = await getCachedPlanoContasModal(
          optionsConfig?.forcePlanoContasRefresh ?? false,
        )

        const itens: PlanoContaItem[] = records.map((r) => ({
          id: r.id,
          codigo: typeof r.codigo === 'number' ? r.codigo : Number(r.codigo || 0),
          nome: typeof r.nome === 'string' ? r.nome : '',
          nivel: typeof r.nivel === 'number' ? r.nivel : Number(r.nivel || 1),
          tipo: typeof r.tipo === 'string' ? r.tipo : '',
          natureza: typeof r.natureza === 'string' ? r.natureza : '',
          grupo: typeof r.grupo === 'string' ? r.grupo : '',
          conta_pai: typeof r.conta_pai === 'string' && r.conta_pai ? r.conta_pai : null,
          conta_pai_codigo:
            typeof r.conta_pai_codigo === 'number'
              ? r.conta_pai_codigo
              : r.conta_pai_codigo
                ? Number(r.conta_pai_codigo)
                : null,
          conta_pai_nome:
            typeof r.conta_pai_nome === 'string' && r.conta_pai_nome ? r.conta_pai_nome : null,
          ativo: Boolean(r.ativo),
          habilita_compromissos: Boolean(r.habilita_compromissos),
        }))

        // Index records by ID for fast parent lookup
        const recordsById = new Map<string, RecordModel>()
        for (const rec of records) {
          recordsById.set(rec.id, rec)
        }

        const map = new Map<
          string,
          {
            nome: string
            codigo: number
            unidade_padrao?: string
            unidade_padrao_sigla?: string
            unidade_padrao_nome?: string
            secao?: string
            origem_tipo?: string
            origem_id?: string
            habilita_recorrencia: boolean
            habilita_lancamentos?: boolean | null
            apura_custo_medio?: boolean
            comportamento_item?: string | null
          }
        >()
        // Preenche o map com TODOS os registros para resolver seções, nomes e metadados
        records.forEach((record) => {
          const itemNome = String(record.nome || '').trim()
          const itemCodigo =
            typeof record.codigo === 'number' ? record.codigo : Number(record.codigo || 0)

          const recWithExpand = record as {
            unidade_padrao?: unknown
            conta_pai?: unknown
            origem_tipo?: unknown
            origem_id?: unknown
            expand?: {
              unidade_padrao?: { id?: string; sigla?: string; nome?: string } | RecordModel
              conta_pai?: { id?: string; nome?: string } | RecordModel
            }
          }
          const expandObj = recWithExpand.expand

          const directUnid = recWithExpand.unidade_padrao
          const expandedUnid = expandObj?.unidade_padrao

          let unidPadraoObj: { id?: string; sigla?: string; nome?: string } | null = null
          if (
            expandedUnid &&
            typeof expandedUnid === 'object' &&
            'id' in expandedUnid &&
            (expandedUnid as { id?: string }).id
          ) {
            unidPadraoObj = expandedUnid as { id?: string; sigla?: string; nome?: string }
          } else if (
            directUnid &&
            typeof directUnid === 'object' &&
            'id' in (directUnid as { id?: unknown }) &&
            (directUnid as { id?: string }).id
          ) {
            unidPadraoObj = directUnid as { id?: string; sigla?: string; nome?: string }
          }

          const unidPadraoId =
            unidPadraoObj?.id || extractRelationId(expandedUnid) || extractRelationId(directUnid)
          const unidPadraoSigla =
            unidPadraoObj && typeof unidPadraoObj.sigla === 'string'
              ? unidPadraoObj.sigla
              : undefined
          const unidPadraoNome =
            unidPadraoObj && typeof unidPadraoObj.nome === 'string' ? unidPadraoObj.nome : undefined

          const directContaPai = recWithExpand.conta_pai
          const expandedContaPai = expandObj?.conta_pai

          let parentNome = ''
          if (
            expandedContaPai &&
            typeof expandedContaPai === 'object' &&
            'nome' in expandedContaPai &&
            typeof (expandedContaPai as { nome?: unknown }).nome === 'string'
          ) {
            parentNome = String((expandedContaPai as { nome: string }).nome || '').trim()
          } else if (
            directContaPai &&
            typeof directContaPai === 'object' &&
            'nome' in (directContaPai as { nome?: unknown }) &&
            typeof (directContaPai as { nome?: unknown }).nome === 'string'
          ) {
            parentNome = String((directContaPai as { nome: string }).nome || '').trim()
          }

          if (!parentNome && record.conta_pai) {
            const parentId = extractRelationId(record.conta_pai)
            if (parentId && recordsById.has(parentId)) {
              parentNome = String(recordsById.get(parentId)?.nome || '').trim()
            }
          }

          const origemTipoVal =
            typeof record.origem_tipo === 'string' && record.origem_tipo.trim()
              ? record.origem_tipo.trim()
              : undefined
          const origemIdVal =
            typeof record.origem_id === 'string' && record.origem_id.trim()
              ? record.origem_id.trim()
              : undefined

          map.set(record.id, {
            nome: itemNome,
            codigo: itemCodigo,
            unidade_padrao: unidPadraoId,
            unidade_padrao_sigla: unidPadraoSigla || undefined,
            unidade_padrao_nome: unidPadraoNome || undefined,
            secao: parentNome || undefined,
            origem_tipo: origemTipoVal,
            origem_id: origemIdVal,
            habilita_recorrencia: Boolean(record.habilita_recorrencia),
            habilita_lancamentos: record.habilita_lancamentos,
            apura_custo_medio: record.apura_custo_medio === true,
            comportamento_item: record.comportamento_item
              ? String(record.comportamento_item)
              : null,
          })
        })

        // REGRA: Uma conta é "totalizadora" quando possui FILHOS ATIVOS, independentemente do nível.
        // Conta totalizadora NÃO pode receber valores.
        // Conta sem filhos ativos (folha) PODE receber valores.
        // Set com os valores de conta_pai de TODOS os itens ATIVOS:
        const parentIdsComFilhosAtivos = new Set<string>()
        for (const item of records) {
          if (item.ativo) {
            const pId = extractRelationId(item.conta_pai)
            if (pId) {
              parentIdsComFilhosAtivos.add(pId)
            }
          }
        }

        const opts: ComboboxOption[] = records
          .filter((record) => {
            // Apenas contas ativas e cujo ID NÃO seja pai de nenhuma conta ativa
            const isAtivo = Boolean(record.ativo)
            const isTotalizadora = parentIdsComFilhosAtivos.has(record.id)
            return isAtivo && !isTotalizadora && record.habilita_lancamentos !== false
          })
          .map((record) => {
            const itemNome = String(record.nome || '').trim()
            const itemCodigo =
              typeof record.codigo === 'number' ? record.codigo : Number(record.codigo || 0)
            const caminho = buildPlanoContaCaminho(itens, record.id)
            return {
              value: record.id,
              label: itemNome,
              sublabel: caminho || itemNome,
              searchText: `${itemCodigo} ${itemNome}`.trim(),
              badge: itemCodigo > 0 ? String(itemCodigo) : undefined,
            }
          })
          .filter((o) => Boolean(o.value && o.label))

        opts.sort((a, b) => (a.sublabel || a.label).localeCompare(b.sublabel || b.label, 'pt-BR'))
        setPlanoContasOptions(opts)
        setPlanoContasMap(map)
      } catch (err) {
        console.warn('Erro ao carregar plano de contas:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao carregar contas',
          description: 'Não foi possível carregar as contas do plano de contas.',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => loadOptions()}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLoadingPlanoContas(false)
      }

      const filiaisResult = await filiaisPromise
      return { filiais: filiaisResult || loadedFiliaisList }
    },
    [],
  )

  // Fallback: preserva a conta de um lançamento em edição que saiu da lista filtrada (habilita_lancamentos)
  useEffect(() => {
    if (!open) return
    const missingIds = new Set<string>()
    for (const line of lines) {
      const contaId = (line.conta || '').trim()
      if (contaId && !planoContasOptions.some((o) => o.value === contaId)) {
        missingIds.add(contaId)
      }
    }
    if (missingIds.size === 0) return
    let cancelled = false
    const fetchMissing = async () => {
      for (const contaId of missingIds) {
        try {
          const rec = (await pb
            .collection('plano_contas_itens')
            .getOne(contaId, { requestKey: null })) as unknown as Record<string, unknown>
          if (cancelled) return
          const itemNome = String(rec.nome || '').trim()
          if (!itemNome) continue
          const itemCodigo = typeof rec.codigo === 'number' ? rec.codigo : Number(rec.codigo || 0)
          setPlanoContasOptions((prev) => {
            if (prev.some((o) => o.value === contaId)) return prev
            const next = [
              ...prev,
              {
                value: contaId,
                label: itemNome,
                sublabel: itemNome,
                searchText: `${itemCodigo} ${itemNome}`.trim(),
                badge: itemCodigo > 0 ? String(itemCodigo) : undefined,
              },
            ]
            next.sort((a, b) =>
              (a.sublabel || a.label).localeCompare(b.sublabel || b.label, 'pt-BR'),
            )
            return next
          })
          setPlanoContasMap((prev) => {
            if (prev.has(contaId)) return prev
            const next = new Map(prev)
            next.set(contaId, {
              nome: itemNome,
              codigo: itemCodigo,
              habilita_recorrencia: Boolean(rec.habilita_recorrencia),
              habilita_lancamentos: (rec as { habilita_lancamentos?: boolean | null })
                .habilita_lancamentos,
            })
            return next
          })
        } catch {
          // Falha silenciosa: mantém a seleção e o comportamento atuais, sem aviso ao usuário
        }
      }
    }
    fetchMissing()
    return () => {
      cancelled = true
    }
  }, [open, lines, planoContasOptions])

  // Carregar planos_contas do favorecido quando o favorecido do header ou de alguma linha mudar
  useEffect(() => {
    if (!open) return
    const idsToFetch = new Set<string>()

    if (favorecidoMode === 'unico') {
      const hFav = (header.favorecido || '').trim()
      if (hFav) idsToFetch.add(hFav)
    } else {
      for (const line of lines) {
        const lFav = (line.favorecido || '').trim()
        if (lFav) idsToFetch.add(lFav)
      }
    }

    for (const id of idsToFetch) {
      const entry = favorecidoPlanosCacheRef.current.get(id)
      if (!entry) {
        fetchFavorecidoPlanosContas(id)
      }
    }

    // Prefetch forma padrão para favorecido único quando configurado
    if (favorecidoMode === 'unico') {
      const hFav = (header.favorecido || '').trim()
      if (hFav) {
        fetchFavorecidoFormaPgto(hFav, 'header')
      }
    }
  }, [
    open,
    favorecidoMode,
    header.favorecido,
    lines,
    fetchFavorecidoPlanosContas,
    fetchFavorecidoFormaPgto,
  ])

  // Initialize data when dialog opens
  useEffect(() => {
    const wasOpen = prevOpenRef.current
    prevOpenRef.current = open

    if (!open) {
      return
    }

    const isDuplicating = Boolean(duplicateLoteId)
    const isEditingSeries = Boolean(editSeriesId)
    const activeLoteId = duplicateLoteId || editLoteId

    // Ao abrir o modal ou re-executar effect aberto, dispara/reutiliza carga de opções
    let optionsPromise: Promise<{
      filiais: Array<{
        id: string
        nome: string
        conta_padrao?: string
        cor_identificacao?: string
      }>
    }> | null = null

    // CHANGE 1: Only reset when transitioning from false -> true (opening the modal)
    if (!wasOpen) {
      editFetchCancelledRef.current = false
      userInteractedTipoRef.current = false
      userInteractedFilialRef.current = false
      contaHerdadaRef.current = false
      userEditedVctoLoteRef.current = false
      setIsVctoLoteAuto(false)
      setIsSeriesEmpty(false)
      setIsLiquidado(false)
      setIsDraftEdit(false)
      setDraftSummary(null)
      draftOrigemImportacaoRef.current = null
      setIsRateioParcelaEdit(false)
      existingRecordIdsRef.current = []
      loteNaturezaMistaRef.current = false
      existingRecordsMapRef.current = new Map()
      originalRecordsMapRef.current = new Map()
      seriesLineIdsMapRef.current = new Map()
      originalFavorecidoByRecordIdRef.current = new Map()
      // BUG (Fábio, 23/11/2026) — "salvou" sem gravar nada.
      //
      // Este ref guarda os IDs criados para o retry idempotente do toast
      // "Tentar novamente". Ele NUNCA era zerado na abertura do modal, então
      // sobrava o conjunto da gravação ANTERIOR. Na gravação seguinte a guarda
      // `jaCriadosRef.length >= payloadsToCreate.length` dava verdadeiro, o laço
      // de criação era pulado INTEIRO (nenhum POST ao servidor) e o toast final
      // anunciava "Lote de N lançamentos criado com sucesso" contando os payloads.
      // Foi assim que 3 linhas do favorecido Anderson (R$ 40/152/10) sumiram duas
      // vezes. Cada abertura de modal começa uma tentativa nova.
      commitCreatedIdsRef.current = []
      // Guard 1: Reset tracking refs on modal open transition
      inFlightIdRef.current = null
      fullyLoadedIdRef.current = null
      // Ao abrir o modal (primeira carga da sessão de abertura), força recarga servidor-side
      // para garantir que contas recém-criadas apareçam imediatamente
      optionsPromise = loadOptions({ forcePlanoContasRefresh: true })
      setHeaderErrors({})
      setLineErrors({})
      setPrintFile(null)
      setPrintError(null)
      setPrintPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      if (printFileInputRef.current) {
        printFileInputRef.current.value = ''
      }
      setExtraFavorecidoOption(null)
      setExtraContaPagamentoOption(null)
      setExtraConferenteOption(null)
      setExtraLineFavorecidoOptions(new Map())

      // Reseta o header ao abrir o modal em qualquer modo (criação, duplicação, edição)
      // para evitar que valores residuais da sessão anterior do modal contaminem a nova abertura.
      const initialHeader = getInitialHeaderState(defaultVencimento)
      if (defaultTipoLancamento) {
        initialHeader.tipo = defaultTipoLancamento
      }
      if (defaultFavorecidoId) {
        initialHeader.favorecido = defaultFavorecidoId
      }
      setHeader(initialHeader)

      if (!activeLoteId && !isEditingSeries) {
        // Create mode puro (incluindo pré-preenchimento vindo de compromisso se houver)
        const initialLine = createEmptyGridLine()
        if (defaultPlanoContaId) {
          initialLine.conta = defaultPlanoContaId
        }
        if (defaultDescricao) {
          initialLine.descricao = defaultDescricao
        }
        if (typeof defaultValor === 'number' && defaultValor > 0) {
          initialLine.valor_total = formatCurrency(defaultValor)
          initialLine.valor_total_num = defaultValor
        }
        if (defaultVencimento) {
          initialLine.vencimento = defaultVencimento.slice(0, 10)
          initialLine.vencimento_display = isoToBRDate(defaultVencimento.slice(0, 10))
        }

        setLines([initialLine])
        setFavorecidoMode('unico')
        importedEnvelopeRef.current = null
        setPendingXmlText(null)
        setPendingPdfDataUrl(null)
        setShowReplaceDialog(false)
        setChaveAcessoLote(null)
        setInformacoesComplementaresLote(null)
        setXmlInformacoesComplementares('')
        setIsTopFiscalExpanded(false)
        setIsBottomFiscalExpanded(false)
        existingRecordIdsRef.current = []
        loteNaturezaMistaRef.current = false
        existingRecordsMapRef.current = new Map()
        originalRecordsMapRef.current = new Map()
        originalFavorecidoByRecordIdRef.current = new Map()
        existingRateioMasterRecordRef.current = null
        existingRecorrenciaIdRef.current = null
        currentLoteIdRef.current = crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now() + Math.random())

        if (autoImport === 'xml') {
          setTimeout(() => {
            xmlFileInputRef.current?.click()
          }, 0)
        } else if (autoImport === 'pdf') {
          setTimeout(() => {
            pdfFileInputRef.current?.click()
          }, 0)
        }
        return
      }
    }

    if (!activeLoteId && !isEditingSeries) {
      return
    }

    if (!optionsPromise) {
      optionsPromise = loadOptions({ forcePlanoContasRefresh: false })
    }

    // Guard 1: Never trigger a new request if the same record was already loaded or is currently in flight
    const currentTargetId = String(activeLoteId || editSeriesId || '').trim()
    if (!isEditingSeries && currentTargetId) {
      if (
        fullyLoadedIdRef.current === currentTargetId ||
        inFlightIdRef.current === currentTargetId
      ) {
        return
      }
    }

    let isEffectActive = true
    setLoadingEditData(true)

    // FLUXO DE EDIÇÃO DE SÉRIE ("Sempre")
    if (isEditingSeries) {
      async function fetchSeriesRecords() {
        try {
          // Gate: aguarda o carregamento das filiais para eliminar a corrida de inicialização
          const { filiais: currentFiliaisList } = await optionsPromise
          const cleanSeriesId = String(editSeriesId || '').trim()
          if (!cleanSeriesId) {
            if (isEffectActive && !editFetchCancelledRef.current) {
              toast({
                variant: 'destructive',
                title: 'Erro ao carregar série',
                description: 'Identificador de série inválido.',
              })
              onCloseRef.current()
            }
            return
          }

          // Montar datetime da base: YYYY-MM-DD 00:00:00.000Z
          const rawRef = editSeriesFrom ? String(editSeriesFrom).trim().slice(0, 10) : ''
          const refDate =
            rawRef && /^\d{4}-\d{2}-\d{2}$/.test(rawRef)
              ? `${rawRef} 00:00:00.000Z`
              : `${getTodayString()} 00:00:00.000Z`

          const filter = `recorrencia_id = "${cleanSeriesId.replace(/"/g, '\\"')}" && vencimento >= "${refDate}"`

          const res = await pb.collection('lancamentos').getFullList({
            filter,
            sort: 'vencimento',
            requestKey: null,
          })

          const records = (Array.isArray(res) ? res : []) as unknown as Array<
            Record<string, unknown>
          >

          if (!isEffectActive || editFetchCancelledRef.current) return

          if (records.length === 0) {
            setIsSeriesEmpty(true)
            setLines([])
            existingRecordIdsRef.current = []
            loteNaturezaMistaRef.current = false
            existingRecordsMapRef.current = new Map()
            originalRecordsMapRef.current = new Map()
            seriesLineIdsMapRef.current = new Map()
            existingRateioMasterRecordRef.current = null
            existingRecorrenciaIdRef.current = null
            return
          }

          setIsSeriesEmpty(false)
          existingRecordIdsRef.current = records.map((r) => String(r.id))
          // FASE 1 (Fábio, 16/11/2026): mesma guarda de natureza no ramo da série.
          {
            const tiposSerie = new Set<string>()
            for (const r of records) {
              const t = String(r.tipo || r.natureza || '')
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
              if (t) tiposSerie.add(t)
            }
            loteNaturezaMistaRef.current = tiposSerie.size > 1
          }
          const seriesRecMap = new Map<string, { conta: string }>()
          for (const r of records) {
            seriesRecMap.set(String(r.id), { conta: extractRelationId(r.conta) })
          }
          existingRecordsMapRef.current = seriesRecMap
          const seriesOriginalsMap = new Map<
            string,
            {
              liquidado?: boolean
              data_liquidacao?: string | null
              conta_liquidacao?: string | null
              valor_liquidacao?: number | null
              tipo_origem?: string | null
              lote_id?: string | null
              valor?: number | null
              vencimento?: string | null
              data_competencia?: string | null
            }
          >()
          for (const r of records) {
            seriesOriginalsMap.set(String(r.id), {
              liquidado: Boolean(r.liquidado),
              data_liquidacao: r.data_liquidacao ? String(r.data_liquidacao) : null,
              conta_liquidacao: extractRelationId(r.conta_liquidacao) || null,
              valor_liquidacao: typeof r.valor_liquidacao === 'number' ? r.valor_liquidacao : null,
              tipo_origem: r.tipo_origem ? String(r.tipo_origem) : null,
              lote_id: r.lote_id ? String(r.lote_id).trim() : null,
              valor: typeof r.valor === 'number' ? r.valor : Number(r.valor) || 0,
              vencimento: r.vencimento ? String(r.vencimento).slice(0, 10) : null,
              data_competencia: r.data_competencia ? String(r.data_competencia).slice(0, 10) : null,
            })
          }
          originalRecordsMapRef.current = seriesOriginalsMap
          originalFavorecidoByRecordIdRef.current = new Map()
          for (const r of records) {
            const favId = extractRelationId(r.favorecido) || ''
            originalFavorecidoByRecordIdRef.current.set(String(r.id), favId)
          }

          const first = records[0]

          // Filial
          const filialRaw = String(first.filial || '')
          const resolvedFilialRecord = currentFiliaisList.find(
            (f) =>
              f.id === filialRaw ||
              f.nome === filialRaw ||
              f.nome.toLowerCase().trim() === filialRaw.toLowerCase().trim(),
          )
          const filialIdVal: LancamentoFiliais | '' =
            (resolvedFilialRecord?.id as LancamentoFiliais) || ''

          // Tipo e Natureza
          const rawTipo = String(first.tipo || '')
          const rawTipoPgto = first.tipo_pgto ? String(first.tipo_pgto).trim() : ''
          let resolvedTipo = ''
          if (rawTipoPgto) {
            resolvedTipo = rawTipoPgto
          } else if (rawTipo) {
            const normRaw = rawTipo
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
            if (normRaw.includes('credito')) {
              resolvedTipo = 'Credito'
            } else if (normRaw.includes('debito')) {
              resolvedTipo = 'Debito'
            } else {
              resolvedTipo = rawTipo
            }
          }

          const rawRecordNatureza = first.natureza ? String(first.natureza).trim() : ''
          const normRecNat = rawRecordNatureza
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          const resolvedNatureza: 'Debito' | 'Credito' =
            normRecNat === 'credito'
              ? 'Credito'
              : normRecNat === 'debito'
                ? 'Debito'
                : rawTipo
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .includes('credito')
                  ? 'Credito'
                  : 'Debito'

          // Favorecido
          const allFavorecidos = records.map((r) => extractRelationId(r.favorecido))
          const firstFavId = allFavorecidos[0] || ''
          const allShareFavorecido = allFavorecidos.every((fid) => fid === firstFavId)
          const headerFavId = allShareFavorecido ? firstFavId : ''
          setFavorecidoMode(allShareFavorecido ? 'unico' : 'multiplos')

          const cpId = extractRelationId(first.conta_pagamento)
          const confId = extractRelationId(first.conferente_id)
          const extractedBarcode = extractBarcodeFromDescricao(String(first.descricao || ''))
          const transfMogoRaw = String(first.transf_mogo || 'Pendente')
          const transfMogoVal: 'Pendente' | 'Confirmado' | 'Erro' =
            transfMogoRaw === 'Confirmado' || transfMogoRaw === 'Erro' ? transfMogoRaw : 'Pendente'

          // Injetar extra options se necessário
          if (headerFavId) {
            pb.collection('fornecedores')
              .getOne(headerFavId, { fields: 'id,nome,cnpj', requestKey: null })
              .then((favRecord) => {
                if (favRecord && isEffectActive && !editFetchCancelledRef.current) {
                  const fNome = String(favRecord.nome || '').trim()
                  const fCnpj = String(favRecord.cnpj || '').trim()
                  if (fNome) {
                    setExtraFavorecidoOption({
                      value: favRecord.id,
                      label: fNome,
                      sublabel: fCnpj || undefined,
                      searchText: `${fNome} ${fCnpj}`.trim(),
                    })
                  }
                }
              })
              .catch((favErr) => {
                console.warn('[LancamentoLote] Favorecido série erro:', favErr)
              })
          }

          if (cpId) {
            pb.collection('contas_pagamento')
              .getOne(cpId, { fields: 'id,nome,tipo', requestKey: null })
              .then((cpRecord) => {
                if (cpRecord && isEffectActive && !editFetchCancelledRef.current) {
                  const cpNome = String(cpRecord.nome || '').trim()
                  const cpTipo = String(cpRecord.tipo || '').trim()
                  if (cpNome) {
                    setExtraContaPagamentoOption({
                      value: cpRecord.id,
                      label: cpNome,
                      sublabel: cpTipo || undefined,
                      searchText: `${cpNome} ${cpTipo}`.trim(),
                    })
                  }
                }
              })
              .catch((cpErr) => {
                console.warn('[LancamentoLote] Conta pgto série erro:', cpErr)
              })
          }

          if (confId) {
            pb.collection('conferentes')
              .getOne(confId, { fields: 'id,nome', requestKey: null })
              .then((confRecord) => {
                if (confRecord && isEffectActive && !editFetchCancelledRef.current) {
                  const confNome = String(confRecord.nome || '').trim()
                  if (confNome) {
                    setExtraConferenteOption({
                      value: confRecord.id,
                      label: confNome,
                      searchText: confNome,
                    })
                  }
                }
              })
              .catch((confErr) => {
                console.warn('[LancamentoLote] Conferente série erro:', confErr)
              })
          }

          const liquidadoDetected = records.some((r) => Boolean(r.liquidado))
          setIsLiquidado(liquidadoDetected)

          const validVencimentos = records
            .map((r) => (r.vencimento ? String(r.vencimento).slice(0, 10).trim() : ''))
            .filter((v) => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v)))
            .sort()
          const earliestVenc = validVencimentos.length > 0 ? validVencimentos[0] : ''
          const earliestVencDisplay = earliestVenc ? isoToBRDate(earliestVenc) : ''

          setHeader((prev) => ({
            ...prev,
            favorecido: headerFavId,
            data: first.data ? String(first.data).slice(0, 10) : getTodayString(),
            documento: first.documento ? String(first.documento) : '',
            filial: filialIdVal,
            natureza: resolvedNatureza,
            tipo: resolvedTipo,
            conta_pagamento: cpId,
            recorrencia: 'Sempre',
            conciliado: Boolean(first.conciliado),
            nf_assinada: Boolean(first.nf_assinada),
            conferente_id: confId,
            codigo_barras: extractedBarcode,
            transf_mogo: transfMogoVal,
            data_display: isoToBRDateShort(
              first.data ? String(first.data).slice(0, 10) : getTodayString(),
            ),
            vencimento_lote: earliestVenc || prev.vencimento_lote,
            vencimento_lote_display: earliestVencDisplay || prev.vencimento_lote_display,
          }))

          // Reconstruir linhas (uma por ocorrência da série) guardando o ID de cada uma
          const lineIdMap = new Map<string, string>()
          const reconstructedLines: GridLine[] = records.map((rec) => {
            const v = Number(rec.valor) || 0
            const roundedTotal = Math.round(v * 100) / 100
            const rawPeso = typeof rec.peso_total === 'number' ? rec.peso_total : 0
            const qtdNum = typeof rec.qtd === 'number' ? rec.qtd : null
            const calcKg = calculateValorKg(roundedTotal, rawPeso, qtdNum ?? 0)
            const vencIso = rec.vencimento ? String(rec.vencimento).slice(0, 10) : ''
            const lineFavId = extractRelationId(rec.favorecido)
            const restoredFavorecido =
              lineFavId && (!headerFavId || lineFavId !== headerFavId) ? lineFavId : ''
            const lineKey = crypto.randomUUID
              ? crypto.randomUUID()
              : String(Date.now() + Math.random())

            lineIdMap.set(lineKey, String(rec.id))

            return {
              id: lineKey,
              conta: extractRelationId(rec.conta),
              favorecido: restoredFavorecido,
              qtd: typeof rec.qtd === 'number' ? String(rec.qtd) : '',
              unidade_medida: extractRelationId(rec.unidade_medida),
              peso_total: rawPeso > 0 ? formatWeightBR(rawPeso) : '',
              peso_total_num: rawPeso,
              valor_total: roundedTotal > 0 ? formatCurrencyBR(roundedTotal) : '',
              valor_total_num: roundedTotal,
              valor_peso_kg_num: calcKg,
              // Razão GRAVADA (não a calculada): é a chave que distingue dois
              // itens de mesma descrição no mesmo lote.
              valor_peso_kg_gravado:
                typeof baseRec.valor_peso_kg === 'number'
                  ? baseRec.valor_peso_kg
                  : Number(baseRec.valor_peso_kg) || undefined,
              vencimento: vencIso,
              vencimento_display: isoToBRDate(vencIso),
              vencimento_auto: false,
              manualEdited: Boolean(vencIso),
              tipo_mov: String(rec.tipo_mov || 'Nao Gera XML'),
              destino: String(rec.destino || resolvedFilialRecord?.nome || ''),
              descricao: String(rec.descricao || ''),
              validado: isDraftRecord({
                origem_importacao: rec.origem_importacao as string | null,
                aguardando_aprovacao: rec.aguardando_aprovacao === true,
                validado: rec.validado === true,
              })
                ? false
                : typeof rec.validado === 'boolean'
                  ? rec.validado
                  : Boolean(rec.validado),
              ativo: rec.ativo !== false,
              origem_importacao: rec.origem_importacao as string | undefined,
              aguardando_aprovacao: rec.aguardando_aprovacao === true,
            }
          })

          seriesLineIdsMapRef.current = lineIdMap

          if (!editFetchCancelledRef.current) {
            setLines(reconstructedLines)
          }
        } catch (seriesErr) {
          if (isEffectActive && !editFetchCancelledRef.current) {
            console.error('[LancamentoLote] Erro ao carregar série:', seriesErr)
            toast({
              variant: 'destructive',
              title: 'Erro ao carregar série',
              description: 'Não foi possível carregar a série.',
              action: (
                <ToastAction altText="Tentar novamente" onClick={() => fetchSeriesRecords()}>
                  Tentar novamente
                </ToastAction>
              ),
            })
          }
        } finally {
          setLoadingEditData(false)
        }
      }

      fetchSeriesRecords()

      return () => {
        isEffectActive = false
      }
    }

    // Edit or Duplicate mode
    async function fetchEditLote() {
      // Gate: aguarda o carregamento das filiais para eliminar a corrida de inicialização
      const { filiais: currentFiliaisList } = await optionsPromise

      const cleanId = String(activeLoteId || '').trim()

      if (!cleanId) {
        if (isEffectActive && !editFetchCancelledRef.current) {
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar lote',
            description: 'Identificador de lote inválido.',
          })
          onCloseRef.current()
        }
        setLoadingEditData(false)
        return
      }

      // Guard 1: Mark request in flight
      inFlightIdRef.current = cleanId

      try {
        let records: Array<Record<string, unknown>> = []

        // Detecta se editLoteId é um UUID (padrão de lote_id) ou ID do PocketBase (15 caracteres alfanuméricos)
        const isUuidPattern =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)

        if (isUuidPattern) {
          // Se é UUID, NUNCA chamar getOne(uuid) para evitar 404
          try {
            const res = await pb.collection('lancamentos').getFullList({
              // FASE 1 (Fábio, 16/11/2026): o lote para EDIÇÃO só enxerga registros
              // ATIVOS. Antes vinha tudo — inclusive as versões inativadas pela
              // faxina — e cada inativo virava uma linha no grid. Efeito medido no
              // 057635: uma venda de R$ 29,40 abria como lote de R$ 88,20 (3 x 29,40).
              filter: `lote_id = "${cleanId.replace(/"/g, '\\"')}" && ativo = true`,
              sort: 'parcela_atual,conta',
              requestKey: null,
            })
            records = (Array.isArray(res) ? res : []) as unknown as Array<Record<string, unknown>>
          } catch (filterErr) {
            console.warn('[LancamentoLote] Falha ao buscar lançamentos por lote_id:', filterErr)
          }
        } else {
          // Se não é formato de UUID: tenta carregar primeiro como registro individual por ID (PocketBase 15 chars).
          let singleFound: Record<string, unknown> | null = null
          try {
            const single = await pb.collection('lancamentos').getOne(cleanId, { requestKey: null })
            if (single) {
              singleFound = single as unknown as Record<string, unknown>
            }
          } catch (getOneErr) {
            // cleanId pode não ser um ID válido de registro, cai no fallback de busca por lote_id
          }

          if (singleFound) {
            const isSingleDraft = isDraftRecord({
              origem_importacao: singleFound.origem_importacao as string | null,
              aguardando_aprovacao: singleFound.aguardando_aprovacao === true,
              validado: singleFound.validado === true,
            })
            const isSingleSempre =
              singleFound.recorrencia === 'Sempre' || Boolean(singleFound.recorrencia_id)
            const isAllocationParcel = Boolean(singleFound.origem_rateio)

            const singleLoteId = String(singleFound.lote_id || '').trim()

            // Guard 3: Regras de busca de irmãos:
            // 1) Se for parcela de rateio (origem_rateio preenchido), NUNCA buscar irmãos por lote_id.
            // 2) Se for série "Sempre", NUNCA buscar irmãos por lote_id.
            // 3) Se NÃO for parcela de rateio, buscar irmãos SOMENTE quando tiver lote_id não vazio,
            //    e NUNCA usar o ID do próprio registro como valor de filtro lote_id quando lote_id estiver vazio.
            if (isAllocationParcel || isSingleSempre) {
              records = [singleFound]
            } else if (isSingleDraft) {
              if (singleLoteId) {
                try {
                  const brotherRecords = await pb.collection('lancamentos').getFullList({
                    // FASE 1 (Fábio, 16/11/2026): só ATIVOS.
                    filter: `lote_id = "${singleLoteId.replace(/"/g, '\\"')}" && ativo = true`,
                    sort: 'parcela_atual,conta',
                    requestKey: null,
                  })
                  if (Array.isArray(brotherRecords) && brotherRecords.length > 0) {
                    records = brotherRecords as unknown as Array<Record<string, unknown>>
                  } else {
                    records = [singleFound]
                  }
                } catch {
                  records = [singleFound]
                }
              } else {
                records = [singleFound]
              }
            } else {
              if (singleLoteId) {
                try {
                  const brotherRecords = await pb.collection('lancamentos').getFullList({
                    // FASE 1 (Fábio, 16/11/2026): só ATIVOS.
                    filter: `lote_id = "${singleLoteId.replace(/"/g, '\\"')}" && ativo = true`,
                    sort: 'parcela_atual,conta',
                    requestKey: null,
                  })
                  if (Array.isArray(brotherRecords) && brotherRecords.length > 0) {
                    records = brotherRecords as unknown as Array<Record<string, unknown>>
                  } else {
                    records = [singleFound]
                  }
                } catch {
                  records = [singleFound]
                }
              } else {
                records = [singleFound]
              }
            }
          } else {
            // Se getOne falhou (ex: cleanId é um lote_id com prefixo não-UUID como "lote_123" ou "nfe_auto_..."),
            // busca registros por esse lote_id
            try {
              const res = await pb.collection('lancamentos').getFullList({
                // FASE 1 (Fábio, 16/11/2026): só ATIVOS — inativo não é irmão de lote.
                filter: `lote_id = "${cleanId.replace(/"/g, '\\"')}" && ativo = true`,
                sort: 'parcela_atual,conta',
                requestKey: null,
              })
              records = (Array.isArray(res) ? res : []) as unknown as Array<Record<string, unknown>>
            } catch (filterErr) {
              console.warn('[LancamentoLote] Falha ao buscar lançamentos por lote_id:', filterErr)
            }
          }
        }

        if (!isEffectActive || editFetchCancelledRef.current) return

        // STEP 1: Identificar e filtrar registro mestre de rateio (is_rateio_master === true)
        const masterRecord = records.find((r) => r.is_rateio_master === true) || null
        existingRateioMasterRecordRef.current = masterRecord
        // Marca a tela como somente-leitura quando o lote é rateado.
        setLoteRateado(Boolean(masterRecord))
        if (masterRecord) {
          existingRecorrenciaIdRef.current = masterRecord.recorrencia_id
            ? String(masterRecord.recorrencia_id).trim()
            : null
          records = records.filter((r) => r.is_rateio_master !== true)
        } else {
          existingRecorrenciaIdRef.current = records[0]?.recorrencia_id
            ? String(records[0].recorrencia_id).trim()
            : null
        }

        if (records.length === 0) {
          if (!editFetchCancelledRef.current) {
            toast({
              variant: 'destructive',
              title: isDuplicating ? 'Erro ao duplicar' : 'Erro ao carregar lote',
              description: isDuplicating
                ? 'Nenhum lançamento encontrado para duplicação.'
                : 'Nenhum lançamento encontrado para edição.',
            })
            onCloseRef.current()
          }
          // 13/11/2026 — este return saía SEM desligar o spinner: a tela ficava
          // eternamente em "Carregando dados para duplicação...". O caminho que
          // chega aqui é real: lançamento sem lote_id (lote_id vazio) é buscado
          // por `lote_id = <proprio id>`, que nunca casa e volta 0 registros.
          // O finally do fetch não cobre este return interno.
          setLoadingEditData(false)
          return
        }

        const first = records[0]

        // Detect Draft mode (aguardando_aprovacao === true OR origem_importacao === "importacao-automatica-nfe" sem validado)
        const recordIsDraft = isDraftRecord({
          records: records as Array<{
            origem_importacao?: string | null
            aguardando_aprovacao?: boolean | null
            validado?: boolean | null
          }>,
          origem_importacao: first.origem_importacao as string | null,
          aguardando_aprovacao: first.aguardando_aprovacao === true,
          validado: first.validado === true,
        })
        setIsDraftEdit(recordIsDraft)
        draftOrigemImportacaoRef.current =
          (first.origem_importacao as string | undefined) ||
          (recordIsDraft ? 'importacao-automatica-nfe' : null)

        if (recordIsDraft) {
          const totalDraftValue = records.reduce((acc, r) => acc + (Number(r.valor) || 0), 0)
          setDraftSummary({
            documento: String(first.documento || ''),
            data: first.data ? String(first.data).slice(0, 10) : '',
            chave_acesso: String(first.chave_acesso || ''),
            valor: totalDraftValue,
          })
        } else {
          setDraftSummary(null)
        }

        const isParcelaRateio =
          !isDuplicating &&
          records.length === 1 &&
          Boolean(first.origem_rateio) &&
          !first.is_rateio_master &&
          !masterRecord
        setIsRateioParcelaEdit(isParcelaRateio)
        if (isParcelaRateio && !editFetchCancelledRef.current) {
          toast({
            title: 'Este lançamento é uma parcela de rateio',
          })
        }

        // Store existing record IDs for replacement on save (only in edit mode)
        if (isDuplicating) {
          // Em modo duplicação: NUNCA preencher existingRecordIdsRef!
          // Isso garante que ao salvar NENHUM registro original seja apagado ou alterado,
          // tratando o salvamento como uma NOVA CRIAÇÃO.
          existingRecordIdsRef.current = []
          loteNaturezaMistaRef.current = false
          existingRecordsMapRef.current = new Map()
          originalRecordsMapRef.current = new Map()
          originalFavorecidoByRecordIdRef.current = new Map()
          existingRateioMasterRecordRef.current = null
          existingRecorrenciaIdRef.current = null
          currentLoteIdRef.current = crypto.randomUUID
            ? crypto.randomUUID()
            : String(Date.now() + Math.random())
          setIsLiquidado(false)
        } else {
          existingRecordIdsRef.current = records.map((r) => String(r.id))
          // FASE 1 (Fábio, 16/11/2026): detecta lote com naturezas OPOSTAS.
          // Crédito e débito no mesmo movimento conflitam com a Natureza do
          // lançamento (regra do Fábio) — o save é bloqueado por esta guarda.
          {
            const tiposDoLote = new Set<string>()
            for (const r of records) {
              const t = String(r.tipo || r.natureza || '')
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
              if (t) tiposDoLote.add(t)
            }
            loteNaturezaMistaRef.current = tiposDoLote.size > 1
          }
          const editOriginalsMap = new Map<
            string,
            {
              liquidado?: boolean
              data_liquidacao?: string | null
              conta_liquidacao?: string | null
              valor_liquidacao?: number | null
              tipo_origem?: string | null
              lote_id?: string | null
              is_rateio_master?: boolean
              valor?: number | null
              vencimento?: string | null
              data_competencia?: string | null
            }
          >()
          const editRecordsContaMap = new Map<
            string,
            { conta: string; itemIndex?: number; parcelaAtual?: number }
          >()
          for (const r of records) {
            const rId = String(r.id)
            editRecordsContaMap.set(rId, {
              conta: extractRelationId(r.conta),
              parcelaAtual: typeof r.parcela_atual === 'number' ? r.parcela_atual : undefined,
            })
            editOriginalsMap.set(rId, {
              liquidado: Boolean(r.liquidado),
              data_liquidacao: r.data_liquidacao ? String(r.data_liquidacao) : null,
              conta_liquidacao: extractRelationId(r.conta_liquidacao) || null,
              valor_liquidacao: typeof r.valor_liquidacao === 'number' ? r.valor_liquidacao : null,
              tipo_origem: r.tipo_origem ? String(r.tipo_origem) : null,
              lote_id: r.lote_id ? String(r.lote_id).trim() : null,
              is_rateio_master: Boolean(r.is_rateio_master),
              valor: typeof r.valor === 'number' ? r.valor : Number(r.valor) || 0,
              vencimento: r.vencimento ? String(r.vencimento).slice(0, 10) : null,
              data_competencia: r.data_competencia ? String(r.data_competencia).slice(0, 10) : null,
            })
          }
          existingRecordsMapRef.current = editRecordsContaMap
          originalRecordsMapRef.current = editOriginalsMap
          // Favorecido gravado de cada registro original (preservação em lotes de vendas)
          originalFavorecidoByRecordIdRef.current = new Map()
          for (const r of records) {
            const favId = extractRelationId(r.favorecido) || ''
            originalFavorecidoByRecordIdRef.current.set(String(r.id), favId)
          }
          currentLoteIdRef.current = String(
            (masterRecord && masterRecord.lote_id) ||
              first.lote_id ||
              editLoteId ||
              (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
          )
          const liquidadoDetected = records.some((r) => Boolean(r.liquidado))
          setIsLiquidado(liquidadoDetected)

          // HIDRATAÇÃO DAS PARCELAS NA EDIÇÃO (corrigido 14/11/2026).
          //
          // DEFEITO (o "cenário de horror" da NF 231140): aqui era
          // `records.map(...)` — UMA PARCELA POR REGISTRO DO LOTE. Numa NF-e,
          // o lote são os N ITENS da nota. Resultado: nota com 6 itens abria
          // com "PARCELAS (6)", uma por item, com o valor do item.
          // Pior: num lote de 2 itens (venda + desconto de funcionário) abria
          //  2 "parcelas" mesmo sem NENHUMA parcela de verdade.
          //
          // REGRA: parcela só existe se o lote REALMENTE for parcelado. O sinal
          // está em `parcela_atual > 0` — é o campo que os hooks gravam, e vale
          // 0 quando não há parcelamento. Com 0 em todos, o editor abre sem
          // parcela nenhuma e usa o vencimento do cabeçalho.
          const temParcelamentoReal = records.some(
            (r) => typeof r.parcela_atual === 'number' && r.parcela_atual > 0,
          )
          const hydratedParcelas =
            isParcelaRateio || !temParcelamentoReal
              ? []
              : records.map((r, idx) => ({
                  id: String(r.id),
                  numero:
                    typeof r.parcela_atual === 'number' && r.parcela_atual > 0
                      ? r.parcela_atual
                      : idx + 1,
                  vencimento: r.vencimento ? String(r.vencimento).slice(0, 10) : null,
                  data_competencia: r.data_competencia
                    ? String(r.data_competencia).slice(0, 10)
                    : first.data
                      ? String(first.data).slice(0, 10)
                      : null,
                  valor: typeof r.valor === 'number' ? r.valor : Number(r.valor) || 0,
                  edited: false,
                }))
          setEditableParcelas(hydratedParcelas)
          setManuallyEditedParcelas(new Set())
          setManuallyValuedParcelas(new Set())
          setManuallyDatedParcelas(new Set())
          setManuallyVctoParcelas(new Set())
          setHasPreservedManualEdits(false)
        }
        if (!editFetchCancelledRef.current) {
          setChaveAcessoLote(first.chave_acesso ? String(first.chave_acesso) : null)
        }

        // Reconstruct header from first record
        const filialRaw = String(first.filial || '')
        const resolvedFilialRecord = currentFiliaisList.find(
          (f) =>
            f.id === filialRaw ||
            f.nome === filialRaw ||
            f.nome.toLowerCase().trim() === filialRaw.toLowerCase().trim(),
        )
        const filialIdVal: LancamentoFiliais | '' =
          (resolvedFilialRecord?.id as LancamentoFiliais) || ''

        // Extrai código de barras se existir na descrição do primeiro registro
        const extractedBarcode = extractBarcodeFromDescricao(String(first.descricao || ''))

        const rawTipo = String(first.tipo || '')
        const rawTipoPgto = first.tipo_pgto ? String(first.tipo_pgto).trim() : ''

        // 2a. Resolução do Tipo / Forma de Pgto: se tipo_pgto está preenchido, usa ele diretamente.
        // Se estiver vazio (registros antigos), mapeia reversamente tipo bruto ("Credito" -> Credito/Crédito, "Debito" -> Debito/Débito)
        let resolvedTipo = ''
        if (rawTipoPgto) {
          resolvedTipo = rawTipoPgto
        } else if (rawTipo) {
          const normRaw = rawTipo
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          if (normRaw.includes('credito')) {
            resolvedTipo = 'Credito'
          } else if (normRaw.includes('debito')) {
            resolvedTipo = 'Debito'
          } else {
            resolvedTipo = rawTipo
          }
        } else {
          resolvedTipo = ''
        }

        const recValRaw = String(
          (masterRecord && masterRecord.recorrencia) || first.recorrencia || 'Nao se repete',
        )
        let recorrenciaVal: 'Nao se repete' | 'Mais de uma vez' | 'Sempre' = isParcelaRateio
          ? 'Nao se repete'
          : recValRaw === 'Mais de uma vez' || recValRaw === 'Sempre'
            ? recValRaw
            : 'Nao se repete'

        let numParcelasStr = '2'
        let primeiroVencStr = getFutureDateString(30)
        let intervaloDiasStr = '30'

        // GUARDA DO PARCELAMENTO (Fábio, 16/11/2026 — 3ª vez que esse defeito
        // aparece: Ambev 231140, Eccopec 12661 e Pino 30447).
        //
        // ANTES: quando `num_parcelas < 2` o código caía no default `2` e a
        // tela passava a EXIBIR duas parcelas, fabricando a segunda
        // (90,10 virava 90,10 + 45,05, com "diferença" de 45,05 que não
        // existe). O XML da nota 30447 trazia UMA duplicata (nDup=001,
        // R$ 219,55) — nunca houve parcelamento.
        //
        // AGORA: menos de 2 parcelas é UMA parcela, ponto. O rótulo
        // `Mais de uma vez` com `num_parcelas <= 1` é contradição de dado e a
        // tela resolve para `Nao se repete` em vez de inventar parcelas.
        const numPRaw = typeof first.num_parcelas === 'number' ? first.num_parcelas : 0
        const realmenteParcelado = numPRaw >= 2 || records.length >= 2

        if (recorrenciaVal === 'Mais de uma vez' && !realmenteParcelado) {
          // Dado contraditório: normaliza a leitura para "não parcelado".
          recorrenciaVal = 'Nao se repete'
          numParcelasStr = '0'
        } else if (recorrenciaVal === 'Mais de uma vez') {
          const numP = numPRaw >= 2 ? numPRaw : records.length
          numParcelasStr = String(numP)

          if (first.vencimento) {
            primeiroVencStr = String(first.vencimento).slice(0, 10)
          } else if (first.data) {
            primeiroVencStr = String(first.data).slice(0, 10)
          }

          if (records.length >= 2 && records[0].vencimento && records[1].vencimento) {
            const diff = daysBetween(String(records[0].vencimento), String(records[1].vencimento))
            if (diff >= 28 && diff <= 31) {
              intervaloDiasStr = '30'
            } else if (diff > 0) {
              intervaloDiasStr = String(diff)
            }
          }
        }

        const transfMogoRaw = String(first.transf_mogo || 'Pendente')
        const transfMogoVal: 'Pendente' | 'Confirmado' | 'Erro' =
          transfMogoRaw === 'Confirmado' || transfMogoRaw === 'Erro' ? transfMogoRaw : 'Pendente'

        // CHANGE 1: Checar convergência de favorecido entre todos os registros do lote
        const allFavorecidos = records.map((r) => extractRelationId(r.favorecido))
        const firstFavId = allFavorecidos[0] || ''
        const allShareFavorecido = allFavorecidos.every((fid) => fid === firstFavId)
        const headerFavId = allShareFavorecido ? firstFavId : ''
        setFavorecidoMode(allShareFavorecido ? 'unico' : 'multiplos')

        const cpId = extractRelationId(first.conta_pagamento)
        const confId = extractRelationId(first.conferente_id)

        // 2b. Busca e injeção do Favorecido no combobox caso ele não esteja na lista carregada
        if (headerFavId) {
          pb.collection('fornecedores')
            .getOne(headerFavId, { fields: 'id,nome,cnpj', requestKey: null })
            .then((favRecord) => {
              if (favRecord && isEffectActive && !editFetchCancelledRef.current) {
                const fNome = String(favRecord.nome || '').trim()
                const fCnpj = String(favRecord.cnpj || '').trim()
                if (fNome) {
                  setExtraFavorecidoOption({
                    value: favRecord.id,
                    label: fNome,
                    sublabel: fCnpj || undefined,
                    searchText: `${fNome} ${fCnpj}`.trim(),
                  })
                }
              }
            })
            .catch((favErr) => {
              console.warn(
                '[LancamentoLote] Não foi possível carregar favorecido da edição por ID:',
                favErr,
              )
            })
        }

        // Busca e injeção de Conta de Pagamento se vinculada
        if (cpId) {
          pb.collection('contas_pagamento')
            .getOne(cpId, { fields: 'id,nome,tipo', requestKey: null })
            .then((cpRecord) => {
              if (cpRecord && isEffectActive && !editFetchCancelledRef.current) {
                const cpNome = String(cpRecord.nome || '').trim()
                const cpTipo = String(cpRecord.tipo || '').trim()
                if (cpNome) {
                  setExtraContaPagamentoOption({
                    value: cpRecord.id,
                    label: cpNome,
                    sublabel: cpTipo || undefined,
                    searchText: `${cpNome} ${cpTipo}`.trim(),
                  })
                }
              }
            })
            .catch((cpErr) => {
              console.warn(
                '[LancamentoLote] Não foi possível carregar conta de pagamento por ID:',
                cpErr,
              )
            })
        }

        // Busca e injeção de Conferente se vinculado
        if (confId) {
          pb.collection('conferentes')
            .getOne(confId, { fields: 'id,nome', requestKey: null })
            .then((confRecord) => {
              if (confRecord && isEffectActive && !editFetchCancelledRef.current) {
                const confNome = String(confRecord.nome || '').trim()
                if (confNome) {
                  setExtraConferenteOption({
                    value: confRecord.id,
                    label: confNome,
                    searchText: confNome,
                  })
                }
              }
            })
            .catch((confErr) => {
              console.warn('[LancamentoLote] Não foi possível carregar conferente por ID:', confErr)
            })
        }

        // CHANGE 2: Checar se a importação de XML aconteceu antes de sobrescrever header e lines
        if (!isEffectActive || editFetchCancelledRef.current) return

        const rawRecordNatureza = first.natureza ? String(first.natureza).trim() : ''
        const normRecNat = rawRecordNatureza
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        const resolvedNatureza: 'Debito' | 'Credito' =
          normRecNat === 'credito'
            ? 'Credito'
            : normRecNat === 'debito'
              ? 'Debito'
              : rawTipo
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .includes('credito')
                ? 'Credito'
                : 'Debito'

        // Resolver Data Vcto (lote) a partir dos registros carregados: menor vencimento válido (ISO)
        const validVencimentos = records
          .map((r) => (r.vencimento ? String(r.vencimento).slice(0, 10).trim() : ''))
          .filter((v) => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v)))
          .sort()
        const earliestVenc = validVencimentos.length > 0 ? validVencimentos[0] : ''
        const earliestVencDisplay = earliestVenc ? isoToBRDate(earliestVenc) : ''

        const headerDataIso = masterRecord?.data
          ? String(masterRecord.data).slice(0, 10)
          : first.data
            ? String(first.data).slice(0, 10)
            : getTodayString()

        const headerVencIso = masterRecord?.vencimento
          ? String(masterRecord.vencimento).slice(0, 10)
          : earliestVenc

        setHeader((prev) => ({
          ...prev,
          favorecido: headerFavId,
          data: headerDataIso,
          documento: first.documento ? String(first.documento) : '',
          filial: filialIdVal,
          natureza: resolvedNatureza,
          tipo: resolvedTipo,
          conta_pagamento: cpId,
          recorrencia: recorrenciaVal,
          num_parcelas: numParcelasStr,
          primeiro_vencimento: primeiroVencStr,
          intervalo_dias: intervaloDiasStr,
          conciliado: isDuplicating ? false : Boolean(first.conciliado),
          nf_assinada: Boolean(first.nf_assinada),
          conferente_id: confId,
          codigo_barras: extractedBarcode,
          transf_mogo: transfMogoVal,
          data_display: isoToBRDateShort(headerDataIso),
          vencimento_lote: headerVencIso || prev.vencimento_lote,
          vencimento_lote_display: headerVencIso
            ? isoToBRDate(headerVencIso)
            : earliestVencDisplay || prev.vencimento_lote_display,
        }))

        // Reconstruct grid lines
        // If "Mais de uma vez", group records by conta (Item) so total is sum of parcelas
        if (!isParcelaRateio && recorrenciaVal === 'Mais de uma vez') {
          // AGRUPAMENTO POR PARCELA (Fábio, 16/11/2026).
          //
          // ANTES agrupava por CONTA e somava todas as parcelas daquela conta:
          // um empréstimo de 48 parcelas x 2 itens (amortização + juros) virava
          // DUAS linhas — amortização R$ 196.265,76 e juros R$ 81.930,24 —
          // escondendo as 48 ocorrências e tornando impossível editar uma só.
          //
          // AGORA usa `parcela_atual`, que já casa os itens da mesma ocorrência:
          // a grade mostra uma linha por ITEM, com a parcela ao lado; o par
          // amortização+juros da parcela 7 fica identificado como parcela 7.
          // E a liquidação, que é por PARCELA, trava os dois juntos.
          // NÃO SOMAR ITENS DIFERENTES NA MESMA LINHA (Fábio, 08/12/2026 — NF 56318).
          //
          // A chave era (parcela + conta). Quando a nota traz VÁRIOS itens que caem
          // na MESMA conta — Casa Flora, 4 vinhos na Transitória a Pagar — os 4
          // colapsavam numa linha por parcela: a grade mostrava Qtd/Peso 2,260 e
          // R$ Unit 500,02 onde o real era 6 un e R$ 45,42, e o item não podia ser
          // editado sozinho.
          //
          // A identidade é (sku | produto | codigo_xml | descricao), nessa ordem, e
          // SÓ entra na chave quando a conta tem mais de uma identidade no lote.
          // Assim o lote legado cd23d290 — sku numa parcela e vazio na outra —
          // continua numa linha só (uma identidade na conta) e não fatia.
          // Conferido nos 67 lotes parcelados ativos: 2 contas separam, 0 casos de
          // identidade repetida na mesma parcela, 0 linhas sem identidade.
          const identidadeDoItem = (r: Record<string, unknown>): string => {
            const skuId = extractRelationId(r.sku)
            if (skuId) return `sku:${skuId}`
            const produtoId = extractRelationId(r.produto)
            if (produtoId) return `prod:${produtoId}`
            const codigoXml = String(r.codigo_xml || '').trim()
            if (codigoXml) return `cod:${codigoXml}`
            const desc = String(r.descricao || '')
              .trim()
              .toLowerCase()
            return desc ? `desc:${desc}` : ''
          }

          const identidadesPorConta = new Map<string, Set<string>>()
          for (const rec of records) {
            const contaDoRec = extractRelationId(rec.conta)
            const ident = identidadeDoItem(rec)
            if (!ident) continue
            if (!identidadesPorConta.has(contaDoRec))
              identidadesPorConta.set(contaDoRec, new Set<string>())
            identidadesPorConta.get(contaDoRec)!.add(ident)
          }

          // AGRUPAMENTO POR ITEM, NÃO POR (ITEM x PARCELA) — 3.1.A (Fábio, 09/12/2026).
          //
          // ANTES a chave era `p{parcela}|{conta}[|{identidade}]`: um lote de 4x
          // com 2 itens abria com 8 linhas, e o dono precisava ler a mesma
          // mercadoria 4 vezes. MEDIDO nos 71 lotes ativos: 806 linhas hoje,
          // 86 agrupando por item. O lote de 48x x 2 itens (Giro Sicredi) sai de
          // 96 linhas para 2.
          //
          // A PARCELA CONTINUA EXISTINDO — só sai da CHAVE. Ela é reconstruída em
          // `dataAgrupamento` (menor parcela do grupo) para a coluna "Parcela" e
          // para a trava por parcela paga, que continuam funcionando.
          //
          // `parcelasDoLote` diz se ESTE lote é parcelado: só então a parcela sai
          // da chave. Compra de 1x mantém o comportamento antigo.
          const parcelasDoLote = records.some(
            (r) => typeof r.parcela_atual === 'number' && r.parcela_atual > 0,
          )
          const groupMap = new Map<string, Record<string, unknown>[]>()
          const dataAgrupamento = new Map<string, { parcela: number | null; num: number | null }>()
          for (const rec of records) {
            const parcelaNum =
              typeof rec.parcela_atual === 'number' && rec.parcela_atual > 0
                ? rec.parcela_atual
                : null
            const contaDoRec = extractRelationId(rec.conta)
            const temVariosItens = (identidadesPorConta.get(contaDoRec)?.size || 0) > 1
            const ident = temVariosItens ? identidadeDoItem(rec) : ''
            // chave: conta (+ identidade do item quando a conta abriga mais de um
            // item). SEM a parcela — é isso que colapsa as N ocorrências numa
            // linha só. Sem parcela, cada registro é sua linha.
            const chave = parcelasDoLote
              ? `${contaDoRec}${ident ? `|${ident}` : ''}`
              : `solo|${String(rec.id)}`
            if (!groupMap.has(chave)) {
              groupMap.set(chave, [])
              dataAgrupamento.set(chave, {
                parcela: parcelaNum,
                num: typeof rec.num_parcelas === 'number' ? rec.num_parcelas : null,
              })
            } else if (parcelaNum !== null) {
              // Mantém a MENOR parcela do grupo: é a que a linha representa, e é
              // sobre ela que a trava de liquidação pergunta.
              const atual = dataAgrupamento.get(chave)?.parcela
              if (typeof atual !== 'number' || parcelaNum < atual) {
                const reg = dataAgrupamento.get(chave)!
                dataAgrupamento.set(chave, { ...reg, parcela: parcelaNum })
              }
            }
            groupMap.get(chave)!.push(rec)
          }

          const reconstructedLines: GridLine[] = []
          let ambiguoNoAgrupamento = false
          groupMap.forEach((groupRecords, cId) => {
            const baseRec = groupRecords[0]
            const sumValor = groupRecords.reduce((acc, r) => acc + (Number(r.valor) || 0), 0)
            const roundedTotal = Math.round(sumValor * 100) / 100

            const qtdNum = typeof baseRec.qtd === 'number' ? baseRec.qtd : null
            const rawPesoGravado = typeof baseRec.peso_total === 'number' ? baseRec.peso_total : 0

            // PESO POR PARCELA NA LEITURA (Fábio, 17/11/2026).
            //
            // Nos lançamentos ANTIGOS (`peso_por_parcela` diferente de true) cada
            // parcela carrega o `peso_total` INTEIRO da linha, enquanto o `valor`
            // já é o da parcela. Sem dividir na leitura a tela mostrava
            // Qtd/Peso = 1.000 ao lado de Valor = R$ 1.210 e calculava
            // $ Unit = R$ 1,21 — metade do custo real (R$ 2,42).
            //
            // A divisão é só para EXIBIÇÃO. Ao salvar, o payload grava a parte e
            // marca `peso_por_parcela = true` (ver `payloadsToCreate`).
            // PESO AO AGRUPAR POR ITEM (3.1.A).
            //
            // Aqui a linha passou a valer o ITEM (todas as parcelas juntas), não
            // uma ocorrência. O valor já é a soma do grupo (`roundedTotal`), então
            // o peso tem de ser o do item também.
            //
            // MEDIDO nos 87 grupos dos 71 lotes, comparando com o `valor_peso_kg`
            // gravado (a razão verdadeira do save):
            //   somar o peso das N parcelas ...... 11 de 87  <- peso_por_parcela=true
            //                                                  grava A PARTE em cada
            //                                                  uma, então somar dobra
            //   pegar o MAIOR peso do grupo ...... 73 de 87  <- é este
            // O regime legado (peso_por_parcela=false) repete o total em cada
            // parcela: o maior JÁ É o total do item.
            // No regime novo cada parcela carrega a parte, e somar é o certo —
            // por isso as duas regras convivem, decididas registro a registro.
            const pesosDoGrupo = groupRecords.map((r) =>
              typeof r.peso_total === 'number' ? r.peso_total : Number(r.peso_total) || 0,
            )
            const grupoTemParcela = groupRecords.some((r) => r.peso_por_parcela === true)
            const pesoDoGrupo = parcelasDoLote
              ? grupoTemParcela
                ? Math.round(pesosDoGrupo.reduce((a, b) => a + b, 0) * 100000) / 100000
                : Math.max(...pesosDoGrupo)
              : rawPesoGravado
            const rawPeso = parcelasDoLote ? pesoDoGrupo : rawPeso

            // Custo por unidade de CONSUMO: aplica o FCCE quando a linha está em
            // unidade diferente do consumo (ver `calculateValorKg`).
            const convRecon = conversaoDaLinha({
              conta: extractRelationId(baseRec.conta),
              unidade_medida: extractRelationId(baseRec.unidade_medida),
            } as GridLine)
            const calcKg = calculateValorKg(
              roundedTotal,
              rawPeso,
              qtdNum ?? 0,
              convRecon.fator,
              convRecon.linhaEhConsumo,
            )
            // VENCIMENTO AO AGRUPAR POR ITEM (3.1.A): `baseRec` é o primeiro
            // registro do grupo, que pode ser a parcela 7. A data da linha tem de
            // ser a da MENOR parcela do grupo (a mesma que a coluna Parcela mostra).
            const recMaisAntiga = parcelasDoLote
              ? groupRecords.reduce((a, b) => {
                  const pa =
                    typeof a.parcela_atual === 'number' && a.parcela_atual > 0
                      ? a.parcela_atual
                      : 9999
                  const pb =
                    typeof b.parcela_atual === 'number' && b.parcela_atual > 0
                      ? b.parcela_atual
                      : 9999
                  return pb < pa ? b : a
                }, baseRec)
              : baseRec
            const vencIso = recMaisAntiga.vencimento
              ? String(recMaisAntiga.vencimento).slice(0, 10)
              : ''
            const lineFavId = extractRelationId(baseRec.favorecido)
            const restoredFavorecido =
              lineFavId && (!headerFavId || lineFavId !== headerFavId) ? lineFavId : ''

            reconstructedLines.push({
              id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
              // `cId` é a CHAVE do Map (`p1|<conta>` ou `solo|<id>`), NÃO o id da
              // conta. Usá-la aqui fazia a linha nascer com um valor que não
              // existe no plano: o combo mostrava "Conta selecionada" e o aviso
              // "conta não vinculada ao favorecido" em todas as linhas
              // parceladas (Fábio, 16/11/2026). A conta vem do próprio registro.
              conta: extractRelationId(baseRec.conta),
              // CORREÇÃO 12/11/2026: preservar o item já gravado ao reabrir o registro.
              sku: extractRelationId(baseRec.sku) || undefined,
              produto: extractRelationId(baseRec.produto) || undefined,
              favorecido: restoredFavorecido,
              qtd: qtdNum !== null ? String(qtdNum) : '',
              unidade_medida: extractRelationId(baseRec.unidade_medida),
              peso_total: rawPeso > 0 ? formatWeightBR(rawPeso) : '',
              peso_total_num: rawPeso,
              valor_total: roundedTotal > 0 ? formatCurrencyBR(roundedTotal) : '',
              valor_total_num: roundedTotal,
              valor_peso_kg_num: calcKg,
              vencimento: vencIso,
              vencimento_display: isoToBRDate(vencIso),
              vencimento_auto: false,
              manualEdited: Boolean(vencIso),
              tipo_mov: String(baseRec.tipo_mov || 'Nao Gera XML'),
              destino: String(baseRec.destino || resolvedFilialRecord?.nome || ''),
              descricao: String(baseRec.descricao || ''),
              validado: isDuplicating
                ? false
                : isDraftRecord({
                      isDraftEdit: recordIsDraft,
                      records: groupRecords as Array<{
                        origem_importacao?: string | null
                        aguardando_aprovacao?: boolean | null
                      }>,
                      origem_importacao: baseRec.origem_importacao as string | null,
                      aguardando_aprovacao: baseRec.aguardando_aprovacao === true,
                    })
                  ? false
                  : typeof baseRec.validado === 'boolean'
                    ? baseRec.validado
                    : Boolean(baseRec.validado),
              ativo: baseRec.ativo !== false,
              origem_importacao: baseRec.origem_importacao as string | undefined,
              aguardando_aprovacao: baseRec.aguardando_aprovacao === true,
              // Índice de casamento da ocorrência + trava do par liquidado.
              parcelaAtual: dataAgrupamento.get(cId)?.parcela ?? null,
              numParcelas: dataAgrupamento.get(cId)?.num ?? null,
              registroId: String(baseRec.id || '') || null,
              registrosPorParcela: (() => {
                const mapa: Record<number, string> = {}
                for (const r of groupRecords) {
                  const p =
                    typeof r.parcela_atual === 'number' && r.parcela_atual > 0 ? r.parcela_atual : 1
                  if (mapa[p]) ambiguoNoAgrupamento = true
                  else mapa[p] = String(r.id)
                }
                return mapa
              })(),
              parcelaLiquidada: groupRecords.some((r) => Boolean(r.liquidado)),
            })
          })

          mapaRegistrosAmbiguoRef.current = ambiguoNoAgrupamento
          if (!editFetchCancelledRef.current) {
            setLines(reconstructedLines.length > 0 ? reconstructedLines : [createEmptyGridLine()])
          }
        } else {
          // "Nao se repete" or "Sempre": cada registro = uma linha.
          // Também cai aqui o "Mais de uma vez" quando o grid representa o lote
          // inteiro (ver o ramo de agrupamento por CONTA mais abaixo).
          const reconstructedLines: GridLine[] = records.map((rec) => {
            const v = Number(rec.valor) || 0
            const roundedTotal = Math.round(v * 100) / 100
            const rawPeso = typeof rec.peso_total === 'number' ? rec.peso_total : 0
            const qtdNum = typeof rec.qtd === 'number' ? rec.qtd : null
            const calcKg = calculateValorKg(roundedTotal, rawPeso, qtdNum ?? 0)
            // (Fábio, 15/12/2026) A LINHA NÃO HERDA A DATA DO REGISTRO.
            //
            // ANTES: sem `vencimento`, a linha nascia com `rec.data` — a
            // COMPETÊNCIA — e passava a carregar uma data que ninguém digitou no
            // campo Vcto. Como o save do rascunho dá precedência ao vencimento da
            // LINHA, esse valor fabricado vencia o Vcto do cabeçalho: a data que o
            // dono acabou de digitar era descartada e a antiga voltava na lista.
            // Vazio é vazio: sem vencimento no registro, a linha fica sem data.
            const vencIso = rec.vencimento ? String(rec.vencimento).slice(0, 10) : ''
            const lineFavId = extractRelationId(rec.favorecido)
            const restoredFavorecido =
              lineFavId && (!headerFavId || lineFavId !== headerFavId) ? lineFavId : ''

            return {
              id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
              conta: extractRelationId(rec.conta),
              // CORREÇÃO 12/11/2026: preservar o item já gravado ao reabrir o registro.
              // Sem isto, salvar de novo apagaria o vínculo que existia.
              sku: extractRelationId(rec.sku) || undefined,
              produto: extractRelationId(rec.produto) || undefined,
              favorecido: restoredFavorecido,
              qtd: typeof rec.qtd === 'number' ? String(rec.qtd) : '',
              unidade_medida: extractRelationId(rec.unidade_medida),
              peso_total: rawPeso > 0 ? formatWeightBR(rawPeso) : '',
              peso_total_num: rawPeso,
              valor_total: roundedTotal > 0 ? formatCurrencyBR(roundedTotal) : '',
              valor_total_num: roundedTotal,
              valor_peso_kg_num: calcKg,
              valor_peso_kg_gravado:
                typeof rec.valor_peso_kg === 'number'
                  ? rec.valor_peso_kg
                  : Number(rec.valor_peso_kg) || undefined,
              vencimento: vencIso,
              vencimento_display: isoToBRDate(vencIso),
              vencimento_auto: false,
              manualEdited: Boolean(vencIso),
              tipo_mov: String(rec.tipo_mov || 'Nao Gera XML'),
              destino: String(rec.destino || resolvedFilialRecord?.nome || ''),
              descricao: String(rec.descricao || ''),
              validado: isDuplicating
                ? false
                : isDraftRecord({
                      isDraftEdit: recordIsDraft,
                      origem_importacao: rec.origem_importacao as string | null,
                      aguardando_aprovacao: rec.aguardando_aprovacao === true,
                      validado: rec.validado === true,
                    })
                  ? false
                  : typeof rec.validado === 'boolean'
                    ? rec.validado
                    : Boolean(rec.validado),
              ativo: rec.ativo !== false,
              origem_importacao: rec.origem_importacao as string | undefined,
              aguardando_aprovacao: rec.aguardando_aprovacao === true,
              registrosPorParcela: {
                [typeof rec.parcela_atual === 'number' && rec.parcela_atual > 0
                  ? rec.parcela_atual
                  : 1]: String(rec.id),
              },
            }
          })
          // Lote parcelado aberto registro a registro: cada linha é UMA parcela, mas o
          // salvamento gera todas as parcelas por linha — a ligação não é 1:1. Caminho antigo.
          mapaRegistrosAmbiguoRef.current = records.some(
            (r) => typeof r.parcela_atual === 'number' && r.parcela_atual > 0,
          )

          // Preserva todas as linhas reconstruídas em edição de rascunho com múltiplos itens
          // Mostra todos os itens na grade sem colapsar para uma única linha
          if (!editFetchCancelledRef.current) {
            setLines(reconstructedLines.length > 0 ? reconstructedLines : [createEmptyGridLine()])
          }
        }

        // Sucesso completo: marca registro como totalmente carregado
        if (isEffectActive && !editFetchCancelledRef.current) {
          fullyLoadedIdRef.current = cleanId
        }
      } catch (err) {
        if (isEffectActive && !editFetchCancelledRef.current) {
          console.error('Erro ao buscar lote para edição/duplicação:', err)
          // Guard 2: Exibir toast com ação Recarregar pontual, sem retry automático
          toast({
            variant: 'destructive',
            title: 'Não foi possível carregar o lançamento',
            action: (
              <ToastAction
                altText="Recarregar"
                onClick={() => {
                  inFlightIdRef.current = null
                  fullyLoadedIdRef.current = null
                  setLoadingEditData(true)
                  fetchEditLote()
                }}
              >
                Recarregar
              </ToastAction>
            ),
          })
        }
      } finally {
        // Guard 1 & 2: Libera flag in-flight sempre e desliga loading incondicionalmente
        inFlightIdRef.current = null
        setLoadingEditData(false)
      }
    }

    fetchEditLote()

    return () => {
      isEffectActive = false
    }
  }, [
    open,
    editLoteId,
    duplicateLoteId,
    editSeriesId,
    editSeriesFrom,
    loadOptions,
    defaultTipoLancamento,
    defaultFavorecidoId,
    defaultPlanoContaId,
    defaultDescricao,
    defaultValor,
    defaultVencimento,
  ])

  // CHANGE 1: Debounced server-side search for Favorecido
  const handleFavorecidoSearch = useCallback(async (searchTerm: string) => {
    const term = searchTerm.trim()
    // If empty search term, restore default first page of favorecidos
    if (!term) {
      if (defaultFavorecidosOptionsRef.current.length > 0) {
        setFavorecidosOptions(defaultFavorecidosOptionsRef.current)
      }
      return
    }

    setLoadingFavorecidos(true)
    try {
      const escaped = term.replace(/"/g, '\\"')
      const filter = `ativo = true && (nome ~ "${escaped}" || cnpj ~ "${escaped}")`

      const res = await pb.collection('fornecedores').getList(1, 50, {
        filter,
        sort: 'nome',
        fields: 'id,nome,cnpj',
        requestKey: null,
      })

      const opts: ComboboxOption[] = (Array.isArray(res.items) ? res.items : [])
        .map((r) => {
          const nome = String(r?.nome || '').trim()
          const cnpj = String(r?.cnpj || '').trim()
          return {
            value: r.id,
            label: nome,
            sublabel: cnpj || undefined,
            searchText: `${nome} ${cnpj}`.trim(),
          }
        })
        .filter((o) => Boolean(o.value && o.label))

      setFavorecidosOptions(opts)
    } catch (err) {
      // Don't toast if request was aborted or component unmounted
      console.warn('Erro ao buscar favorecidos:', err)
    } finally {
      setLoadingFavorecidos(false)
    }
  }, [])

  const handleFavorecidoResetSearch = useCallback(() => {
    if (defaultFavorecidosOptionsRef.current.length > 0) {
      setFavorecidosOptions(defaultFavorecidosOptionsRef.current)
    }
  }, [])

  const [pendingFavorecidoAction, setPendingFavorecidoAction] = useState<{
    type: 'create' | 'edit'
    target: 'header' | string
    favorecidoId?: string
  } | null>(null)

  const resolveAndCommitFavorecido = useCallback(
    async (
      target: 'header' | string,
    ): Promise<{
      id: string | null
      hadPendingText: boolean
      resolved: boolean
    }> => {
      const isHeader = !target || target === 'header'
      const currentVigente = isHeader
        ? header.favorecido || null
        : lines.find((l) => l.id === target)?.favorecido || null

      const pendingText = isHeader
        ? (pendingFavorecidoTextRef.current.header || '').trim()
        : (pendingFavorecidoTextRef.current.lines.get(target) || '').trim()

      if (!pendingText) {
        return {
          id: currentVigente,
          hadPendingText: false,
          resolved: true,
        }
      }

      const lower = pendingText.toLowerCase()
      const normPending = normalizeSearchText(pendingText)

      // Monta pool local com deduplicação: favorecidosOptions + knownFavorecidosRef
      const poolMap = new Map<string, ComboboxOption>()
      if (Array.isArray(favorecidosOptions)) {
        for (const opt of favorecidosOptions) {
          if (opt?.value) poolMap.set(opt.value, opt)
        }
      }
      if (knownFavorecidosRef.current) {
        for (const [id, opt] of knownFavorecidosRef.current.entries()) {
          if (id && opt && !poolMap.has(id)) poolMap.set(id, opt)
        }
      }
      const localPool = Array.from(poolMap.values())

      const applyMatch = (opt: ComboboxOption) => {
        if (isHeader) {
          setExtraFavorecidoOption(opt)
          setHeader((prev) => ({ ...prev, favorecido: opt.value }))
          setHeaderErrors((prev) => {
            const copy = { ...prev }
            delete copy.favorecido
            return copy
          })
          fetchFavorecidoFormaPgto(opt.value, 'header')
          pendingFavorecidoTextRef.current.header = ''
        } else {
          setExtraLineFavorecidoOptions((prev) => {
            const next = new Map(prev)
            next.set(opt.value, opt)
            return next
          })
          setLines((prev) =>
            prev.map((l) => (l.id === target ? { ...l, favorecido: opt.value } : l)),
          )
          pendingFavorecidoTextRef.current.lines.delete(target)
        }
        knownFavorecidosRef.current.set(opt.value, opt)
      }

      // 1. Local exact match (case-insensitive e acento-insensível)
      const exactLocal = localPool.find((o) => {
        const l = (o.label || '').trim().toLowerCase()
        const st = (o.searchText || '').trim().toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l === lower ||
          st === lower ||
          (normPending && (normL === normPending || normSt === normPending))
        )
      })
      if (exactLocal) {
        applyMatch(exactLocal)
        return { id: exactLocal.value, hadPendingText: true, resolved: true }
      }

      // 2. Local unique partial match
      const partialLocal = localPool.filter((o) => {
        const l = (o.label || '').toLowerCase()
        const st = (o.searchText || '').toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l.includes(lower) ||
          st.includes(lower) ||
          (normPending && (normL.includes(normPending) || normSt.includes(normPending)))
        )
      })
      if (partialLocal.length === 1) {
        applyMatch(partialLocal[0])
        return { id: partialLocal[0].value, hadPendingText: true, resolved: true }
      }

      // 3. Fallback: busca robusta no servidor (coleção 'fornecedores'/'favorecidos')
      try {
        const escaped = pendingText.replace(/"/g, '\\"')
        const filter = `ativo = true && (nome ~ "${escaped}" || cnpj ~ "${escaped}")`
        const res = await pb.collection('fornecedores').getList(1, 20, {
          filter,
          sort: 'nome',
          fields: 'id,nome,cnpj',
          requestKey: null,
        })
        const items = Array.isArray(res.items) ? res.items : []

        if (items.length > 0) {
          const serverOpts: ComboboxOption[] = items.map((r) => {
            const nome = String(r?.nome || '').trim()
            const cnpj = String(r?.cnpj || '').trim()
            return {
              value: r.id,
              label: nome,
              sublabel: cnpj || undefined,
              searchText: `${nome} ${cnpj}`.trim(),
            }
          })

          // 3a. Exact match no servidor
          const exactServer = serverOpts.find((o) => {
            const l = o.label.trim().toLowerCase()
            const st = o.searchText ? o.searchText.trim().toLowerCase() : ''
            const normL = normalizeSearchText(o.label)
            return l === lower || st === lower || normL === normPending
          })
          if (exactServer) {
            applyMatch(exactServer)
            return { id: exactServer.value, hadPendingText: true, resolved: true }
          }

          // 3b. Match único no servidor
          if (serverOpts.length === 1) {
            applyMatch(serverOpts[0])
            return { id: serverOpts[0].value, hadPendingText: true, resolved: true }
          }
        }
      } catch (err) {
        console.warn('[LancamentoLote] Erro ao buscar favorecido pendente no servidor:', err)
      }

      // Não resolveu nem local nem no servidor
      return {
        id: currentVigente,
        hadPendingText: true,
        resolved: false,
      }
    },
    [favorecidosOptions, fetchFavorecidoFormaPgto, header.favorecido, lines],
  )

  const commitPendingFavorecidoSelection = useCallback(
    (target?: 'header' | string): string | null => {
      const isHeader = !target || target === 'header'
      const currentVigente = isHeader
        ? header.favorecido || null
        : lines.find((l) => l.id === target)?.favorecido || null

      const pendingText = isHeader
        ? (pendingFavorecidoTextRef.current.header || '').trim()
        : (pendingFavorecidoTextRef.current.lines.get(target) || '').trim()

      if (!pendingText) return currentVigente

      const lower = pendingText.toLowerCase()
      const normPending = normalizeSearchText(pendingText)

      const poolMap = new Map<string, ComboboxOption>()
      if (Array.isArray(favorecidosOptions)) {
        for (const opt of favorecidosOptions) {
          if (opt?.value) poolMap.set(opt.value, opt)
        }
      }
      if (knownFavorecidosRef.current) {
        for (const [id, opt] of knownFavorecidosRef.current.entries()) {
          if (id && opt && !poolMap.has(id)) poolMap.set(id, opt)
        }
      }
      const localPool = Array.from(poolMap.values())

      const applyMatch = (opt: ComboboxOption) => {
        if (isHeader) {
          setExtraFavorecidoOption(opt)
          setHeader((prev) => ({ ...prev, favorecido: opt.value }))
          setHeaderErrors((prev) => {
            const copy = { ...prev }
            delete copy.favorecido
            return copy
          })
          fetchFavorecidoFormaPgto(opt.value, 'header')
          pendingFavorecidoTextRef.current.header = ''
        } else {
          setExtraLineFavorecidoOptions((prev) => {
            const next = new Map(prev)
            next.set(opt.value, opt)
            return next
          })
          setLines((prev) =>
            prev.map((l) => (l.id === target ? { ...l, favorecido: opt.value } : l)),
          )
          pendingFavorecidoTextRef.current.lines.delete(target)
        }
        knownFavorecidosRef.current.set(opt.value, opt)
      }

      // 1. Exact match local
      const exactMatch = localPool.find((o) => {
        const l = (o.label || '').trim().toLowerCase()
        const st = (o.searchText || '').trim().toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l === lower ||
          st === lower ||
          (normPending && (normL === normPending || normSt === normPending))
        )
      })
      if (exactMatch) {
        applyMatch(exactMatch)
        return exactMatch.value
      }

      // 2. Unique partial match local
      const partialMatches = localPool.filter((o) => {
        const l = (o.label || '').toLowerCase()
        const st = (o.searchText || '').toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l.includes(lower) ||
          st.includes(lower) ||
          (normPending && (normL.includes(normPending) || normSt.includes(normPending)))
        )
      })
      if (partialMatches.length === 1) {
        const match = partialMatches[0]
        applyMatch(match)
        return match.value
      }

      return currentVigente
    },
    [favorecidosOptions, fetchFavorecidoFormaPgto, header.favorecido, lines],
  )

  // Handlers para o diálogo inline de Favorecido
  const handleOpenFavorecidoCreate = useCallback(
    (target: 'header' | string) => {
      const resolvedFavId = commitPendingFavorecidoSelection(target)
      setPendingFavorecidoAction({
        type: 'create',
        target,
        favorecidoId: resolvedFavId ?? undefined,
      })
    },
    [commitPendingFavorecidoSelection],
  )

  const handleOpenFavorecidoEdit = useCallback(
    async (target: 'header' | string, favorecidoId?: string) => {
      const res = await resolveAndCommitFavorecido(target)

      // Se havia texto digitado e ele NÃO pôde ser resolvido nem local nem no servidor:
      // NUNCA abrir o diálogo com o favorecido antigo (stale).
      // Limpa o texto pendente, exibe toast e aborta.
      if (res.hadPendingText && !res.resolved) {
        if (!target || target === 'header') {
          pendingFavorecidoTextRef.current.header = ''
        } else {
          pendingFavorecidoTextRef.current.lines.delete(target)
        }
        toast({
          variant: 'destructive',
          title: 'Favorecido não identificado',
          description:
            'Não foi possível identificar o favorecido digitado. Selecione uma opção da lista ou cadastre um novo.',
        })
        return
      }

      const currentFavId = res.id || favorecidoId
      if (currentFavId) {
        setPendingFavorecidoAction({ type: 'edit', target, favorecidoId: currentFavId })
      }
    },
    [resolveAndCommitFavorecido],
  )

  // Consome a ação pendente de criação ou edição de Favorecido e abre o diálogo inline
  useEffect(() => {
    if (!pendingFavorecidoAction) return

    const action = pendingFavorecidoAction

    if (action.type === 'create') {
      setFavorecidoDialogMode('create')
      setFavorecidoEditingRecord(null)
      setFavorecidoDialogTargetField(action.target)
      setFavorecidoDialogOpen(true)
      setPendingFavorecidoAction(null)
      return
    }

    if (action.type === 'edit') {
      const idToLoad = action.favorecidoId
      if (!idToLoad) {
        setPendingFavorecidoAction(null)
        return
      }

      setFavorecidoDialogMode('edit')
      setFavorecidoDialogTargetField(action.target)
      setFavorecidoIsLoadingRecord(true)

      let isCancelled = false
      favorecidosService
        .getById(idToLoad)
        .then((record) => {
          if (isCancelled) return
          setFavorecidoEditingRecord(record)
          setFavorecidoDialogOpen(true)
          setPendingFavorecidoAction(null)
        })
        .catch((err) => {
          if (isCancelled) return
          console.warn('[LancamentoLote] Erro ao carregar favorecido para edição:', err)
          const rawMsg = getErrorMessage(err)
          const isGeneric =
            !rawMsg ||
            rawMsg === 'An unexpected error occurred.' ||
            rawMsg.toLowerCase().includes('failed to fetch')
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar favorecido',
            description: !isGeneric
              ? rawMsg
              : 'Não foi possível carregar os dados do favorecido. Tente novamente.',
          })
          setPendingFavorecidoAction(null)
        })
        .finally(() => {
          if (!isCancelled) {
            setFavorecidoIsLoadingRecord(false)
          }
        })

      return () => {
        isCancelled = true
      }
    }
  }, [pendingFavorecidoAction])

  const handleSaveFavorecido = useCallback(
    async (formData: FavorecidoCreateInput) => {
      setFavorecidoIsSubmitting(true)
      try {
        if (favorecidoDialogMode === 'create') {
          const created = await favorecidosService.create(formData)
          const newOpt: ComboboxOption = {
            value: created.id,
            label: created.nome,
            sublabel: created.cnpj || undefined,
            searchText: `${created.nome} ${created.cnpj || ''}`.trim(),
          }
          knownFavorecidosRef.current.set(created.id, newOpt)

          if (favorecidoDialogTargetField === 'header') {
            setExtraFavorecidoOption(newOpt)
            setHeader((prev) => ({ ...prev, favorecido: created.id }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.favorecido
              return copy
            })
          } else {
            // Linha específica no grid (favorecidoDialogTargetField é line.id)
            setExtraLineFavorecidoOptions((prev) => {
              const next = new Map(prev)
              next.set(created.id, newOpt)
              return next
            })
            updateLineField(favorecidoDialogTargetField, 'favorecido', created.id)
          }

          // Invalidar e refazer o fetch de planos_contas e forma padrão do favorecido recém-criado
          setFavorecidoPlanosCache((prev) => {
            const next = new Map(prev)
            next.delete(created.id)
            return next
          })
          fetchFavorecidoPlanosContas(created.id)
          invalidateLocalFavorecidoFormaCache(created.id)
          invalidateFavorecidoFilialCache(created.id)
          if (favorecidoDialogTargetField === 'header') {
            fetchFavorecidoFormaPgto(created.id, 'header')
          }

          toast({
            title: 'Sucesso',
            description: 'Favorecido criado com sucesso',
          })
          setFavorecidoDialogOpen(false)
        } else {
          // Edit mode
          if (!favorecidoEditingRecord) return
          const updated = await favorecidosService.update(favorecidoEditingRecord.id, formData)
          const updatedOpt: ComboboxOption = {
            value: updated.id,
            label: updated.nome,
            sublabel: updated.cnpj || undefined,
            searchText: `${updated.nome} ${updated.cnpj || ''}`.trim(),
          }
          knownFavorecidosRef.current.set(updated.id, updatedOpt)

          if (favorecidoDialogTargetField === 'header') {
            setExtraFavorecidoOption(updatedOpt)
            setHeader((prev) => ({ ...prev, favorecido: updated.id }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.favorecido
              return copy
            })
          } else {
            // Linha específica no grid (favorecidoDialogTargetField é line.id)
            setExtraLineFavorecidoOptions((prev) => {
              const next = new Map(prev)
              next.set(updated.id, updatedOpt)
              return next
            })
            updateLineField(favorecidoDialogTargetField, 'favorecido', updated.id)
          }

          // Se o header estiver apontando para este favorecido (mesmo se o alvo foi uma linha), atualiza a opção extra
          setExtraFavorecidoOption((prev) => {
            if (favorecidoDialogTargetField === 'header' || prev?.value === updated.id) {
              return updatedOpt
            }
            return prev
          })

          // Atualizar opções das linhas se presente
          setExtraLineFavorecidoOptions((prev) => {
            const next = new Map(prev)
            next.set(updated.id, updatedOpt)
            return next
          })

          // Também atualizar na lista corrente de favorecidosOptions se estiver presente
          setFavorecidosOptions((prev) =>
            prev.map((opt) => (opt.value === updated.id ? updatedOpt : opt)),
          )

          // Invalidar e refazer o fetch de planos_contas e forma padrão do favorecido atualizado
          setFavorecidoPlanosCache((prev) => {
            const next = new Map(prev)
            next.delete(updated.id)
            return next
          })
          fetchFavorecidoPlanosContas(updated.id)
          invalidateLocalFavorecidoFormaCache(updated.id)
          invalidateFavorecidoFilialCache(updated.id)
          if (favorecidoDialogTargetField === 'header' || header.favorecido === updated.id) {
            fetchFavorecidoFormaPgto(updated.id, 'header')
          }

          toast({
            title: 'Sucesso',
            description: 'Favorecido atualizado com sucesso',
          })
          setFavorecidoDialogOpen(false)
        }
      } catch (err) {
        console.warn('[LancamentoLote] Erro ao salvar favorecido:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar favorecido',
          description: obterMensagemErroUnificada(
            err,
            'Não foi possível salvar o favorecido. Tente novamente.',
          ),
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSaveFavorecido(formData)}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setFavorecidoIsSubmitting(false)
      }
    },
    [favorecidoDialogMode, favorecidoEditingRecord, favorecidoDialogTargetField],
  )

  // Recorrência bloqueada e conta sem recorrência derivadas
  const recorrenciaBloqueada = useMemo<boolean>(() => {
    if (header.recorrencia !== 'Sempre') return false
    return lines.some((line) => {
      const contaId = (line.conta || '').trim()
      if (!contaId) return false
      const contaInfo = planoContasMap.get(contaId)
      return !contaInfo || !contaInfo.habilita_recorrencia
    })
  }, [header.recorrencia, lines, planoContasMap])

  const contaSemRecorrencia = useMemo<boolean>(() => {
    const firstNonEmptyLine = lines.find((line) => Boolean((line.conta || '').trim()))
    if (!firstNonEmptyLine) return false
    const contaId = (firstNonEmptyLine.conta || '').trim()
    const contaInfo = planoContasMap.get(contaId)
    return !contaInfo || !contaInfo.habilita_recorrencia
  }, [lines, planoContasMap])

  // CHANGE 4: Link Forma de Pgto to Conta de Pgto e Filial selecionada
  // Ao selecionar uma Filial no cabeçalho, filtra as contas de pagamento autorizadas para aquela filial.
  // Em cima disso, filtra pelas contas compatíveis com a Forma de Pgto selecionada (contas_compativeis).
  // Se nenhuma filial estiver selecionada, mantém o filtro apenas por forma de pagamento.
  const { filteredContasPagamentoOptions, contaPagamentoMismatch } = useMemo(() => {
    const { filteredContas, selectedFilialId, allowedContaIds } = filterContasPagamento(
      rawContasPagamento,
      header.filial,
      rawFiliais,
      header.tipo,
      formasPgto,
      formasPgtoError,
    )

    const opts: ComboboxOption[] = filteredContas
      .filter((r) => r && r.id)
      .map((r) => ({
        value: String(r.id),
        label: String(r.nome || '').trim(),
        sublabel: r.tipo ? String(r.tipo).trim() : undefined,
        searchText: `${r.nome || ''} ${r.tipo || ''}`.trim(),
      }))
      .filter((o) => Boolean(o.value && o.label))

    // Se houver extraContaPagamentoOption, só inclui se pertencer à filial selecionada (ou se nenhuma filial selecionada)
    // e se for exatamente a conta atualmente selecionada no cabeçalho
    if (
      extraContaPagamentoOption &&
      !opts.some((o) => o.value === extraContaPagamentoOption.value)
    ) {
      const isCurrentlySelected = header.conta_pagamento === extraContaPagamentoOption.value
      const extraBelongsToFilial =
        !selectedFilialId ||
        (Array.isArray(rawContasPagamento) &&
          rawContasPagamento.some(
            (c) =>
              c.id === extraContaPagamentoOption.value &&
              Array.isArray(c.filiais) &&
              c.filiais.includes(selectedFilialId),
          ))

      if (isCurrentlySelected && extraBelongsToFilial) {
        opts.unshift(extraContaPagamentoOption)
      }
    }

    // Check mismatch: if conta_pagamento is selected, check if it's allowed by filial and forma
    let mismatch = false
    if (header.conta_pagamento) {
      const contaBelongsToFilial =
        !selectedFilialId ||
        (Array.isArray(rawContasPagamento) &&
          rawContasPagamento.some(
            (c) =>
              c.id === header.conta_pagamento &&
              Array.isArray(c.filiais) &&
              c.filiais.includes(selectedFilialId!),
          ))
      const contaCompatibleWithForma =
        !allowedContaIds || allowedContaIds.includes(header.conta_pagamento)
      if (!contaBelongsToFilial || !contaCompatibleWithForma) {
        mismatch = true
      }
    }

    return {
      filteredContasPagamentoOptions: opts,
      contaPagamentoMismatch: mismatch,
    }
  }, [
    header.filial,
    header.tipo,
    header.conta_pagamento,
    formasPgto,
    formasPgtoError,
    rawContasPagamento,
    rawFiliais,
    extraContaPagamentoOption,
  ])

  // XML NFe Response Type
  interface NFeImportResult {
    tipoDocumento?: 'nfe' | 'consumo' | 'fgts' | string
    tipoConsumo?: 'telefonia' | 'internet' | 'energia' | 'agua' | 'outro' | string
    origemCache?: string
    hash_documento?: string
    chave_acesso: string
    numero_nf: string
    serie: string
    data_emissao: string
    natureza_operacao: string
    emitente_cnpj: string
    emitente_nome: string
    fornecedor_id?: string
    destinatario_cnpj: string
    destinatario_nome: string
    codigo_barras?: string | null
    texto_extraido?: string | null
    plano_contas_sugerido_id?: string | null
    plano_contas_sugerido_codigo?: number | string | null
    itens: Array<{
      numero_item: number
      codigo_produto: string
      descricao: string
      descricao_xml?: string
      ncm: string
      quantidade: number
      unidade: string
      valor_unitario: number
      valor_total: number
    }>
    valor_total_nf: number
    vencimento: string | null
    parcelas?: Array<{
      numero: string
      vencimento: string
      valor: number
    }>
    pagamento_codigo: string | null
    pagamento_nome_sugerido: string | null
    pagamento_valor: number | null
    informacoes_complementares: string | null
  }
  interface DeparaResolveItemResult {
    codigo_produto: string
    descricao: string
    matched: boolean
    skuId: string | null
    skuLabel: string | null
    fator_conversao: number
    confianca: 'auto' | 'manual' | null
    conta?: string | null
    conta_resolvida?: string | null
  }

  interface DeparaResolveResponse {
    results: DeparaResolveItemResult[]
  }

  // Mapeamento fixo de Favorecido para guias tributárias (das, dare, darf, inss, iss)
  const TAX_GUIDE_FAVORECIDO_MAP: Record<string, string> = {
    das: 'RECEITA FEDERAL',
    dare: 'SECRETARIA DA FAZENDA SP',
    darf: 'DARF',
    inss: 'INSS',
    iss: 'ISS',
  }

  // Helper para verificar se o lote já tem dados preenchidos
  const isLoteFilled = useCallback((): boolean => {
    if (header.favorecido.trim()) return true
    if (header.documento.trim()) return true
    if (header.vencimento_lote.trim()) return true
    if (header.conferente_id.trim()) return true
    if (lines.length > 1) return true
    if (lines.length === 1) {
      const l = lines[0]
      if (l.conta.trim()) return true
      if (l.valor_total_num > 0) return true
      if (l.peso_total_num > 0) return true
      if (l.descricao.trim()) return true
    }
    return false
  }, [header, lines])

  const [xmlInformacoesComplementares, setXmlInformacoesComplementares] = useState<string>('')

  // Processamento e aplicação dos dados do XML no Lote
  const applyXmlData = useCallback(
    async (parsed: NFeImportResult) => {
      // CHANGE 2: Invalidar qualquer fetchEditLote em voo para que não sobrescreva a importação de XML
      editFetchCancelledRef.current = true
      // DEBUG LOG
      console.log('[LancamentoLote] applyXmlData received:', {
        parsedCodigoBarras: (parsed as any)?.codigo_barras,
        tipoDocumento: (parsed as any)?.tipo_documento,
      })
      importedEnvelopeRef.current = parsed
      try {
        console.log('[xml-import] applyXmlData called with:', JSON.stringify(parsed, null, 2))
        console.log(
          '[xml-import] itens count:',
          parsed.itens ? parsed.itens.length : 'undefined or null',
        )

        const tipoDoc = String(parsed.tipoDocumento || '').toLowerCase()
        const isTaxGuide = Boolean(TAX_GUIDE_FAVORECIDO_MAP[tipoDoc])

        // 1. Filial por CNPJ: se tipoDocumento for das/darf/inss/iss, casar emitente_cnpj; demais destinatario_cnpj
        let resolvedFilial: LancamentoFiliais | '' = ''
        let resolvedFilialId = ''
        let resolvedFilialRecord: any = null
        let filiaisAtivasList: any[] = []
        try {
          filiaisAtivasList = await pb.collection('filiais').getFullList({
            filter: 'ativa = true',
            requestKey: null,
          })
        } catch (_) {
          console.warn(
            '[xml-import] Failed to fetch active branches, falling back to rawFiliais state',
            _,
          )
          filiaisAtivasList = Array.isArray(rawFiliais) ? rawFiliais : []
        }

        const cnpjFilialTarget = isTaxGuide
          ? parsed.emitente_cnpj || ''
          : parsed.destinatario_cnpj || ''
        const cnpjFilialClean = cnpjFilialTarget.replace(/\D/g, '')

        // 1.1 Match exato por CNPJ completo (14 dígitos)
        if (cnpjFilialClean && cnpjFilialClean.length === 14) {
          const matchedFilial = filiaisAtivasList.find((f) => {
            const fCnpj = String(f.cnpj || '').replace(/\D/g, '')
            return fCnpj && fCnpj === cnpjFilialClean
          })
          if (matchedFilial && matchedFilial.nome) {
            resolvedFilial = String(matchedFilial.nome) as LancamentoFiliais
            resolvedFilialId = matchedFilial.id
            resolvedFilialRecord = matchedFilial
          }
        }

        // 1.2 Regra 1: CNPJ Mascarado (se destinatario_cnpj contiver '*' ou tiver < 14 dígitos)
        if (!resolvedFilial && cnpjFilialTarget) {
          const matchedMasked = matchFilialByMaskedCnpj(cnpjFilialTarget, filiaisAtivasList)
          if (matchedMasked && matchedMasked.nome) {
            resolvedFilial = String(matchedMasked.nome) as LancamentoFiliais
            resolvedFilialId = matchedMasked.id
            resolvedFilialRecord = matchedMasked
          }
        }

        // 1.3 (removida 15/12/2026): casar filial pelo NOME do destinatário é proibido
        // (Hades: filial sempre pelo id). Sem CNPJ que case, a filial fica vazia e o
        // usuário escolhe no cabeçalho.
        // 2. Favorecido: se tipoDocumento for das/darf/inss/iss, consultar memória aprendida ou mapa fixo
        let resolvedFavorecidoId = ''
        const emitCnpjClean = (parsed.emitente_cnpj || '').replace(/\D/g, '')
        const isNfe = tipoDoc === 'nfe' || (!tipoDoc && Boolean(parsed.chave_acesso))
        const isConsumo = tipoDoc === 'consumo'
        const isFgts = tipoDoc === 'fgts'
        const isSingleLineDoc = !isNfe

        if (isTaxGuide) {
          let memoryFavorecidoId = ''
          let memoryFavorecidoNome = ''
          const memoryOriginKey =
            tipoDoc === 'iss' ? cnpjFilialClean || resolvedFilialId || '' : emitCnpjClean || ''

          if (memoryOriginKey) {
            try {
              const learned = await pb.collection('favorecidos_aprendidos').getList(1, 1, {
                filter: `tipo_documento = "${tipoDoc}" && chave_origem = "${memoryOriginKey}"`,
                sort: '-uso_count,-updated',
                requestKey: null,
              })
              if (learned.items.length > 0) {
                const item = learned.items[0]
                memoryFavorecidoNome = String(item.favorecido || '').trim()
                memoryFavorecidoId = String(item.favorecido_id || item.favorecido || '').trim()
              }
            } catch (_) {
              // Fallback silencioso para mapa fixo
            }
          }

          let targetFavorecidoNome = ''
          let targetFavorecidoId = ''

          if (memoryFavorecidoNome || memoryFavorecidoId) {
            targetFavorecidoNome = memoryFavorecidoNome
            targetFavorecidoId = memoryFavorecidoId
          } else {
            // Mapa fixo por tipo de guia tributária (Item 1)
            // - dare: "SECRETARIA DA FAZENDA SP" (id 851taygabevaxvp)
            // - das / inss: "RECEITA FEDERAL" (id 70evg73hrzlwu79)
            // - darf: se emissor contendo FAZENDA ou CNPJ da Fazenda SP (46.377.222/0001-29) -> "SECRETARIA DA FAZENDA SP" (id 851taygabevaxvp); senão -> "RECEITA FEDERAL"
            // - iss: pela filial destinatária -> Santo Disco (CNPJ 23.875.111/0001-47) -> "PREFEITURA SAO BERNARDO DO CAMPO" (id k401r4ppvx3355w); Spazio (26.894.096/0001-72) -> "SANTO ANDRE GABINETE DO PREFEITO" (id pdexgx8elfo3zvx)
            if (tipoDoc === 'dare') {
              targetFavorecidoNome = 'SECRETARIA DA FAZENDA SP'
              targetFavorecidoId = '851taygabevaxvp'
            } else if (tipoDoc === 'das' || tipoDoc === 'inss') {
              targetFavorecidoNome = 'RECEITA FEDERAL'
              targetFavorecidoId = '70evg73hrzlwu79'
            } else if (tipoDoc === 'darf') {
              const emissorUpper = String(
                parsed.emitente_nome || parsed.natureza_operacao || '',
              ).toUpperCase()
              const itensDescUpper = Array.isArray(parsed.itens)
                ? parsed.itens
                    .map((it) => it.descricao || '')
                    .join(' ')
                    .toUpperCase()
                : ''
              const textContentUpper = (
                String(parsed.texto_extraido || '') +
                ' ' +
                String(parsed.natureza_operacao || '') +
                ' ' +
                String(parsed.informacoes_complementares || '') +
                ' ' +
                itensDescUpper
              ).toUpperCase()

              const isPlanoContaIcms =
                parsed.plano_contas_sugerido_id === 'qqspjislyfm1b0b' ||
                String(parsed.plano_contas_sugerido_codigo || '') === '4700001'

              const isDareOrIcmsText =
                textContentUpper.includes('DARE') ||
                textContentUpper.includes('ICMS') ||
                isPlanoContaIcms
              const isFazendaSP =
                emitCnpjClean === '46377222000129' ||
                emissorUpper.includes('FAZENDA') ||
                isDareOrIcmsText

              if (isFazendaSP) {
                targetFavorecidoNome = 'SECRETARIA DA FAZENDA SP'
                targetFavorecidoId = '851taygabevaxvp'
              } else {
                targetFavorecidoNome = 'RECEITA FEDERAL'
                targetFavorecidoId = '70evg73hrzlwu79'
              }
            } else if (tipoDoc === 'iss') {
              // ISS pela filial destinatária: Santo Disco (23.875.111/0001-47) -> PREFEITURA SAO BERNARDO DO CAMPO
              // Spazio (26.894.096/0001-72) -> SANTO ANDRE GABINETE DO PREFEITO
              const filialTargetClean = cnpjFilialClean
              const filialNomeNorm = String(resolvedFilial || '').toLowerCase()
              if (filialTargetClean === '26894096000172' || filialNomeNorm.includes('spazio')) {
                targetFavorecidoNome = 'SANTO ANDRE GABINETE DO PREFEITO'
                targetFavorecidoId = 'pdexgx8elfo3zvx'
              } else {
                targetFavorecidoNome = 'PREFEITURA SAO BERNARDO DO CAMPO'
                targetFavorecidoId = 'k401r4ppvx3355w'
              }
            } else {
              targetFavorecidoNome = 'RECEITA FEDERAL'
              targetFavorecidoId = '70evg73hrzlwu79'
            }
          }

          // Casar com registro real de fornecedores na base se targetFavorecidoId não for um id válido
          let matchedSupplier: { id: string; nome: string; cnpj?: string } | null = null
          try {
            if (targetFavorecidoId) {
              const directSupp = await pb
                .collection('fornecedores')
                .getOne(targetFavorecidoId, { requestKey: null })
              if (directSupp) {
                matchedSupplier = {
                  id: directSupp.id,
                  nome: directSupp.nome || targetFavorecidoNome,
                  cnpj: directSupp.cnpj,
                }
              }
            }
          } catch {
            /* intentionally ignored */
          }

          if (!matchedSupplier && targetFavorecidoNome) {
            try {
              const searchSupp = await pb.collection('fornecedores').getList(1, 1, {
                filter: `nome = "${targetFavorecidoNome}" || razao_social = "${targetFavorecidoNome}"`,
                requestKey: null,
              })
              if (searchSupp.items.length > 0) {
                matchedSupplier = {
                  id: searchSupp.items[0].id,
                  nome: searchSupp.items[0].nome || targetFavorecidoNome,
                  cnpj: searchSupp.items[0].cnpj,
                }
              }
            } catch {
              /* intentionally ignored */
            }
          }

          const effectiveId = matchedSupplier?.id || targetFavorecidoId || targetFavorecidoNome
          const effectiveLabel = matchedSupplier?.nome || targetFavorecidoNome
          resolvedFavorecidoId = effectiveId

          setExtraFavorecidoOption({
            value: effectiveId,
            label: effectiveLabel,
            sublabel: matchedSupplier?.cnpj || undefined,
            searchText: `${effectiveLabel} ${matchedSupplier?.cnpj || ''}`.trim(),
          })
        } else if (emitCnpjClean) {
          try {
            const fornecedoresList = await pb.collection('fornecedores').getFullList({
              filter: 'ativo = true',
              sort: 'nome',
              fields: 'id,nome,cnpj',
              requestKey: null,
            })
            const matches = fornecedoresList.filter((f) => {
              const fCnpjClean = String(f.cnpj || '').replace(/\D/g, '')
              return fCnpjClean && fCnpjClean === emitCnpjClean
            })

            if (isSingleLineDoc) {
              // Regra de resolução de Favorecido para documentos não-NFe (consumo, FGTS, boletos, etc.):
              // quando exatamente um registro bater, preenche automaticamente;
              // quando zero ou mais de um match, deixa vazio para seleção manual sem auto-criar
              if (matches.length === 1) {
                const favRecord = matches[0]
                resolvedFavorecidoId = favRecord.id
                const fNome = String(favRecord.nome || '').trim()
                const fCnpj = String(favRecord.cnpj || '').trim()
                setExtraFavorecidoOption({
                  value: favRecord.id,
                  label: fNome,
                  sublabel: fCnpj || undefined,
                  searchText: `${fNome} ${fCnpj}`.trim(),
                })
              }
            } else {
              // Fluxo padrão NF-e / XML
              if (matches.length > 0) {
                const favRecord = matches[0]
                resolvedFavorecidoId = favRecord.id
                const fNome = String(favRecord.nome || '').trim()
                const fCnpj = String(favRecord.cnpj || '').trim()
                setExtraFavorecidoOption({
                  value: favRecord.id,
                  label: fNome,
                  sublabel: fCnpj || undefined,
                  searchText: `${fNome} ${fCnpj}`.trim(),
                })
              }
            }
          } catch (_) {
            // Fallback silencioso
          }
        }
        // Capturar fornecedorId para integração de-para (Mudança 1)
        const fornecedorId: string | null = resolvedFavorecidoId || parsed.fornecedor_id || null
        if (!resolvedFavorecidoId) {
          console.warn('[xml-import] Favorecido não encontrado para CNPJ:', parsed.emitente_cnpj)
          toast({
            title: 'Fornecedor',
            description: isSingleLineDoc
              ? 'Favorecido nao encontrado ou ambiguo. Selecione o favorecido manualmente.'
              : 'Fornecedor nao encontrado. Cadastre o fornecedor ou selecione manualmente',
          })
        }

        // Fallback de Filial via histórico do favorecido (regra 3) ou descrição (regra 4) quando CNPJ e Nome não resolverem
        if (!resolvedFilial) {
          let fallbackFilial: string | null = null
          let fallbackSource: 'favorecido' | 'descricao' | null = null

          if (resolvedFavorecidoId) {
            // Regra 3: Histórico por favorecido (id)
            fallbackFilial = await fetchLastFilialByFavorecido(resolvedFavorecidoId)
            if (fallbackFilial) {
              fallbackSource = 'favorecido'
            } else {
              // Regra 4: Histórico por descrição com termos do favorecido
              let favRecordForTerms: { nome?: string; razao_social?: string } | null = null
              try {
                favRecordForTerms = await pb
                  .collection('fornecedores')
                  .getOne(resolvedFavorecidoId, {
                    fields: 'nome,razao_social',
                    requestKey: null,
                  })
              } catch (_) {
                favRecordForTerms = {
                  nome: parsed.emitente_nome || '',
                  razao_social: '',
                }
              }

              fallbackFilial = await fetchLastFilialByFavorecidoDescricao(favRecordForTerms)
              if (fallbackFilial) {
                fallbackSource = 'descricao'
              }
            }
          } else if (parsed.emitente_nome) {
            // Regra 4 (fallback quando favorecido não foi resolvido mas emitente_nome existe)
            fallbackFilial = await fetchLastFilialByFavorecidoDescricao({
              nome: parsed.emitente_nome,
              razao_social: '',
            })
            if (fallbackFilial) {
              fallbackSource = 'descricao'
            }
          }

          if (fallbackFilial && !userInteractedFilialRef.current) {
            const matchedFallback = Array.isArray(rawFiliais)
              ? rawFiliais.find(
                  (f) =>
                    f.id === fallbackFilial ||
                    f.nome === fallbackFilial ||
                    (f.nome && f.nome.toLowerCase().trim() === fallbackFilial.toLowerCase().trim()),
                )
              : null
            if (matchedFallback) {
              resolvedFilial = (matchedFallback.nome || fallbackFilial) as LancamentoFiliais
              resolvedFilialId = matchedFallback.id
              resolvedFilialRecord = matchedFallback
            } else {
              resolvedFilial = fallbackFilial as LancamentoFiliais
            }
            toast({
              title: 'Filial',
              description: 'Filial pré-selecionada com base no histórico do favorecido',
            })
          } else if (fallbackFilial && userInteractedFilialRef.current) {
            // Usuário já interagiu manualmente, não mexer
          } else {
            console.warn(
              '[xml-import] Filial não encontrada para CNPJ/Nome/Histórico:',
              cnpjFilialTarget,
            )
            toast({
              title: 'Filial',
              description: 'Filial não encontrada para o CNPJ informado. Selecione manualmente.',
            })
          }
        }

        // 3. Forma de Pgto por nome case-insensitive = pagamento_nome_sugerido em formas_pgto
        // Se tipoDocumento for "boleto" ou guia tributária ("das", "dare", "darf", "inss", "iss"), definir Forma de Pgto como "Boleto"
        let resolvedFormaPgto = ''
        const isBoletoOrTaxGuide =
          tipoDoc === 'boleto' ||
          tipoDoc === 'das' ||
          tipoDoc === 'dare' ||
          tipoDoc === 'darf' ||
          tipoDoc === 'inss' ||
          tipoDoc === 'iss'
        if (isBoletoOrTaxGuide) {
          const matchedBoleto = formasPgto.find(
            (f) =>
              String(f.nome || '')
                .trim()
                .toLowerCase() === 'boleto',
          )
          resolvedFormaPgto = matchedBoleto ? matchedBoleto.nome : 'Boleto'
        } else if (parsed.pagamento_nome_sugerido && formasPgto.length > 0) {
          const sugeridoNorm = parsed.pagamento_nome_sugerido
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          const matchedForma = formasPgto.find((f) => {
            const fNorm = String(f.nome || '')
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
            return fNorm === sugeridoNorm || fNorm.includes(sugeridoNorm)
          })
          if (matchedForma && matchedForma.nome) {
            resolvedFormaPgto = matchedForma.nome
          }
        }
        if (!resolvedFormaPgto) {
          console.warn(
            '[xml-import] Forma de pagamento não encontrada para:',
            parsed.pagamento_nome_sugerido,
          )
        }

        // 4. Data de Vencimento
        const resolvedVenc = parsed.vencimento ? parsed.vencimento.slice(0, 10) : ''
        const resolvedVencDisplay = resolvedVenc ? isoToBRDate(resolvedVenc) : ''

        console.log(
          '[xml-import] filial resolved:',
          resolvedFilial || 'NOT FOUND',
          'favorecido resolved:',
          resolvedFavorecidoId || 'NOT FOUND',
          'forma pgto resolved:',
          resolvedFormaPgto || 'NOT FOUND',
          'vencimento:',
          resolvedVenc || 'NONE',
        )

        // 4b. Buscar Conta de Pagamento padrão da filial resolvida (via relação conta_padrao)
        let resolvedContaPagamentoId = ''
        const candidateContaId = resolvedFilialRecord?.conta_padrao
        if (!header.conta_pagamento && candidateContaId) {
          // Resolver allowedContaIds para a forma de pagamento resolvida
          const effectiveFormaNome = (resolvedFormaPgto || header.tipo || '').trim()
          let allowedContaIds: string[] | null = null

          if (effectiveFormaNome && Array.isArray(formasPgto) && formasPgto.length > 0) {
            const matchedForma = formasPgto.find((f) => {
              if (!f || !f.nome) return false
              const fNome = String(f.nome)
              return (
                fNome.toLowerCase() === effectiveFormaNome.toLowerCase() ||
                fNome
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '') ===
                  effectiveFormaNome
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
          } else if (formasPgtoError && effectiveFormaNome) {
            const tipoLower = effectiveFormaNome.toLowerCase()
            let fallbackFilter:
              | ((conta: { id: string; nome: string; tipo: string }) => boolean)
              | null = null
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
              allowedContaIds = (Array.isArray(rawContasPagamento) ? rawContasPagamento : [])
                .filter(fallbackFilter)
                .map((c) => c.id)
            }
          }

          const isAllowed = allowedContaIds === null || allowedContaIds.includes(candidateContaId)
          if (isAllowed) {
            resolvedContaPagamentoId = candidateContaId
            // Garantir que a opção esteja presente no combobox se necessário
            const foundAccount = (Array.isArray(rawContasPagamento) ? rawContasPagamento : []).find(
              (c) => c.id === candidateContaId,
            )
            if (foundAccount) {
              const cNome = String(foundAccount.nome || '').trim()
              const cTipo = String(foundAccount.tipo || '').trim()
              setExtraContaPagamentoOption({
                value: candidateContaId,
                label: cNome,
                sublabel: cTipo || undefined,
                searchText: `${cNome} ${cTipo}`.trim(),
              })
            }
          }
        }

        // 5. Aplicar ao Cabeçalho
        const parcelasCount = Array.isArray(parsed.parcelas) ? parsed.parcelas.length : 0
        const hasParcelasXml = parcelasCount > 0

        let parcelasPrimeiroVenc = header.primeiro_vencimento
        let parcelasIntervaloDias = header.intervalo_dias
        if (hasParcelasXml) {
          const firstVenc = parsed.parcelas![0]?.vencimento
          if (firstVenc) {
            parcelasPrimeiroVenc = firstVenc.slice(0, 10)
          }
          if (parcelasCount >= 2) {
            const secondVenc = parsed.parcelas![1]?.vencimento
            if (firstVenc && secondVenc) {
              const diff = daysBetween(firstVenc, secondVenc)
              if (diff > 0) {
                parcelasIntervaloDias = String(diff)
              }
            }
          }
        }

        const rawBarcode = parsed.codigo_barras
          ? String(parsed.codigo_barras).replace(/\D/g, '').slice(0, 60)
          : ''

        const effectiveVencimentoLote = resolvedVenc || header.vencimento_lote
        const newHeaderObject = {
          filial: (resolvedFilialId as LancamentoFiliais) || header.filial,
          favorecido: resolvedFavorecidoId || header.favorecido,
          data: parsed.data_emissao ? parsed.data_emissao.slice(0, 10) : header.data,
          data_display: isoToBRDateShort(
            parsed.data_emissao ? parsed.data_emissao.slice(0, 10) : header.data,
          ),
          documento: parsed.numero_nf || '',
          tipo: resolvedFormaPgto || header.tipo,
          conta_pagamento: resolvedContaPagamentoId || header.conta_pagamento,
          vencimento_lote: effectiveVencimentoLote,
          vencimento_lote_display: resolvedVencDisplay || header.vencimento_lote_display,
          primeiro_vencimento: hasParcelasXml
            ? parcelasPrimeiroVenc
            : effectiveVencimentoLote
              ? effectiveVencimentoLote.slice(0, 10)
              : header.primeiro_vencimento,
          codigo_barras: rawBarcode,
          ...(hasParcelasXml
            ? {
                parcelas_xml: parsed.parcelas,
                recorrencia: (parcelasCount > 1 ? 'Mais de uma vez' : 'Nao se repete') as
                  | 'Mais de uma vez'
                  | 'Nao se repete',
                num_parcelas: String(parcelasCount),
                ...(parcelasCount > 1 ? { intervalo_dias: parcelasIntervaloDias } : {}),
              }
            : {}),
        }
        console.log('[xml-import] setting header with:', JSON.stringify(newHeaderObject, null, 2))
        setHeader((prev) => ({
          ...prev,
          ...newHeaderObject,
        }))

        // Guardar chave_acesso e informacoes_complementares
        setChaveAcessoLote(parsed.chave_acesso ? String(parsed.chave_acesso).trim() : null)
        setInformacoesComplementaresLote(
          parsed.informacoes_complementares
            ? String(parsed.informacoes_complementares).trim()
            : null,
        )
        setIsTopFiscalExpanded(false)
        setIsBottomFiscalExpanded(false)
        // 6. Grade: buscar correspondências para cada item ou ramo de consumo
        const newLines: GridLine[] = []
        const rawItens = parsed.itens
        if (!Array.isArray(rawItens) || rawItens.length === 0) {
          console.warn('[xml-import] NO ITEMS in parsed response')
          toast({
            title: 'Aviso',
            description: 'Documento importado mas sem itens',
          })
        }
        const itemsList = Array.isArray(rawItens) ? rawItens : []

        if (isSingleLineDoc) {
          // Ramo unificado para qualquer documento de despesa / guia / consumo (não NF-e)
          // Forçar quantidade a 1, valor total como valor da linha, tipo_mov como 'Nao Gera XML'
          const item = itemsList[0] || {
            descricao: isFgts
              ? 'FGTS'
              : isConsumo
                ? 'Conta de Consumo'
                : parsed.natureza_operacao || 'Despesa',
            quantidade: 1,
            valor_total: parsed.valor_total_nf || 0,
            unidade: 'UN',
            codigo_produto: parsed.numero_nf || '',
          }

          const valorTotalNum = Number(item.valor_total) || Number(parsed.valor_total_nf) || 0
          const formattedTotal = formatCurrency(valorTotalNum)

          const findContaByCodigoOrName = (
            targetCodigo: number | string,
            targetName: string,
          ): string => {
            const codigoStr = String(targetCodigo || '').trim()
            const codigoNum = Number(codigoStr)

            // Primeiro busca no planoContasOptions por badge (codigo)
            if (codigoStr) {
              const byCodigo = planoContasOptions.find(
                (o) =>
                  o.badge === codigoStr ||
                  (codigoNum > 0 && o.badge === String(codigoNum)) ||
                  o.searchText?.includes(codigoStr),
              )
              if (byCodigo?.value) return byCodigo.value
            }

            // Busca no planoContasMap
            if (codigoNum > 0) {
              for (const [id, itemInfo] of planoContasMap.entries()) {
                if (itemInfo.codigo === codigoNum) return id
              }
            }

            // Fallback por nome exato case-insensitive no planoContasOptions
            if (targetName && targetName.trim()) {
              const targetNorm = targetName
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
              const byName = planoContasOptions.find((o) => {
                const lNorm = (o.label || '')
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                return lNorm === targetNorm
              })
              if (byName?.value) return byName.value
            }

            return ''
          }

          // Item 3: Sugestão aprendida de item/unidade por tipo_documento + chave_origem
          let learnedContaId = ''
          let learnedUnidadeId = ''

          const guideOriginKey =
            tipoDoc === 'iss'
              ? cnpjFilialClean || resolvedFilialId || ''
              : emitCnpjClean || parsed.chave_acesso || parsed.numero_nf || ''

          if (guideOriginKey && tipoDoc) {
            try {
              const learnedRes = await pb.collection('favorecidos_aprendidos').getList(1, 1, {
                filter: `tipo_documento = "${tipoDoc}" && chave_origem = "${guideOriginKey}"`,
                sort: '-uso_count,-updated',
                requestKey: null,
              })
              if (learnedRes.items.length > 0) {
                const learnedItem = learnedRes.items[0]
                const lContaId = String(learnedItem.conta_id || '').trim()
                const lContaNome = String(learnedItem.conta_nome || '').trim()
                const lUnidade = String(learnedItem.unidade_medida || '').trim()

                if (lContaId) {
                  // Verificar se existe nas opções de plano de contas
                  const opt = planoContasOptions.find((o) => o.value === lContaId)
                  if (opt) {
                    learnedContaId = lContaId
                  } else if (lContaNome) {
                    learnedContaId = findContaByCodigoOrName('', lContaNome)
                  }
                } else if (lContaNome) {
                  learnedContaId = findContaByCodigoOrName('', lContaNome)
                }

                if (lUnidade) {
                  const uNorm = lUnidade
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .trim()
                  const foundU = unidadesMedidaOptions.find((u) => {
                    const optNorm = (u.label || '')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .trim()
                    return optNorm === uNorm || u.value === lUnidade
                  })
                  learnedUnidadeId = foundU ? foundU.value : lUnidade
                }
              }
            } catch (learnedQueryErr) {
              console.warn(
                '[xml-import] Falha ao consultar aprendizado de item/unidade:',
                learnedQueryErr,
              )
            }
          }

          // PART 5: Resolver chave de mapeamento na coleção tipo_documento_conta:
          // para tipoDocumento "consumo" -> usa tipoConsumo (telefonia, internet, energia, agua, outro) como chave;
          // para fgts, das, darf, inss, iss, boleto, cupom, outro -> usa o valor de tipoDocumento como chave.
          let mappingKey = tipoDoc
          if (isConsumo) {
            mappingKey =
              String(parsed.tipoConsumo || 'outro')
                .toLowerCase()
                .trim() || 'outro'
          } else {
            mappingKey = tipoDoc
          }

          let suggestedContaId = learnedContaId
          if (!suggestedContaId) {
            try {
              const mappingRecords = await pb.collection('tipo_documento_conta').getFullList({
                requestKey: null,
              })
              const matchedMapping = mappingRecords.find(
                (r) =>
                  String(r.tipoDocumento || '')
                    .toLowerCase()
                    .trim() === mappingKey,
              )
              const cCodigo = matchedMapping ? String(matchedMapping.conta_codigo || '').trim() : ''
              const cNome = matchedMapping ? String(matchedMapping.conta_nome || '').trim() : ''

              if (!suggestedContaId && (cCodigo || cNome)) {
                suggestedContaId = findContaByCodigoOrName(cCodigo, cNome)
              }
            } catch (errMapping) {
              console.warn(
                '[xml-import] Falha ao consultar mapeamento tipo_documento_conta:',
                errMapping,
              )
            }
          }

          // Fallback generalizado quando camada 1 (aprendidos) e camada 2 (tipo_documento_conta) não produziram conta
          if (!suggestedContaId && resolvedFavorecidoId) {
            try {
              const favRecord = await pb.collection('fornecedores').getOne(resolvedFavorecidoId, {
                fields: 'id,plano_contas_padrao,planos_contas',
                requestKey: null,
              })
              const padrao = favRecord.plano_contas_padrao
                ? String(favRecord.plano_contas_padrao).trim()
                : ''
              const planosArray: string[] = Array.isArray(favRecord.planos_contas)
                ? favRecord.planos_contas.map((p: any) => String(p).trim())
                : []
              if (padrao && planosArray.includes(padrao)) {
                suggestedContaId = padrao
              }
            } catch (_) {
              // Falha na busca = silencioso (conta vazia)
            }
          }

          // Unidade: aprendida se houver; senão padrão UN
          let matchedUnidId = learnedUnidadeId
          if (!matchedUnidId) {
            const foundUnid = unidadesMedidaOptions.find(
              (u) =>
                (u.label || '').toUpperCase() === 'UN' || (u.label || '').toUpperCase() === 'UND',
            )
            if (foundUnid) {
              matchedUnidId = foundUnid.value
            }
          }

          const fallbackDesc = isFgts
            ? 'FGTS'
            : isConsumo
              ? 'Conta de Consumo'
              : parsed.natureza_operacao || 'Despesa'

          const pesoBoletoNum = isBoletoOrTaxGuide ? 1 : 0
          const pesoBoletoStr = isBoletoOrTaxGuide ? formatWeightBR(1) : ''

          newLines.push({
            id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
            conta: suggestedContaId,
            qtd: '1',
            unidade_medida: matchedUnidId || 'UN',
            peso_total: pesoBoletoStr,
            peso_total_num: pesoBoletoNum,
            valor_total: formattedTotal,
            valor_total_num: valorTotalNum,
            valor_peso_kg_num: calculateValorKg(valorTotalNum, pesoBoletoNum, 1),
            vencimento: resolvedVenc,
            vencimento_display: resolvedVencDisplay,
            vencimento_auto: false,
            manualEdited: Boolean(resolvedVenc),
            tipo_mov: 'Nao Gera XML',
            destino: resolvedFilial || header.filial || '',
            descricao:
              item.descricao || parsed.informacoes_complementares?.slice(0, 200) || fallbackDesc,
            codigo_xml: item.codigo_produto || parsed.numero_nf || '',
            descricao_xml: item.descricao || '',
            fornecedor_id: fornecedorId || undefined,
            unidade_xml: item.unidade || 'UN',
          })
        } else {
          // Ramo original de DANFE / NF-e
          for (let index = 0; index < itemsList.length; index++) {
            const item = itemsList[index]
            console.log(
              '[xml-import] processing item ' + index + ':',
              item.descricao,
              item.quantidade,
              item.unidade,
              item.valor_total,
            )

            // Unidade por sigla case-insensitive em unidadesMedidaOptions
            let matchedUnidId = ''
            let matchedUnid: ComboboxOption | undefined
            const itemUnidNorm = (item.unidade || '')
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .trim()
            if (itemUnidNorm) {
              matchedUnid = unidadesMedidaOptions.find((u) => {
                const uNorm = (u.label || '')
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                  .trim()
                return uNorm === itemUnidNorm
              })
              if (matchedUnid) {
                matchedUnidId = matchedUnid.value
              }
            }

            console.log(
              '[xml-import] item match:',
              'NO MATCH',
              'unid match:',
              matchedUnid ? matchedUnid.label : 'NO MATCH',
            )

            const valorTotalNum = Number(item.valor_total) || 0
            const formattedTotal = formatCurrency(valorTotalNum)

            const pesoCalculadoNum = calcularPesoConvertido(item.quantidade, 1)
            const pesoCalculadoStr = formatWeightBR(pesoCalculadoNum)

            const xProdItem = item.descricao_xml || item.descricao || ''
            newLines.push({
              id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
              conta: '',
              qtd: '1',
              unidade_medida: matchedUnidId || item.unidade || '',
              peso_total: pesoCalculadoStr,
              peso_total_num: pesoCalculadoNum,
              valor_total: formattedTotal,
              valor_total_num: valorTotalNum,
              valor_peso_kg_num: calculateValorKg(valorTotalNum, pesoCalculadoNum, 1),
              vencimento: resolvedVenc,
              vencimento_display: resolvedVencDisplay,
              vencimento_auto: false,
              manualEdited: Boolean(resolvedVenc),
              tipo_mov: 'Nao Gera XML',
              destino: resolvedFilial || header.filial || '',
              descricao: xProdItem,
              codigo_xml: item.codigo_produto || '',
              descricao_xml: xProdItem,
              fornecedor_id: fornecedorId || undefined,
              unidade_xml: item.unidade || '',
            })
          }
        }

        setXmlInformacoesComplementares(parsed.informacoes_complementares || '')
        setIsTopFiscalExpanded(false)
        setIsBottomFiscalExpanded(false)

        console.log('[xml-import] setting grid lines:', newLines.length, 'lines')
        setLines(newLines.length > 0 ? newLines : [createEmptyGridLine()])

        // MUDANÇAS 2, 3 e 5: Resolução assíncrona do de-para em background sem bloquear a importação
        // (Apenas para NF-e/produtos, não aplicável para contas de consumo nem FGTS)
        if (!isConsumo && !isFgts && fornecedorId && itemsList.length > 0) {
          ;(async () => {
            try {
              const resolvePayload = {
                fornecedorId,
                itens: itemsList.map((it) => ({
                  codigo_produto: it.codigo_produto || '',
                  descricao: it.descricao || '',
                })),
              }
              const deparaRes = await pb.send<DeparaResolveResponse>('/backend/v1/depara/resolve', {
                method: 'POST',
                body: resolvePayload,
              })

              const results = deparaRes?.results
              if (!Array.isArray(results) || results.length === 0) return

              // Verificar se algum item deu match com skuId
              const hasMatches = results.some((r) => r.matched && r.skuId)
              if (!hasMatches) return

              // Buscar SKUs do fornecedor uma única vez e montar lookup por id
              let skusMap = new Map<string, Record<string, unknown>>()
              try {
                const skusList = await pb.collection('skus').getFullList({
                  filter: `fornecedor ~ "${fornecedorId}"`,
                  requestKey: null,
                })
                for (const sku of skusList) {
                  skusMap.set(sku.id, sku as unknown as Record<string, unknown>)
                }
              } catch (errSkus) {
                console.warn('[depara] Falha ao consultar SKUs do fornecedor:', errSkus)
              }

              // Atualizar as linhas casadas no lugar
              setLines((currentLines) => {
                return currentLines.map((line, idx) => {
                  const matchRes = results[idx]
                  const xmlItem = itemsList[idx]
                  const xmlQtd = xmlItem?.quantidade

                  if (!matchRes || !matchRes.matched || !matchRes.skuId) {
                    const pesoSemMatchNum = calcularPesoConvertido(xmlQtd, 1)
                    const pesoSemMatchStr = formatWeightBR(pesoSemMatchNum)
                    return {
                      ...line,
                      peso_total: pesoSemMatchStr,
                      peso_total_num: pesoSemMatchNum,
                      valor_peso_kg_num: calculateValorKg(line.valor_total_num, pesoSemMatchNum, 1),
                    }
                  }

                  const skuRecord = skusMap.get(matchRes.skuId)

                  const learnedConta = (matchRes.conta_resolvida || matchRes.conta || '').trim()
                  // conta analítica espelho do SKU (nunca a sintética plano_conta_pai)
                  let skuAnalyticalConta = ''
                  for (const [pId, pInfo] of planoContasMap.entries()) {
                    if (pInfo.origem_tipo === 'insumo' && pInfo.origem_id === matchRes.skuId) {
                      skuAnalyticalConta = pId
                      break
                    }
                  }

                  // Fallback: se nenhum espelho casa por origem_tipo+origem_id, buscar sob o plano_conta_pai do SKU
                  if (!skuAnalyticalConta && skuRecord?.plano_conta_pai) {
                    const paiId = String(skuRecord.plano_conta_pai).trim()
                    const skuNome = String(skuRecord.nome || '')
                      .trim()
                      .toLowerCase()
                    const candidatesUnderPai: Array<{ id: string; nome: string; codigo: number }> =
                      []

                    for (const [pId, pInfo] of planoContasMap.entries()) {
                      if (pInfo.secao === paiId) {
                        candidatesUnderPai.push({
                          id: pId,
                          nome: pInfo.nome || '',
                          codigo: pInfo.codigo || 0,
                        })
                      }
                    }

                    // 1. Preferir N4 ativo cujo nome limpo seja IGUAL ao nome do item
                    const matchByName = candidatesUnderPai.find(
                      (c) =>
                        c.nome.trim().toLowerCase() === skuNome ||
                        c.nome
                          .replace(/\s*\((Insumo|Produto)\)$/i, '')
                          .trim()
                          .toLowerCase() === skuNome,
                    )

                    if (matchByName) {
                      skuAnalyticalConta = matchByName.id
                    } else if (candidatesUnderPai.length > 0) {
                      // 2. Só quando nada casar por nome, o N4 ativo mais antigo (menor código) sob aquele pai
                      candidatesUnderPai.sort((a, b) => a.codigo - b.codigo)
                      skuAnalyticalConta = candidatesUnderPai[0].id
                    }
                  }
                  const finalConta = learnedConta || skuAnalyticalConta

                  // Fator de conversão: prefere de-para > SKU > 1
                  const rawFatorDepara = matchRes.fator_conversao
                  const rawFatorSku = skuRecord?.fator_conversao_compra

                  const fatorDeparaValido =
                    typeof rawFatorDepara === 'number' &&
                    !isNaN(rawFatorDepara) &&
                    rawFatorDepara > 0
                      ? rawFatorDepara
                      : null
                  const fatorSkuValido =
                    typeof rawFatorSku === 'number' && !isNaN(rawFatorSku) && rawFatorSku > 0
                      ? rawFatorSku
                      : null

                  const fatorEfetivo = fatorDeparaValido ?? fatorSkuValido ?? 1

                  const novoPesoTotalNum = calcularPesoConvertido(xmlQtd, fatorEfetivo)
                  const novoPesoTotalStr = formatWeightBR(novoPesoTotalNum)

                  // Se não há conta aprendida nem espelho analítica associado, não sobrescreve a conta mas atualiza o peso calculado
                  if (!finalConta) {
                    return {
                      ...line,
                      peso_total: novoPesoTotalStr,
                      peso_total_num: novoPesoTotalNum,
                      valor_peso_kg_num: calculateValorKg(
                        line.valor_total_num,
                        novoPesoTotalNum,
                        1,
                      ),
                    }
                  }

                  // Resolver unidade de consumo se disponível
                  let novaUnidade = line.unidade_medida
                  const unidadeConsumo = skuRecord?.unidade_consumo
                    ? String(skuRecord.unidade_consumo).trim()
                    : ''
                  if (unidadeConsumo) {
                    const uNorm = unidadeConsumo
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                    const foundUnid = unidadesMedidaOptions.find((u) => {
                      const optNorm = (u.label || '')
                        .toLowerCase()
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                        .trim()
                      return optNorm === uNorm || u.value === unidadeConsumo
                    })
                    novaUnidade = foundUnid ? foundUnid.value : unidadeConsumo
                  }

                  // Recalcular $/Kg sobre o peso derivado (valor ÷ peso)
                  const totalNum = line.valor_total_num
                  const novoValorKg = calculateValorKg(totalNum, novoPesoTotalNum, 1)

                  return {
                    ...line,
                    conta: finalConta,
                    conta_aprendida: Boolean(learnedConta),
                    qtd: '1',
                    unidade_medida: novaUnidade,
                    peso_total: novoPesoTotalStr,
                    peso_total_num: novoPesoTotalNum,
                    valor_peso_kg_num: novoValorKg,
                  }
                })
              })
            } catch (errResolve) {
              console.warn('[depara] Falha ao resolver mapeamento de-para:', errResolve)
            }
          })()
        }

        // Rolar diálogo ao topo
        if (dialogScrollContainerRef.current) {
          dialogScrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' })
        }

        toast({
          title: 'Sucesso',
          description: 'XML importado com sucesso',
        })
      } catch (error: any) {
        console.error('[xml-import] ERROR in applyXmlData:', error?.message, error?.stack)
        toast({
          variant: 'destructive',
          title: 'Erro ao preencher dados: ' + (error?.message || 'Erro desconhecido'),
        })
      }
    },
    [
      formasPgto,
      header.filial,
      header.data,
      header.tipo,
      planoContasOptions,
      unidadesMedidaOptions,
    ],
  )

  // Enviar XML para backend e verificar duplicidade de chave de acesso
  const executeXmlImport = useCallback(
    async (xmlContent: string) => {
      setIsImportingXml(true)
      try {
        const parsed = await pb.send<NFeImportResult>('/backend/v1/import/nfe', {
          method: 'POST',
          body: { xml: xmlContent },
        })

        console.log('[xml-import] parsed response:', JSON.stringify(parsed, null, 2))

        if (!parsed || !parsed.chave_acesso) {
          throw new Error('Retorno inválido')
        }

        // Verificar se chave_acesso já existe em lancamentos
        let jaExiste = false
        try {
          const checkRes = await pb.collection('lancamentos').getList(1, 1, {
            filter: `chave_acesso = "${parsed.chave_acesso.replace(/"/g, '\\"')}"`,
            requestKey: null,
          })
          jaExiste = checkRes.totalItems > 0
        } catch (_) {
          // Silencioso se der erro na checagem
        }

        if (jaExiste) {
          toast({
            variant: 'default',
            title: 'NF-e já importada',
            description: 'Esta NF-e já foi importada anteriormente',
            action: (
              <ToastAction
                altText="Importar mesmo assim"
                onClick={() => {
                  applyXmlData(parsed)
                }}
              >
                Importar mesmo assim
              </ToastAction>
            ),
          })
          return
        }

        await applyXmlData(parsed)
      } catch (err) {
        console.error('[LancamentoLote] Erro ao importar XML:', err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível ler o XML',
          description: 'Não foi possível processar o arquivo XML.',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                executeXmlImport(xmlContent)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setIsImportingXml(false)
        if (xmlFileInputRef.current) {
          xmlFileInputRef.current.value = ''
        }
      }
    },
    [applyXmlData],
  )

  // Enviar PDF para backend (assíncrono com polling de job) e verificar duplicidade de chave de acesso
  const executePdfImport = useCallback(
    async (pdfDataUrl: string) => {
      setIsImportingPdf(true)
      try {
        // 1. Enviar PDF para criar o job assíncrono
        const jobResponse = await pb.send<{ jobId: string; status: string }>(
          '/backend/v1/import/nfe-pdf',
          {
            method: 'POST',
            body: { pdfBase64: pdfDataUrl },
          },
        )

        const jobId = jobResponse?.jobId
        if (!jobId) {
          throw new Error('Não foi possível iniciar o processamento do PDF.')
        }

        // Tentar disparar processamento imediato em background (best-effort)
        pb.send('/backend/v1/import/nfe-pdf/process', {
          method: 'POST',
          body: { jobId },
        }).catch((e) => {
          console.debug('[LancamentoLote] Disparo de processamento imediato:', e)
        })

        // 2. Acompanhar o job até done ou error por polling (a cada ~2s, teto de 3 minutos)
        const MAX_POLL_TIME_MS = 3 * 60 * 1000 // 3 minutos
        const POLL_INTERVAL_MS = 2000
        const startTime = Date.now()

        let parsed: NFeImportResult | null = null

        while (Date.now() - startTime < MAX_POLL_TIME_MS) {
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))

          try {
            const jobRec = await pb.collection('pdf_import_jobs').getOne(jobId, {
              requestKey: null,
            })

            const jobStatus = String(jobRec.status || '')
              .trim()
              .toLowerCase()

            if (jobStatus === 'done') {
              parsed = jobRec.result as NFeImportResult
              break
            }

            if (jobStatus === 'error') {
              const erroMsg =
                String(jobRec.erro || '').trim() ||
                'Não foi possível ler o PDF. Verifique se o arquivo é uma DANFE válida.'
              throw new Error(erroMsg)
            }
          } catch (pollErr: any) {
            // Se foi lançado com mensagem de erro do job, propaga
            if (pollErr?.message && !pollErr.message.includes('autocancelled')) {
              // Checa se o erro vem da API PB (ex: 404) ou do job
              if (pollErr.status !== 404 && pollErr.status !== 0) {
                throw pollErr
              }
            }
          }
        }

        if (!parsed) {
          throw new Error(
            'O processamento do PDF excedeu o tempo limite. Tente novamente mais tarde.',
          )
        }

        // Estado EMPTY: quando não há itens
        if (!Array.isArray(parsed.itens) || parsed.itens.length === 0) {
          toast({
            variant: 'destructive',
            title: 'Documento sem itens',
            description:
              'Nenhum item foi encontrado no documento. Por favor, selecione uma DANFE ou fatura válida.',
            action: (
              <ToastAction
                altText="Tentar novamente"
                onClick={() => {
                  pdfFileInputRef.current?.click()
                }}
              >
                Tentar novamente
              </ToastAction>
            ),
          })
          return
        }

        // Verificar duplicidade se houver chave_acesso
        if (parsed.chave_acesso) {
          let jaExiste = false
          try {
            const checkRes = await pb.collection('lancamentos').getList(1, 1, {
              filter: `chave_acesso = "${parsed.chave_acesso.replace(/"/g, '\\"')}"`,
              requestKey: null,
            })
            jaExiste = checkRes.totalItems > 0
          } catch (_) {
            // Silencioso se der erro na checagem
          }

          if (jaExiste) {
            toast({
              variant: 'default',
              title: 'NF-e já importada',
              description: 'Esta NF-e já foi importada anteriormente',
              action: (
                <ToastAction
                  altText="Importar mesmo assim"
                  onClick={() => {
                    applyXmlData(parsed!)
                  }}
                >
                  Importar mesmo assim
                </ToastAction>
              ),
            })
            return
          }
        }

        await applyXmlData(parsed)
      } catch (err: any) {
        console.error('[LancamentoLote] Erro ao importar PDF:', err)
        const userMsg =
          err?.message && typeof err.message === 'string' && !err.message.includes('object')
            ? err.message
            : 'Não foi possível ler o PDF. Verifique se o arquivo é uma DANFE válida.'
        toast({
          variant: 'destructive',
          title: 'Erro ao importar PDF',
          description: userMsg,
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                executePdfImport(pdfDataUrl)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setIsImportingPdf(false)
        if (pdfFileInputRef.current) {
          pdfFileInputRef.current.value = ''
        }
      }
    },
    [applyXmlData],
  )

  // Manipulador de upload de arquivo PDF ou Imagem (PNG/JPG)
  const handlePdfFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return

      const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg']
      const fileNameLower = file.name.toLowerCase()
      const isPdfExt = fileNameLower.endsWith('.pdf')
      const isPngExt = fileNameLower.endsWith('.png')
      const isJpgExt = fileNameLower.endsWith('.jpg') || fileNameLower.endsWith('.jpeg')

      const isPdf = file.type === 'application/pdf' || isPdfExt
      const isImage =
        file.type === 'image/png' || file.type === 'image/jpeg' || isPngExt || isJpgExt

      if (
        (!file.type && !isPdfExt && !isPngExt && !isJpgExt) ||
        (file.type && !allowedMimes.includes(file.type) && !isPdfExt && !isPngExt && !isJpgExt)
      ) {
        toast({
          variant: 'destructive',
          title: 'Arquivo inválido',
          description: 'Nao foi possivel ler o arquivo. Use PDF, PNG ou JPG.',
        })
        if (pdfFileInputRef.current) {
          pdfFileInputRef.current.value = ''
        }
        return
      }

      // Validação de tamanho: PDF até 5 MiB; imagens até 5 MiB em disco
      const MAX_SIZE_BYTES = 5 * 1024 * 1024
      if (file.size > MAX_SIZE_BYTES) {
        toast({
          variant: 'destructive',
          title: 'Arquivo muito grande',
          description: 'O arquivo excede o limite permitido de 5 MB. Selecione um arquivo menor.',
        })
        if (pdfFileInputRef.current) {
          pdfFileInputRef.current.value = ''
        }
        return
      }

      const processDataUrl = async (dataUrl: string) => {
        if (!dataUrl) {
          toast({
            variant: 'destructive',
            title: 'Arquivo vazio',
            description: 'O arquivo selecionado está vazio.',
          })
          return
        }

        if (isLoteFilled()) {
          setPendingPdfDataUrl(dataUrl)
          setPendingReplaceType('pdf')
          setShowReplaceDialog(true)
        } else {
          await executePdfImport(dataUrl)
        }
      }

      if (isImage) {
        // Redimensionar imagens para largura máxima 1400 pixels e re-encodar como JPEG qualidade 0.8
        const img = new Image()
        const objectUrl = URL.createObjectURL(file)
        img.onload = () => {
          URL.revokeObjectURL(objectUrl)
          const MAX_WIDTH = 1400
          let targetWidth = img.width
          let targetHeight = img.height

          if (targetWidth > MAX_WIDTH) {
            targetHeight = Math.round((targetHeight * MAX_WIDTH) / targetWidth)
            targetWidth = MAX_WIDTH
          }

          const canvas = document.createElement('canvas')
          canvas.width = targetWidth
          canvas.height = targetHeight
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            // Fallback se não conseguir canvas 2d
            const reader = new FileReader()
            reader.onload = (ev) => processDataUrl(String(ev.target?.result || ''))
            reader.readAsDataURL(file)
            return
          }

          ctx.drawImage(img, 0, 0, targetWidth, targetHeight)
          const resizedDataUrl = canvas.toDataURL('image/jpeg', 0.8)
          processDataUrl(resizedDataUrl)
        }
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl)
          toast({
            variant: 'destructive',
            title: 'Erro de leitura',
            description: 'Não foi possível ler a imagem selecionada.',
          })
          if (pdfFileInputRef.current) {
            pdfFileInputRef.current.value = ''
          }
        }
        img.src = objectUrl
      } else {
        // PDF: enviar como está
        const reader = new FileReader()
        reader.onload = async (event) => {
          const dataUrl = String(event.target?.result || '')
          await processDataUrl(dataUrl)
        }

        reader.onerror = () => {
          toast({
            variant: 'destructive',
            title: 'Erro de leitura',
            description: 'Não foi possível ler o arquivo selecionado.',
          })
          if (pdfFileInputRef.current) {
            pdfFileInputRef.current.value = ''
          }
        }

        reader.readAsDataURL(file)
      }
    },
    [executePdfImport, isLoteFilled],
  )

  // Manipulador de upload de arquivo XML
  const handleXmlFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return

      if (!file.name.toLowerCase().endsWith('.xml')) {
        toast({
          variant: 'destructive',
          title: 'Arquivo inválido',
          description: 'Selecione um arquivo XML',
        })
        if (xmlFileInputRef.current) {
          xmlFileInputRef.current.value = ''
        }
        return
      }

      const reader = new FileReader()
      reader.onload = async (event) => {
        const text = String(event.target?.result || '')
        if (!text) {
          toast({
            variant: 'destructive',
            title: 'Arquivo vazio',
            description: 'O arquivo XML selecionado está vazio.',
          })
          return
        }

        if (isLoteFilled()) {
          setPendingXmlText(text)
          setPendingReplaceType('xml')
          setShowReplaceDialog(true)
        } else {
          await executeXmlImport(text)
        }
      }

      reader.onerror = () => {
        toast({
          variant: 'destructive',
          title: 'Erro de leitura',
          description: 'Não foi possível ler o arquivo selecionado.',
        })
        if (xmlFileInputRef.current) {
          xmlFileInputRef.current.value = ''
        }
      }

      reader.readAsText(file)
    },
    [executeXmlImport, isLoteFilled],
  )

  // Combined options including extra injected options (from edit mode)
  const combinedFavorecidosOptions = useMemo(() => {
    const list = Array.isArray(favorecidosOptions) ? favorecidosOptions : []
    if (!extraFavorecidoOption || !extraFavorecidoOption.value) return list
    if (list.some((o) => o?.value === extraFavorecidoOption.value)) return list
    return [extraFavorecidoOption, ...list]
  }, [favorecidosOptions, extraFavorecidoOption])

  // Combined options for per-line Favorecido combobox including extra options for all selected line favorecidos
  const combinedLineFavorecidosOptions = useMemo(() => {
    const list = Array.isArray(combinedFavorecidosOptions) ? [...combinedFavorecidosOptions] : []
    const lineFavIds = new Set<string>()
    for (const l of lines) {
      const fav = (l.favorecido || '').trim()
      if (fav) {
        lineFavIds.add(fav)
      }
    }

    const extrasToInject: ComboboxOption[] = []
    for (const favId of lineFavIds) {
      if (!list.some((o) => o?.value === favId)) {
        const extraOpt =
          extraLineFavorecidoOptions.get(favId) || knownFavorecidosRef.current.get(favId)
        if (extraOpt && extraOpt.value) {
          extrasToInject.push(extraOpt)
        }
      }
    }

    if (extrasToInject.length > 0) {
      return [...extrasToInject, ...list]
    }
    return list
  }, [combinedFavorecidosOptions, lines, extraLineFavorecidoOptions])

  // Cache known favorecidos whenever favorecidosOptions or extraFavorecidoOption changes
  useEffect(() => {
    if (Array.isArray(favorecidosOptions)) {
      favorecidosOptions.forEach((opt) => {
        if (opt?.value) {
          knownFavorecidosRef.current.set(opt.value, opt)
        }
      })
    }
  }, [favorecidosOptions])

  useEffect(() => {
    if (extraFavorecidoOption?.value) {
      knownFavorecidosRef.current.set(extraFavorecidoOption.value, extraFavorecidoOption)
    }
  }, [extraFavorecidoOption])

  // Ensure extra options are available for any favorecido currently selected in grid lines
  useEffect(() => {
    const missingIds: string[] = []
    const newOptionsToSet: Array<[string, ComboboxOption]> = []

    for (const line of lines) {
      const favId = (line.favorecido || '').trim()
      if (!favId) continue

      const known = knownFavorecidosRef.current.get(favId)
      if (known) {
        if (!extraLineFavorecidoOptions.has(favId)) {
          newOptionsToSet.push([favId, known])
        }
      } else {
        if (!fetchingFavorecidoIdsRef.current.has(favId)) {
          missingIds.push(favId)
        }
      }
    }

    if (newOptionsToSet.length > 0) {
      setExtraLineFavorecidoOptions((prev) => {
        const next = new Map(prev)
        for (const [id, opt] of newOptionsToSet) {
          next.set(id, opt)
        }
        return next
      })
    }

    for (const favId of missingIds) {
      fetchingFavorecidoIdsRef.current.add(favId)
      pb.collection('fornecedores')
        .getOne(favId, { fields: 'id,nome,cnpj', requestKey: null })
        .then((favRecord) => {
          if (favRecord) {
            const fNome = String(favRecord.nome || '').trim()
            const fCnpj = String(favRecord.cnpj || '').trim()
            if (fNome) {
              const opt: ComboboxOption = {
                value: favRecord.id,
                label: fNome,
                sublabel: fCnpj || undefined,
                searchText: `${fNome} ${fCnpj}`.trim(),
              }
              knownFavorecidosRef.current.set(favRecord.id, opt)
              setExtraLineFavorecidoOptions((prev) => {
                const next = new Map(prev)
                next.set(favRecord.id, opt)
                return next
              })
            }
          }
        })
        .catch((err) => {
          console.warn(
            '[LancamentoLote] Não foi possível carregar favorecido da linha por ID:',
            err,
          )
        })
        .finally(() => {
          fetchingFavorecidoIdsRef.current.delete(favId)
        })
    }
  }, [lines, extraLineFavorecidoOptions])

  const combinedConferentesOptions = useMemo(() => {
    const list = Array.isArray(conferentesOptions) ? conferentesOptions : []
    if (!extraConferenteOption || !extraConferenteOption.value) return list
    if (list.some((o) => o?.value === extraConferenteOption.value)) return list
    return [extraConferenteOption, ...list]
  }, [conferentesOptions, extraConferenteOption])

  // Ref tracking if the user has manually edited the header Data Vcto (lote) field
  const userEditedVctoLoteRef = useRef<boolean>(false)

  // EDIT C & D: Auto-calculate header Data Vcto (lote) for credit card purchases
  useEffect(() => {
    // Triggers: Forma change to "Credito", Conta change to Cartao Credito, header "Quando" (or data) change
    const tipoNome = String(header.tipo || '').trim()
    const tipoNomeNorm = String(header.tipo || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
    const isCredito = tipoNomeNorm.includes('credito')

    const matchedConta = rawContasPagamento.find((c) => c.id === header.conta_pagamento)
    const isCartaoCredito = matchedConta?.tipo === 'Cartao Credito'

    const hasNumericDiaVencimento =
      typeof matchedConta?.dia_vencimento === 'number' &&
      !isNaN(matchedConta.dia_vencimento) &&
      matchedConta.dia_vencimento > 0

    const matchedForma = formasPgto.find(
      (f) =>
        f.nome.toLowerCase() === tipoNome.toLowerCase() ||
        f.nome
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') ===
          tipoNome
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, ''),
    )

    const effectiveDiasFechamento =
      typeof matchedConta?.dia_fechamento === 'number' && !isNaN(matchedConta.dia_fechamento)
        ? matchedConta.dia_fechamento
        : typeof matchedForma?.dias_fechamento === 'number' && !isNaN(matchedForma.dias_fechamento)
          ? matchedForma.dias_fechamento
          : null

    const hasNumericDiasFechamento = effectiveDiasFechamento !== null

    const hasQuandoDate = Boolean(header.data && String(header.data).trim())
    const userNotManuallyEdited = !userEditedVctoLoteRef.current

    if (isCredito && isCartaoCredito) {
      if (!hasNumericDiaVencimento || !hasNumericDiasFechamento) {
        toast({
          variant: 'destructive',
          title: 'Configuração de cartão incompleta',
          description:
            'A conta do cartão selecionada precisa dos dias de vencimento e fechamento configurados.',
        })
        setIsVctoLoteAuto(false)
        return
      }

      if (hasQuandoDate && userNotManuallyEdited) {
        try {
          const calculated = calculateCreditCardVencimento(
            header.data,
            matchedConta!.dia_vencimento!,
            effectiveDiasFechamento!,
          )
          if (calculated) {
            setHeader((prev) => ({
              ...prev,
              vencimento_lote: calculated.iso,
              vencimento_lote_display: calculated.display,
            }))
            setIsVctoLoteAuto(true)
            return
          }
        } catch (errRecalc) {
          console.error('[LancamentoLote] Erro ao calcular vencimento do cartão:', errRecalc)
          toast({
            variant: 'destructive',
            title: 'Erro ao calcular vencimento',
            description: 'Não foi possível calcular o vencimento do cartão. Tente novamente.',
          })
        }
      }
    }

    // Non-credit or criteria not met: if it was auto-calculated, clear auto badge
    setIsVctoLoteAuto(false)
  }, [
    header.tipo,
    header.conta_pagamento,
    header.data,
    header.recorrencia,
    rawContasPagamento,
    formasPgto,
  ])

  const getHeaderVctoPlaceholder = () => {
    const tipoNome = (header.tipo || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
    if (
      tipoNome === 'pix' ||
      tipoNome === 'dinheiro' ||
      tipoNome.includes('debito') ||
      tipoNome.includes('transferencia')
    ) {
      return 'Não se aplica'
    }
    // Boleto, Conta Fiado, Credito, etc.
    return 'dd/mm/aaaa'
  }
  const updateLineField = (
    lineId: string,
    field: keyof GridLine,
    val: string | number | boolean,
  ) => {
    if (field === 'favorecido' && typeof val === 'string' && val.trim()) {
      const opt =
        combinedLineFavorecidosOptions.find((o) => o?.value === val) ||
        favorecidosOptions.find((o) => o?.value === val) ||
        (extraFavorecidoOption?.value === val ? extraFavorecidoOption : null) ||
        knownFavorecidosRef.current.get(val)
      if (opt) {
        knownFavorecidosRef.current.set(val, opt)
        setExtraLineFavorecidoOptions((prev) => {
          if (prev.has(val)) return prev
          const next = new Map(prev)
          next.set(val, opt)
          return next
        })
      }
    }

    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line
        const updated = { ...line, [field]: val }

        if (field === 'valor_total') {
          if (typeof val === 'number') {
            updated.valor_total_num = val
            updated.valor_total = formatCurrencyBR(val)
          } else {
            const parsed = parseCurrencyBR(String(val))
            updated.valor_total_num = parsed ?? 0
          }
        }

        if (field === 'peso_total') {
          if (typeof val === 'number') {
            updated.peso_total_num = val
            updated.peso_total = formatWeightBR(val)
          } else {
            const parsed = parseWeightBR(String(val))
            updated.peso_total_num = parsed ?? 0
          }
        }

        // Recalculate $/Kg if qtd, peso_total, peso_total_num, valor_total or valor_total_num changed
        if (
          field === 'qtd' ||
          field === 'peso_total' ||
          field === 'peso_total_num' ||
          field === 'valor_total' ||
          field === 'valor_total_num'
        ) {
          // Custo por unidade de CONSUMO: aplica o FCCE quando a linha está em
          // unidade diferente do consumo (ver `calculateValorKg`).
          const convLinha = conversaoDaLinha(updated as GridLine)
          updated.valor_peso_kg_num = calculateValorKg(
            updated.valor_total_num,
            updated.peso_total_num,
            updated.qtd,
            convLinha.fator,
            convLinha.linhaEhConsumo,
          )
        }

        // Auto-preenchimento da Unid a partir de unidade_padrao
        if (field === 'conta' && typeof val === 'string') {
          const itemInfo = planoContasMap.get(val)
          if (itemInfo?.unidade_padrao) {
            updated.unidade_medida = itemInfo.unidade_padrao
          } else {
            updated.unidade_medida = ''
          }
        }

        return updated
      }),
    )

    // Clear inline error if field fixed
    setLineErrors((prev) => {
      if (!prev[lineId]) return prev
      const lineErrs = { ...prev[lineId] }
      delete lineErrs[field as string]
      if (field === 'valor_total' || field === 'valor_total_num') {
        delete lineErrs.valor_total
      }
      return { ...prev, [lineId]: lineErrs }
    })

    // Seleção manual de conta: buscar SKU vinculado e preencher Unid e Qtd, com fallback
    if (field === 'conta' && typeof val === 'string' && val.trim()) {
      const selectedContaId = val.trim()
      const currentTargetLine = lines.find((l) => l.id === lineId)
      const fornecedorId = currentTargetLine?.fornecedor_id || header.favorecido
      const codigoXml = currentTargetLine?.codigo_xml
      const descricaoXml = currentTargetLine?.descricao_xml
      const contaInfo = planoContasMap.get(selectedContaId)

      ;(async () => {
        try {
          let matchedSku: Record<string, unknown> | undefined

          // 1. Quando a conta tem origem_tipo = "insumo", resolver o SKU diretamente pelo id = origem_id SEM filtro de fornecedor
          if (contaInfo?.origem_tipo === 'insumo' && contaInfo.origem_id) {
            try {
              const skuRecord = await pb.collection('skus').getOne(contaInfo.origem_id, {
                requestKey: null,
              })
              if (skuRecord) {
                matchedSku = skuRecord as unknown as Record<string, unknown>
              }
            } catch (skuDirectErr) {
              console.warn('[LancamentoLote] Insumo por origem_id não encontrado:', skuDirectErr)
            }
          }

          // Fallback: se não for origem_tipo "insumo" ou se não encontrou o SKU por origem_id, manter busca por plano_conta_pai
          if (!matchedSku) {
            const contaNomeClean = (contaInfo?.nome || '')
              .replace(/\s*\((Insumo|Produto)\)$/i, '')
              .trim()
              .toLowerCase()

            if (fornecedorId) {
              const skusWithSupplier = await pb.collection('skus').getFullList({
                filter: `plano_conta_pai = "${selectedContaId}" && fornecedor ~ "${fornecedorId}"`,
                requestKey: null,
              })
              if (skusWithSupplier.length > 0) {
                // Preferir o sku cujo item seja igual ao nome da conta, antes do primeiro da lista
                const contaNomeSemAcento = contaNomeClean
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                const nameMatch = skusWithSupplier.find((s) => {
                  const sNome = String(s.item || s.nome || '')
                    .trim()
                    .toLowerCase()
                  const sNomeSemAcento = sNome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                  return sNome === contaNomeClean || sNomeSemAcento === contaNomeSemAcento
                })
                matchedSku = (nameMatch || skusWithSupplier[0]) as unknown as
                  | Record<string, unknown>
                  | undefined
              }
            }

            if (!matchedSku) {
              const skusAny = await pb.collection('skus').getFullList({
                filter: `plano_conta_pai = "${selectedContaId}"`,
                requestKey: null,
              })
              if (skusAny.length > 0) {
                // Preferir o sku cujo item seja igual ao nome da conta, antes do primeiro da lista
                const contaNomeSemAcento = contaNomeClean
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                const nameMatch = skusAny.find((s) => {
                  const sNome = String(s.item || s.nome || '')
                    .trim()
                    .toLowerCase()
                  const sNomeSemAcento = sNome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                  return sNome === contaNomeClean || sNomeSemAcento === contaNomeSemAcento
                })
                matchedSku = (nameMatch || skusAny[0]) as unknown as
                  | Record<string, unknown>
                  | undefined
              }
            }
          }

          // Se encontrou SKU vinculado, pré-preencher Unid e Qtd a partir dele
          if (matchedSku) {
            setLines((prev) =>
              prev.map((line) => {
                if (line.id !== lineId) return line
                // Se o usuário já tiver mudado a conta neste meio tempo, não sobrescreve
                if (line.conta !== selectedContaId) return line

                // a. Preencher Unid com o id do registro em unidadesMedidaOptions cuja sigla corresponda à unidade de estoque (unidade_contagem) do SKU
                let resolvedUnidId = line.unidade_medida
                const rawUnidadeEstoque = matchedSku?.unidade_contagem || matchedSku?.unidade_compra
                const unidadeEstoque = rawUnidadeEstoque ? String(rawUnidadeEstoque).trim() : ''

                if (unidadeEstoque) {
                  const uNorm = unidadeEstoque
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .trim()

                  const foundUnid = unidadesMedidaOptions.find((u) => {
                    const labelNorm = (u.label || '')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .trim()
                    const sublabelNorm = (u.sublabel || '')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .trim()
                    const firstSubPart = sublabelNorm.split('—')[0]?.trim() || ''

                    return (
                      labelNorm === uNorm || firstSubPart === uNorm || u.value === unidadeEstoque
                    )
                  })

                  if (foundUnid) {
                    resolvedUnidId = foundUnid.value
                  }
                  // Se não encontrou em unidadesMedidaOptions, mantém a Unid atual (já preenchida pelo fallback síncrono de unidade_padrao)
                }

                // b. ESCALA PELO FCCE -> peso_total, NÃO por `qtd`
                // (Fábio, 14/11/2026). `qtd` foi fixado em 1 e oculto na v0.0.1907;
                // enquanto o fator era escrito em `qtd`, ele não chegava ao estoque.
                // A grandeza canônica do sistema é `peso_total` (o "Qtd/Peso").
                const rawFcc = matchedSku?.fator_conversao_compra
                const fatorFcce =
                  typeof rawFcc === 'number' && !isNaN(rawFcc) && rawFcc > 0 ? rawFcc : 1

                // Se o usuário já digitou uma grandeza nesta linha, o valor DELE manda
                // (mesma regra do de-para: o digitado prevalece). Só escala o vazio.
                const pesoAtualNum =
                  typeof line.peso_total_num === 'number' && line.peso_total_num > 0
                    ? line.peso_total_num
                    : 0
                const novoPesoNum = pesoAtualNum > 0 ? pesoAtualNum : fatorFcce
                const novoPesoStr = pesoAtualNum > 0 ? line.peso_total : formatWeightBR(novoPesoNum)

                // c. Recalcular o valor por unidade sobre a grandeza nova
                const newValorKg = calculateValorKg(line.valor_total_num, novoPesoNum, 1)

                // d. CORREÇÃO 12/11/2026: gravar o vínculo do item na linha.
                // Antes o SKU era usado só para derivar Unidade/Qtd e era descartado,
                // então o lançamento saía com conta correta e sku vazio — o estoque
                // não tinha o que baixar. Agora o id fica na linha e vai no payload.
                const matchedId = matchedSku ? String(matchedSku.id || '').trim() : ''
                const matchedEhProduto =
                  contaInfo?.origem_tipo === 'produto' ||
                  String(contaInfo?.comportamento_item || '') === 'produto_venda' ||
                  String(contaInfo?.comportamento_item || '') === 'produto_preparado' ||
                  String(contaInfo?.comportamento_item || '') === 'produto_revenda'

                return {
                  ...line,
                  unidade_medida: resolvedUnidId,
                  qtd: '1',
                  peso_total: novoPesoStr,
                  peso_total_num: novoPesoNum,
                  valor_peso_kg_num: newValorKg,
                  sku: matchedId && !matchedEhProduto ? matchedId : line.sku,
                  produto: matchedId && matchedEhProduto ? matchedId : line.produto,
                }
              }),
            )
          }

          // APRENDIZADO DO DE-PARA (Fábio, 14/11/2026) — o digitado vence.
          if (matchedSku && matchedSku.id && fornecedorId && (codigoXml || descricaoXml)) {
            let fator = 1
            if (
              typeof matchedSku?.fator_conversao_compra === 'number' &&
              (matchedSku.fator_conversao_compra as number) > 0
            ) {
              fator = matchedSku.fator_conversao_compra as number
            }
            try {
              const linhaAtual = lines.find((l) => l.id === currentTargetLine?.id)
              const qtdDigitada = Number(linhaAtual?.peso_total_num) || 0
              // FIX v0.0.1958: itensList não existia neste escopo — os itens do XML
              // importado vivem no envelope guardado em importedEnvelopeRef.
              const qtdXmlOriginal =
                Number(
                  importedEnvelopeRef.current?.itens?.find((it) => it.codigo_produto === codigoXml)
                    ?.quantidade,
                ) || 0
              if (qtdDigitada > 0 && qtdXmlOriginal > 0) {
                const razao = qtdDigitada / qtdXmlOriginal
                if (razao > 0 && Math.abs(razao - fator) > 0.0001) {
                  fator = Math.round(razao * 10000) / 10000
                }
              }
            } catch (errAprende) {
              console.warn('[depara] falha ao calcular fator aprendido:', errAprende)
            }
            try {
              await pb.send('/backend/v1/depara/save', {
                method: 'POST',
                body: {
                  fornecedorId,
                  codigo_xml: codigoXml || '',
                  descricao_xml: descricaoXml || '',
                  skuId: matchedSku.id,
                  conta_id: selectedContaId,
                  conta: selectedContaId,
                  unidade_xml: currentTargetLine?.unidade_xml || undefined,
                  fator_conversao: fator,
                  confianca: 'manual',
                },
              })
            } catch (errSave) {
              console.warn('[depara] Falha ao salvar aprendizado de-para:', errSave)
            }
          }
        } catch (skuLookupErr) {
          console.warn('[LancamentoLote] Erro ao buscar SKU vinculado à conta:', skuLookupErr)
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar dados do insumo',
            description: 'Não foi possível carregar as informações do insumo. Tente novamente.',
            action: (
              <ToastAction
                altText="Tentar novamente"
                onClick={() => updateLineField(lineId, 'conta', selectedContaId)}
              >
                Tentar novamente
              </ToastAction>
            ),
          })
        }
      })()
    }
  }

  // CHANGE 2 & 6: Avaliar expressão ou número simples no campo Peso
  const evaluatePeso = useCallback(
    (lineId: string) => {
      setLines((prev) =>
        prev.map((line) => {
          if (line.id !== lineId) return line
          const raw = String(line.peso_total || '').trim()
          if (!raw) {
            return {
              ...line,
              peso_total: '',
              peso_total_num: 0,
              valor_peso_kg_num: calculateValorKg(line.valor_total_num, 0, line.qtd),
            }
          }

          // Se contém operador (*, /, +, -, x, X)
          const hasOp = /[*xX/+-]/.test(raw)
          if (hasOp) {
            const evaluated = parseExpression(raw)
            if (evaluated !== null && !isNaN(evaluated) && evaluated >= 0) {
              const formatted = formatWeight(evaluated)
              const updated = {
                ...line,
                peso_total: formatted,
                peso_total_num: evaluated,
              }
              updated.valor_peso_kg_num = calculateValorKg(
                line.valor_total_num,
                evaluated,
                line.qtd,
              )
              return updated
            } else {
              // Inválido: feedback visual vermelho por 300ms e restaura valor anterior
              triggerExpressionError(`${lineId}_peso`)
              const fallbackStr = line.peso_total_num > 0 ? formatWeight(line.peso_total_num) : ''
              return {
                ...line,
                peso_total: fallbackStr,
              }
            }
          } else {
            // Plain number (sem operador): normalizar e formatar com formatWeight
            const parsed = parseWeightBR(raw)
            if (parsed !== null && !isNaN(parsed) && parsed >= 0) {
              const formatted = formatWeight(parsed)
              const updated = {
                ...line,
                peso_total: formatted,
                peso_total_num: parsed,
              }
              updated.valor_peso_kg_num = calculateValorKg(line.valor_total_num, parsed, line.qtd)
              return updated
            } else if (line.peso_total_num > 0) {
              return {
                ...line,
                peso_total: formatWeight(line.peso_total_num),
              }
            } else {
              return {
                ...line,
                peso_total: '',
                peso_total_num: 0,
                valor_peso_kg_num: calculateValorKg(line.valor_total_num, 0, line.qtd),
              }
            }
          }
        }),
      )
    },
    [triggerExpressionError],
  )

  // CHANGE 3 & 6: Avaliar expressão ou número simples no campo $ Total
  const evaluateValorTotal = useCallback(
    (lineId: string) => {
      setLines((prev) =>
        prev.map((line) => {
          if (line.id !== lineId) return line
          const raw = String(line.valor_total || '').trim()
          if (!raw) {
            return {
              ...line,
              valor_total: '',
              valor_total_num: 0,
              valor_peso_kg_num: 0,
            }
          }

          // Se contém operador (*, /, +, -, x, X)
          const hasOp = /[*xX/+-]/.test(raw)
          if (hasOp) {
            const evaluated = parseExpression(raw)
            if (evaluated !== null && !isNaN(evaluated) && evaluated >= 0) {
              const formatted = formatCurrency(evaluated)
              const updated = {
                ...line,
                valor_total: formatted,
                valor_total_num: evaluated,
              }
              updated.valor_peso_kg_num = calculateValorKg(evaluated, line.peso_total_num, line.qtd)
              return updated
            } else {
              // Inválido: feedback visual vermelho por 300ms e restaura valor anterior
              triggerExpressionError(`${lineId}_valor_total`)
              const fallbackStr =
                line.valor_total_num > 0 ? formatCurrency(line.valor_total_num) : ''
              return {
                ...line,
                valor_total: fallbackStr,
              }
            }
          } else {
            // Plain number (com ou sem vírgula decimal): normalizar e formatar com formatCurrency
            const parsed = parseCurrencyBR(raw)
            if (parsed !== null && !isNaN(parsed) && parsed >= 0) {
              const formatted = formatCurrency(parsed)
              const updated = {
                ...line,
                valor_total: formatted,
                valor_total_num: parsed,
              }
              updated.valor_peso_kg_num = calculateValorKg(parsed, line.peso_total_num, line.qtd)
              return updated
            } else if (line.valor_total_num > 0) {
              return {
                ...line,
                valor_total: formatCurrency(line.valor_total_num),
              }
            } else {
              return {
                ...line,
                valor_total: '',
                valor_total_num: 0,
                valor_peso_kg_num: 0,
              }
            }
          }
        }),
      )
    },
    [triggerExpressionError],
  )

  // CHANGE 2 & 6: Handler de teclado e input para campo Peso
  // Substitui a máscara direita->esquerda por plain number / expressão, avaliando em Enter, Tab ou Blur
  const handlePesoKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    lineId: string,
    idx: number,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      evaluatePeso(lineId)
      handleLineKeyDown(e, idx, false)
      return
    }

    if (e.key === 'Tab') {
      evaluatePeso(lineId)
      return
    }
  }

  const handlePesoBlur = (lineId: string) => {
    evaluatePeso(lineId)
  }

  // CHANGE 3 & 6: Handler de teclado e input para campo $ Total
  // Substitui a máscara de moeda direita->esquerda por plain number / expressão, avaliando em Enter, Tab ou Blur
  const handleValorTotalKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    lineId: string,
    idx: number,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      evaluateValorTotal(lineId)
      handleLineKeyDown(e, idx, false)
      return
    }

    if (e.key === 'Tab') {
      evaluateValorTotal(lineId)
      return
    }
  }

  const handleValorTotalBlur = (lineId: string) => {
    evaluateValorTotal(lineId)
  }

  // Add line
  const handleAddLine = () => {
    setLines((prev) => [...prev, createEmptyGridLine()])
  }

  // Duplicate line
  const handleDuplicateLine = (sourceLineId: string) => {
    const sourceIdx = lines.findIndex((l) => l.id === sourceLineId)
    if (sourceIdx === -1) return
    const source = lines[sourceIdx]

    const newLineId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())
    const newLine: GridLine = {
      id: newLineId,
      conta: source.conta,
      favorecido: source.favorecido || '',
      unidade_medida: source.unidade_medida,
      qtd: source.qtd,
      peso_total: source.peso_total,
      peso_total_num: source.peso_total_num,
      valor_total: source.valor_total,
      valor_total_num: source.valor_total_num,
      valor_peso_kg_num: source.valor_peso_kg_num,
      tipo_mov: source.tipo_mov,
      descricao: source.descricao,
      vencimento: source.vencimento,
      vencimento_display: source.vencimento_display,
      vencimento_auto: source.vencimento_auto,
      manualEdited: source.manualEdited,
      destino: source.destino,
      codigo_xml: source.codigo_xml,
      descricao_xml: source.descricao_xml,
      fornecedor_id: source.fornecedor_id,
      unidade_xml: source.unidade_xml,
    }

    setLines((prev) => {
      const copy = [...prev]
      copy.splice(sourceIdx + 1, 0, newLine)
      return copy
    })

    // Foco no campo Favorecido da nova linha
    setTimeout(() => {
      const el = gridLineRefs.current.get(`${newLineId}_favorecido`)
      if (el) {
        el.focus()
      }
    }, 0)
  }

  // Remove line with min 1 rule
  const handleRemoveLine = (lineId: string) => {
    // EXCLUIR O ITEM, NÃO A LINHA (Fábio, 09/12/2026).
    //
    // Na grade de lote parcelado a linha é (item x parcela). Remover UMA linha
    // deixava as outras parcelas do mesmo item na tela — e no save virava um
    // item com metade das ocorrências, sem que ninguém tivesse pedido isso.
    // A unidade de decisão é o ITEM (a mesma régua da validação e do
    // cancelamento): a lixeira remove o item inteiro.
    //
    // A identidade é a mesma da grade: sku -> produto -> codigo_xml ->
    // descricao + valor. `valor` entra porque há itens distintos com a mesma
    // descrição na mesma parcela (Giro Sicredi: amortização e juros).
    // Para linha sem parcela (compra de 1x), a identidade não tem o que juntar
    // e o comportamento antigo continua: remove só aquela linha.
    const alvo = lines.find((l) => l.id === lineId)
    const chaveDoAlvo = alvo ? identidadeDaLinhaDoGrid(alvo) : ''
    const temParcelas = lines.some((l) => typeof l.parcelaAtual === 'number' && l.parcelaAtual > 0)
    const afetadas =
      alvo && chaveDoAlvo && temParcelas
        ? lines.filter((l) => identidadeDaLinhaDoGrid(l) === chaveDoAlvo)
        : []

    if (afetadas.length > 1) {
      // Trava por parcela paga: se QUALQUER uma das N parcelas está liquidada,
      // não remove o item — o caminho é estornar o pagamento primeiro.
      if (afetadas.some((l) => linhaTravadaPorParcela(l)) || linhaTravadaPorParcela(alvo!)) {
        toast({
          variant: 'destructive',
          title: 'Ação não permitida',
          description:
            'Uma das parcelas deste item está paga. Estorne o pagamento antes de excluir o item.',
        })
        return
      }
      if (lines.length - afetadas.length < 1) {
        toast({
          variant: 'destructive',
          title: 'Atenção',
          description: 'É necessário pelo menos um item',
        })
        return
      }
      const ids = new Set(afetadas.map((l) => l.id))
      setLines((prev) => prev.filter((l) => !ids.has(l.id)))
      setLineErrors((prev) => {
        const next = { ...prev }
        ids.forEach((id) => delete next[id])
        return next
      })
      toast({
        title: 'Item removido',
        description: `As ${afetadas.length} parcelas deste item foram retiradas do lote.`,
      })
      return
    }

    if (lines.length <= 1) {
      toast({
        variant: 'destructive',
        title: 'Atenção',
        description: 'É necessário pelo menos um item',
      })
      return
    }
    setLines((prev) => prev.filter((l) => l.id !== lineId))
    setLineErrors((prev) => {
      const next = { ...prev }
      delete next[lineId]
      return next
    })
  }

  // CHANGE 2: Batch total sum across all $ Total inputs
  const batchTotal = useMemo(() => {
    if (!Array.isArray(lines)) return 0
    return lines.reduce((acc, line) => {
      const v =
        typeof line?.valor_total_num === 'number' && !isNaN(line.valor_total_num)
          ? line.valor_total_num
          : 0
      return acc + v
    }, 0)
  }, [lines])

  const divergenciaValor = useMemo(() => {
    if (typeof draftSummary?.valor !== 'number' || isNaN(draftSummary.valor)) {
      return false
    }
    const diff = Math.round(Math.abs(draftSummary.valor - batchTotal) * 100) / 100
    return diff > 0.01
  }, [draftSummary?.valor, batchTotal])

  // Creation flow flag: true when not editing an existing lote, not duplicating, and not editing a series
  const isCreationFlow = !editLoteId && !duplicateLoteId && !editSeriesId

  // Live validations memo for creation flow panel
  const panelValidations = useMemo<{
    isValid: boolean
    errors: string[]
    avisos: string[]
  }>(() => {
    if (!isCreationFlow) return { isValid: true, errors: [], avisos: [] }
    try {
      const errs: string[] = []
      const avisos: string[] = []

      // 1. Header obrigatórios
      // Lotes de vendas (liq-recebiveis-/dre-vendas-/ifood-/banco-vendas-) não exigem Favorecido
      if (!isVendasLote) {
        const hasLineWithoutFav = lines.some((l) => !(l.favorecido && l.favorecido.trim()))
        const favMissing = hasLineWithoutFav && !header.favorecido.trim()
        if (favMissing) {
          errs.push('Favorecido é obrigatório')
        }
      }
      if (!header.data.trim()) {
        errs.push('Data é obrigatória')
      } else if (!isVendasLote) {
        // Data atípica (>180 dias): item consultivo (aviso não-bloqueante), não altera isValid
        const atipicaRes = avaliarDataAtipica(header.data)
        if (atipicaRes.isAtipica) {
          avisos.push(
            `Data atípica (${atipicaRes.dataBr || header.data}) — mais de 6 meses de distância de hoje. Confirme se é intencional.`,
          )
        }
      }
      if (!header.filial.trim()) {
        errs.push('Filial não selecionada')
      } else {
        const rawF = String(header.filial || '').trim()
        const resolvedCheck = resolveFilialIdFromLabel(rawF)
        if (!resolvedCheck) {
          errs.push(
            'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
          )
        }
      }
      if (!header.tipo.trim()) {
        errs.push('Tipo de pagamento é obrigatório')
      }
      if (!header.vencimento_lote || !header.vencimento_lote.trim()) {
        errs.push('Data de vencimento é obrigatória')
      }

      // 2. Parcelado (only when recorrencia is "Mais de uma vez")
      if (header.recorrencia === 'Mais de uma vez') {
        const numParcelas = parseInt(header.num_parcelas, 10)
        if (isNaN(numParcelas) || numParcelas < 2 || numParcelas > 60) {
          errs.push('Nº de parcelas entre 2 e 60')
        }
        if (!header.primeiro_vencimento.trim()) {
          errs.push('1º vencimento é obrigatório')
        }
        const intervaloDias = parseInt(header.intervalo_dias, 10)
        if (isNaN(intervaloDias) || intervaloDias < 1) {
          errs.push('Intervalo mínimo de 1 dia')
        }
      }

      // 3. Lines
      let missingContaCount = 0
      let missingValorCount = 0
      lines.forEach((l) => {
        if (!l.conta || !l.conta.trim()) {
          missingContaCount++
        }
        if (!l.valor_total_num || l.valor_total_num <= 0) {
          missingValorCount++
        }
      })

      if (missingContaCount > 0) {
        errs.push(
          missingContaCount === 1
            ? '1 item sem conta vinculada'
            : `${missingContaCount} itens sem conta vinculada`,
        )
      }
      if (missingValorCount > 0) {
        errs.push(
          missingValorCount === 1
            ? 'Informe o valor do item'
            : `Informe o valor dos itens (${missingValorCount} pendentes)`,
        )
      }

      return {
        isValid: errs.length === 0,
        errors: errs,
        avisos,
      }
    } catch (err) {
      console.error('[LancamentoLote] Erro ao calcular validações ao vivo:', err)
      setCascadeFailed(true)
      return { isValid: true, errors: [], avisos: [] }
    }
  }, [
    isCreationFlow,
    isVendasLote,
    lines,
    header.favorecido,
    header.data,
    header.filial,
    header.tipo,
    header.vencimento_lote,
    header.recorrencia,
    header.num_parcelas,
    header.primeiro_vencimento,
    header.intervalo_dias,
    resolveFilialIdFromLabel,
  ])

  // Avaliação de data atípica do cabeçalho (>180 dias) para exibição de alerta no Live Summary Panel
  const dataAtipicaInfo = useMemo(() => {
    try {
      if (isVendasLote) {
        return { isAtipica: false, dataBr: '', diferencaDias: 0 }
      }
      return avaliarDataAtipica(header.data)
    } catch {
      return { isAtipica: false, dataBr: '', diferencaDias: 0 }
    }
  }, [header.data, isVendasLote])

  // Value divergence memo between entered batch total and original document
  const divergenceInfo = useMemo(() => {
    try {
      const refValue = draftSummary?.valor ?? importedEnvelopeRef.current?.valor_total_nf ?? null
      const hasDivergence =
        typeof refValue === 'number' && refValue > 0 && Math.abs(refValue - batchTotal) > 0.01
      const divergenceDiff = hasDivergence
        ? Math.round(Math.abs(refValue - batchTotal) * 100) / 100
        : 0
      return {
        refValue,
        hasDivergence,
        divergenceDiff,
      }
    } catch (err) {
      console.error('[LancamentoLote] Erro ao calcular divergência de valor:', err)
      setCascadeFailed(true)
      return {
        refValue: null,
        hasDivergence: false,
        divergenceDiff: 0,
      }
    }
  }, [draftSummary?.valor, batchTotal])

  // Effect de inicialização: No fluxo de criação, quando o modal inicializa/abre,
  // se o campo Data Vcto já tiver um valor, define o 1º vencimento (primeiro_vencimento) com esse mesmo valor imediatamente.
  useEffect(() => {
    if (!open || !isCreationFlow) return
    setHeader((prev) => {
      const vcto = (prev.vencimento_lote || '').trim()
      const targetVcto = vcto ? vcto.slice(0, 10) : ''
      if (targetVcto && prev.primeiro_vencimento !== targetVcto) {
        return {
          ...prev,
          primeiro_vencimento: targetVcto,
        }
      }
      return prev
    })
  }, [open, isCreationFlow, header.vencimento_lote])

  // Retry counter and failure state for installment cascade computation
  const [cascadeRetryCounter, setCascadeRetryCounter] = useState(0)
  const [cascadeFailed, setCascadeFailed] = useState(false)

  // Live cascade memo: distribuição das parcelas.
  // 13/11/2026 — ANTES: `if (!isCreationFlow) return []`. A cascata só existia na
  // criação; em edição voltava VAZIA, e por isso o grid nunca acompanhava o
  // "N° parcelas" (o painel Resumo mostrava 3 por outro caminho, e a lista
  // editável continuava com 1). Agora roda nos DOIS modos: quem decide o que
  // fazer com o resultado é o efeito de sincronização — criação reconstrói,
  // edição preserva o que existe e acrescenta só o que faltar.
  const installmentCascade = useMemo<ComputedParcela[]>(() => {
    try {
      const resolvedVenc =
        header.vencimento_lote && header.vencimento_lote.trim() !== ''
          ? header.vencimento_lote.slice(0, 10)
          : null
      const res = calculateInstallmentCascade(
        {
          recorrencia: header.recorrencia,
          num_parcelas: header.num_parcelas,
          primeiro_vencimento: header.primeiro_vencimento,
          intervalo_dias: header.intervalo_dias,
          parcelas_xml: header.parcelas_xml,
          tipo: header.tipo,
          conta_pagamento: header.conta_pagamento,
          rawContasPagamento,
        },
        {
          valor_total_num: batchTotal,
          vencimento: header.vencimento_lote || undefined,
        },
        resolvedVenc,
      )
      setCascadeFailed(false)
      return res
    } catch (err) {
      console.error('[LancamentoLote] Erro ao calcular cascata de parcelas:', err)
      setCascadeFailed(true)
      return []
    }
  }, [
    isCreationFlow,
    header.recorrencia,
    header.num_parcelas,
    header.primeiro_vencimento,
    header.intervalo_dias,
    header.parcelas_xml,
    header.tipo,
    header.conta_pagamento,
    header.vencimento_lote,
    rawContasPagamento,
    batchTotal,
    cascadeRetryCounter,
  ])

  // Editable parcelas state for manual overrides in live summary panel table
  const [editableParcelas, setEditableParcelas] = useState<
    Array<{
      id?: string
      numero: number
      vencimento: string | null
      data_competencia: string | null
      valor: number
      edited?: boolean
    }>
  >([])
  const [manuallyEditedParcelas, setManuallyEditedParcelas] = useState<Set<number>>(new Set())
  const [manuallyValuedParcelas, setManuallyValuedParcelas] = useState<Set<number>>(new Set())
  const [manuallyDatedParcelas, setManuallyDatedParcelas] = useState<Set<number>>(new Set())
  // FIX 11/11/2026: parcelas com VENCIMENTO digitado por humano. Antes esse conjunto
  // não existia no pai — digitar vencimento só marcava manuallyEditedParcelas, e o
  // Recalcular/espelhamento não tinham como saber que a data era digitada.
  const [manuallyVctoParcelas, setManuallyVctoParcelas] = useState<Set<number>>(new Set())
  const [hasPreservedManualEdits, setHasPreservedManualEdits] = useState(false)
  // Rascunho local de texto digitado nos campos de data das parcelas (dd/mm/aa)
  const [parcelaDateDrafts, setParcelaDateDrafts] = useState<Record<string, string>>({})
  // Rascunho local de texto digitado nos campos de valor das parcelas (máscara de moeda R$ X.XXX,XX)
  const [parcelaValueDrafts, setParcelaValueDrafts] = useState<Record<number, string>>({})

  // Sync effect: whenever installmentCascade recalculates, update editableParcelas preserving manual edits
  useEffect(() => {
    try {
      const defaultCompetencia =
        header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

      const tipoNomeNorm = String(header.tipo || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
      const isCredito = tipoNomeNorm.includes('credito')
      const matchedConta = rawContasPagamento.find((c) => c.id === header.conta_pagamento)
      const isCartaoCredito = matchedConta?.tipo === 'Cartao Credito'

      setEditableParcelas((prev) => {
        let baseList: typeof prev
        if (!isCreationFlow) {
          if (prev.length === 0) return prev

          // 13/11/2026 — BUG: em EDIÇÃO a quantidade de parcelas não mudava.
          // Editando um rascunho com 1 parcela e pondo "N° parcelas = 3", o grid
          // continuava mostrando PARCELAS (1): este ramo preservava `prev` e NUNCA
          // olhava `installmentCascade` — a cascata era calculada, aparecia no painel
          // como referência e era descartada.
          // Correção: quando o usuário pede MAIS parcelas do que existem, as
          // adicionais nascem da cascata. As existentes seguem preservadas, com
          // suas edições manuais, então nada do que já está na tela muda.
          if (installmentCascade.length > prev.length) {
            const preservadas = prev.map((item) => ({
              ...item,
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }))
            const novas = installmentCascade.slice(prev.length).map((computed, offset) => {
              const idx = prev.length + offset
              const editada = manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)
              const anterior = prev[idx]
              return {
                numero: computed.parcela_atual,
                vencimento: editada && anterior ? anterior.vencimento : computed.vencimento,
                data_competencia:
                  editada && anterior
                    ? (anterior.data_competencia ?? defaultCompetencia)
                    : defaultCompetencia,
                valor: editada && anterior ? anterior.valor : computed.valor,
                edited: editada,
              }
            })
            return [...preservadas, ...novas]
          }

          // FIX 11/11/2026: o espelhamento cego do Vcto do cabeçalho em TODAS as parcelas
          // era o que apagava o vencimento digitado no modo EDIÇÃO (a marcação usada aqui
          // não incluía quem digitou vencimento). Agora: sem âncora digitada, a grade
          // preserva o vencimento que veio do banco; com âncora, a cascata parte dela.
          const vencimentosPorAncora =
            manuallyVctoParcelas.size > 0
              ? aplicarAncorasDeVencimento({
                  total: prev.length,
                  vencimentoCabecalho: header.vencimento_lote,
                  intervaloDias: header.intervalo_dias,
                  atuais: prev.map((p) => p.vencimento),
                  ancoras: manuallyVctoParcelas,
                })
              : null
          baseList = prev.map((item, idx) => {
            const vencAncorado = vencimentosPorAncora ? vencimentosPorAncora[idx] : null
            return {
              ...item,
              ...(vencAncorado ? { vencimento: vencAncorado } : {}),
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }
          })
        } else if (manuallyEditedParcelas.size > 0 && prev.length === installmentCascade.length) {
          baseList = prev.map((item, idx) => {
            const computed = installmentCascade[idx]
            if (manuallyEditedParcelas.has(idx)) {
              if (manuallyValuedParcelas.has(idx)) return item
              return {
                ...item,
                numero: computed ? computed.parcela_atual : item.numero,
                valor: computed ? computed.valor : item.valor,
              }
            }
            return {
              ...item,
              numero: computed ? computed.parcela_atual : item.numero,
              valor: computed ? computed.valor : item.valor,
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }
          })
        } else {
          baseList = installmentCascade.map((computed, idx) => {
            if ((manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)) && prev[idx]) {
              return {
                numero: computed.parcela_atual,
                vencimento: prev[idx].vencimento,
                data_competencia: prev[idx].data_competencia ?? defaultCompetencia,
                valor: prev[idx].valor,
                edited: true,
              }
            }
            return {
              numero: computed.parcela_atual,
              vencimento: computed.vencimento,
              data_competencia: prev[idx]?.data_competencia ?? defaultCompetencia,
              valor: computed.valor,
              edited: false,
            }
          })
        }

        // Se for cartão de crédito e tiver vencimento de lote no header, aplicar regra de vencimento às parcelas (competência permanece inalterada)
        if (
          isCredito &&
          isCartaoCredito &&
          header.vencimento_lote &&
          matchedConta?.dia_vencimento &&
          baseList.length > 0
        ) {
          const diaVencConta = matchedConta.dia_vencimento
          const baseVencIso = header.vencimento_lote
          baseList = baseList.map((item, idx) => {
            const isManuallyEdited =
              manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)
            if (isManuallyEdited) {
              return item
            }

            const parcelaNumero = item.numero || idx + 1
            const newVenc =
              idx === 0
                ? baseVencIso
                : calculateCreditCardParcelaVencimento(baseVencIso, diaVencConta, parcelaNumero)

            return {
              ...item,
              vencimento: newVenc,
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }
          })
        }

        return baseList
      })
    } catch (err) {
      console.error('[LancamentoLote] Erro ao sincronizar parcelas editáveis:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível calcular a distribuição das parcelas.',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => setCascadeRetryCounter((c) => c + 1)}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [
    installmentCascade,
    manuallyEditedParcelas,
    manuallyValuedParcelas,
    manuallyDatedParcelas,
    header.data,
    header.tipo,
    header.conta_pagamento,
    header.vencimento_lote,
    rawContasPagamento,
    manuallyVctoParcelas,
    isCreationFlow,
  ])

  // GRADE DE PARCELAS NA EDIÇÃO (Fábio, 16/12/2026).
  //
  // DEFEITO: em edição a grade ficava presa ao estado da abertura. Pedir parcelas num
  // lançamento sem parcelamento não abria a grade; reduzir parcelas não encolhia; excluir
  // um item não refazia os valores (o Salvar travava por divergência). E a lista de
  // edição é um item POR REGISTRO (item x parcela), enquanto o Recalcular a trata como
  // uma entrada por parcela — daí R$ 43,86 = 131,58 / 3 no lote BRF 16944148.
  //
  // REGRA: quando o USUÁRIO muda o nº de parcelas ou o total do lote (item novo,
  // excluído, valor alterado), a grade é refeita POR PARCELA do lote: valores divididos
  // por igual (resíduo na última), as parcelas que já existiam mantêm vencimento e
  // competência, as novas seguem a cascata. Valor digitado à mão sobrevive enquanto nem
  // o nº de parcelas nem o total mudarem. Lote com parcela paga não recalcula sozinho.
  // A base é capturada quando a abertura termina — abrir nunca recalcula nada.
  const baseGradeEdicaoRef = useRef<{ n: number; total: number } | null>(null)
  useEffect(() => {
    if (!open || isCreationFlow || loadingEditData) {
      baseGradeEdicaoRef.current = null
      return
    }
    const n = installmentCascade.length
    const base = baseGradeEdicaoRef.current
    if (!base) {
      baseGradeEdicaoRef.current = { n, total: batchTotal }
      return
    }
    const mudouN = n !== base.n
    const mudouTotal = Math.abs(batchTotal - base.total) > 0.005
    if (!mudouN && !mudouTotal) return
    baseGradeEdicaoRef.current = { n, total: batchTotal }
    if (isLiquidado || isRateioParcelaEdit) return
    const defaultCompetencia =
      header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
    setEditableParcelas((prev) => {
      if (n <= 1) return mudouN ? [] : prev
      const porNumero = new Map<number, (typeof prev)[number]>()
      prev.forEach((p, i) => {
        const num = Number(p.numero) || i + 1
        if (!porNumero.has(num)) porNumero.set(num, p)
      })
      const existentes = Array.from(porNumero.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, p]) => p)
      return installmentCascade.map((c, i) => ({
        numero: c.parcela_atual,
        vencimento: existentes[i]?.vencimento ?? c.vencimento,
        data_competencia: existentes[i]?.data_competencia ?? defaultCompetencia,
        valor: c.valor,
        edited: false,
      }))
    })
    setManuallyEditedParcelas(new Set())
    setManuallyValuedParcelas(new Set())
    setManuallyDatedParcelas(new Set())
    setManuallyVctoParcelas(new Set())
    setHasPreservedManualEdits(false)
    setParcelaValueDrafts({})
    setParcelaDateDrafts({})
  }, [
    open,
    isCreationFlow,
    loadingEditData,
    installmentCascade,
    batchTotal,
    isLiquidado,
    isRateioParcelaEdit,
    header.data,
  ])

  // Reset editable parcelas and manual edits when modal closes or switches record
  useEffect(() => {
    if (!open) {
      setEditableParcelas([])
      setManuallyEditedParcelas(new Set())
      setManuallyValuedParcelas(new Set())
      setManuallyDatedParcelas(new Set())
      setManuallyVctoParcelas(new Set())
      setHasPreservedManualEdits(false)
      setParcelaDateDrafts({})
      setParcelaValueDrafts({})
      setIsRateioParcelaEdit(false)
    }
  }, [open, editLoteId, duplicateLoteId, editSeriesId])

  // Multi-line and installment recurrence detection:
  // When batch has 2+ lines and installment recurrence is active, shared grid edits and recalculation are blocked.
  const hasInstallmentRecurrence =
    Boolean(header.parcelas_xml && header.parcelas_xml.length > 0) ||
    header.recorrencia === 'Mais de uma vez'
  const isMultiLineInstallments = lines.length >= 2 && hasInstallmentRecurrence

  // TRAVA DE 100% (Fábio, 09/12/2026).
  //
  // A soma das parcelas tem de fechar com o total do lote. A tolerância é de
  // 1 centavo por parcela: o arredondamento cai na última (416,67 x 11 +
  // 416,63), e exigir igualdade exata travaria o Salvar em lote legítimo.
  // Só vale quando há 2+ parcelas: 1 parcela É o total da linha.
  const divergenciaSomaParcelas = useMemo(() => {
    if (!Array.isArray(editableParcelas) || editableParcelas.length <= 1) return 0
    const soma = editableParcelas.reduce((acc, p) => acc + (Number(p.valor) || 0), 0)
    const diff = Math.round((soma - batchTotal) * 100) / 100
    return Math.abs(diff)
  }, [editableParcelas, batchTotal])

  const toleranciaParcelas = Math.max(0.01, editableParcelas.length * 0.01)
  const somaParcelasFechada = divergenciaSomaParcelas <= toleranciaParcelas

  // Flag indicando se há edições manuais em parcelas pendentes de recalcular
  const hasPendingRecalculate =
    !isMultiLineInstallments &&
    (manuallyEditedParcelas.size > 0 || editableParcelas.some((p) => Boolean(p.edited)))

  // Handler for manual recalculation from header keeping manually edited parcelas (v0.0.1489)
  const handleRecalculateCascade = useCallback(() => {
    if (isMultiLineInstallments) return
    try {
      const resolvedVenc =
        header.vencimento_lote && header.vencimento_lote.trim() !== ''
          ? header.vencimento_lote.slice(0, 10)
          : null
      const freshCascade = calculateInstallmentCascade(
        {
          recorrencia: header.recorrencia,
          num_parcelas: header.num_parcelas,
          primeiro_vencimento: header.primeiro_vencimento,
          intervalo_dias: header.intervalo_dias,
          parcelas_xml: header.parcelas_xml,
          tipo: header.tipo,
          conta_pagamento: header.conta_pagamento,
          rawContasPagamento,
        },
        {
          valor_total_num: batchTotal,
          vencimento: header.vencimento_lote || undefined,
        },
        resolvedVenc,
      )

      const defaultCompetencia =
        header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

      setParcelaDateDrafts({})
      setParcelaValueDrafts({})

      setEditableParcelas((prev) => {
        const idByNumero = new Map<number, string>()
        const prevByNumero = new Map<number, (typeof prev)[number]>()
        for (const p of prev) {
          if (p.id) {
            idByNumero.set(p.numero, p.id)
          }
          prevByNumero.set(p.numero, p)
        }

        const totalInstallments = freshCascade.length
        let hasAnyManualPreserved = false

        // 1. Identificar parcelas com valor manual vs aberto
        let manualSum = 0
        const openIndices: number[] = []

        for (let idx = 0; idx < totalInstallments; idx++) {
          const isManualValued = manuallyValuedParcelas.has(idx)
          const isManualDated = manuallyDatedParcelas.has(idx)
          if (isManualValued || isManualDated) {
            hasAnyManualPreserved = true
          }

          if (isManualValued) {
            const computed = freshCascade[idx]
            const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
            const typedVal = existingItem?.valor ?? computed.valor
            manualSum += typedVal
          } else {
            openIndices.push(idx)
          }
        }

        setHasPreservedManualEdits(hasAnyManualPreserved)

        // 2. Calcular valores redistribuídos para parcelas abertas
        const allocatedValues: number[] = new Array(totalInstallments).fill(0)

        if (openIndices.length === 0) {
          // Todas as parcelas foram valoradas manualmente
          for (let idx = 0; idx < totalInstallments; idx++) {
            const computed = freshCascade[idx]
            const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
            allocatedValues[idx] = existingItem?.valor ?? computed.valor
          }
        } else {
          // Há parcelas abertas: distribuir o restante igualmente
          const remainingAmount = Math.round((batchTotal - manualSum) * 100) / 100
          const openCount = openIndices.length
          const baseCents = Math.floor((remainingAmount * 100) / openCount)
          const baseVal = baseCents / 100
          const sumBase = (baseCents * openCount) / 100
          const centsRemainder = Math.round((remainingAmount - sumBase) * 100) / 100

          for (let k = 0; k < openCount; k++) {
            const openIdx = openIndices[k]
            if (k === openCount - 1) {
              // Última parcela aberta recebe o resto de centavos
              allocatedValues[openIdx] = Math.round((baseVal + centsRemainder) * 100) / 100
            } else {
              allocatedValues[openIdx] = baseVal
            }
          }

          for (let idx = 0; idx < totalInstallments; idx++) {
            if (manuallyValuedParcelas.has(idx)) {
              const computed = freshCascade[idx]
              const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
              allocatedValues[idx] = existingItem?.valor ?? computed.valor
            }
          }
        }

        // 3. Montar grade final respeitando vencimento e competência
        const vencimentosPorAncora =
          manuallyVctoParcelas.size > 0
            ? aplicarAncorasDeVencimento({
                total: freshCascade.length,
                vencimentoCabecalho: header.vencimento_lote,
                intervaloDias: header.intervalo_dias,
                atuais: prev.map((p) => p.vencimento),
                ancoras: manuallyVctoParcelas,
              })
            : null
        return freshCascade.map((computed, idx) => {
          const isManualValued = manuallyValuedParcelas.has(idx)
          const isManualDated = manuallyDatedParcelas.has(idx)
          const isAnyManual = isManualValued || isManualDated || manuallyEditedParcelas.has(idx)
          const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]

          // Competência: se marcada como digitada manualmente ou já preenchida na grade, mantém a digitada; senão default do cabeçalho. NUNCA vencimento.
          const compValue =
            existingItem?.data_competencia && existingItem.data_competencia.trim() !== ''
              ? existingItem.data_competencia
              : defaultCompetencia

          // FIX 11/11/2026: o vencimento tem UM dono — a âncora digitada. Antes o
          // Recalcular só preservava vencimento de parcela com valor/competência
          // digitados, então quem digitava a data e clicava Recalcular perdia tudo.
          const vencValue = vencimentosPorAncora
            ? (vencimentosPorAncora[idx] ?? computed.vencimento)
            : (isManualValued || isManualDated) && existingItem?.vencimento
              ? existingItem.vencimento
              : computed.vencimento

          return {
            id: idByNumero.get(computed.parcela_atual),
            numero: computed.parcela_atual,
            vencimento: vencValue,
            data_competencia: compValue,
            valor: allocatedValues[idx],
            edited: isAnyManual,
          }
        })
      })
    } catch (err) {
      console.error('[LancamentoLote] Erro ao recalcular parcelas:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível calcular a distribuição das parcelas.',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => handleRecalculateCascade()}>
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [
    isMultiLineInstallments,
    header.recorrencia,
    header.num_parcelas,
    header.primeiro_vencimento,
    header.intervalo_dias,
    header.parcelas_xml,
    header.tipo,
    header.conta_pagamento,
    header.vencimento_lote,
    header.data,
    rawContasPagamento,
    batchTotal,
    manuallyEditedParcelas,
    manuallyValuedParcelas,
    manuallyDatedParcelas,
    manuallyVctoParcelas,
  ])

  // Toast on cascade failure with "Tentar novamente" action
  useEffect(() => {
    if (cascadeFailed) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível calcular a distribuição das parcelas.',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => setCascadeRetryCounter((c) => c + 1)}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [cascadeFailed])

  // Incompatibilidade reativa de conta de pagamento com filiais do rateio
  const rateioIncompatibilidadeInfo = useMemo(() => {
    const isTransferencia =
      String(header.tipo || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') === 'transferencia'

    if (!rateioAtivo || !header.conta_pagamento || isTransferencia) {
      return {
        temIncompatibilidade: false,
        temNaoMapeado: false,
        filiaisFaltantes: [],
        rotulosNaoMapeados: [],
        nomeConta: '',
        mensagem: '',
      }
    }

    const conta = rawContasPagamento.find((c) => c.id === header.conta_pagamento)
    const filiaisFaltantes: string[] = []
    const rotulosNaoMapeados: string[] = []

    Object.entries(rateioPercentuais).forEach(([filial, perc]) => {
      if ((Number(perc) || 0) > 0) {
        const filialId = resolveFilialIdFromLabel(filial)
        if (!filialId) {
          // Rótulo não resolveu para nenhuma filial: causa distinta
          rotulosNaoMapeados.push(filial)
        } else {
          const ok =
            Boolean(conta) && Array.isArray(conta?.filiais) && conta!.filiais!.includes(filialId)
          if (!ok) {
            filiaisFaltantes.push(filial)
          }
        }
      }
    })

    const nomeConta = conta?.nome || ''
    const temNaoMapeado = rotulosNaoMapeados.length > 0
    const temIncompatibilidade = filiaisFaltantes.length > 0

    let mensagem = ''
    if (temNaoMapeado) {
      const rotulosStr = rotulosNaoMapeados.join(', ')
      mensagem =
        rotulosNaoMapeados.length === 1
          ? `O rótulo do rateio ${rotulosStr} não está vinculado a nenhuma filial e precisa ser mapeado.`
          : `Os rótulos do rateio ${rotulosStr} não estão vinculados a nenhuma filial e precisam ser mapeados.`
    } else if (temIncompatibilidade) {
      mensagem = `A conta de pagamento${nomeConta ? ` ${nomeConta}` : ''} não pertence às filiais: ${filiaisFaltantes.join(', ')}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`
    }

    return {
      temIncompatibilidade,
      temNaoMapeado,
      filiaisFaltantes,
      rotulosNaoMapeados,
      nomeConta,
      mensagem,
    }
  }, [
    rateioAtivo,
    header.conta_pagamento,
    header.tipo,
    rateioPercentuais,
    rawContasPagamento,
    resolveFilialIdFromLabel,
  ])

  // Save handler
  const handleSave = async () => {
    // FASE 1 (Fábio, 16/11/2026) — a "bizarrice do print 2" não pode acontecer jamais.
    // Um lote que mistura CRÉDITO e DÉBITO não pode ser salvo: o form abriria um
    // cabeçalho de Natureza com itens da outra, e o save recriaria tudo com
    // `lote_id = null`, apagando os originais e triplicando a receita.
    if (loteNaturezaMistaRef.current) {
      toast({
        variant: 'destructive',
        title: 'Lote com naturezas opostas (Crédito e Débito)',
        description:
          'Este lote reúne um crédito e um débito no mesmo movimento, o que conflita com a Natureza do lançamento. A edição em lote está bloqueada para não corromper os registros. Corrija o lote antes de salvar.',
      })
      return
    }
    // Ramo de Rateio ANTES do fluxo tradicional de criação (apenas em modo de criação!)
    if (isCreationFlow && rateioAtivo) {
      // TRAVA (Fábio, 14/11/2026): rateio + parcelamento não se combinam.
      // A rota /backend/v1/lancamentos/rateio não tem num_parcelas,
      // parcela_atual nem recorrencia — o rateio grava UM lançamento por
      // FILIAL, sem parcelas. Sem esta trava, o número de parcelas era
      // descartado em silêncio (1 item, 12x, 50/50 -> 2 lançamentos de uma vez).
      if (header.recorrencia === 'Mais de uma vez') {
        toast({
          variant: 'destructive',
          title: 'Rateio com parcelamento não é permitido',
          description:
            'O rateio grava um lançamento por filial, sem parcelas. Desative o rateio para parcelar, ou desative o parcelamento para ratear.',
        })
        return
      }
      const contaRateio = lines[0]?.conta || ''
      // Envia apenas filiais com percentual positivo (> 0), eliminando filiais com 0%
      const parcelasRateioList = Object.entries(rateioPercentuais)
        .map(([filial, percentual]) => ({
          filial: filial as FilialRateio,
          percentual: Number(percentual) || 0,
        }))
        .filter((item) => item.percentual > 0)

      const erroValidacao = validarSomaPercentuais(parcelasRateioList)
      if (erroValidacao) {
        toast({
          variant: 'destructive',
          title: 'Percentual inválido',
          description: 'A soma dos percentuais deve ser exatamente 100',
        })
        return
      }

      if (parcelasRateioList.length < 2) {
        toast({
          variant: 'destructive',
          title: 'Rateio inválido',
          description: 'O rateio deve conter no mínimo duas filiais com percentual maior que zero.',
        })
        return
      }

      const isTransferenciaPgtoRateio =
        String(header.tipo || '')
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') === 'transferencia'
      if (header.conta_pagamento && !isTransferenciaPgtoRateio) {
        const contaRateioPgto = rawContasPagamento.find((c) => c.id === header.conta_pagamento)

        // PASSO 4: Separar as duas causas de falha na checagem da conta de pagamento:
        // Causa 1: rótulo do rateio não resolve para nenhuma filial
        const rotulosSemFilial: string[] = []
        // Causa 2: rótulo resolve mas a conta não inclui a filial
        const filiaisIncompativeisConta: string[] = []

        for (const p of parcelasRateioList) {
          const filialId = resolveFilialIdFromLabel(p.filial)
          if (!filialId) {
            rotulosSemFilial.push(p.filial)
          } else {
            const ok =
              contaRateioPgto &&
              Array.isArray(contaRateioPgto.filiais) &&
              contaRateioPgto.filiais.includes(filialId)
            if (!ok) {
              filiaisIncompativeisConta.push(p.filial)
            }
          }
        }

        if (rotulosSemFilial.length > 0) {
          const rotulosStr = rotulosSemFilial.join(', ')
          const msgNaoMapeado =
            rotulosSemFilial.length === 1
              ? `O rótulo do rateio ${rotulosStr} não está vinculado a nenhuma filial e precisa ser mapeado.`
              : `Os rótulos do rateio ${rotulosStr} não estão vinculados a nenhuma filial e precisam ser mapeados.`
          toast({
            variant: 'destructive',
            title: msgNaoMapeado,
          })
          setIsSaving(false)
          return
        }

        if (filiaisIncompativeisConta.length > 0) {
          const nomeConta = contaRateioPgto?.nome ? ` ${contaRateioPgto.nome}` : ''
          toast({
            variant: 'destructive',
            title: `A conta de pagamento${nomeConta} não pertence às filiais: ${filiaisIncompativeisConta.join(', ')}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`,
          })
          setIsSaving(false)
          return
        }
      }

      const hErrsRateio: Record<string, string> = {}
      const firstLineFav = (lines[0]?.favorecido || '').trim()
      const resolvedFavRateio = firstLineFav || (header.favorecido || '').trim()
      if (!resolvedFavRateio) {
        hErrsRateio.favorecido = 'Favorecido é obrigatório'
      }
      if (!header.data.trim()) {
        hErrsRateio.data = 'Data é obrigatória'
      }
      if (!header.tipo.trim()) {
        hErrsRateio.tipo = 'Tipo é obrigatório'
      }
      if (!header.vencimento_lote || !header.vencimento_lote.trim()) {
        hErrsRateio.vencimento_lote = 'Data de vencimento é obrigatória'
      }
      if (!contaRateio.trim()) {
        hErrsRateio.conta = 'Selecione o Item'
      }

      if (Object.keys(hErrsRateio).length > 0) {
        setHeaderErrors((prev) => ({ ...prev, ...hErrsRateio }))
        if (hErrsRateio.vencimento_lote) {
          toast({
            variant: 'destructive',
            title: 'Data de vencimento é obrigatória',
          })
          focusField(dataVctoLoteRef.current)
        } else {
          toast({
            variant: 'destructive',
            title: 'Campos inválidos',
            description: 'Por favor, corrija os erros destacados antes de salvar.',
          })
        }
        return
      }

      const qtdStrRateio = String(lines[0]?.qtd ?? '').trim()
      const qtdNumRateio = qtdStrRateio !== '' ? parseFloat(qtdStrRateio.replace(',', '.')) : null
      const rawPesoRateio = lines[0]?.peso_total_num || 0
      const pesoTotalRateio =
        rawPesoRateio > 0
          ? rawPesoRateio
          : lines[0]?.peso_total && lines[0].peso_total.trim() !== ''
            ? (parseWeightBR(lines[0].peso_total) ??
              parseFloat(lines[0].peso_total.replace(',', '.')))
            : null

      const lineTotalNumRateio = Number(batchTotal) || lines[0]?.valor_total_num || 0
      const calculatedKgRateio = calculateValorKg(
        lineTotalNumRateio,
        pesoTotalRateio ?? 0,
        qtdNumRateio !== null && !isNaN(qtdNumRateio) ? qtdNumRateio : 0,
      )

      setIsSaving(true)
      try {
        let hasUnresolvedDestinoWarning = false
        const responseRateio = await criarLancamentoRateio(
          {
            conta: contaRateio,
            valorTotal: Number(batchTotal) || 0,
            data: header.data || '',
            descricao: lines[0]?.descricao || '',
            natureza: header.natureza,
            favorecido: resolvedFavRateio,
            formaPgto: header.tipo.trim() ? header.tipo.trim() : undefined,
            vencimento:
              header.vencimento_lote && header.vencimento_lote.trim() !== ''
                ? header.vencimento_lote.slice(0, 10)
                : undefined,
            documento: header.documento.trim() ? header.documento.trim() : undefined,
            unidadeMedida: lines[0]?.unidade_medida?.trim()
              ? lines[0].unidade_medida.trim()
              : undefined,
            qtd: qtdNumRateio !== null && !isNaN(qtdNumRateio) ? qtdNumRateio : null,
            pesoTotal: pesoTotalRateio !== null && !isNaN(pesoTotalRateio) ? pesoTotalRateio : null,
            valorUnit: calculatedKgRateio > 0 ? calculatedKgRateio : null,
            valorPesoKg: calculatedKgRateio > 0 ? calculatedKgRateio : null,
            contaPagamento: header.conta_pagamento?.trim()
              ? header.conta_pagamento.trim()
              : undefined,
            observacao: undefined,
            parcelas: parcelasRateioList,
          },
          () => {
            hasUnresolvedDestinoWarning = true
          },
        )

        if (hasUnresolvedDestinoWarning) {
          toast({
            variant: 'destructive',
            title: 'Atenção na resolução de filial',
            description:
              'Filial não resolvida para o destino selecionado — o registro precisará de revisão.',
          })
        }

        const count = responseRateio.parcelas?.length ?? parcelasRateioList.length

        toast({
          title: 'Sucesso',
          description: `Lançamento rateado criado em ${count} filiais`,
        })

        // Limpar o formulário e fechar o modal exatamente como o caminho de sucesso atual
        setRateioAtivo(false)
        setRateioPercentuais({})
        onClose()
        return
      } catch (rateioErr: any) {
        console.error('[LancamentoLote] Erro ao criar rateio:', rateioErr)
        const errMsg =
          rateioErr?.response?.message ||
          rateioErr?.data?.message ||
          rateioErr?.message ||
          'Não foi possível salvar o lançamento rateado.'
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar rateio',
          description: errMsg,
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => void handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
        return
      } finally {
        setIsSaving(false)
      }
    }

    // TRAVA DO RATEIO (Fábio, 16/11/2026): lote rateado não se edita.
    // Sem esta trava, o `handleSave` comum recria os filhos sem
    // `origem_rateio` e o mestre fica com o total — o valor dobra.
    if (isLockedRateio) {
      toast({
        variant: 'destructive',
        title: 'Lançamento rateado não pode ser editado',
        description:
          'Este é um rateio entre filiais. Para alterar, exclua o lançamento e crie o rateio novamente.',
      })
      return
    }

    // 1. Validation
    const hErrs: Record<string, string> = {}
    const hasLineWithoutFavorecido = lines.some((l) => !(l.favorecido && l.favorecido.trim()))
    // Lotes de vendas (liq-recebiveis-/dre-vendas-/ifood-/banco-vendas-) não exigem Favorecido
    if (!isVendasLote && hasLineWithoutFavorecido && !header.favorecido.trim()) {
      hErrs.favorecido = 'Favorecido é obrigatório'
    }
    if (!header.data.trim()) {
      hErrs.data = 'Data é obrigatória'
    }
    if (!header.filial.trim()) {
      hErrs.filial = 'Selecione a filial'
    }
    if (!header.tipo.trim()) {
      hErrs.tipo = 'Tipo é obrigatório'
    }
    if (!header.vencimento_lote || !header.vencimento_lote.trim()) {
      hErrs.vencimento_lote = 'Data de vencimento é obrigatória'
    }

    if (header.recorrencia === 'Mais de uma vez') {
      const p = parseInt(header.num_parcelas, 10)
      if (isNaN(p) || p < 2 || p > 60) {
        hErrs.num_parcelas = 'Informe de 2 a 60 parcelas'
      }
      if (!header.primeiro_vencimento.trim()) {
        hErrs.primeiro_vencimento = '1º vencimento é obrigatório'
      }
      const inter = parseInt(header.intervalo_dias, 10)
      if (isNaN(inter) || inter < 1) {
        hErrs.intervalo_dias = 'Mínimo de 1 dia'
      }
    }

    const lErrs: Record<string, Record<string, string>> = {}
    let hasLineError = false

    lines.forEach((line) => {
      const errs: Record<string, string> = {}
      if (!line.conta.trim()) {
        errs.conta = 'Selecione o Item'
        hasLineError = true
      }
      if (!line.valor_total_num || line.valor_total_num <= 0) {
        errs.valor_total = 'Informe o $ Total pago'
        hasLineError = true
      }
      if (Object.keys(errs).length > 0) {
        lErrs[line.id] = errs
      }
    })

    setHeaderErrors(hErrs)
    setLineErrors(lErrs)

    if (Object.keys(hErrs).length > 0 || hasLineError) {
      if (hErrs.vencimento_lote) {
        toast({
          variant: 'destructive',
          title: 'Data de vencimento é obrigatória',
        })
        focusField(dataVctoLoteRef.current)
      } else {
        toast({
          variant: 'destructive',
          title: 'Campos inválidos',
          description: 'Por favor, corrija os erros destacados antes de salvar.',
        })
      }
      return
    }

    setIsSaving(true)

    const isLoteDraft = isDraftRecord({
      isDraftEdit,
      draftOrigemImportacao: draftOrigemImportacaoRef.current,
      origem_importacao:
        (lines[0]?.origem_importacao as string | undefined) || draftOrigemImportacaoRef.current,
      aguardando_aprovacao: lines.some((l) => l.aguardando_aprovacao === true),
      lines,
    })

    // FLUXO DE EDIÇÃO DE SÉRIE ("Sempre"): Atualizar sequencialmente cada registro carregado
    if (editSeriesId) {
      try {
        const selectedFilialRaw = String(header.filial || '').trim()
        // Filial sempre pelo id do cadastro (Hades 14/12/2026): sem filial resolvida, recusa.
        // Nunca cair numa filial padrão nem deduzir por trecho de nome.
        const resolvedFilialIdSeries = resolveFilialIdFromLabel(selectedFilialRaw)
        if (!resolvedFilialIdSeries) {
          toast({
            variant: 'destructive',
            title: 'Escolha a filial do lançamento antes de salvar.',
          })
          setIsSaving(false)
          return
        }
        // `destino` é um select legado (Santo Disco | Spazio | BSide); fora desses, fica vazio.
        const normalizedFilial: LancamentoFiliais | '' = selectedFilialRaw.includes('Spazio')
          ? 'Spazio'
          : selectedFilialRaw.includes('BSide')
            ? 'BSide'
            : selectedFilialRaw.includes('Santo Disco')
              ? 'Santo Disco'
              : ''

        const isTransferenciaPgtoSeries =
          String(header.tipo || '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') === 'transferencia'
        const contaSeriesPgto = header.conta_pagamento
          ? rawContasPagamento.find((c) => c.id === header.conta_pagamento)
          : null

        // PASSO 5: Validação da conta e filial com separação das duas causas
        if (header.conta_pagamento && !isTransferenciaPgtoSeries) {
          if (!resolvedFilialIdSeries) {
            const rotuloIdentificado = selectedFilialRaw || normalizedFilial
            toast({
              variant: 'destructive',
              title: `O rótulo do rateio ${rotuloIdentificado} não está vinculado a nenhuma filial e precisa ser mapeado.`,
            })
            setIsSaving(false)
            return
          }

          const contaIncompativel = !(
            contaSeriesPgto &&
            Array.isArray(contaSeriesPgto.filiais) &&
            contaSeriesPgto.filiais.includes(resolvedFilialIdSeries)
          )
          if (contaIncompativel) {
            const nomeConta = contaSeriesPgto?.nome ? ` ${contaSeriesPgto.nome}` : ''
            const filialNome =
              rawFiliais.find((f) => f.id === resolvedFilialIdSeries)?.nome ||
              selectedFilialRaw ||
              'selecionada'
            toast({
              variant: 'destructive',
              title: `A conta de pagamento${nomeConta} não pertence às filiais: ${filialNome}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`,
            })
            setIsSaving(false)
            return
          }
        }

        if (!resolvedFilialIdSeries) {
          toast({
            variant: 'destructive',
            title:
              'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
          })
          setIsSaving(false)
          return
        }

        const validUnidadeMedidaIds = new Set(
          unidadesMedidaOptions.map((u) => u.value).filter(Boolean),
        )

        const savedNatureza: 'Debito' | 'Credito' =
          header.natureza === 'Credito' ? 'Credito' : 'Debito'
        const mappedTipo: TipoLancamento = savedNatureza

        for (const line of lines) {
          const targetRecordId = seriesLineIdsMapRef.current.get(line.id)
          if (!targetRecordId) {
            console.warn('[LancamentoLote] Registro da série não encontrado para a linha:', line.id)
            continue
          }

          const desc = line.descricao.trim()
          const finalDesc = applyBarcodeToDescricao(desc, header.codigo_barras)

          const qtdStr = String(line.qtd ?? '').trim()
          const qtdNum = qtdStr !== '' ? parseFloat(qtdStr.replace(',', '.')) : null
          const pesoTotalNum =
            line.peso_total_num > 0
              ? line.peso_total_num
              : line.peso_total.trim() !== ''
                ? (parseWeightBR(line.peso_total) ?? parseFloat(line.peso_total.replace(',', '.')))
                : null

          const lineTotalNum = line.valor_total_num || 0
          const calculatedKg = calculateValorKg(
            lineTotalNum,
            pesoTotalNum ?? 0,
            qtdNum !== null && !isNaN(qtdNum) ? qtdNum : 0,
          )
          const valorUnitNum = calculatedKg > 0 ? calculatedKg : null
          const valorPesoKgNum = calculatedKg > 0 ? calculatedKg : null

          const rawLineUnidade = line.unidade_medida.trim()
          const resolvedUnidadeMedida =
            rawLineUnidade && validUnidadeMedidaIds.has(rawLineUnidade) ? rawLineUnidade : null

          const lineFavorecidoTrimmed = (line.favorecido || '').trim()
          const resolvedFavorecido = isVendasLote
            ? originalFavorecidoByRecordIdRef.current.get(targetRecordId) || null
            : lineFavorecidoTrimmed
              ? lineFavorecidoTrimmed
              : header.favorecido.trim()
                ? header.favorecido.trim()
                : null

          // Vencimento individual da ocorrência da série (ou do header se preenchido)
          const lineVenc =
            line.vencimento && line.vencimento.trim() !== ''
              ? line.vencimento.slice(0, 10)
              : header.vencimento_lote && header.vencimento_lote.trim() !== ''
                ? header.vencimento_lote.slice(0, 10)
                : null

          const isImportacaoNfeDraft = isLoteDraft

          const resolvedValidado = isImportacaoNfeDraft ? false : (line.validado ?? false)

          // Regra 3: Edição de série do "Sempre": data_competencia = Data do Cabeçalho; nunca vencimento
          const seriesHeaderData =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
          const resolvedSeriesCompetencia = seriesHeaderData || null

          const updatePayload: Partial<LancamentoUpdate> = {
            conta: line.conta,
            data: header.data,
            descricao: finalDesc,
            documento: header.documento.trim() ? header.documento.trim() : undefined,
            filial: resolvedFilialIdSeries,
            tipo: mappedTipo,
            natureza: savedNatureza,
            tipo_pgto: header.tipo.trim() ? header.tipo.trim() : undefined,
            favorecido: resolvedFavorecido,
            conta_pagamento: header.conta_pagamento.trim() ? header.conta_pagamento.trim() : null,
            unidade_medida: resolvedUnidadeMedida,
            qtd: qtdNum !== null && !isNaN(qtdNum) ? qtdNum : null,
            peso_total: pesoTotalNum !== null && !isNaN(pesoTotalNum) ? pesoTotalNum : null,
            valor: lineTotalNum,
            valor_unit: valorUnitNum,
            valor_peso_kg: valorPesoKgNum,
            vencimento: lineVenc,
            data_competencia: resolvedSeriesCompetencia,
            destino: normalizedFilial,
            tipo_mov: line.tipo_mov.trim() ? line.tipo_mov.trim() : 'Nao Gera XML',
            aponta_folha: line.aponta_folha === true,
            conciliado: header.conciliado,
            nf_assinada: header.nf_assinada,
            conferente_id:
              header.nf_assinada && header.conferente_id.trim()
                ? header.conferente_id.trim()
                : null,
            transf_mogo: header.transf_mogo,
            ativo: line.ativo !== false,
            validado: resolvedValidado,
            editado: true,
            ...(isImportacaoNfeDraft
              ? {
                  aguardando_aprovacao: true,
                  origem_importacao:
                    line.origem_importacao ||
                    draftOrigemImportacaoRef.current ||
                    'importacao-automatica-nfe',
                  validado: false,
                }
              : {}),
          }

          await updateLancamentoMutate(targetRecordId, updatePayload as LancamentoUpdate)
        }

        toast({
          title: 'Série atualizada',
          description: 'Série atualizada com sucesso',
        })

        onClose()
        return
      } catch (seriesSaveErr) {
        console.error('[LancamentoLote] Erro ao salvar série:', seriesSaveErr)
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar série',
          description: 'Não foi possível salvar a série',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
        return
      } finally {
        setIsSaving(false)
      }
    }

    try {
      const isMultiFavorecido =
        isCreationFlow &&
        (favorecidoMode === 'multiplos' ||
          (lines.length > 1 &&
            new Set(lines.map((l) => (l.favorecido || '').trim()).filter(Boolean)).size > 1))

      const existingRecId = existingRateioMasterRecordRef.current?.recorrencia_id
        ? String(existingRateioMasterRecordRef.current.recorrencia_id).trim()
        : existingRecorrenciaIdRef.current || null

      const sharedRecorrenciaId =
        header.recorrencia !== 'Nao se repete'
          ? existingRateioMasterRecordRef.current && existingRecId
            ? existingRecId
            : existingRecordIdsRef.current.length > 0 && !duplicateLoteId && existingRecId
              ? existingRecId
              : crypto.randomUUID
                ? crypto.randomUUID()
                : String(Date.now() + Math.random())
          : null

      const loteId =
        existingRateioMasterRecordRef.current && currentLoteIdRef.current
          ? currentLoteIdRef.current
          : currentLoteIdRef.current ||
            (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))

      // Filial sempre pelo id do cadastro (Hades 14/12/2026): sem filial resolvida, recusa.
      // Nunca cair numa filial padrão nem deduzir por trecho de nome.
      const selectedFilialRaw = String(header.filial || '').trim()
      const resolvedFilialId = resolveFilialIdFromLabel(selectedFilialRaw)
      if (!resolvedFilialId) {
        toast({
          variant: 'destructive',
          title: 'Escolha a filial do lançamento antes de salvar.',
        })
        setIsSaving(false)
        return
      }
      // `destino` é um select legado (Santo Disco | Spazio | BSide); fora desses, fica vazio.
      const normalizedFilial: LancamentoFiliais | '' = selectedFilialRaw.includes('Spazio')
        ? 'Spazio'
        : selectedFilialRaw.includes('BSide')
          ? 'BSide'
          : selectedFilialRaw.includes('Santo Disco')
            ? 'Santo Disco'
            : ''

      const isTransferenciaPgto =
        String(header.tipo || '')
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') === 'transferencia'
      const contaPgtoTradicional = header.conta_pagamento
        ? rawContasPagamento.find((c) => c.id === header.conta_pagamento)
        : null

      // PASSO 5: Validação da conta e filial no fluxo tradicional com separação das duas causas
      if (header.conta_pagamento && !isTransferenciaPgto) {
        if (!resolvedFilialId) {
          const rotuloIdentificado = selectedFilialRaw || normalizedFilial
          toast({
            variant: 'destructive',
            title: `O rótulo do rateio ${rotuloIdentificado} não está vinculado a nenhuma filial e precisa ser mapeado.`,
          })
          setIsSaving(false)
          return
        }

        const bloqueioContaFilial = !(
          contaPgtoTradicional &&
          Array.isArray(contaPgtoTradicional.filiais) &&
          contaPgtoTradicional.filiais.includes(resolvedFilialId)
        )
        if (bloqueioContaFilial) {
          const nomeConta = contaPgtoTradicional?.nome ? ` ${contaPgtoTradicional.nome}` : ''
          const filialNome =
            rawFiliais.find((f) => f.id === resolvedFilialId)?.nome ||
            selectedFilialRaw ||
            'selecionada'
          toast({
            variant: 'destructive',
            title: `A conta de pagamento${nomeConta} não pertence às filiais: ${filialNome}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`,
          })
          setIsSaving(false)
          return
        }
      }

      if (!resolvedFilialId) {
        toast({
          variant: 'destructive',
          title:
            'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
        })
        setIsSaving(false)
        return
      }

      // Conjunto de IDs válidos de unidades de medida para validação da relação
      const validUnidadeMedidaIds = new Set(
        unidadesMedidaOptions.map((u) => u.value).filter(Boolean),
      )

      // Prepare payloads
      const isSingleRecordEditContext =
        Boolean(isRateioParcelaEdit) ||
        (existingRecordIdsRef.current.length === 1 &&
          lines.length === 1 &&
          !editSeriesId &&
          !duplicateLoteId)

      const payloadsToCreate: LancamentoCreate[] = []

      for (const line of lines) {
        // Histórico é texto livre: nunca auto-preencher com o nome do item nem fallback automático
        const desc = line.descricao.trim()
        const finalDesc = applyBarcodeToDescricao(desc, header.codigo_barras)

        const qtdStr = String(line.qtd ?? '').trim()
        const qtdNum = qtdStr !== '' ? parseFloat(qtdStr.replace(',', '.')) : null
        const pesoTotalNum =
          line.peso_total_num > 0
            ? line.peso_total_num
            : line.peso_total.trim() !== ''
              ? (parseWeightBR(line.peso_total) ?? parseFloat(line.peso_total.replace(',', '.')))
              : null

        const lineTotalNum = line.valor_total_num || 0
        const calculatedKg = calculateValorKg(
          lineTotalNum,
          pesoTotalNum ?? 0,
          qtdNum !== null && !isNaN(qtdNum) ? qtdNum : 0,
        )
        const valorUnitNum = calculatedKg > 0 ? calculatedKg : null
        const valorPesoKgNum = calculatedKg > 0 ? calculatedKg : null

        // Natureza explícita desacoplada da forma de pagamento (CHANGE 2)
        const savedNatureza: 'Debito' | 'Credito' =
          header.natureza === 'Credito' ? 'Credito' : 'Debito'
        const mappedTipo: TipoLancamento = savedNatureza

        // EDIT E: on lote save, ALL lancamento records get header Data Vcto in their vencimento field:
        // empty header -> vencimento: null on all records; filled header -> same ISO string (yyyy-mm-dd) on all records
        const resolvedVencimento: string | null =
          header.vencimento_lote && header.vencimento_lote.trim() !== ''
            ? header.vencimento_lote.slice(0, 10)
            : null

        const rawLineUnidade = line.unidade_medida.trim()
        const resolvedUnidadeMedida =
          rawLineUnidade && validUnidadeMedidaIds.has(rawLineUnidade) ? rawLineUnidade : null

        const lineFavorecidoTrimmed = (line.favorecido || '').trim()
        // Lotes de vendas: NUNCA sobrescrever o Favorecido já gravado — preserva o valor original do registro
        const originalFavorecido = isVendasLote
          ? originalFavorecidoByRecordIdRef.current.get(line.id) ||
            (seriesLineIdsMapRef.current.get(line.id)
              ? originalFavorecidoByRecordIdRef.current.get(
                  seriesLineIdsMapRef.current.get(line.id)!,
                )
              : '') ||
            (lineFavorecidoTrimmed ? lineFavorecidoTrimmed : '')
          : null
        const resolvedFavorecido = isVendasLote
          ? originalFavorecido || null
          : lineFavorecidoTrimmed
            ? lineFavorecidoTrimmed
            : header.favorecido.trim()
              ? header.favorecido.trim()
              : null

        const isImportacaoNfeDraft = isLoteDraft

        const resolvedValidado = isImportacaoNfeDraft
          ? false
          : duplicateLoteId
            ? false
            : (line.validado ?? false)
        // Preservação do estado de liquidação ao editar lançamento existente liquidado
        const isEditingLote = existingRecordIdsRef.current.length > 0 && !duplicateLoteId
        let originalLiquidationData: {
          liquidado?: boolean
          data_liquidacao?: string | null
          conta_liquidacao?: string | null
          valor_liquidacao?: number | null
          tipo_origem?: string | null
        } | null = null

        if (isEditingLote) {
          // Se houver registro original mapeado, verifica se estava liquidado
          for (const orig of originalRecordsMapRef.current.values()) {
            if (orig.liquidado) {
              originalLiquidationData = orig
              break
            }
          }
        }

        const basePayload = {
          // Etiqueta da linha de origem (15/12/2026): liga o registro ao seu par linha ×
          // parcela na gravação atômica. Não vai ao banco — a whitelist do serviço descarta.
          __linhaId: line.id,
          conta: line.conta,
          // CORREÇÃO 12/11/2026: o vínculo do item ia faltando no payload.
          // A conta sozinha não diz ao motor de estoque QUAL insumo/produto baixar —
          // sem sku/produto o lançamento nasce órfão (caso NF 19652). Vai só quando
          // existe, para não gravar string vazia por cima de um valor já correto.
          ...(line.sku ? { sku: line.sku } : {}),
          ...(line.produto ? { produto: line.produto } : {}),
          data: header.data,
          descricao: finalDesc,
          documento: header.documento.trim() ? header.documento.trim() : undefined,
          filial: resolvedFilialId,
          tipo: mappedTipo,
          natureza: savedNatureza,
          tipo_pgto: header.tipo.trim() ? header.tipo.trim() : undefined,
          favorecido: resolvedFavorecido,
          conta_pagamento: header.conta_pagamento.trim() ? header.conta_pagamento.trim() : null,
          unidade_medida: resolvedUnidadeMedida,
          qtd: qtdNum !== null && !isNaN(qtdNum) ? qtdNum : null,
          peso_total: pesoTotalNum !== null && !isNaN(pesoTotalNum) ? pesoTotalNum : null,
          valor_unit: valorUnitNum,
          valor_peso_kg: valorPesoKgNum,
          destino: normalizedFilial,
          tipo_mov: line.tipo_mov.trim() ? line.tipo_mov.trim() : 'Nao Gera XML',
          conciliado: duplicateLoteId ? false : header.conciliado,
          nf_assinada: header.nf_assinada,
          conferente_id:
            header.nf_assinada && header.conferente_id.trim() ? header.conferente_id.trim() : null,
          transf_mogo: header.transf_mogo,
          lote_id:
            existingRateioMasterRecordRef.current && currentLoteIdRef.current
              ? currentLoteIdRef.current
              : isMultiFavorecido || header.recorrencia === 'Mais de uma vez'
                ? loteId
                : isSingleRecordEditContext
                  ? (originalRecordsMapRef.current.get(existingRecordIdsRef.current[0])?.lote_id ??
                    null)
                  : // PRESERVA O LOTE NA EDIÇÃO (Fábio, 21/11/2026).
                    //
                    // DEFEITO QUE ISTO FECHA: no ramo multi-linha + "Nao se
                    // repete" o campo caía em `null`, embora `currentLoteIdRef`
                    // estivesse carregado desde a abertura do modal. A linha
                    // editada nascia órfã de lote — e nenhuma limpeza por
                    // `lote_id` alcançava o conjunto novo (foi o que deixou 9
                    // linhas com `lote_id=""` em 3 notas: 242926, 30750 e
                    // 330011, todas passando pelo editor).
                    //
                    // A linha nova SUBSTITUI a antiga; o lote é a identidade do
                    // conjunto e sobrevive à edição.
                    existingRecordIdsRef.current.length > 0 && currentLoteIdRef.current
                    ? currentLoteIdRef.current
                    : null,
          is_rateio_master: false,
          chave_acesso: chaveAcessoLote || null,
          ativo: line.ativo !== false,
          validado: resolvedValidado,
          ...(printFile ? { print: printFile } : {}),
          ...(isImportacaoNfeDraft
            ? {
                aguardando_aprovacao: true,
                origem_importacao:
                  line.origem_importacao ||
                  draftOrigemImportacaoRef.current ||
                  'importacao-automatica-nfe',
                validado: false,
              }
            : {}),
          ...(originalLiquidationData && originalLiquidationData.liquidado
            ? {
                liquidado: true,
                data_liquidacao: originalLiquidationData.data_liquidacao,
                conta_liquidacao: originalLiquidationData.conta_liquidacao,
                valor_liquidacao: originalLiquidationData.valor_liquidacao,
                tipo_origem: originalLiquidationData.tipo_origem,
              }
            : {}),
        }

        if (
          (header.parcelas_xml && header.parcelas_xml.length > 0) ||
          header.recorrencia === 'Mais de uma vez'
        ) {
          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

          if (lines.length <= 1 && manuallyEditedParcelas.size > 0 && editableParcelas.length > 0) {
            const totalP = editableParcelas.length
            for (let idx = 0; idx < totalP; idx++) {
              const ep = editableParcelas[idx]
              const typedComp =
                ep.data_competencia && ep.data_competencia.trim() !== ''
                  ? ep.data_competencia.slice(0, 10)
                  : null
              const compValue = typedComp ?? headerDataClean
              // PESO DIVIDIDO POR PARCELA (Fábio, 16/11/2026 — opção b).
              // Cada parcela grava a SUA parte; o hook não divide mais
              // (campo `peso_por_parcela = true` controla isso).
              payloadsToCreate.push({
                ...basePayload,
                peso_total:
                  pesoTotalNum !== null && !isNaN(pesoTotalNum) && totalP > 0
                    ? Math.round((pesoTotalNum / totalP) * 100000) / 100000
                    : basePayload.peso_total,
                valor: ep.valor,
                vencimento: ep.vencimento,
                data_competencia: compValue,
                validado: isImportacaoNfeDraft ? false : basePayload.validado,
                recorrencia: 'Mais de uma vez',
                num_parcelas: totalP,
                parcela_atual: ep.numero || idx + 1,
                peso_por_parcela: true,
              })
            }
          } else {
            const computedParcelas = calculateInstallmentCascade(
              {
                recorrencia: header.recorrencia,
                num_parcelas: header.num_parcelas,
                primeiro_vencimento: header.primeiro_vencimento,
                intervalo_dias: header.intervalo_dias,
                parcelas_xml: header.parcelas_xml,
                tipo: header.tipo,
                conta_pagamento: header.conta_pagamento,
                rawContasPagamento,
              },
              line,
              resolvedVencimento,
            )

            // SOMA DO LOTE POR PARCELA (Fábio, 09/12/2026).
            //
            // O grid de parcelas é do LOTE: a parcela 1 vale a soma dos itens
            // daquela ocorrência (no lote de 2 itens x 4x, R$ 97,39 = 16,35 +
            // 81,04). O `calculateInstallmentCascade` distribui o total de UMA
            // linha, então usá-lo direto aqui gravava a PARCELA no lugar da
            // LINHA — e o save sobrescrevia o valor digitado.
            //
            // A distribuição parte do valor da parcela no grid e devolve a
            // parte deste item: a quantidade de parcelas é a mesma, então
            //   parte = total_da_linha x (valor_da_parcela / soma_das_parcelas)
            // O RESÍDUO FICA NA ÚLTIMA PARCELA do item (total - soma das
            // anteriores), que é a mesma regra que o `calculateInstallmentCascade`
            // já usa e que gerou os valores gravados hoje. Medido nos 71 lotes:
            // com arredondamento simples, 6 linhas divergiam por centavos
            // (R$ 3.583,41 x 3.583,37); com o resíduo, 811 de 811 batem exato.
            // 16/12/2026 — em edição a grade traz UMA entrada por registro (item x
            // parcela). O `find` pegava a parte de UM item como se fosse a parcela do
            // lote, e a proporção saía errada (lote BRF 16944148: 13,61 + 30,25 na
            // parcela 1 em vez de 141,36). A parcela do lote é a SOMA das entradas do
            // mesmo número; datas vêm da primeira.
            const parcelaDoGridDoItem = (numero: number, indice: number) => {
              const doNumero = editableParcelas.filter(
                (p) => p.numero !== undefined && Number(p.numero) === Number(numero),
              )
              if (doNumero.length === 0) return editableParcelas[indice]
              if (doNumero.length === 1) return doNumero[0]
              const soma = doNumero.reduce((acc, p) => acc + (Number(p.valor) || 0), 0)
              return { ...doNumero[0], valor: Math.round(soma * 100) / 100 }
            }

            let somaDoGridNoLote = 0
            editableParcelas.forEach((p) => {
              somaDoGridNoLote += Number(p.valor) || 0
            })
            // Só usa a proporção quando o grid fecha com o total do lote (dentro
            // da tolerância da trava de 100%). Se não fecha, o save está barrado
            // de qualquer forma; aqui cai na cascata pura para nunca gravar
            // valor sem lastro.
            const proporcaoDoGrid =
              somaDoGridNoLote > 0 &&
              Math.abs(Math.round((somaDoGridNoLote - batchTotal) * 100) / 100) <=
                Math.max(0.01, editableParcelas.length * 0.01)

            // Soma acumulada das parcelas DESTE item, para o resíduo da última.
            let acumuladoDoItem = 0

            for (let idx = 0; idx < computedParcelas.length; idx++) {
              const parcela = computedParcelas[idx]
              const gridItem = parcelaDoGridDoItem(parcela.parcela_atual, idx)
              const gridComp =
                gridItem?.data_competencia && gridItem.data_competencia.trim() !== ''
                  ? gridItem.data_competencia.slice(0, 10)
                  : null
              const compValue = gridComp ?? headerDataClean
              // VENCIMENTO DIGITADO NO GRID (Fábio, 09/12/2026): antes o grid só
              // era lido para competência e o vencimento vinha sempre da cascata,
              // então mudar a data da parcela não tinha efeito nenhum.
              const gridVenc =
                gridItem?.vencimento && gridItem.vencimento.trim() !== ''
                  ? gridItem.vencimento.slice(0, 10)
                  : null
              const ehUltimaDoItem = idx === computedParcelas.length - 1
              let valorDoItem: number
              if (!proporcaoDoGrid || somaDoGridNoLote <= 0 || lineTotalNum <= 0) {
                valorDoItem = parcela.valor
              } else if (ehUltimaDoItem) {
                // O resíduo fecha o item ao centavo, do jeito que está gravado hoje.
                valorDoItem = Math.round((lineTotalNum - acumuladoDoItem) * 100) / 100
              } else {
                const doGrid = Number(gridItem?.valor) || 0
                valorDoItem = Math.round(lineTotalNum * (doGrid / somaDoGridNoLote) * 100) / 100
                acumuladoDoItem = Math.round((acumuladoDoItem + valorDoItem) * 100) / 100
              }
              // PESO DIVIDIDO POR PARCELA (Fábio, 16/11/2026 — opção b).
              const nParc = Number(parcela.num_parcelas) || 0
              payloadsToCreate.push({
                ...basePayload,
                peso_total:
                  pesoTotalNum !== null && !isNaN(pesoTotalNum) && nParc > 0
                    ? Math.round((pesoTotalNum / nParc) * 100000) / 100000
                    : basePayload.peso_total,
                valor: valorDoItem,
                // (Fábio, 15/12/2026) MESMO DEFEITO DO RAMO SIMPLES: o cabeçalho nunca
                // era lido aqui. `gridVenc` sai de `editableParcelas`, alimentado
                // com o vencimento do BANCO — editar o Vcto do lote não descia para
                // nenhuma parcela. Agora o valor digitado à mão no cabeçalho manda.
                vencimento:
                  userEditedVctoLoteRef.current && resolvedVencimento
                    ? resolvedVencimento
                    : (gridVenc ?? parcela.vencimento),
                data_competencia: compValue,
                validado: isImportacaoNfeDraft ? false : basePayload.validado,
                recorrencia: 'Mais de uma vez',
                num_parcelas: parcela.num_parcelas,
                parcela_atual: parcela.parcela_atual,
                peso_por_parcela: true,
              })
            }
          }
        } else if (header.recorrencia === 'Sempre') {
          // Regra 2: Caminho "Sempre" (recorrência): gravar data_competencia = Data do Cabeçalho; nunca vencimento
          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
          const resolvedSempreCompetencia = headerDataClean || null

          payloadsToCreate.push({
            ...basePayload,
            valor: lineTotalNum,
            vencimento: resolvedVencimento,
            data_competencia: resolvedSempreCompetencia,
            validado: isImportacaoNfeDraft ? false : basePayload.validado,
            recorrencia: 'Sempre',
            recorrencia_id: sharedRecorrenciaId,
            num_parcelas: null,
            parcela_atual: null,
          })
        } else {
          // 'Nao se repete'
          // Regra 1: Caminho "Não se repete" (lançamento único): gravar data_competencia = Data do Cabeçalho
          const isCreditoForma = String(header.tipo || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .includes('credito')

          // (Fábio, 15/12/2026) O QUE O DONO DIGITOU NO CABEÇALHO VENCE.
          //
          // DEFEITO: em rascunho (`isDraftEdit`) a linha vencia o cabeçalho e o
          // Vcto digitado era descartado no save — a data antiga voltava para a
          // lista. A exceção existe para proteger lotes com vencimentos DIFERENTES
          // por item, mas ela não perguntava se o cabeçalho foi editado à mão: um
          // valor fabricado na linha (que a linha agora não fabrica mais) mandava
          // no lugar da intenção explícita do dono.
          // `userEditedVctoLoteRef` já existia para isso e nunca era lido aqui.
          const headerVctoDigitadoAMao = userEditedVctoLoteRef.current

          const effectiveVencimento =
            headerVctoDigitadoAMao && resolvedVencimento
              ? resolvedVencimento
              : isCreditoForma && resolvedVencimento
                ? resolvedVencimento
                : isDraftEdit && line.vencimento && line.vencimento.trim() !== ''
                  ? line.vencimento.slice(0, 10)
                  : resolvedVencimento

          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

          payloadsToCreate.push({
            ...basePayload,
            valor: lineTotalNum,
            vencimento: effectiveVencimento,
            data_competencia: headerDataClean,
            validado: isImportacaoNfeDraft ? false : basePayload.validado,
            recorrencia: header.recorrencia,
            recorrencia_id: sharedRecorrenciaId,
            num_parcelas: null,
            parcela_atual: null,
          })
        }
      }

      // Verificação de choque de NF com rascunho automático ativo (apenas no fluxo de criação)
      if (isCreationFlow) {
        const rawDoc = String(header.documento || '').replace(/\D/g, '')
        const normalizedDoc = rawDoc.replace(/^0+/, '')
        const effectiveFavorecido = (header.favorecido || lines[0]?.favorecido || '').trim()

        if (normalizedDoc && effectiveFavorecido) {
          try {
            const shockFilter = `documento = "${normalizedDoc}" && favorecido = "${effectiveFavorecido}" && (aguardando_aprovacao = true || origem_importacao ~ "automatica") && ativo = true`
            const shockResults = await pb.collection('lancamentos').getList(1, 1, {
              filter: shockFilter,
              sort: '-created',
              requestKey: null,
            })

            if (shockResults && shockResults.items.length > 0) {
              const matchedRec = shockResults.items[0]
              const matchedFavNome =
                combinedFavorecidosOptions.find((o) => o?.value === effectiveFavorecido)?.label ||
                header.favorecido ||
                'Favorecido'
              const numP = matchedRec.num_parcelas || 1
              const pAtual = matchedRec.parcela_atual || 1
              const parcelaStr = numP > 1 ? `${pAtual}/${numP}` : 'Única'
              const dataIso = matchedRec.data ? String(matchedRec.data).slice(0, 10) : ''
              const dataFmt = isoToBRDate(dataIso) || dataIso || '-'

              setNfeShockMatch({
                documento: normalizedDoc,
                favorecidoNome: matchedFavNome,
                valor: Number(matchedRec.valor) || 0,
                parcela: parcelaStr,
                data: dataFmt,
              })
              pendingPayloadsToSaveRef.current = payloadsToCreate
              setShowNfeShockDialog(true)
              setIsSaving(false)
              return
            }
          } catch (errShock) {
            console.error('[LancamentoLote] Erro ao checar rascunho automático de NF:', errShock)
          }
        }
      }

      // Verificação de possíveis duplicatas antes de criar qualquer registro
      // Agrupa chaves únicas para evitar consultas repetidas redundantes
      const exclusions = existingRecordIdsRef.current
      const queryKeyMap = new Map<string, PossibleDuplicatePayload>()

      for (const payload of payloadsToCreate) {
        const chave = payload.chave_acesso ? String(payload.chave_acesso).trim() : null
        const doc = payload.documento ? String(payload.documento).trim() : null
        const dt = payload.data ? String(payload.data).trim() : null

        if (chave) {
          const key = `chave:${chave}`
          if (!queryKeyMap.has(key)) {
            queryKeyMap.set(key, { chave_acesso: chave })
          }
        } else if (doc) {
          const fav = payload.favorecido ? String(payload.favorecido).trim() : null
          const fil = payload.filial ? String(payload.filial).trim() : null
          const val = typeof payload.valor === 'number' ? payload.valor : 0
          const key = `doc:${doc}|fil:${fil}|val:${val}|fav:${fav}|data:${dt}`
          if (!queryKeyMap.has(key)) {
            queryKeyMap.set(key, {
              documento: doc,
              filial: fil,
              valor: val,
              favorecido: fav,
              data: dt,
            })
          }
        } else if (payload.favorecido && payload.vencimento) {
          const fav = String(payload.favorecido).trim()
          const venc = String(payload.vencimento).trim()
          const fil = payload.filial ? String(payload.filial).trim() : null
          const val = typeof payload.valor === 'number' ? payload.valor : 0
          const key = `manual|fav:${fav}|venc:${venc}|fil:${fil}|val:${val}|data:${dt}`
          if (!queryKeyMap.has(key)) {
            queryKeyMap.set(key, {
              filial: fil,
              valor: val,
              favorecido: fav,
              vencimento: venc,
              data: dt,
            })
          }
        }
      }

      const allMatchesMap = new Map<string, PossibleDuplicateMatch>()

      if (queryKeyMap.size > 0) {
        try {
          for (const item of queryKeyMap.values()) {
            const matches = await findPossibleDuplicates(item, exclusions, 10)
            for (const match of matches) {
              allMatchesMap.set(match.id, match)
            }
          }
        } catch (dupCheckErr) {
          console.error('[LancamentoLote] Erro ao verificar duplicidades:', dupCheckErr)
          toast({
            variant: 'destructive',
            title: 'Erro ao verificar duplicidades',
            description: 'Não foi possível verificar possíveis duplicidades. Tente novamente.',
          })
          setIsSaving(false)
          return
        }
      }
      if (allMatchesMap.size > 0) {
        // Encontrou possíveis duplicatas: NÃO cria nada, abre o modal de ALERTA
        const matchesList = Array.from(allMatchesMap.values())
        setDuplicateMatches(matchesList.slice(0, 3))
        setDuplicateTotalCount(matchesList.length)
        pendingPayloadsToSaveRef.current = payloadsToCreate
        setShowDuplicatesDialog(true)
        setIsSaving(false)
        return
      }

      // Nenhuma duplicata encontrada: prossegue com a gravação imediatamente
      await commitPayloads(payloadsToCreate)
    } catch (err) {
      console.error('Erro ao processar lote de lançamentos:', err)
      const isEditing = existingRecordIdsRef.current.length > 0

      // Oriented message for totalizadora / 9999 validation error
      const rawErrMsg =
        (err &&
        typeof err === 'object' &&
        'message' in err &&
        typeof (err as any).message === 'string'
          ? (err as any).message
          : '') +
        ' ' +
        (err && typeof err === 'object' && (err as any).response?.data
          ? JSON.stringify((err as any).response.data)
          : '')
      const isTotalizadora =
        /totalizadora/i.test(rawErrMsg) ||
        /subcontas ativas/i.test(rawErrMsg) ||
        /9999/i.test(rawErrMsg)

      if (isTotalizadora) {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description:
            'Conta totalizadora não pode receber valores. Selecione uma conta analítica.',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description: obterMensagemErroUnificada(
            err,
            isEditing
              ? 'Erro ao salvar lançamento: os dados originais foram preservados.'
              : 'Erro ao salvar lançamento. Verifique os dados e tente novamente.',
          ),
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
      }
      setIsSaving(false)
    }
  }

  // Executa a criação sequencial com rollback e exclusão de registros antigos em edição
  const commitPayloads = async (payloadsToCreate: LancamentoCreate[]) => {
    setIsSaving(true)

    // GUARD DE PARCELAMENTO — "a soma das parcelas tem de fechar o total".
    //
    // (Fábio, 12/12/2026, depois da pesquisa de mercado: SAP, Omie, Bling,
    // GranMoney, Suporte Leilões e IzzyWay separam a entrada de estoque da
    // agenda de pagamento e todos validam a soma antes de gravar.)
    //
    // POR QUE AQUI: `commitPayloads` é o ponto único por onde passam TODOS os
    // caminhos do save (registro único, lote por ID e recriação), e o payload já
    // está montado — é a última barreira antes de tocar a base.
    //
    // O QUE PEGA: o lote 345bc21a de 12/12/2026 gravou 4 parcelas de R$ 7,37
    // para uma compra de R$ 117,90 (R$ 29,49 no total: 75% evaporou) porque a
    // cascata recebeu o valor de UMA parcela e o dividiu de novo. Nenhum alerta
    // apareceu. Com esta conferência o save é barrado e o usuário vê os números.
    const divergenciasParcelas = conferirPayloadsContraGrade(
      payloadsToCreate.map((p) => ({ conta: p.conta, valor: p.valor })),
      lines.map((l) => ({
        conta: l.conta,
        valorTotal: l.valor_total_num,
        descricao: l.descricao,
      })),
    )
    if (divergenciasParcelas.length > 0) {
      setIsSaving(false)
      toast({
        variant: 'destructive',
        title: 'As parcelas não fecham o total da compra',
        description: mensagemDivergenciaParcelas(divergenciasParcelas),
      })
      return
    }

    // RETRY IDEMPOTENTE (Fábio, 21/11/2026).
    //
    // O botão "Tentar novamente" do toast de falha de exclusão chama
    // `commitPayloads(payloadsToCreate)` DE NOVO com a MESMA lista. Sem guarda,
    // a segunda passada recria todos os registros antes de tentar apagar — o
    // que, com a correção do `isLoteDraftCommit` acima, transformaria uma falha
    // de exclusão em duplicata.
    //
    // Aqui guardamos os IDs que já foram criados com sucesso nesta tentativa e
    // reaproveitamos no retry: a mesma chamada não cria duas vezes.
    const jaCriadosRef = commitCreatedIdsRef.current
    const retryDaMesmaLista = jaCriadosRef.length > 0
    if (!retryDaMesmaLista) {
      // tentativa nova (não é repetição): zera o registro de criação
      commitCreatedIdsRef.current = []
    }
    // PROBE 13/11/2026 — vai para o SERVIDOR (console.log do browser não aparece
    // no log do Skip). Remover depois de provar.
    const isEditing = existingRecordIdsRef.current.length > 0
    const isLoteDraftCommit = isDraftRecord({
      isDraftEdit,
      draftOrigemImportacao: draftOrigemImportacaoRef.current,
      origem_importacao:
        (lines[0]?.origem_importacao as string | undefined) || draftOrigemImportacaoRef.current,
      aguardando_aprovacao: lines.some((l) => l.aguardando_aprovacao === true),
      lines,
    })
    // CORREÇÃO 12/11/2026 — parcelamento em edição de registro único.
    //
    // ANTES: bastava 1 registro + 1 linha + 1 payload para cair no ramo
    // "edição in-place" (updateLancamentoMutate = UM PATCH). A condição nunca
    // olhava o parcelamento, então pedir 3 parcelas num rascunho de 1 linha
    // fazia 1 UPDATE e nenhuma parcela era criada — "não gerou as 3 parcelas".
    //
    // AGORA: se o usuário aumentou o parcelamento (mais de uma parcela editada
    // ou num_parcelas > 1 no cabeçalho), o ramo in-place é DESCARTADO e o fluxo
    // cai no CREATE + DELETE dos antigos, que é o único caminho capaz de gerar
    // N registros. Edição simples (1 parcela) continua com PATCH único, que é o
    // comportamento correto e preserva o ID original.
    const parcelamentoAlterado =
      editableParcelas.length > 1 ||
      (() => {
        const n = Number(header.num_parcelas)
        return Number.isFinite(n) && n > 1
      })()

    const isSingleRecordEdit =
      !parcelamentoAlterado &&
      (Boolean(isRateioParcelaEdit) ||
        (existingRecordIdsRef.current.length === 1 &&
          lines.length === 1 &&
          payloadsToCreate.length === 1 &&
          !editSeriesId &&
          !duplicateLoteId))
    let createdIds: string[] = []
    // REUSO DO RETRY ALINHADO POR ÍNDICE (corrigido 23/11/2026).
    // `commitCreatedIdsRef` guarda o que ESTA tentativa criou. Quando há mestre de
    // rateio, ele entra primeiro no array — por isso o deslocamento: sem ele, o
    // índice 0 do retry apontaria para o mestre e o payload 0 nunca seria criado.
    const offsetDoRef = retryDaMesmaLista && jaCriadosRef.length > payloadsToCreate.length ? 1 : 0

    // GRAVAÇÃO ATÔMICA DO LOTE (decisão do dono 15/12/2026 — v1: lote comum e NF).
    // Uma única requisição de batch: atualiza NO LUGAR cada registro que a linha × parcela
    // substitui (o id não muda mais a cada edição), cria o que é novo e exclui o que saiu.
    // Ou grava tudo, ou nada; e passa pelas mesmas validações da API. Fora do escopo v1
    // (série "Sempre", rateio, multi-favorecido, duplicação, lote de vendas, ligação
    // ambígua, repetição de tentativa) segue o caminho antigo, abaixo, sem mudança.
    const usarGravacaoAtomica =
      // teto do batch no servidor (settings.batch.maxRequests = 300, com folga)
      payloadsToCreate.length + existingRecordIdsRef.current.length <= 280 &&
      !retryDaMesmaLista &&
      !editSeriesId &&
      !duplicateLoteId &&
      header.recorrencia !== 'Sempre' &&
      !isRateioParcelaEdit &&
      !existingRateioMasterRecordRef.current?.id &&
      !isVendasLote &&
      favorecidoMode !== 'multiplos' &&
      new Set(lines.map((l) => (l.favorecido || '').trim()).filter(Boolean)).size <= 1 &&
      (!isEditing ||
        (!mapaRegistrosAmbiguoRef.current &&
          lines.every((l) => !l.registroId || Boolean(l.registrosPorParcela))))
    let gravouAtomico = false
    let alteradosAtomico = 0

    try {
      if (usarGravacaoAtomica) {
        const originais = existingRecordIdsRef.current.slice()
        // Estado ATUAL dos originais (não o da abertura): pago ou conciliado fica travado.
        const travados = new Set<string>()
        if (originais.length > 0) {
          const filtro = originais.map((id) => `id = "${id.replace(/"/g, '')}"`).join(' || ')
          const atuais = await pb.collection('lancamentos').getFullList({
            filter: filtro,
            fields: 'id,liquidado,conciliado',
            requestKey: null,
          })
          for (const r of atuais) {
            if (r.liquidado === true || r.conciliado === true) travados.add(String(r.id))
          }
        }
        const marcas = {
          ...(isLoteDraftCommit && isEditing ? { conferido: true } : {}),
          ...(isLoteDraftCommit ? { validado: false } : {}),
        }
        const usados = new Set<string>()
        const atualizar: Array<{ id: string; dados: LancamentoUpdate }> = []
        const criar: LancamentoCreate[] = []
        for (const payload of payloadsToCreate) {
          const linhaId = String((payload as unknown as { __linhaId?: string }).__linhaId || '')
          const linha = lines.find((l) => l.id === linhaId)
          const chaveParcela =
            typeof payload.parcela_atual === 'number' && payload.parcela_atual > 0
              ? payload.parcela_atual
              : 1
          const idOrigem = linha?.registrosPorParcela?.[chaveParcela] || ''
          // A baixa NÃO vem da tela (16/12/2026): a montagem copia os dados de pagamento
          // de QUALQUER parcela paga do lote para TODAS as parcelas da linha. Quem decide
          // se uma parcela está paga é o banco, agora (`travados`). A parcela paga não é
          // reenviada; as demais vão sem campo de baixa nenhum.
          const {
            liquidado: _liq,
            data_liquidacao: _dl,
            conta_liquidacao: _cl,
            valor_liquidacao: _vl,
            tipo_origem: _to,
            ...semBaixa
          } = payload as LancamentoCreate & Record<string, unknown>
          if (idOrigem && originais.includes(idOrigem) && !usados.has(idOrigem)) {
            usados.add(idOrigem)
            if (travados.has(idOrigem)) continue // pago/conciliado: não se reenvia
            atualizar.push({
              id: idOrigem,
              dados: { ...(semBaixa as LancamentoUpdate), ...marcas },
            })
          } else {
            criar.push({ ...(semBaixa as LancamentoCreate), ...marcas })
          }
        }
        const sobras = originais.filter((id) => !usados.has(id))
        if (sobras.some((id) => travados.has(id))) {
          toast({
            variant: 'destructive',
            title: 'Parcela paga ou conciliada não pode sair do lote',
            description:
              'O salvamento tiraria do lote um registro pago ou conciliado. Desconcilie e reabra o pagamento antes.',
          })
          setIsSaving(false)
          return
        }
        const resultado = await salvarLoteAtomico({ atualizar, criar, excluir: sobras })
        createdIds = resultado.criados
        alteradosAtomico = resultado.atualizados.length
        gravouAtomico = true
        console.log(
          `[LancamentoLote] gravação atômica: ${resultado.atualizados.length} atualizados, ${resultado.criados.length} criados, ${resultado.excluidos.length} excluídos`,
        )
      } else if (isSingleRecordEdit) {
        // Atualização in-place com updateLancamentoMutate para edição de registro único
        // Preserva o ID PocketBase original e evita delete+recreate que herda contaminação
        const targetId = existingRecordIdsRef.current[0]
        const rawPayload = payloadsToCreate[0] as LancamentoUpdate
        // Em lotes de vendas, omite o campo favorecido no update in-place para preservar o valor gravado
        if (isVendasLote) {
          delete rawPayload.favorecido
        }
        // Garantir que lote_id original seja preservado no update in-place se não estiver em "Mais de uma vez"
        const originalLoteId = originalRecordsMapRef.current.get(targetId)?.lote_id || null
        const singlePayload: LancamentoUpdate = {
          ...rawPayload,
          ...(header.recorrencia !== 'Mais de uma vez' && originalLoteId
            ? { lote_id: originalLoteId }
            : {}),
          editado: true,
        }
        await updateLancamentoMutate(targetId, singlePayload)
      } else if (
        isEditing &&
        !duplicateLoteId &&
        header.recorrencia === 'Mais de uma vez' &&
        editableParcelas.length > 0 &&
        // 13/11/2026 — BUG: este ramo só ATUALIZA parcelas que já existem no banco
        // (`if (!parcela.id) continue`). Quando o usuário AUMENTA o número de
        // parcelas em edição, as novas nascem sem `id` e eram silenciosamente
        // puladas: nenhum registro criado, tela fechava com toast de "sucesso".
        // Medido no caso NF 34496: 3 parcelas no grid, 3 payloads, mas só 1 com id
        // → as outras 2 desapareciam.
        // Correção: se NEM TODAS as parcelas têm id, este ramo não serve — cai no
        // commit completo abaixo, que cria as que faltam e remove as antigas.
        editableParcelas.every((p) => Boolean(p.id))
      ) {
        // Edição de lote com parcelas identificadas por ID:
        // Atualiza in-place apenas as parcelas efetivamente editadas pelo usuário ou com divergência de valor/datas
        const editedIndices = manuallyEditedParcelas
        for (let idx = 0; idx < editableParcelas.length; idx++) {
          const parcela = editableParcelas[idx]
          if (!parcela.id) continue

          const matchingPayload =
            payloadsToCreate.find(
              (p) =>
                p.parcela_atual !== undefined &&
                p.parcela_atual !== null &&
                Number(p.parcela_atual) === Number(parcela.numero),
            ) ?? payloadsToCreate[idx]

          const targetValor =
            matchingPayload?.valor !== undefined && matchingPayload?.valor !== null
              ? Number(matchingPayload.valor)
              : Number(parcela.valor)

          const vencClean = parcela.vencimento ? parcela.vencimento.slice(0, 10) : null
          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
          const typedComp =
            parcela.data_competencia !== undefined &&
            parcela.data_competencia !== null &&
            parcela.data_competencia.trim() !== ''
              ? parcela.data_competencia.slice(0, 10)
              : null
          const compClean = typedComp ?? headerDataClean

          const originalRecord = originalRecordsMapRef.current.get(parcela.id)
          const isDivergentFromOriginal = originalRecord
            ? (originalRecord.valor !== undefined &&
                originalRecord.valor !== null &&
                Math.abs(Number(originalRecord.valor) - targetValor) > 0.001) ||
              (parcela.vencimento !== undefined &&
                (originalRecord.vencimento ?? null) !== vencClean) ||
              (originalRecord.data_competencia ?? null) !== compClean
            : false

          if (!editedIndices.has(idx) && !parcela.edited && !isDivergentFromOriginal) continue

          const patchPayload: Record<string, any> = { editado: true }
          patchPayload.valor = targetValor
          if (parcela.vencimento !== undefined) {
            patchPayload.vencimento = vencClean
          }
          patchPayload.data_competencia = compClean

          await pb.collection('lancamentos').update(parcela.id, patchPayload, { requestKey: null })
          // Cache do resumo precisa ser limpo: a parcela teve valor/data alteradas, os totais devem bater com a lista.
          try {
            invalidateSummaryCache()
          } catch {
            /* invalidação do resumo não pode quebrar a escrita */
          }
        }
      } else {
        // 1. Em edição ou criação: CRIAR primeiro todos os registros novos
        // Se isEditing for verdadeiro (edição multi-linha / recriação), marca editado: true
        const isMultiFavorecidoCommit =
          isCreationFlow &&
          !isEditing &&
          (favorecidoMode === 'multiplos' ||
            (lines.length > 1 &&
              new Set(lines.map((l) => (l.favorecido || '').trim()).filter(Boolean)).size > 1))

        let masterRecordId: string | null = null

        // Em fluxo de edição de lote que já possui registro mestre, atualiza os campos editáveis no mestre
        if (isEditing && !duplicateLoteId && existingRateioMasterRecordRef.current?.id) {
          try {
            const masterId = String(existingRateioMasterRecordRef.current.id)
            const masterPatch: Record<string, any> = {
              editado: true,
            }
            if (header.vencimento_lote !== undefined) {
              masterPatch.vencimento =
                header.vencimento_lote && header.vencimento_lote.trim() !== ''
                  ? header.vencimento_lote.slice(0, 10)
                  : null
            }
            if (header.data) {
              masterPatch.data = header.data.slice(0, 10)
              masterPatch.data_competencia = header.data.slice(0, 10)
            }
            if (header.recorrencia) {
              masterPatch.recorrencia = header.recorrencia
            }
            const totalMulti = lines.reduce((acc, l) => acc + (l.valor_total_num || 0), 0)
            masterPatch.valor = Number(batchTotal) || totalMulti

            await pb.collection('lancamentos').update(masterId, masterPatch, { requestKey: null })
            // Cache do resumo precisa ser limpo: o mestre teve valor/data alteradas, os totais devem bater com a lista.
            try {
              invalidateSummaryCache()
            } catch {
              /* invalidação do resumo não pode quebrar a escrita */
            }
          } catch (mPatchErr) {
            console.warn(
              '[LancamentoLote] Falha ao atualizar campos do mestre de rateio:',
              mPatchErr,
            )
          }
        }

        if (isMultiFavorecidoCommit && payloadsToCreate.length > 0) {
          const selectedFilialRaw = String(header.filial || '').trim()
          let normFilial: LancamentoFiliais = 'Santo Disco'
          if (selectedFilialRaw.includes('Spazio')) {
            normFilial = 'Spazio'
          } else if (selectedFilialRaw.includes('BSide')) {
            normFilial = 'BSide'
          } else {
            normFilial = 'Santo Disco'
          }
          const savedNat: 'Debito' | 'Credito' =
            header.natureza === 'Credito' ? 'Credito' : 'Debito'
          const mapTipo: TipoLancamento = savedNat
          const totalMulti = lines.reduce((acc, l) => acc + (l.valor_total_num || 0), 0)
          const effectiveLote =
            payloadsToCreate[0]?.lote_id ||
            currentLoteIdRef.current ||
            (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))
          const effectiveRecId =
            payloadsToCreate[0]?.recorrencia_id ||
            (header.recorrencia !== 'Nao se repete'
              ? crypto.randomUUID
                ? crypto.randomUUID()
                : String(Date.now() + Math.random())
              : null)

          const resolvedMasterFilialId =
            resolveFilialIdFromLabel(selectedFilialRaw) ||
            resolveFilialIdFromLabel(normFilial) ||
            ''

          if (!resolvedMasterFilialId) {
            toast({
              variant: 'destructive',
              title:
                'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
            })
            setIsSaving(false)
            return
          }

          const masterPayload: LancamentoCreate = {
            conta: lines[0]?.conta || '',
            data: header.data,
            data_competencia:
              header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null,
            vencimento:
              header.vencimento_lote && header.vencimento_lote.trim() !== ''
                ? header.vencimento_lote.slice(0, 10)
                : null,
            descricao:
              lines[0]?.descricao?.trim() || header.documento.trim() || 'Rateio multi-favorecido',
            filial: resolvedMasterFilialId,
            tipo: mapTipo,
            natureza: savedNat,
            tipo_pgto: header.tipo.trim() ? header.tipo.trim() : undefined,
            favorecido: header.favorecido.trim()
              ? header.favorecido.trim()
              : lines[0]?.favorecido?.trim() || null,
            conta_pagamento: header.conta_pagamento.trim() ? header.conta_pagamento.trim() : null,
            valor: Number(batchTotal) || totalMulti,
            destino: normFilial,
            tipo_mov: 'Nao Gera XML',
            conciliado: header.conciliado,
            nf_assinada: header.nf_assinada,
            conferente_id:
              header.nf_assinada && header.conferente_id.trim()
                ? header.conferente_id.trim()
                : null,
            transf_mogo: header.transf_mogo,
            lote_id: effectiveLote,
            is_rateio_master: true,
            origem_rateio: null,
            recorrencia: header.recorrencia,
            recorrencia_id: effectiveRecId,
            ativo: true,
            validado: false,
          }

          const createdMaster = await createLancamentoMutateAsync(masterPayload)
          if (createdMaster?.id) {
            masterRecordId = String(createdMaster.id)
            createdIds.push(masterRecordId)
            try {
              await pb
                .collection('lancamentos')
                .update(masterRecordId, { origem_rateio: masterRecordId }, { requestKey: null })
            } catch (mUpdateErr) {
              console.warn(
                '[LancamentoLote] Falha ao atualizar origem_rateio no mestre:',
                mUpdateErr,
              )
            }
          }
        }

        const effectiveOrigemRateio =
          masterRecordId ||
          (existingRateioMasterRecordRef.current?.id
            ? String(existingRateioMasterRecordRef.current.id)
            : null)

        for (let pIndex = 0; pIndex < payloadsToCreate.length; pIndex++) {
          const payload = payloadsToCreate[pIndex]
          try {
            // RETRY IDEMPOTENTE (corrigido 23/11/2026): reaproveita pelo ÍNDICE,
            // apenas o que ESTA tentativa já criou. A guarda anterior comparava
            // `jaCriadosRef.length >= payloadsToCreate.length` no topo do laço e
            // pulava TODAS as criações quando sobrava ID de uma gravação anterior:
            // o lote era anunciado como criado sem um único POST.
            const indiceNoRef = pIndex + offsetDoRef
            if (retryDaMesmaLista && indiceNoRef < jaCriadosRef.length) {
              createdIds.push(jaCriadosRef[indiceNoRef])
              continue
            }
            const finalPayload: LancamentoCreate = {
              ...payload,
              ...(effectiveOrigemRateio ? { origem_rateio: effectiveOrigemRateio } : {}),
              // CONFERIDO (Fábio, 14/12/2026) — a marca que alimenta o badge azul.
              //
              // Este laço APAGA os registros antigos e CRIA novos (o form de lote
              // reescreve tudo). Marcar `editado` neles seria mentir: ninguém editou
              // aquele registro, ele acabou de nascer. Era o que o ramo antigo fazia
              // (`isEditing ? { editado: true }`) e é a origem dos lançamentos que
              // travavam a re-consolidação do dia.
              //
              // `conferido` diz a verdade que o dono precisa ver: "veio de um rascunho
              // que eu abri, conferi e salvei". `editado` continua significando só
              // "alguém alterou ESTE registro depois de criado" (lancamentos_editado_guard).
              ...(isLoteDraftCommit && isEditing ? { conferido: true } : {}),
              ...(isLoteDraftCommit ? { validado: false } : {}),
            }
            // RETRY IDEMPOTENTE: se esta chamada é uma repetição do mesmo
            // conjunto (botão "Tentar novamente" após falha de exclusão), os
            // registros já foram criados na 1ª passada. Reaproveita em vez de
            // criar de novo — senão a nota dobra.
            const created = await createLancamentoMutateAsync(finalPayload)
            if (created?.id) {
              createdIds.push(String(created.id))
              commitCreatedIdsRef.current = createdIds.slice()
            }
          } catch (createErr) {
            // Se falhou e estávamos em modo de edição, os dados originais foram preservados
            // Aborta deleções imediatamente e limpa apenas os novos registros parciais
            if (createdIds.length > 0) {
              for (const createdId of createdIds) {
                try {
                  await deleteLancamentoMutateAsync(createdId)
                } catch (_) {
                  // Silencioso na limpeza de rollback parcial
                }
              }
            }
            throw createErr
          }
        }

        // 2. Se for EDIÇÃO e TODAS as criações tiveram sucesso: APAGAR os registros antigos DEPOIS
        if (isEditing) {
          let deleteFailed = false
          // Coleta o conjunto de contas efetivamente submetidas no grid para deleção cirúrgica
          const submittedContas = new Set<string>()
          for (const p of payloadsToCreate) {
            const c = extractRelationId(p.conta)
            if (c) submittedContas.add(c)
          }

          // Se o mapeamento de contas não estiver carregado (ou incompleto), busca contas pendentes
          // para garantir que registros irmãos cujo item não está no grid NUNCA sejam deletados.
          const missingContaIds = existingRecordIdsRef.current.filter(
            (oldId) => !existingRecordsMapRef.current.has(oldId),
          )
          if (missingContaIds.length > 0) {
            await Promise.all(
              missingContaIds.map(async (oldId) => {
                try {
                  // `valor` entrou junto com `conta` (Fábio, 14/12/2026): o
                  // rascunho reclassifica o item e TROCA a conta, então a conta
                  // não identifica o antigo. O que identifica é (valor, conta) —
                  // valor sozinho colide (57,48 aparece 2x nesta nota).
                  const rec = await pb.collection('lancamentos').getOne(oldId, {
                    fields: 'id,conta,valor',
                    requestKey: null,
                  })
                  if (rec) {
                    existingRecordsMapRef.current.set(oldId, {
                      conta: extractRelationId(rec.conta),
                      valor: Number(rec.valor) || 0,
                    })
                  }
                } catch (fetchErr) {
                  console.warn(
                    `[LancamentoLote] Falha ao buscar conta do registro ${oldId}:`,
                    fetchErr,
                  )
                }
              }),
            )
          }

          // Filtra estritamente: deleta apenas oldId cuja conta ESTÁ presente no grid submetido.
          // Exclui categoricamente o registro mestre de rateio (is_rateio_master === true).
          // Se a conta não está no grid (item colapsado ou não enviado), o registro original é preservado.
          const idsToDelete = existingRecordIdsRef.current.filter((oldId) => {
            // Lote PARCELADO? A grade agrupa N ocorrências numa linha (ver
            // `groupMap`, chave `conta|identidade`, sem parcela). Só nesse caso
            // a conta precisa continuar na decisão: ela é a ponte entre a linha
            // e os N registros. Compra de 1x (o caso da NF 146527) mostra todas
            // as linhas e não agrupa nada.
            const loteTemParcelas = existingRecordIdsRef.current.some((id) => {
              const r = originalRecordsMapRef.current.get(id)
              return typeof r?.parcela_atual === 'number' && Number(r?.parcela_atual) > 0
            })
            // RASCUNHO DE NF-e = SUBSTITUIÇÃO INTEGRAL DO CONJUNTO (Fábio, 21/11/2026).
            //
            // DEFEITO QUE ISTO FECHA — NF 242926: o operador reclassificou um
            // rascunho de 6 linhas e CONSOLIDOU em 5. O bloco abaixo comparava a
            // conta ANTIGA (Transitória 99991010, igual em todas as linhas do
            // rascunho) com as contas NOVAS (já classificadas, todas diferentes).
            // Nenhuma casava, e o fallback `payloadsToCreate.length >=
            // existingRecordIdsRef.length` dava `5 >= 6` = falso — ou seja, a
            // heurística "grid parcial, não apague nada" abortava a exclusão.
            // Resultado: 5 linhas novas E 6 antigas ativas, a nota contada duas
            // vezes (R$ 735,86 em vez de R$ 367,93).
            //
            // POR QUE AQUI É SEGURO APAGAR TUDO DO LOTE:
            //  1. `existingRecordIdsRef` é preenchido SÓ com os registros do lote
            //     em edição (busca por `lote_id` + `ativo=true` na abertura).
            //  2. O modal do rascunho carrega TODAS as linhas da nota e não tem
            //     item colapsável — o grid É o lote inteiro.
            //  3. A edição de rascunho reclassifica por definição: a conta antiga
            //     nunca sobrevive, então comparar conta não identifica nada.
            //  4. Mestre de rateio e registros de rateio continuam protegidos
            //     pelos dois `return false` acima.
            //
            // O recorte `isLoteDraftCommit` é OBRIGATÓRIO: sem ele, um lote COMUM
            // com item colapsado perderia registro — que é justamente o risco que
            // o fallback por contagem tentava evitar.
            // SUBSTITUIÇÃO PAR A PAR NO RASCUNHO (Fábio, 14/12/2026).
            //
            // ANTES: `if (isLoteDraftCommit) return true` — em rascunho, inativava
            // TODO registro antigo, inclusive o que o usuário acabou de EXCLUIR.
            // Efeito medido na NF 146527: ele excluiu 1 item, salvou, o toast
            // disse "20 registros", e o item continuou na tela — porque o antigo
            // dele não foi inativado. Cada nova tentativa empilhava 20 inativos.
            //
            // AGORA: inativa só o antigo que TEM SUCESSOR entre os payloads
            // criados. O excluído não tem sucessor, então ele sai da tela.
            //
            // Identidade do sucessor: (valor, conta). O rascunho reclassifica o
            // item, logo a CONTA muda e não serve sozinha; e o valor sozinho
            // colide (dois itens de R$ 57,48 nesta mesma nota). O par casa.
            // (O ramo do rascunho que comparava (valor|conta) saiu: era a mesma
            //  armadilha da conta invertida. O fallback por contagem também saiu.
            //  Vale a regra única abaixo.)
            if (
              existingRateioMasterRecordRef.current &&
              String(existingRateioMasterRecordRef.current.id) === oldId
            ) {
              return false
            }
            const orig = originalRecordsMapRef.current.get(oldId)
            if (orig && (orig as any).is_rateio_master) return false
            const mapped = existingRecordsMapRef.current.get(oldId)

            // EXCLUSÃO DE ITEM — A REGRA CORRIGIDA (Fábio, 14/12/2026).
            //
            // O que estava aqui comparava a CONTA e caía num fallback por
            // contagem. Os dois erram exatamente no caso de EXCLUSÃO: o item que
            // o usuário apagou não tem conta no grid, então caía no fallback
            // `payloadsToCreate.length >= existingRecordIdsRef.length`, que com
            // 21 antigos e 20 novos dá FALSE — e o registro EXCLUÍDO era o único
            // preservado. Provado nos dados reais da NF 146527: inativados 20,
            // preservados 1 = exatamente o item que ele tentou excluir 3 vezes.
            //
            // A conta nunca foi a identidade certa: ela muda no de-para e, quando
            // o item é excluído, desaparece do grid. Como chave, ela faz o
            // excluído escapar por definição.
            if (!loteTemParcelas) {
              // Grade mostra TODAS as linhas: o conjunto do lote é o conjunto do
              // grid. Quem está no grid virou payload novo; quem não está foi
              // excluído. Nos dois casos o antigo sai. Só o rateio fica de fora.
              return true
            }
            //
            // Aqui era `return submittedContas.has(mapped.conta)`: só apagava o
            // registro antigo se a CONTA dele estivesse no grid. Mas a conta muda
            // justamente quando o usuário corrige o de-para do item: o rascunho
            // nasce na 99991010 (Transitória a Pagar) e a linha editada vai para
            // a conta real (ex.: 3003410 Guaraná 2L). Nenhuma conta casa -> nada
            // é apagado -> o lote fica com o DOBRO (6 rascunhos + 6 novos) e os
            // antigos aparecem como "Pendente conferência" na tela de Lançamentos.
            //
            // A conta não identifica o registro; o ID identifica. Na edição, todo
            // registro em `existingRecordIdsRef` pertence ao lote que está sendo
            // substituído — é exatamente o conjunto que os novos payloads
            // substituem. Mantém-se a cirurgia só para o que NÃO veio do lote:
            // mestre de rateio e registros de rateio ficam de fora (acima).
            //
            // A guarda de LOTE continua: este bloco só roda em `isEditing`, e
            // `existingRecordIdsRef` é preenchido com os registros carregados
            // pelo lote em edição — nunca com registros de outro lançamento.
            // LOTE PARCELADO — aqui a conta ainda é a ponte entre a linha da grade
            // (que agrupa N parcelas) e os N registros. Mas o desfecho é o mesmo:
            //   - conta no grid  -> substituído pelo payload novo -> sai
            //   - conta fora     -> item excluído da grade        -> sai
            // O fallback por contagem saiu de vez: era ele que preservava o item
            // excluído (21 antigos, 20 novos -> false -> o excluído sobrevivia).
            return true
          })

          // INATIVAR, NÃO APAGAR (Fábio, 09/12/2026).
          //
          // A regra da casa é clara: nunca deletar — inativar com trilha. Este
          // laço fazia `deleteLancamentoMutateAsync` (hard delete) em TODO
          // registro antigo do lote, sem deixar rastro nem possibilidade de
          // conferência. Agora é `ativo = false` com a observação dizendo o
          // motivo e a data, que é o mesmo padrão de SKU/produto/conta.
          //
          // O que muda na prática: a linha some da tela (os filtros usam
          // `ativo = true`) e o histórico fica na base para auditoria.
          //
          // A limpeza de rollback (create que falhou no meio) continua com
          // delete de verdade: ali o registro nasceu nesta gravação e nunca
          // existiu para o usuário — inativar deixaria lixo invisível.
          for (const oldId of idsToDelete) {
            try {
              await pb.collection('lancamentos').update(
                oldId,
                {
                  // SEM `editado` (Fábio, 14/12/2026). A marca dizia "passou por
                  // aqui", mas o efeito era outro: `editado` é o que BLOQUEIA o
                  // próximo save de reescrever o registro. Resultado medido: o
                  // usuário salvava, não mudava nada, tentava de novo — e cada
                  // tentativa empilhava mais 20 inativos na nota.
                  // A trilha real é `ativo=false` + o `updated` do PocketBase.
                  ativo: false,
                },
                { requestKey: null },
              )
            } catch (delErr) {
              deleteFailed = true
              console.warn(`Erro ao inativar registro anterior ${oldId}:`, delErr)
            }
          }
          if (idsToDelete.length > 0) {
            try {
              invalidateSummaryCache()
            } catch {
              /* invalidação do resumo não pode quebrar a escrita */
            }
          }

          if (deleteFailed) {
            toast({
              variant: 'destructive',
              title: 'Erro ao excluir lançamentos antigos',
              description:
                'Os novos lançamentos foram criados, mas não foi possível remover os registros anteriores. Tente novamente.',
              action: (
                <ToastAction
                  altText="Tentar novamente"
                  onClick={() => commitPayloads(payloadsToCreate)}
                >
                  Tentar novamente
                </ToastAction>
              ),
            })
            setIsSaving(false)
            return
          }
        }
      }

      // HONESTIDADE DO SUCESSO (Fábio, 23/11/2026): o toast conta o que foi
      // GRAVADO, nunca o que foi montado. Antes ele usava `payloadsToCreate.length`,
      // então um save que não gravou nada ainda anunciava "lote criado".
      const registrosGravados = gravouAtomico
        ? createdIds.length + alteradosAtomico
        : isSingleRecordEdit
          ? existingRecordIdsRef.current.length
          : createdIds.length
      // O recorte `!isEditing` é obrigatório: na edição por PARCELA o save faz
      // PATCH in-place e não cria registro nenhum, então `createdIds` fica vazio
      // por desenho. Sem este recorte a guarda acusaria "Nada foi gravado" num
      // save que funcionou. Ela existe para pegar a CRIAÇÃO que pula tudo.
      if (!isEditing && !isSingleRecordEdit && registrosGravados === 0) {
        toast({
          variant: 'destructive',
          title: 'Nada foi gravado',
          description:
            'O formulário não enviou nenhum registro ao servidor. Nada foi criado — revise as linhas e salve novamente.',
        })
        setIsSaving(false)
        return
      }
      toast({
        title: isDraftEdit ? 'Alterações salvas' : 'Lançamento salvo com sucesso',
        description: isDraftEdit
          ? 'Lançamento atualizado com sucesso e mantido na fila de conferência.'
          : isEditing
            ? `Lançamento atualizado com sucesso (${registrosGravados} registros).`
            : `Lote de ${registrosGravados} lançamentos criado com sucesso.`,
      })

      if (onSavedCompromisso) {
        try {
          onSavedCompromisso()
        } catch {
          /* intentionally ignored */
        }
      }

      // Item 2: Upsert idempotente em favorecidos_aprendidos quando importedEnvelopeRef.current existe e é guia
      try {
        const env = importedEnvelopeRef.current
        const rawTipo = String(env?.tipoDocumento || '')
          .toLowerCase()
          .trim()
        const isTaxGuide =
          Boolean(TAX_GUIDE_FAVORECIDO_MAP[rawTipo]) ||
          ['das', 'darf', 'dare', 'inss', 'iss'].includes(rawTipo)

        if (env && (isTaxGuide || rawTipo)) {
          // Determinar favorecido e favorecido_id salvos
          const effectiveFavId = (header.favorecido || lines[0]?.fornecedor_id || '').trim()
          let effectiveFavNome = ''

          if (effectiveFavId) {
            const opt =
              combinedFavorecidosOptions.find((o) => o?.value === effectiveFavId) ||
              knownFavorecidosRef.current.get(effectiveFavId)
            if (opt?.label) {
              effectiveFavNome = opt.label
            } else {
              try {
                const rec = await pb
                  .collection('fornecedores')
                  .getOne(effectiveFavId, { requestKey: null })
                effectiveFavNome = rec.nome || rec.razao_social || effectiveFavId
              } catch (_) {
                effectiveFavNome = effectiveFavId
              }
            }
          }

          // Resolver filial destinatária caso tipo seja iss
          let filialClean = ''
          if (rawTipo === 'iss') {
            const filialNome = String(header.filial || '')
              .trim()
              .toLowerCase()
            const foundFilial = (
              rawFiliais as Array<{ id: string; nome: string; cnpj?: string }>
            ).find(
              (f) =>
                String(f.nome || '')
                  .trim()
                  .toLowerCase() === filialNome ||
                String(f.id || '') === String(header.filial || ''),
            )
            filialClean =
              (foundFilial?.cnpj || env.destinatario_cnpj || '').replace(/\D/g, '') ||
              foundFilial?.id ||
              ''
          }

          const emitClean = (env.emitente_cnpj || '').replace(/\D/g, '')
          const chaveOrigem =
            rawTipo === 'iss'
              ? filialClean || emitClean || env.destinatario_cnpj || ''
              : emitClean || env.chave_acesso || env.numero_nf || ''

          // Capturar conta_id, conta_nome e unidade_medida da primeira linha (item/unidade aprendidos por tipo de guia)
          const firstLine = lines[0]
          const effectiveContaId = (firstLine?.conta || '').trim()
          let effectiveContaNome = ''
          if (effectiveContaId) {
            const opt = planoContasOptions.find((o) => o?.value === effectiveContaId)
            effectiveContaNome = opt?.label || ''
          }
          const effectiveUnidade = (firstLine?.unidade_medida || '').trim()

          if (effectiveFavId && chaveOrigem && rawTipo) {
            const filterQuery = `tipo_documento = "${rawTipo}" && chave_origem = "${chaveOrigem}"`
            const existingList = await pb.collection('favorecidos_aprendidos').getList(1, 1, {
              filter: filterQuery,
              requestKey: null,
            })

            const itemData: Record<string, any> = {}
            if (effectiveContaId) {
              itemData.conta_id = effectiveContaId
            }
            if (effectiveContaNome) {
              itemData.conta_nome = effectiveContaNome
            }
            if (effectiveUnidade) {
              itemData.unidade_medida = effectiveUnidade
            }

            if (existingList.items.length > 0) {
              const existingRecord = existingList.items[0]
              const currentCount = Number(existingRecord.uso_count) || 1
              await pb.collection('favorecidos_aprendidos').update(
                existingRecord.id,
                {
                  favorecido_id: effectiveFavId,
                  favorecido: effectiveFavNome || effectiveFavId,
                  uso_count: currentCount + 1,
                  ...itemData,
                },
                { requestKey: null },
              )
            } else {
              await pb.collection('favorecidos_aprendidos').create(
                {
                  tipo_documento: rawTipo,
                  chave_origem: chaveOrigem,
                  favorecido: effectiveFavNome || effectiveFavId,
                  favorecido_id: effectiveFavId,
                  uso_count: 1,
                  ...itemData,
                },
                { requestKey: null },
              )
            }
          }
        }
      } catch (learnedErr) {
        console.warn(
          '[LancamentoLote] Falha ao gravar favorecidos_aprendidos (fail silent):',
          learnedErr,
        )
      }

      // Camada 2: Registrar exemplo validado silenciosamente se o lote veio de importação com hash_documento
      const importedEnvelope = importedEnvelopeRef.current
      if (importedEnvelope && importedEnvelope.hash_documento) {
        try {
          // Atualiza o envelope com as edições confirmadas pelo usuário
          const validatedEnvelope = {
            ...importedEnvelope,
            numero_nf: header.documento || importedEnvelope.numero_nf,
            data_emissao: header.data || importedEnvelope.data_emissao,
            vencimento: header.vencimento_lote || importedEnvelope.vencimento,
            codigo_barras: header.codigo_barras || importedEnvelope.codigo_barras,
          }
          pb.send('/backend/v1/import/nfe-pdf/exemplo', {
            method: 'POST',
            body: {
              hash_documento: importedEnvelope.hash_documento,
              tipo_documento: importedEnvelope.tipoDocumento || 'outro',
              chave_emitente: importedEnvelope.emitente_cnpj || '',
              envelope: validatedEnvelope,
            },
          }).catch((exErr) => {
            console.debug('[LancamentoLote] Registro silencioso de exemplo validado:', exErr)
          })
        } catch (silentErr) {
          console.debug('[LancamentoLote] Falha silenciosa ao registrar exemplo:', silentErr)
        }
      }

      onClose()
    } catch (err) {
      console.error('Erro ao salvar lote de lançamentos:', err)

      // Oriented message for totalizadora / 9999 validation error
      const rawErrMsg =
        (err &&
        typeof err === 'object' &&
        'message' in err &&
        typeof (err as any).message === 'string'
          ? (err as any).message
          : '') +
        ' ' +
        (err && typeof err === 'object' && (err as any).response?.data
          ? JSON.stringify((err as any).response.data)
          : '')
      const isTotalizadora =
        /totalizadora/i.test(rawErrMsg) ||
        /subcontas ativas/i.test(rawErrMsg) ||
        /9999/i.test(rawErrMsg)

      if (isTotalizadora) {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description:
            'Conta totalizadora não pode receber valores. Selecione uma conta analítica.',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => commitPayloads(payloadsToCreate)}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description: obterMensagemErroUnificada(
            err,
            isEditing
              ? 'Erro ao salvar lançamento: os dados originais foram preservados.'
              : 'Erro ao salvar lançamento. Verifique os dados e tente novamente.',
          ),
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => commitPayloads(payloadsToCreate)}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      }
    } finally {
      setIsSaving(false)
    }
  }

  // Keyboard navigation: Enter on last cell (Histórico) creates a new empty line
  const handleLineKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number,
    isLastCol: boolean,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (isLastCol) {
        if (idx === lines.length - 1) {
          handleAddLine()
        }
      }
    }
  }

  // Determina a lista de contas e aviso para uma linha específica com base no favorecido ativo
  // Custo Médio (13/11/2026): o indicador só aparece quando a conta da linha
  // tem "Apura custo médio" ligado no Plano de Contas. Conta sem o toggle
  // mostra "—" e não dispara nenhuma consulta.
  const contaApuraCustoMedio = useCallback(
    (contaId: string): boolean => {
      if (!contaId) return false
      return planoContasMap.get(contaId)?.apura_custo_medio === true
    },
    [planoContasMap],
  )

  const getLinePlanoContasConfig = useCallback(
    (
      lineFavorecidoId: string | undefined,
      selectedContaId: string | undefined,
      isLearnedAccount: boolean = false,
    ) => {
      // Favorecido efetivo: se modo único => header.favorecido; se múltiplos => line.favorecido
      const effectiveFavId = (
        favorecidoMode === 'unico' ? header.favorecido : lineFavorecidoId
      )?.trim()

      // Se nenhum favorecido selecionado: lista vazia com placeholder orientando a seleção do favorecido
      if (!effectiveFavId) {
        return {
          options: [],
          emptyMessage: 'Selecione um favorecido para carregar o plano de contas',
          isFilteredOut: false,
        }
      }

      const cacheEntry = favorecidoPlanosCache.get(effectiveFavId)

      // Se o cache ainda não carregou: manter planoContasOptions silenciosamente (sem flash)
      if (!cacheEntry || cacheEntry.status === 'loading') {
        return {
          options: planoContasOptions,
          emptyMessage: 'Buscando itens...',
          isFilteredOut: false,
        }
      }

      // Se o cache deu erro: manter planoContasOptions
      if (cacheEntry.status === 'error') {
        return {
          options: planoContasOptions,
          emptyMessage: 'Nenhuma conta encontrada',
          isFilteredOut: false,
        }
      }

      // Cache carregado com sucesso ('loaded')
      const allowedIds = new Set(cacheEntry.ids)
      const filteredOptions = planoContasOptions.filter((opt) => {
        if (!allowedIds.has(opt.value)) return false
        const mapInfo = planoContasMap.get(opt.value)
        return mapInfo?.habilita_lancamentos !== false
      })

      // Se havia uma conta selecionada que saiu da lista autorizada, mantemos visível injetando a option
      let finalOptions = filteredOptions
      let isFilteredOut = false

      if (selectedContaId && !allowedIds.has(selectedContaId)) {
        // Se for conta aprendida/resolvida de-para, injetamos como forced option sem disparar o aviso falso-positivo
        isFilteredOut = !isLearnedAccount
        // Procurar nos dados de planoContasOptions ou planoContasMap
        const existingOpt = planoContasOptions.find((o) => o.value === selectedContaId)
        const mapInfo = planoContasMap.get(selectedContaId)
        const injectedOpt: ComboboxOption = existingOpt || {
          value: selectedContaId,
          label: mapInfo ? mapInfo.nome : 'Conta selecionada',
          sublabel: mapInfo ? String(mapInfo.codigo) : undefined,
          searchText: mapInfo ? `${mapInfo.codigo} ${mapInfo.nome}` : '',
          badge: mapInfo?.codigo ? String(mapInfo.codigo) : undefined,
        }
        // Injetar no início das opções (forced first option)
        finalOptions = [injectedOpt, ...filteredOptions]
      }

      return {
        options: finalOptions,
        emptyMessage: 'Nenhuma conta vinculada a este favorecido',
        isFilteredOut,
      }
    },
    [
      favorecidoMode,
      header.favorecido,
      planoContasOptions,
      loadingPlanoContas,
      favorecidoPlanosCache,
      planoContasMap,
    ],
  )

  // Visual anchor bar color derived from selected filial (same pattern as InsumoEditor)
  const headerFilialColor = useMemo(() => {
    if (!header.filial) return 'hsl(var(--primary))'
    const found = rawFiliais.find((f) => f.id === header.filial || f.nome === header.filial)
    if (found?.cor_identificacao && found.cor_identificacao.trim() !== '') {
      return found.cor_identificacao
    }
    return 'hsl(var(--primary))'
  }, [header.filial, rawFiliais])

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isSaving && !isOpen && onClose()}>
      <DialogContent
        className="w-full max-w-[98vw] max-h-[96vh] flex flex-col p-4 sm:p-5 overflow-hidden bg-white [&>button:last-child]:hidden"
        aria-describedby="dialog-lote-desc"
        onPointerDownOutside={(e) => {
          const target = e.target as HTMLElement | null
          if (
            target &&
            (target.closest('[data-simple-combobox-dropdown]') ||
              target.closest('[role="listbox"]') ||
              target.closest('[role="option"]'))
          ) {
            e.preventDefault()
          }
        }}
        onInteractOutside={(e) => {
          const target = e.target as HTMLElement | null
          if (
            target &&
            (target.closest('[data-simple-combobox-dropdown]') ||
              target.closest('[role="listbox"]') ||
              target.closest('[role="option"]'))
          ) {
            e.preventDefault()
          }
        }}
      >
        {isLockedRateio && (
          <div
            role="alert"
            className="shrink-0 flex items-start gap-2 px-4 py-2 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 text-xs leading-relaxed"
          >
            <span className="font-semibold shrink-0">Rateado entre filiais.</span>
            <span>
              Este lançamento é um rateio: um registro mestre com o valor total e um registro por
              filial. A edição está bloqueada porque alterar aqui duplicaria o valor no DRE. Para
              mudar a divisão, exclua este lançamento e crie o rateio novamente.
            </span>
          </div>
        )}

        <DialogHeader className="shrink-0 border-b pb-1.5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <DialogTitle className="text-xl font-bold text-stone-900">
                {duplicateLoteId
                  ? 'Duplicar Lançamento'
                  : isSingleItemEdit
                    ? 'Editar Lançamento'
                    : editLoteId
                      ? 'Editar Lançamento em Lote'
                      : 'Lançamento em Lote'}
              </DialogTitle>
              <DialogDescription id="dialog-lote-desc" className="text-xs text-muted-foreground">
                {duplicateLoteId
                  ? 'Revise os dados duplicados e salve para criar um novo lançamento.'
                  : 'Preencha o cabeçalho compartilhado e defina os itens nas linhas da grade para gravação em lote.'}
              </DialogDescription>
            </div>
            <div className="flex items-center shrink-0">
              {/* Botões Importar XML e Importar PDF no cabeçalho */}
              {!isDraftEdit && (
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={xmlFileInputRef}
                    type="file"
                    multiple
                    accept=".xml"
                    className="hidden"
                    onChange={handleXmlFileChange}
                    aria-label="Selecionar arquivo XML"
                  />
                  <input
                    ref={pdfFileInputRef}
                    type="file"
                    accept=".pdf,image/png,image/jpeg,.png,.jpg,.jpeg"
                    className="hidden"
                    onChange={handlePdfFileChange}
                    aria-label="Selecionar arquivo PDF ou Imagem"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSaving || isImportingXml || isImportingPdf || isLockedByStatus}
                    onClick={() => xmlFileInputRef.current?.click()}
                    aria-label="Importar XML de despesa"
                    className="gap-2 text-xs font-semibold bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isImportingXml ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        Importando...
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5 text-white" />
                        Importar XML
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSaving || isImportingXml || isImportingPdf || isLockedByStatus}
                    onClick={() => pdfFileInputRef.current?.click()}
                    aria-label="Importar PDF de despesa"
                    className="gap-2 text-xs font-semibold bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isImportingPdf ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        Importando...
                      </>
                    ) : (
                      <>
                        <FileText className="w-3.5 h-3.5 text-white" />
                        Importar PDF
                      </>
                    )}
                  </Button>
                  {/* A chave do XML aparece apenas dentro do quadro Conferência
                      (Fábio, 15/11/2026). Aqui, no topo, ela era duplicata. */}
                </div>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isSaving}
                onClick={onClose}
                aria-label="Fechar"
                className="ml-2 w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:outline-hidden z-10"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Bloco fiscal complementar superior (colapsado por padrão) */}
        {/*
          CAIXA "INFORMAÇÕES COMPLEMENTARES" REMOVIDA (Fábio, 15/11/2026).
          Ocupava uma faixa de 44px acima do cabeçalho para mostrar texto do XML
          que não é consultado no dia a dia ("Dados da Fatura: ..."). O conteúdo
          continua acessível em "Informações Adicionais" (rodapé do formulário).
        */}

        {/* Change 4: Resumo NF-e block (linha horizontal compacta) */}
        {isDraftEdit && (
          <div role="region" aria-label="Chave de acesso do XML" className="hidden">
            <div className="hidden">
              <div className="hidden">
                {(draftSummary?.chave_acesso || chaveAcessoLote) && (
                  <>
                    <div className="hidden">
                      <span
                        className="font-mono text-[10px] text-stone-600 truncate select-all cursor-help"
                        title={`Chave de acesso do XML: ${draftSummary?.chave_acesso || chaveAcessoLote || ''}`}
                      >
                        {draftSummary?.chave_acesso || chaveAcessoLote}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const chave = String(
                            draftSummary?.chave_acesso || chaveAcessoLote || '',
                          ).trim()
                          if (chave) {
                            navigator.clipboard.writeText(chave)
                            toast({
                              title: 'Chave copiada',
                              description: 'Chave de acesso copiada para a área de transferência',
                            })
                          }
                        }}
                        aria-label="Copiar chave de acesso"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-stone-500 hover:text-stone-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-stone-400 rounded shrink-0 cursor-pointer transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Bloco fiscal complementar intermediário (colapsado por padrão) */}
        {/*
          BLOCO DUPLICADO REMOVIDO (Fábio, 15/11/2026).
          Havia DUAS caixas "Informações complementares" — a "superior" (topo) e a
          "intermediária" (aqui). Mostravam o MESMO texto, cada uma com sua própria
          variável de estado (`isTopFiscalExpanded` / `isBottomFiscalExpanded`):
          o usuário abria uma e a outra continuava fechada, gastando 44px de altura
          por nada. Ficou só a de cima.
        */}

        {loadingEditData ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-stone-500">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-sm">
              {editSeriesId
                ? 'Carregando ocorrências da série...'
                : duplicateLoteId
                  ? 'Carregando dados para duplicação...'
                  : 'Carregando dados do lote...'}
            </p>
          </div>
        ) : isSeriesEmpty ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-stone-500">
            <p className="text-sm font-medium text-stone-600">
              Nenhuma ocorrência futura nesta série
            </p>
            <p className="text-xs text-stone-400">
              Não existem lançamentos a partir da data informada para esta recorrência.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 overflow-hidden py-1">
            <div
              ref={dialogScrollContainerRef}
              className="flex-1 min-w-0 overflow-y-auto space-y-2 pr-1"
            >
              {/* Banner informativo quando lançamento está liquidado e/ou conciliado */}
              {!isDraftEdit && isLockedByStatus && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-3 p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg text-xs leading-relaxed shadow-xs"
                >
                  <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-amber-950">
                      {isLiquidado && header.conciliado
                        ? 'Lançamento liquidado e conciliado'
                        : isLiquidado
                          ? 'Lançamento liquidado'
                          : 'Lançamento conciliado'}
                    </p>
                    <p className="text-amber-800">
                      {isLiquidado && header.conciliado
                        ? isVendasLote
                          ? 'Lançamento liquidado e conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente, Data de Competência, Data de Vencimento (Vcto) e Conta de Pagamento. Para alterar os demais dados, reabra a liquidação e desconcilie o título.'
                          : 'Lançamento liquidado e conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente e Data de Competência. Para alterar os demais dados, reabra a liquidação e desconcilie o título.'
                        : isLiquidado
                          ? isVendasLote
                            ? 'Lançamento liquidado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente, Data de Competência, Data de Vencimento (Vcto) e Conta de Pagamento. Para alterar os demais dados, reabra a liquidação.'
                            : 'Lançamento liquidado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente e Data de Competência. Para alterar os demais dados, reabra a liquidação.'
                          : isVendasLote
                            ? 'Lançamento conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente, Data de Competência, Data de Vencimento (Vcto) e Conta de Pagamento. Para alterar os demais dados, desconcilie o título.'
                            : 'Lançamento conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente e Data de Competência. Para alterar os demais dados, desconcilie o título.'}
                    </p>
                  </div>
                </div>
              )}

              {/* ===================== HEADER SECTION ===================== */}
              <div className="space-y-3">
                {/* Block 1: Primary fields */}
                <div className="bg-stone-50/70 border border-stone-200 rounded-xl p-4 space-y-4">
                  {/* Grid de 8 campos primários. No desktop (lg), usa proporções exatas atendendo à especificação:
                      Filial: 1.4fr | Natureza: 0.9fr | Favorecido: 3.08fr | Competência: 1.04fr |
                      Forma Pgto: 1.53fr | Conta Pgto: 1.65fr | Vcto: 1.04fr | Recorrência: 1.2fr. Soma = 11.84fr
                      exatos, ocupação contínua de 100% sem vãos nem espaço morto.
                      (Passo 2, 04/11: Recorrência promovida à 1ª linha como 8ª coluna.) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-[1.4fr_0.9fr_3.08fr_1.04fr_1.53fr_1.65fr_1.04fr_1.2fr] gap-3 items-start">
                    {/* 1. Filial */}
                    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
                      <div className="h-6 flex items-center">
                        <Label
                          htmlFor="header-filial"
                          className="text-xs font-semibold text-stone-700"
                        >
                          Filial <span className="text-red-500">*</span>
                        </Label>
                      </div>
                      <SimpleCombobox
                        id="header-filial"
                        value={header.filial}
                        onChange={(val) => {
                          userInteractedFilialRef.current = true
                          const newFilial = val as LancamentoFiliais
                          setHeader((prev) => {
                            const nextConta = resolveNextContaOnFilialChange(
                              prev.conta_pagamento,
                              newFilial,
                              rawFiliais,
                              rawContasPagamento,
                              prev.tipo,
                              formasPgto,
                              formasPgtoError,
                            )
                            // HERANÇA: a conta que vem da troca de filial NÃO é escolha manual.
                            // Se a conta continua a mesma, preserva a marca anterior (ela pode
                            // ter sido herdada da conta padrão); se mudou, passa a ser herdada.
                            contaHerdadaRef.current =
                              nextConta === prev.conta_pagamento
                                ? contaHerdadaRef.current && Boolean(nextConta)
                                : Boolean(nextConta)
                            return {
                              ...prev,
                              filial: newFilial,
                              conta_pagamento: nextConta,
                            }
                          })

                          // Limpa extraContaPagamentoOption ao trocar de filial se a conta não pertencer à nova filial
                          if (extraContaPagamentoOption) {
                            const cleanFilialVal = (newFilial || '').trim()
                            let targetFilialId: string | undefined
                            if (
                              cleanFilialVal &&
                              Array.isArray(rawFiliais) &&
                              rawFiliais.length > 0
                            ) {
                              const targetFilial = rawFiliais.find(
                                (f) => f.id === cleanFilialVal || f.nome === cleanFilialVal,
                              )
                              targetFilialId = targetFilial?.id ?? cleanFilialVal
                            }
                            const extraBelongs = Boolean(
                              targetFilialId &&
                              Array.isArray(rawContasPagamento) &&
                              rawContasPagamento.some(
                                (c) =>
                                  c.id === extraContaPagamentoOption.value &&
                                  Array.isArray(c.filiais) &&
                                  c.filiais.includes(targetFilialId!),
                              ),
                            )
                            if (!extraBelongs) {
                              setExtraContaPagamentoOption(null)
                            }
                          }

                          setHeaderErrors((prev) => {
                            const copy = { ...prev }
                            delete copy.filial
                            return copy
                          })
                        }}
                        options={filiaisComboboxOptions}
                        placeholder={
                          loadingFiliais
                            ? 'Carregando...'
                            : filiaisComboboxOptions.length === 0
                              ? 'Nenhuma filial encontrada'
                              : 'Selecione a filial'
                        }
                        loading={loadingFiliais}
                        disabled={
                          isSaving ||
                          loadingFiliais ||
                          filiaisComboboxOptions.length === 0 ||
                          isLockedByStatus
                        }
                        hasError={Boolean(headerErrors.filial)}
                        ariaLabel="Filial"
                        onAutoAdvance={() => advanceFromHeader('filial')}
                      />
                      {headerErrors.filial && (
                        <p className="text-[11px] text-red-600 font-medium">
                          {headerErrors.filial}
                        </p>
                      )}
                    </div>

                    {/* 2. Natureza (CHANGE 3) */}
                    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
                      <div className="h-6 flex items-center">
                        <Label
                          htmlFor="header-natureza"
                          className="text-xs font-semibold text-stone-700"
                        >
                          Natureza <span className="text-red-500">*</span>
                        </Label>
                      </div>
                      <Select
                        value={header.natureza}
                        onValueChange={(val: 'Debito' | 'Credito') =>
                          setHeader((prev) => ({ ...prev, natureza: val }))
                        }
                        disabled={isSaving || isLockedByStatus}
                      >
                        <SelectTrigger
                          id="header-natureza"
                          disabled={isSaving || isLockedByStatus}
                          className="min-h-[44px] text-xs bg-white border-stone-200"
                          aria-label="Natureza do Lançamento"
                        >
                          <SelectValue placeholder="Selecione..." />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Debito" className="text-xs font-medium text-rose-700">
                            Débito
                          </SelectItem>
                          <SelectItem
                            value="Credito"
                            className="text-xs font-medium text-emerald-700"
                          >
                            Crédito
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {/* 3. Favorecido */}
                    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
                      <div className="h-6 flex items-center justify-between gap-1">
                        <Label
                          htmlFor="header-favorecido"
                          className="text-xs font-semibold text-stone-700 truncate leading-none"
                        >
                          Favorecido{!isVendasLote && <span className="text-red-500"> *</span>}
                        </Label>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <div className="flex-1 min-w-0">
                          <SimpleCombobox
                            id="header-favorecido"
                            ref={favorecidoRef}
                            value={header.favorecido}
                            onPendingTextChange={(text) => {
                              pendingFavorecidoTextRef.current.header = text
                            }}
                            onChange={(val) => {
                              setHeader((prev) => ({ ...prev, favorecido: val }))
                              setHeaderErrors((prev) => {
                                const copy = { ...prev }
                                delete copy.favorecido
                                return copy
                              })
                              if (val) {
                                fetchFavorecidoFormaPgto(val, 'header')
                              }
                            }}
                            options={combinedFavorecidosOptions}
                            placeholder="Selecione..."
                            loading={loadingFavorecidos}
                            loadingMessage="Buscando..."
                            emptyStateMessage="Nenhum favorecido cadastrado"
                            noResultsMessage="Nenhum favorecido encontrado"
                            searchDebounceMs={300}
                            onSearchChange={handleFavorecidoSearch}
                            onResetSearch={handleFavorecidoResetSearch}
                            disabled={isSaving || isLockedByStatus}
                            hasError={Boolean(headerErrors.favorecido)}
                            ariaLabel="Favorecido ou Fornecedor"
                            onAutoAdvance={() => advanceFromHeader('favorecido')}
                          />
                        </div>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              tabIndex={
                                isLockedByStatus ||
                                (!header.favorecido && !pendingFavorecidoTextRef.current.header)
                                  ? -1
                                  : undefined
                              }
                            >
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                }}
                                onClick={() => {
                                  handleOpenFavorecidoEdit('header', header.favorecido)
                                }}
                                disabled={
                                  isSaving ||
                                  (!header.favorecido &&
                                    !pendingFavorecidoTextRef.current.header) ||
                                  isLockedByStatus
                                }
                                aria-label="Editar favorecido"
                                className="min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Pencil className="w-4 h-4" />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top">Editar favorecido</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span tabIndex={isLockedByStatus ? -1 : undefined}>
                              <Button
                                type="button"
                                variant="outline"
                                size="icon"
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                }}
                                onClick={() => {
                                  handleOpenFavorecidoCreate('header')
                                }}
                                disabled={isSaving || isLockedByStatus}
                                aria-label="Adicionar favorecido"
                                className="min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                              >
                                <Plus className="w-4 h-4 text-primary" />
                              </Button>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top">Adicionar favorecido</TooltipContent>
                        </Tooltip>
                      </div>
                      {headerErrors.favorecido && (
                        <p className="text-[11px] text-red-600 font-medium">
                          {headerErrors.favorecido}
                        </p>
                      )}
                    </div>

                    {/* 4. Quando (Data) - Data Competência */}
                    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
                      <div className="h-6 flex items-center">
                        <Label
                          htmlFor="header-data"
                          className="text-xs font-semibold text-stone-700 whitespace-nowrap"
                        >
                          Competência <span className="text-red-500">*</span>
                        </Label>
                      </div>
                      <Input
                        id="header-data"
                        ref={quandoDataRef}
                        type="text"
                        inputMode="numeric"
                        placeholder="DD/MM/AAAA"
                        value={header.data_display}
                        onChange={(e) => {
                          const masked = formatBRDateMask(e.target.value)
                          const iso = brToIsoDate(masked)
                          setHeader((prev) => ({
                            ...prev,
                            data_display: masked,
                            data: iso || '',
                          }))
                          setHeaderErrors((prev) => {
                            const copy = { ...prev }
                            delete copy.data
                            return copy
                          })
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            advanceFromHeader('quando')
                          }
                        }}
                        onBlur={() => {
                          const val = header.data_display.trim()
                          if (!val) {
                            setHeader((prev) => ({
                              ...prev,
                              data: '',
                              data_display: '',
                            }))
                            return
                          }
                          const iso = brToIsoDate(val)
                          if (!iso) {
                            triggerExpressionError('header_data')
                            setHeader((prev) => ({
                              ...prev,
                              data_display: isoToBRDateShort(prev.data),
                            }))
                          } else {
                            setHeader((prev) => ({
                              ...prev,
                              data: iso,
                              data_display: isoToBRDateShort(iso),
                            }))
                            setHeaderErrors((prev) => {
                              const copy = { ...prev }
                              delete copy.data
                              return copy
                            })
                          }
                        }}
                        disabled={isSaving}
                        className={cn(
                          'min-h-[44px] text-xs bg-white text-left font-mono transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                          expressionErrors['header_data'] &&
                            'border-red-500 ring-2 ring-red-400 animate-shake',
                        )}
                        aria-label="Data Competência"
                      />
                      {headerErrors.data && (
                        <p className="text-[11px] text-red-600 font-medium">{headerErrors.data}</p>
                      )}
                    </div>

                    {/* 5. Forma de Pgto */}
                    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
                      <div className="h-6 flex items-center">
                        <Label
                          htmlFor="header-forma-pgto"
                          className="text-xs font-semibold text-stone-700"
                        >
                          Forma Pgto <span className="text-red-500">*</span>
                        </Label>
                      </div>
                      <SimpleCombobox
                        id="header-forma-pgto"
                        ref={formaPgtoRef}
                        value={header.tipo}
                        onChange={(val) => {
                          userInteractedTipoRef.current = true
                          setHeader((prev) => {
                            // HERANÇA DA CONTA PADRÃO AO ESCOLHER A FORMA (Fábio, 07/12/2026)
                            // Só recalcula quando a conta está vazia ou foi herdada por mim.
                            // Conta escolhida à mão é preservada.
                            const contaAtual = (prev.conta_pagamento || '').trim()
                            const podeHerar = !contaAtual || contaHerdadaRef.current
                            const proximaConta = podeHerar
                              ? resolveContaPadraoParaForma(
                                  prev.filial,
                                  val,
                                  rawFiliais,
                                  rawContasPagamento,
                                  formasPgto,
                                  formasPgtoError,
                                )
                              : prev.conta_pagamento
                            contaHerdadaRef.current = podeHerar && Boolean(proximaConta)
                            return { ...prev, tipo: val, conta_pagamento: proximaConta }
                          })
                          setHeaderErrors((prev) => {
                            const copy = { ...prev }
                            delete copy.tipo
                            return copy
                          })
                        }}
                        options={formasPgtoComboboxOptions}
                        placeholder={
                          loadingFormasPgto
                            ? 'Carregando...'
                            : formasPgtoComboboxOptions.length === 0
                              ? 'Nenhuma forma encontrada'
                              : 'Selecione a forma...'
                        }
                        loading={loadingFormasPgto}
                        loadingMessage="Carregando..."
                        emptyStateMessage="Nenhuma forma cadastrada"
                        errorMessage={
                          formasPgtoError
                            ? 'Não foi possível carregar as formas de pagamento'
                            : undefined
                        }
                        disabled={isSaving || isLockedByStatus}
                        hasError={Boolean(headerErrors.tipo)}
                        ariaLabel="Forma de Pagamento"
                        onAutoAdvance={() => advanceFromHeader('forma')}
                      />
                      {headerErrors.tipo && (
                        <p className="text-[11px] text-red-600 font-medium">{headerErrors.tipo}</p>
                      )}
                    </div>

                    {/* 6. Conta de Pgto */}
                    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
                      <div className="h-6 flex items-center">
                        <Label htmlFor="header-cp" className="text-xs font-semibold text-stone-700">
                          Conta Pgto
                        </Label>
                      </div>
                      <SimpleCombobox
                        id="header-cp"
                        ref={contaPgtoRef}
                        value={header.conta_pagamento}
                        onChange={(val) => {
                          // Escolha manual zera a herança: a conta é do Fábio, não minha
                          contaHerdadaRef.current = false
                          setHeader((prev) => ({ ...prev, conta_pagamento: val }))
                        }}
                        options={filteredContasPagamentoOptions}
                        placeholder="Selecione..."
                        loading={loadingContasPagamento}
                        emptyStateMessage={
                          !header.tipo
                            ? 'Selecione uma forma de pagamento primeiro'
                            : header.filial
                              ? 'Nenhuma conta de pagamento para esta filial'
                              : 'Nenhuma conta compatível com esta forma'
                        }
                        disabled={isSaving || (isLockedByStatus && !isVendasLote)}
                        ariaLabel="Conta de Pagamento"
                        triggerClassName={cn(
                          contaPagamentoMismatch &&
                            'border-amber-500 focus:border-amber-600 focus:ring-amber-400 ring-1 ring-amber-400/40 bg-amber-50/20',
                          isLockedByStatus &&
                            !isVendasLote &&
                            'disabled:cursor-not-allowed disabled:opacity-60',
                        )}
                        onAutoAdvance={() => advanceFromHeader('conta')}
                      />
                    </div>

                    {/* 7. Data Vcto (lote) - EDIT B, C, D - Date input untouched */}
                    <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
                      <div className="h-6 flex items-center gap-1">
                        <Label
                          htmlFor="header-vcto-lote"
                          className="text-xs font-semibold text-stone-700 truncate"
                        >
                          Vcto
                        </Label>
                        {isVctoLoteAuto && (
                          <span
                            className="inline-flex items-center justify-center px-1 py-0.5 rounded text-[9px] font-semibold bg-sky-100 text-sky-800 border border-sky-300 select-none"
                            aria-label="Data calculada automaticamente"
                          >
                            auto
                          </span>
                        )}
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                className="cursor-help text-stone-400 hover:text-stone-600 inline-flex items-center"
                                tabIndex={-1}
                              >
                                <Info className="w-3 h-3" />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[220px] text-xs">
                              Data de vencimento do lote. Para cartão de crédito, é calculada
                              automaticamente com base no vencimento e fechamento do cartão.
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                      <Input
                        id="header-vcto-lote"
                        ref={dataVctoLoteRef}
                        type="text"
                        inputMode="numeric"
                        placeholder={getHeaderVctoPlaceholder()}
                        value={header.vencimento_lote_display}
                        onChange={(e) => {
                          userEditedVctoLoteRef.current = true
                          setIsVctoLoteAuto(false)
                          const masked = formatBRDateMask(e.target.value)
                          const iso = brToIsoDate(masked)
                          setHeader((prev) => ({
                            ...prev,
                            vencimento_lote_display: masked,
                            vencimento_lote: iso || '',
                            ...(iso ? { primeiro_vencimento: iso } : {}),
                          }))
                          setHeaderErrors((prev) => {
                            const copy = { ...prev }
                            delete copy.vencimento_lote
                            if (iso) {
                              delete copy.primeiro_vencimento
                            }
                            return copy
                          })
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            advanceFromHeader('dataVcto')
                          }
                        }}
                        onBlur={() => {
                          const val = header.vencimento_lote_display.trim()
                          if (!val) {
                            setHeader((prev) => ({
                              ...prev,
                              vencimento_lote: '',
                              vencimento_lote_display: '',
                            }))
                            return
                          }
                          const iso = brToIsoDate(val)
                          if (!iso) {
                            triggerExpressionError('header_vcto_lote')
                            setHeader((prev) => ({
                              ...prev,
                              vencimento_lote_display: isoToBRDateShort(prev.vencimento_lote),
                            }))
                          } else {
                            setHeader((prev) => ({
                              ...prev,
                              vencimento: iso,
                              vencimento_lote: iso,
                              vencimento_lote_display: isoToBRDateShort(iso),
                              primeiro_vencimento: iso,
                            }))
                            setHeaderErrors((prev) => {
                              const copy = { ...prev }
                              delete copy.vencimento_lote
                              delete copy.primeiro_vencimento
                              return copy
                            })
                          }
                        }}
                        disabled={isSaving || (isLockedByStatus && !isVendasLote)}
                        className={cn(
                          'min-h-[44px] text-xs bg-white text-left font-mono transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                          (expressionErrors['header_vcto_lote'] || headerErrors.vencimento_lote) &&
                            'border-red-500 ring-2 ring-red-400 animate-shake',
                          isLockedByStatus &&
                            !isVendasLote &&
                            'disabled:cursor-not-allowed disabled:opacity-60',
                        )}
                        aria-label="Data de vencimento do lote"
                      />
                      {headerErrors.vencimento_lote && (
                        <p className="text-[11px] text-red-600 font-medium">
                          {headerErrors.vencimento_lote}
                        </p>
                      )}
                    </div>

                    {/* 8. Recorrência */}
                    <RecorrenciaSelect
                      value={header.recorrencia}
                      onChange={(val) =>
                        setHeader((prev) => ({
                          ...prev,
                          recorrencia: (val || 'Nao se repete') as
                            | 'Nao se repete'
                            | 'Mais de uma vez'
                            | 'Sempre',
                        }))
                      }
                      habilitaRecorrencia={!contaSemRecorrencia && !rateioAtivo}
                      disabled={isSaving || isLockedByStatus || rateioAtivo}
                    />
                    {/* BLOQUEIO RATEIO x PARCELAMENTO (Fábio, 14/11/2026).
                        A rota de rateio NAO conhece parcelamento: recebe
                        `parcelas` que na verdade sao as FILIAIS ({filial,
                        percentual}) e nao tem num_parcelas/parcela_atual/
                        recorrencia. Com rateio ativo, o numero de parcelas era
                        descartado em silencio (1 item, 12 parcelas, 50/50 ->
                        2 lancamentos de uma vez so). Bloqueado ate que o
                        parcelamento-por-filial exista no motor. */}
                    {rateioAtivo && (
                      <p className="text-[11px] text-amber-700 font-medium bg-amber-50 border border-amber-200 rounded px-2 py-1 leading-snug">
                        Rateio ativo: o parcelamento fica bloqueado. O rateio grava um lançamento
                        por filial, sem parcelas. Para parcelar, registre sem rateio (ou um
                        lançamento por filial).
                      </p>
                    )}
                  </div>

                  {/* Row 2: Conditional — ONLY visible when Quando = "Mais de uma vez".
                      13/11/2026: o card dos 3 campos passa a ser renderizado no espaço
                      vazio da lateral. Sem hospedeiro, cai aqui mesmo. */}
                  {header.recorrencia === 'Mais de uma vez' &&
                    (() => {
                      const parcelasCamposCard = (
                        <div className="p-2 bg-white border border-stone-200/80 rounded-lg grid grid-cols-1 sm:grid-cols-2 gap-2 animate-in fade-in duration-150">
                          <div className="space-y-1">
                            <Label
                              htmlFor="header-parcelas"
                              className="text-xs font-semibold text-orange-900"
                            >
                              Nº parcelas <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              id="header-parcelas"
                              type="number"
                              min={2}
                              max={60}
                              value={header.num_parcelas}
                              onChange={(e) => {
                                setHeader((prev) => ({ ...prev, num_parcelas: e.target.value }))
                                setHeaderErrors((prev) => {
                                  const copy = { ...prev }
                                  delete copy.num_parcelas
                                  return copy
                                })
                              }}
                              disabled={isSaving || isLockedByStatus}
                              className={cn(
                                'min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                isLockedByStatus &&
                                  'disabled:cursor-not-allowed disabled:opacity-60',
                              )}
                              aria-label="Número de parcelas"
                            />
                            {headerErrors.num_parcelas && (
                              <p className="text-[11px] text-red-600 font-medium">
                                {headerErrors.num_parcelas}
                              </p>
                            )}
                          </div>

                          <div className="space-y-1">
                            <Label
                              htmlFor="header-venc"
                              className="text-xs font-semibold text-orange-900"
                            >
                              1º vencimento <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              id="header-venc"
                              type="text"
                              inputMode="numeric"
                              placeholder="DD/MM/AA"
                              value={
                                isoToBRDateShort(header.primeiro_vencimento) ||
                                header.primeiro_vencimento
                              }
                              onChange={(e) => {
                                const masked = formatBRDateMask(e.target.value)
                                const iso = brToIsoDate(masked)
                                // 16/12/2026: o 1º vencimento era ignorado — a cascata parte do
                                // Vcto do cabeçalho, e só o Vcto espelhava no 1º vencimento. Os
                                // dois são a mesma data: agora o espelho vale nos dois sentidos.
                                if (iso) {
                                  userEditedVctoLoteRef.current = true
                                  setIsVctoLoteAuto(false)
                                }
                                setHeader((prev) => ({
                                  ...prev,
                                  primeiro_vencimento: iso || masked,
                                  ...(iso
                                    ? {
                                        vencimento: iso,
                                        vencimento_lote: iso,
                                        vencimento_lote_display: isoToBRDateShort(iso),
                                      }
                                    : {}),
                                }))
                                setHeaderErrors((prev) => {
                                  const copy = { ...prev }
                                  delete copy.primeiro_vencimento
                                  return copy
                                })
                              }}
                              onBlur={() => {
                                const val = (header.primeiro_vencimento || '').trim()
                                if (!val) return
                                const iso =
                                  brToIsoDate(val) ||
                                  (val.match(/^\d{4}-\d{2}-\d{2}$/) ? val : null)
                                if (iso) {
                                  setHeader((prev) => ({ ...prev, primeiro_vencimento: iso }))
                                }
                              }}
                              disabled={isSaving || isLockedByStatus}
                              className={cn(
                                'min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                isLockedByStatus &&
                                  'disabled:cursor-not-allowed disabled:opacity-60',
                              )}
                              aria-label="Data do primeiro vencimento"
                            />
                            {headerErrors.primeiro_vencimento && (
                              <p className="text-[11px] text-red-600 font-medium">
                                {headerErrors.primeiro_vencimento}
                              </p>
                            )}
                          </div>

                          <div className="space-y-1 col-span-1 sm:col-span-2">
                            <Label
                              htmlFor="header-intervalo"
                              className="text-xs font-semibold text-orange-900"
                            >
                              Intervalo (dias) <span className="text-red-500">*</span>
                            </Label>
                            <Input
                              id="header-intervalo"
                              type="number"
                              min={1}
                              value={header.intervalo_dias}
                              onChange={(e) => {
                                setHeader((prev) => ({ ...prev, intervalo_dias: e.target.value }))
                                setHeaderErrors((prev) => {
                                  const copy = { ...prev }
                                  delete copy.intervalo_dias
                                  return copy
                                })
                              }}
                              disabled={isSaving || isLockedByStatus}
                              className={cn(
                                'min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                isLockedByStatus &&
                                  'disabled:cursor-not-allowed disabled:opacity-60',
                              )}
                              aria-label="Intervalo em dias entre parcelas"
                            />
                            {headerErrors.intervalo_dias && (
                              <p className="text-[11px] text-red-600 font-medium">
                                {headerErrors.intervalo_dias}
                              </p>
                            )}
                          </div>
                        </div>
                      )
                      return parcelasCamposHost
                        ? ReactDOM.createPortal(parcelasCamposCard, parcelasCamposHost)
                        : parcelasCamposCard
                    })()}
                </div>

                {/* Block 2: Conferência — renderizado no vazio da lateral quando o
                    hospedeiro existe; sem hospedeiro, cai no lugar original. */}
                {(() => {
                  const conferenciaCard = (
                    <div className="bg-white border border-stone-200/80 rounded-lg p-2 space-y-2">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-stone-600 flex items-center justify-between gap-2">
                        <span>Conferência</span>
                        {/* CHAVE DO XML dentro do quadro Conferência (Fábio, 15/11/2026).
                            Antes ela vivia numa faixa própria acima do formulário, gastando
                            uma linha inteira. Aqui ela ocupa o canto do cabeçalho do painel:
                            mesmo lugar lógico (conferência do XML), zero altura extra.
                            Legenda só no tooltip. */}
                        {(draftSummary?.chave_acesso || chaveAcessoLote) && (
                          <span className="flex items-center gap-1 min-w-0 normal-case tracking-normal font-normal">
                            <span
                              className="font-mono text-[9px] text-stone-400 truncate max-w-[150px] cursor-help select-all"
                              title={`Chave de acesso do XML: ${draftSummary?.chave_acesso || chaveAcessoLote || ''}`}
                            >
                              {draftSummary?.chave_acesso || chaveAcessoLote}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const v = String(
                                  draftSummary?.chave_acesso || chaveAcessoLote || '',
                                ).trim()
                                if (!v) return
                                void navigator.clipboard.writeText(v)
                                toast({
                                  title: 'Chave copiada',
                                  description:
                                    'Chave de acesso copiada para a área de transferência',
                                })
                              }}
                              aria-label="Copiar chave de acesso"
                              className="shrink-0 p-0.5 text-stone-400 hover:text-stone-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-stone-400 rounded cursor-pointer transition-colors"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
                        {/* 1. Nº NF */}
                        <div className="space-y-1">
                          <div className="h-6 flex items-center">
                            <Label
                              htmlFor="header-doc"
                              className="text-xs font-semibold text-stone-700"
                            >
                              Nº NF
                            </Label>
                          </div>
                          <Input
                            id="header-doc"
                            type="text"
                            maxLength={100}
                            placeholder="Ex: 45281"
                            value={header.documento}
                            onChange={(e) =>
                              setHeader((prev) => ({ ...prev, documento: e.target.value }))
                            }
                            disabled={isSaving}
                            className="min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                            aria-label="Número do documento ou nota fiscal"
                          />
                        </div>

                        {/* 2. NF Assinada */}
                        <div className="space-y-1">
                          <div className="h-[18px]" />
                          <div className="flex items-center space-x-2 min-h-[44px] sm:px-1">
                            <Checkbox
                              id="header-nf-assinada"
                              checked={header.nf_assinada}
                              onCheckedChange={(checked) => {
                                const isChecked = Boolean(checked)
                                setHeader((prev) => ({
                                  ...prev,
                                  nf_assinada: isChecked,
                                  conferente_id: isChecked ? prev.conferente_id : '',
                                }))
                              }}
                              disabled={isSaving}
                              aria-label="NF Assinada"
                            />
                            <Label
                              htmlFor="header-nf-assinada"
                              className="text-xs font-medium cursor-pointer select-none text-stone-700 whitespace-nowrap"
                            >
                              NF Assinada
                            </Label>
                          </div>
                        </div>

                        {/* 3. Conferente */}
                        <div className="space-y-1">
                          <div className="h-6 flex items-center">
                            <Label
                              htmlFor="header-conferente"
                              className="text-xs font-semibold text-stone-700"
                            >
                              Conferente
                            </Label>
                          </div>
                          <SimpleCombobox
                            id="header-conferente"
                            ref={conferenteRef}
                            value={header.conferente_id}
                            onChange={(val) =>
                              setHeader((prev) => ({ ...prev, conferente_id: val }))
                            }
                            options={combinedConferentesOptions}
                            placeholder="Selecione..."
                            loading={loadingConferentes}
                            loadingMessage="Carregando..."
                            emptyStateMessage="Nenhum conferente cadastrado"
                            noResultsMessage="Nenhum conferente encontrado"
                            disabled={isSaving || !header.nf_assinada}
                            ariaLabel="Conferente responsável"
                            onAutoAdvance={() => advanceFromHeader('conferente')}
                          />
                        </div>

                        {/* 4. Código de Barras */}
                        <div className="space-y-1 col-span-1 sm:col-span-2">
                          <div className="h-6 flex items-center">
                            <Label
                              htmlFor="header-codigo-barras"
                              className="text-xs font-semibold text-stone-700 whitespace-nowrap truncate"
                            >
                              Código de Barras
                            </Label>
                          </div>
                          <Input
                            id="header-codigo-barras"
                            type="text"
                            inputMode="numeric"
                            maxLength={60}
                            placeholder="Dígitos do código de barras"
                            value={header.codigo_barras}
                            onChange={(e) => {
                              const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 60)
                              setHeader((prev) => ({ ...prev, codigo_barras: digitsOnly }))
                            }}
                            disabled={isSaving || isLockedByStatus}
                            className={cn(
                              'min-h-[44px] text-xs bg-white font-mono placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                              isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
                            )}
                            aria-label="Dígitos do código de barras"
                          />
                        </div>

                        {/* 5. Upload de Print (Ctrl+V, drag & drop, clique) */}
                        <div className="space-y-1 col-span-1 sm:col-span-2">
                          <div className="h-6 flex items-center justify-between">
                            <Label
                              htmlFor="header-print-file"
                              className="text-xs font-semibold text-stone-700 whitespace-nowrap"
                            >
                              Print (Ctrl+V)
                            </Label>
                            {printFile && (
                              <span className="text-[10px] text-stone-500 truncate max-w-[140px]">
                                {printFile.name}
                              </span>
                            )}
                          </div>
                          <input
                            id="header-print-file"
                            ref={printFileInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0]
                              if (file) {
                                validateAndSetPrintFile(file)
                              }
                            }}
                          />
                          <div
                            tabIndex={0}
                            role="region"
                            aria-label="Área de upload de print: cole com Ctrl+V, arraste ou clique para selecionar"
                            onPaste={handlePrintPaste}
                            onDrop={handlePrintDrop}
                            onDragOver={handlePrintDragOver}
                            onClick={() => {
                              if (!printFile && !isSaving) {
                                printFileInputRef.current?.click()
                              }
                            }}
                            className={cn(
                              'min-h-[44px] px-3 py-1.5 rounded-md border border-dashed text-xs flex items-center justify-between transition-colors outline-hidden focus-visible:ring-2 focus-visible:ring-stone-400 bg-white',
                              printError
                                ? 'border-red-400 bg-red-50/30'
                                : printFile
                                  ? 'border-stone-300 bg-stone-50'
                                  : 'border-stone-300 hover:border-stone-400 cursor-pointer',
                            )}
                          >
                            {printPreview ? (
                              <div className="flex items-center gap-2.5 w-full">
                                <img
                                  src={printPreview}
                                  alt="Preview do print"
                                  className="w-8 h-8 rounded object-cover border border-stone-200 shrink-0 bg-stone-100"
                                />
                                <div className="flex-1 min-w-0">
                                  <p className="text-[11px] font-medium text-stone-800 truncate">
                                    {printFile?.name || 'imagem.png'}
                                  </p>
                                  <p className="text-[10px] text-stone-500">
                                    {printFile ? `${(printFile.size / 1024).toFixed(0)} KB` : ''}
                                  </p>
                                </div>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={isSaving}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleRemovePrint()
                                  }}
                                  aria-label="Remover print"
                                  className="w-11 h-11 min-w-[44px] min-h-[44px] text-stone-500 hover:text-red-600 hover:bg-stone-100 shrink-0"
                                >
                                  <X className="w-4 h-4" />
                                </Button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 text-muted-foreground/45 dark:text-muted-foreground/40 text-xs w-full justify-center">
                                <ImageIcon className="w-4 h-4 text-stone-400 shrink-0" />
                                <span className="truncate">Cole imagem (Ctrl+V) ou clique</span>
                              </div>
                            )}
                          </div>
                          {printError && (
                            <p className="text-[11px] text-red-600 font-medium">{printError}</p>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                  return conferenciaHost
                    ? ReactDOM.createPortal(conferenciaCard, conferenciaHost)
                    : conferenciaCard
                })()}
              </div>

              {/* ===================== GRID SECTION ===================== */}
              <div className="space-y-3 relative">
                {isSaving && (
                  <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] z-10 flex items-center justify-center rounded-lg">
                    <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-lg shadow border border-stone-200 text-stone-700 text-sm font-medium">
                      <Loader2 className="w-5 h-5 animate-spin text-primary" />
                      <span>Salvando lançamentos...</span>
                    </div>
                  </div>
                )}

                <div className="border border-stone-200 rounded-lg overflow-x-auto shadow-xs max-h-[76vh]">
                  <TooltipProvider>
                    <Table className="w-full min-w-[940px] text-xs">
                      {precisaPaginacao && (
                        <div className="flex items-center justify-between gap-2 px-2 py-1.5 bg-stone-50 border-b border-stone-200 text-[11px]">
                          <span className="text-stone-600">
                            {parcelasDisponiveis.length} parcelas · página {paginaParcelas} de{' '}
                            {totalPaginasParcelas} ·{' '}
                            <span className="font-mono">
                              {parcelasDisponiveis[(paginaParcelas - 1) * PARCELAS_POR_PAGINA] ??
                                ''}
                              –
                              {parcelasDisponiveis[
                                Math.min(
                                  paginaParcelas * PARCELAS_POR_PAGINA - 1,
                                  parcelasDisponiveis.length - 1,
                                )
                              ] ?? ''}
                            </span>
                          </span>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                              onClick={() => setPaginaParcelas((p) => Math.max(1, p - 1))}
                              disabled={paginaParcelas <= 1}
                            >
                              Anterior
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-6 px-2 text-[11px]"
                              onClick={() =>
                                setPaginaParcelas((p) => Math.min(totalPaginasParcelas, p + 1))
                              }
                              disabled={paginaParcelas >= totalPaginasParcelas}
                            >
                              Próxima
                            </Button>
                          </div>
                        </div>
                      )}
                      <TableHeader className="bg-stone-100/75 sticky top-0 z-20 shadow-xs">
                        <TableRow>
                          {/* 1. Item: w-[280px] min-w-[240px] */}
                          <TableHead
                            scope="col"
                            className="w-[280px] min-w-[240px] px-2 py-1.5 font-semibold text-stone-800"
                          >
                            Item <span className="text-red-500">*</span>
                          </TableHead>
                          {/* Favorecido por linha (opcional quando Múltiplos) */}
                          {favorecidoMode === 'multiplos' && (
                            <TableHead
                              scope="col"
                              className="min-w-[240px] px-2 py-1.5 font-semibold text-stone-800"
                            >
                              Favorecido
                            </TableHead>
                          )}
                          {/* 2. Secao: largura fixa ~w-[170px] min-w-[160px] */}
                          <TableHead
                            scope="col"
                            className="w-[170px] min-w-[160px] px-2 py-1.5 font-semibold text-stone-800"
                          >
                            Secao
                          </TableHead>
                          {/* 3. Unid: min-width 80px */}
                          <TableHead
                            scope="col"
                            className="w-[90px] min-w-[80px] px-2 py-1.5 font-semibold text-stone-800"
                          >
                            Unid
                          </TableHead>
                          {/* Parcela: identifica a ocorrência e casa os itens. */}
                          <TableHead
                            scope="col"
                            className="w-[62px] min-w-[62px] px-1 py-1.5 font-semibold text-stone-800 text-center"
                          >
                            Parc.
                          </TableHead>
                          {/* 4. Qtd: OCULTA (Fábio, 14/11/2026) — sempre 1, sem função
                              no lançamento manual. A coluna segue no <colgroup> para não
                              desalinhar a grade; só o cabeçalho e a célula somem. */}
                          {/* 5. Qtd/Peso: min-width 110px — a GRANDEZA da linha
                              (Kg, Unid, Cx, L…). Vem do XML na importação e é livre
                              na edição manual. É o divisor do $ Unit. */}
                          <TableHead
                            scope="col"
                            className="w-[110px] min-w-[110px] px-2 py-1.5 font-semibold text-stone-800 text-right"
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="cursor-help underline decoration-dotted decoration-stone-400 underline-offset-2 whitespace-nowrap">
                                  Qtd/Peso
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">
                                Quantidade na grandeza da linha (Kg, Unid, Cx, L). Vem do XML na
                                importação de NF-e e é livre na edição manual.
                              </TooltipContent>
                            </Tooltip>
                          </TableHead>
                          {/* 6. $ Total (input): largura fixa ~135px */}
                          <TableHead
                            scope="col"
                            className="w-[135px] min-w-[135px] px-2 py-1.5 font-semibold text-stone-800 text-right"
                          >
                            Valor <span className="text-red-500">*</span>
                          </TableHead>
                          {/* 7. $/Kg (calculated): largura fixa ~117px */}
                          <TableHead
                            scope="col"
                            className="w-[117px] min-w-[117px] px-2 py-1.5 font-semibold text-stone-800 text-right"
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="cursor-help underline decoration-dotted decoration-stone-400 underline-offset-2 whitespace-nowrap">
                                  $ Unit.
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">
                                Valor unitário — $ Total dividido pela Qtd/Peso da linha
                              </TooltipContent>
                            </Tooltip>
                          </TableHead>
                          {/* 8. Custo Médio (indicador, 13/11/2026): referência do item
                              ou do mês da conta. Não é input — só sinaliza quando o
                              valor digitado sai da régua adaptativa. */}
                          <TableHead
                            scope="col"
                            className="w-[92px] min-w-[92px] px-1 py-1.5 font-semibold text-stone-800 text-right"
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="cursor-help underline decoration-dotted decoration-stone-400 underline-offset-2 whitespace-nowrap">
                                  Custo Médio
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="max-w-xs">
                                Referência do item (R$/kg, compras dos últimos 4 meses) ou da conta
                                (R$/mês, mediana de 6 meses). Aparece só em conta com &quot;Apura
                                custo médio&quot; ligado no Plano de Contas.
                              </TooltipContent>
                            </Tooltip>
                          </TableHead>
                          {/* 9. Histórico / Descricao: largura base ~286px min-w-[180px], flexível sem teto (+30px herdados da coluna Gera XML removida) */}
                          <TableHead
                            scope="col"
                            className="w-[256px] min-w-[180px] px-2 py-1.5 font-semibold text-stone-800"
                          >
                            Descrição
                          </TableHead>
                          {/* 10. Ações (Duplicar, Gera XML, Remover): min 192px */}
                          <TableHead
                            scope="col"
                            className="w-[192px] min-w-[192px] px-1 py-1.5 text-center font-semibold text-stone-800"
                          >
                            <span className="sr-only">Ações</span>
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {linesVisiveis.map((line, idx) => {
                          const errs = lineErrors[line.id] || {}
                          // ITEM EFETIVO DA LINHA (10/12/2026).
                          //
                          // A conta pode apontar para o insumo/produto e a linha
                          // estar sem `sku`/`produto` gravado — foi o que aconteceu
                          // com as 2 linhas deste lote. Sem o item o motor de custo
                          // crava "sem item" e o estoque fica sem o que baixar.
                          // Aqui o item é derivado da CONTA (fonte da verdade do
                          // Tronco), sem gravar nada de volta no estado da linha.
                          const itemEfetivo = line.sku
                            ? { id: line.sku, tipo: 'sku' as const }
                            : line.produto
                              ? { id: line.produto, tipo: 'produto' as const }
                              : itemDaConta(line.conta)
                          const contaEfetiva = line.conta
                          const selectedItemInfo = line.conta
                            ? planoContasMap.get(line.conta)
                            : null
                          const secaoNome = selectedItemInfo?.secao || ''
                          const linePlanoConfig = getLinePlanoContasConfig(
                            line.favorecido,
                            line.conta,
                            Boolean(line.conta_aprendida),
                          )

                          return (
                            <TableRow key={line.id} className="hover:bg-stone-50/50">
                              {/* 1. Item */}
                              <TableCell
                                style={{ position: 'relative', overflow: 'visible' }}
                                className="align-top px-2 py-1.5 w-[280px] min-w-[240px]"
                              >
                                <SimpleCombobox
                                  ref={(el) => setGridRef(`${line.id}_item`, el)}
                                  value={line.conta}
                                  onChange={(val) => updateLineField(line.id, 'conta', val)}
                                  options={linePlanoConfig.options}
                                  placeholder="Selecionar item..."
                                  loading={loadingPlanoContas}
                                  loadingMessage="Buscando itens..."
                                  emptyStateMessage={linePlanoConfig.emptyMessage}
                                  noResultsMessage="Nenhuma conta encontrada"
                                  disabled={isSaving}
                                  compact={true}
                                  hasError={Boolean(errs.conta)}
                                  ariaLabel={`Item da linha ${idx + 1}`}
                                  onAutoAdvance={() => advanceGridField(line.id, 'item')}
                                  gridColumnWidth={true}
                                  isGridLine={true}
                                />
                                {linePlanoConfig.isFilteredOut && (
                                  <p className="text-[10px] text-amber-700 mt-1 font-medium bg-amber-50 px-1 py-0.5 rounded border border-amber-200">
                                    Aviso: conta não vinculada ao favorecido selecionado
                                  </p>
                                )}
                                {errs.conta && (
                                  <p className="text-[10px] text-red-600 mt-1 font-medium">
                                    {errs.conta}
                                  </p>
                                )}
                              </TableCell>

                              {/* Favorecido por linha (opcional quando Múltiplos) */}
                              {favorecidoMode === 'multiplos' && (
                                <TableCell
                                  style={{ position: 'relative', overflow: 'visible' }}
                                  className="align-top px-2 py-1.5 min-w-[240px]"
                                >
                                  <div className="flex items-center gap-1">
                                    <div className="flex-1 min-w-0">
                                      <SimpleCombobox
                                        ref={(el) => setGridRef(`${line.id}_favorecido`, el)}
                                        value={line.favorecido || ''}
                                        onPendingTextChange={(text) => {
                                          if (text) {
                                            pendingFavorecidoTextRef.current.lines.set(
                                              line.id,
                                              text,
                                            )
                                          } else {
                                            pendingFavorecidoTextRef.current.lines.delete(line.id)
                                          }
                                        }}
                                        onChange={(val) => {
                                          updateLineField(line.id, 'favorecido', val)
                                          if (val) {
                                            fetchFavorecidoFormaPgto(val, { lineId: line.id })
                                          }
                                        }}
                                        options={combinedLineFavorecidosOptions}
                                        placeholder="Favorecido (opcional)"
                                        loading={loadingFavorecidos}
                                        loadingMessage="Buscando..."
                                        emptyStateMessage="Nenhum favorecido cadastrado"
                                        noResultsMessage="Nenhum favorecido encontrado"
                                        searchDebounceMs={300}
                                        onSearchChange={handleFavorecidoSearch}
                                        onResetSearch={handleFavorecidoResetSearch}
                                        disabled={isSaving || isLockedByStatus}
                                        compact={true}
                                        clearable={true}
                                        ariaLabel={`Favorecido da linha ${idx + 1}`}
                                        onAutoAdvance={() =>
                                          advanceGridField(line.id, 'favorecido')
                                        }
                                        gridColumnWidth={true}
                                        isGridLine={true}
                                        autoOpenOnFocus={false}
                                      />
                                    </div>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span tabIndex={isLockedByStatus ? -1 : undefined}>
                                          <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            onMouseDown={(e) => {
                                              e.preventDefault()
                                            }}
                                            onClick={() => {
                                              handleOpenFavorecidoCreate(line.id)
                                            }}
                                            disabled={isSaving || isLockedByStatus}
                                            aria-label="Adicionar favorecido"
                                            className="min-h-[44px] min-w-[44px] h-9 w-9 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                                          >
                                            <Plus className="w-3.5 h-3.5 text-primary" />
                                          </Button>
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent side="top">
                                        Adicionar favorecido
                                      </TooltipContent>
                                    </Tooltip>
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span
                                          tabIndex={
                                            isLockedByStatus ||
                                            (!line.favorecido &&
                                              !pendingFavorecidoTextRef.current.lines.get(line.id))
                                              ? -1
                                              : undefined
                                          }
                                        >
                                          <Button
                                            type="button"
                                            variant="outline"
                                            size="icon"
                                            onMouseDown={(e) => {
                                              e.preventDefault()
                                            }}
                                            onClick={() => {
                                              handleOpenFavorecidoEdit(
                                                line.id,
                                                line.favorecido || '',
                                              )
                                            }}
                                            disabled={
                                              isSaving ||
                                              (!line.favorecido &&
                                                !pendingFavorecidoTextRef.current.lines.get(
                                                  line.id,
                                                )) ||
                                              isLockedByStatus
                                            }
                                            aria-label="Editar favorecido"
                                            className="min-h-[44px] min-w-[44px] h-9 w-9 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                                          >
                                            <Pencil className="w-3.5 h-3.5" />
                                          </Button>
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent side="top">Editar favorecido</TooltipContent>
                                    </Tooltip>
                                  </div>
                                </TableCell>
                              )}

                              {/* 2. Secao (Read-only parent level name): largura fixa ~w-[170px] min-w-[160px] */}
                              <TableCell className="align-middle px-2 py-1.5 w-[170px] min-w-[160px]">
                                {loadingPlanoContas ? (
                                  <Skeleton className="h-6 w-full rounded bg-stone-200" />
                                ) : secaoNome ? (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <div className="w-[154px] truncate text-xs text-stone-700 font-medium cursor-default">
                                        {secaoNome}
                                      </div>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <p className="text-xs">{secaoNome}</p>
                                    </TooltipContent>
                                  </Tooltip>
                                ) : (
                                  <span className="text-stone-400 font-mono text-xs select-none">
                                    —
                                  </span>
                                )}
                              </TableCell>

                              {/* 3. Unid: min-w 80px */}
                              <TableCell
                                style={{ position: 'relative', overflow: 'visible' }}
                                className="align-top px-2 py-1.5 w-[90px] min-w-[80px]"
                              >
                                <SimpleCombobox
                                  ref={(el) => setGridRef(`${line.id}_unid`, el)}
                                  value={line.unidade_medida}
                                  onChange={(val) =>
                                    updateLineField(line.id, 'unidade_medida', val)
                                  }
                                  options={unidadesMedidaOptions}
                                  placeholder="Unid"
                                  loading={loadingUnidadesMedida}
                                  loadingMessage="..."
                                  emptyStateMessage="Nenhuma unid"
                                  noResultsMessage="Não encontrada"
                                  disabled={isSaving || isLockedByStatus}
                                  compact={true}
                                  ariaLabel="Unidade de Medida"
                                  onAutoAdvance={() => advanceGridField(line.id, 'unid')}
                                  gridColumnWidth={true}
                                  isGridLine={true}
                                />
                              </TableCell>

                              {/* 3.5 Parcela: mostra o índice da ocorrência e,
                                  quando liquidada, marca o par inteiro. */}
                              <TableCell className="align-top px-1 py-1.5 text-center w-[62px] min-w-[62px]">
                                {typeof line.parcelaAtual === 'number' && line.parcelaAtual > 0 ? (
                                  <div className="flex flex-col items-center justify-center h-9">
                                    <span
                                      className={cn(
                                        'text-[11px] font-mono font-semibold leading-none',
                                        line.parcelaLiquidada
                                          ? 'text-emerald-700'
                                          : 'text-stone-600',
                                      )}
                                      title={
                                        line.parcelaLiquidada
                                          ? 'Parcela liquidada — travada'
                                          : 'Parcela em aberto'
                                      }
                                    >
                                      {line.parcelaAtual}
                                      {line.numParcelas ? `/${line.numParcelas}` : ''}
                                    </span>
                                    {line.parcelaLiquidada && (
                                      <Lock className="w-2.5 h-2.5 text-emerald-700 mt-0.5" />
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-stone-300 text-xs">—</span>
                                )}
                              </TableCell>

                              {/* 4. Qtd: OCULTA (Fábio, 14/11/2026).
                                  Sempre 1 — não tem função no lançamento manual e o
                                  digitador podia pôr "12" sem querer, mudando o custo
                                  médio do item. Mantida no DOM (hidden) para preservar
                                  o alinhamento das colunas e a ordem de tabulação. */}
                              <TableCell className="hidden align-top px-2 py-1.5 text-right w-[55px] min-w-[55px]">
                                <Input
                                  ref={(el) => setGridRef(`${line.id}_qtd`, el)}
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="1"
                                  value={line.qtd}
                                  onChange={(e) => {
                                    // Qtd é sempre 1 (Fábio, 14/11/2026). O campo
                                    // está oculto; nenhuma digitação pode alterá-lo.
                                    void e
                                    updateLineField(line.id, 'qtd', '1')
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault()
                                      advanceGridField(line.id, 'qtd')
                                    } else {
                                      handleLineKeyDown(e, idx, false)
                                    }
                                  }}
                                  disabled={isSaving || isLockedByStatus}
                                  className={cn(
                                    'text-right h-9 text-xs font-mono w-full px-2 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                    isLockedByStatus &&
                                      'disabled:cursor-not-allowed disabled:opacity-60',
                                  )}
                                  aria-label="Quantidade"
                                />
                              </TableCell>

                              {/* 5. Peso: min-w 110px */}
                              <TableCell className="align-top px-2 py-1.5 text-right w-[110px] min-w-[110px]">
                                <Input
                                  ref={(el) => setGridRef(`${line.id}_peso`, el)}
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="0,000"
                                  value={line.peso_total}
                                  onChange={(e) => {
                                    if (linhaTravadaPorParcela(line)) return
                                    updateLineField(line.id, 'peso_total', e.target.value)
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault()
                                      evaluatePeso(line.id)
                                      advanceGridField(line.id, 'peso')
                                    } else {
                                      handlePesoKeyDown(e, line.id, idx)
                                    }
                                  }}
                                  onBlur={() => handlePesoBlur(line.id)}
                                  disabled={
                                    isSaving || isLockedByStatus || linhaTravadaPorParcela(line)
                                  }
                                  className={cn(
                                    'text-right h-9 text-xs font-mono w-full px-2 transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                    expressionErrors[`${line.id}_peso`] &&
                                      'border-red-500 ring-2 ring-red-400 animate-shake',
                                    isLockedByStatus &&
                                      'disabled:cursor-not-allowed disabled:opacity-60',
                                  )}
                                  title="Quantidade que entra no estoque, na unidade da coluna Unid. O FC Compras não converte nada — informe exatamente o número que deve ser estocado."
                                  aria-label="Quantidade digitada — entra no estoque exatamente como informada"
                                />
                                {/* ESPELHO (Fábio, 15/11/2026) — mostra o equivalente na
                                    unidade de CONSUMO do item. Serve para o usuário que tem o
                                    hábito antigo (digitava em kg) perceber na hora quando o
                                    número está na grandeza errada, sem precisar de treinamento.
                                    Só aparece quando a unidade da linha difere da de consumo. */}
                                {(() => {
                                  // O FCCE e a unidade de consumo vivem no SKU, não
                                  // na conta. O map do plano só tem origem_id.
                                  const contaItem = planoContasMap.get(line.conta) as
                                    | { origem_id?: string | null; origem_tipo?: string }
                                    | undefined
                                  const skuInfo =
                                    contaItem?.origem_id &&
                                    String(contaItem.origem_tipo || '') === 'insumo'
                                      ? skuEspelhoRef.current.get(String(contaItem.origem_id))
                                      : undefined
                                  const fcce =
                                    typeof skuInfo?.fator_conversao_compra === 'number' &&
                                    skuInfo.fator_conversao_compra > 0
                                      ? skuInfo.fator_conversao_compra
                                      : 0
                                  // OPÇÃO A (Fábio, 15/11/2026): o Qtd/Peso é SEMPRE
                                  // em unidades de compra. O FCCE é aplicado sempre e
                                  // o espelho mostra o peso real. Não existe mais
                                  // "converter só quando a unidade difere" — a coluna
                                  // Unid deixou de ser a grandeza do número.
                                  // E4 (Fábio, 17/11/2026): LEGENDA DO FC COMPRAS.
                                  //
                                  // Abaixo do Qtd/Peso mostra o CONTEÚDO CRU do campo
                                  // `fator_conversao_compra` — sem conversão, sem
                                  // cálculo, sem multiplicar nada. É só o número que
                                  // está no cadastro do insumo, para o usuário saber
                                  // que existe um fator de referência.
                                  //
                                  // Antes aqui havia "= 25,000 KG" (peso x fator), que
                                  // sugeria conversão e assustava.
                                  // E4 (Fábio, 17/11/2026): LEGENDA DO FC COMPRAS.
                                  // Mostra o CONTEÚDO CRU do campo — sem conversão,
                                  // sem cálculo, sem multiplicar nada.
                                  const fcCru =
                                    typeof skuInfo?.fator_conversao_compra === 'number'
                                      ? skuInfo.fator_conversao_compra
                                      : null
                                  const mostrarLegendaFc =
                                    fcCru !== null && fcCru !== 0 && fcCru !== 1
                                  void skuInfo
                                  // E4: mostra o FC Compras CRU quando ele existe e não
                                  // é 0 nem 1. Nada é multiplicado.
                                  // E4 (Fábio, 17/11/2026): LEGENDA DO FC COMPRAS.
                                  //
                                  // Abaixo do Qtd/Peso mostra o CONTEÚDO CRU do campo
                                  // `fator_conversao_compra` do cadastro do insumo —
                                  // sem conversão, sem cálculo, sem multiplicar nada.
                                  //
                                  // Antes aqui havia "= 25,000 KG" (peso × fator), que
                                  // sugeria que o sistema converteria.
                                  if (!fcce || fcce === 1) return null
                                  return (
                                    <p className="text-[10px] text-muted-foreground font-medium text-right mt-0.5 whitespace-nowrap">
                                      FC {fcce}
                                    </p>
                                  )
                                })()}
                              </TableCell>

                              {/* 6. $ Total (input): largura fixa ~135px */}
                              <TableCell className="align-top px-2 py-1.5 text-right w-[135px] min-w-[135px]">
                                <Input
                                  ref={(el) => setGridRef(`${line.id}_valor_total`, el)}
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="R$ 0,00"
                                  value={line.valor_total}
                                  onChange={(e) => {
                                    if (linhaTravadaPorParcela(line)) return
                                    updateLineField(line.id, 'valor_total', e.target.value)
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault()
                                      evaluateValorTotal(line.id)
                                      advanceGridField(line.id, 'valor_total')
                                    } else {
                                      handleValorTotalKeyDown(e, line.id, idx)
                                    }
                                  }}
                                  onBlur={() => handleValorTotalBlur(line.id)}
                                  disabled={
                                    isSaving || isLockedByStatus || linhaTravadaPorParcela(line)
                                  }
                                  className={cn(
                                    'text-right h-9 text-xs font-mono w-full px-2 transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                    errs.valor_total && 'border-red-500 focus:ring-red-400',
                                    expressionErrors[`${line.id}_valor_total`] &&
                                      'border-red-500 ring-2 ring-red-400 animate-shake',
                                    isLockedByStatus &&
                                      'disabled:cursor-not-allowed disabled:opacity-60',
                                  )}
                                  aria-label="Valor total pago em reais"
                                />
                                {errs.valor_total && (
                                  <p className="text-[10px] text-red-600 font-medium whitespace-normal text-right mt-1">
                                    {errs.valor_total}
                                  </p>
                                )}
                              </TableCell>

                              {/* 7. $/Kg (calculated): largura fixa ~117px */}
                              <TableCell className="align-top px-2 py-1.5 text-right font-mono font-medium w-[117px] min-w-[117px]">
                                <div
                                  tabIndex={-1}
                                  className="h-9 flex items-center justify-end pr-1 outline-none whitespace-nowrap"
                                  aria-label="Valor unitário calculado"
                                >
                                  {(() => {
                                    // E3 (Fábio, 17/11/2026): o FCCE NÃO entra
                                    // no $ Unit. Antes a quantidade era
                                    // multiplicada pelo fator e 5 Bag-In-Box a
                                    // R$ 89,00 mostravam R$ 3,56 (89÷25) em vez
                                    // de R$ 17,80 (89÷5).
                                    // (histórico: "$ UNIT PELA QUANTIDADE
                                    //  CONVERTIDA — opção A, 15/11/2026")
                                    // O Qtd/Peso está em UNIDADES; o preço por
                                    // unidade de consumo é
                                    //   valor ÷ (qtd × FCCE)
                                    // Ex.: 1,99 ÷ (1 × 0,04) = R$ 49,75/kg.
                                    // Sem FCCE (ou FCCE = 1), é valor ÷ qtd —
                                    // o comportamento antigo.
                                    const infoSku = planoContasMap.get(line.conta) as
                                      | { origem_id?: string | null; origem_tipo?: string }
                                      | undefined
                                    const sk = infoSku?.origem_id
                                      ? skuEspelhoRef.current.get(String(infoSku.origem_id))
                                      : undefined
                                    const f =
                                      typeof sk?.fator_conversao_compra === 'number' &&
                                      sk.fator_conversao_compra > 0
                                        ? sk.fator_conversao_compra
                                        : 1
                                    // E3 (Fábio, 17/11/2026): FCCE fora do $ Unit.
                                    // Antes a quantidade era multiplicada pelo
                                    // fator e 5 Bag-In-Box a R$ 89,00 davam
                                    // R$ 3,56 (89÷25) em vez de R$ 17,80 (89÷5).
                                    void f
                                    const qtdUn =
                                      typeof line.peso_total_num === 'number'
                                        ? line.peso_total_num
                                        : 0
                                    const formatted = getFormattedValorKg(
                                      line.valor_total_num,
                                      qtdUn,
                                      line.qtd,
                                    )
                                    if (formatted !== '—') {
                                      return (
                                        <span className="text-stone-900 font-semibold whitespace-nowrap">
                                          {formatted}
                                        </span>
                                      )
                                    }
                                    return (
                                      <span className="text-stone-400 whitespace-nowrap">—</span>
                                    )
                                  })()}
                                </div>
                              </TableCell>

                              {/* 8. Custo Médio (indicador): só lê o que o servidor calculou.
                                  Habilitado quando a conta marcada tem apura_custo_medio. */}
                              <TableCell className="align-top px-1 py-1.5 text-right w-[92px] min-w-[92px]">
                                <div className="h-9 flex items-center justify-end">
                                  <CustoMedioCell
                                    contaId={line.conta || ''}
                                    filialId={
                                      extractRelationId(header.filial) || header.filial || ''
                                    }
                                    valorLinha={Number(line.valor_total_num || 0)}
                                    valorPesoKg={Number(line.valor_peso_kg_num || 0)}
                                    itemId={itemEfetivo.id}
                                    itemTipo={itemEfetivo.tipo}
                                    comportamento={
                                      planoContasMap.get(contaEfetiva)?.comportamento_item || null
                                    }
                                    habilitado={Boolean(
                                      contaEfetiva && contaApuraCustoMedio(contaEfetiva),
                                    )}
                                  />
                                </div>
                              </TableCell>

                              {/* 9. Histórico / Descrição: base ~286px, min 180px, flexível sem teto (+30px herdados da coluna Gera XML removida) */}
                              <TableCell className="align-top px-2 py-1.5 w-[256px] min-w-[180px]">
                                <Input
                                  ref={(el) => setGridRef(`${line.id}_descricao`, el)}
                                  type="text"
                                  maxLength={200}
                                  placeholder="Opcional (padrão: item)"
                                  value={line.descricao}
                                  onChange={(e) =>
                                    updateLineField(line.id, 'descricao', e.target.value)
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault()
                                      if (idx === lines.length - 1) {
                                        handleAddLine()
                                      } else {
                                        advanceGridField(line.id, 'descricao')
                                      }
                                    } else {
                                      handleLineKeyDown(e, idx, true)
                                    }
                                  }}
                                  disabled={isSaving}
                                  className="h-9 text-xs w-full truncate placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                                  aria-label={`Histórico linha ${idx + 1}`}
                                />
                              </TableCell>

                              {/* 10. Actions (Duplicar, Gera XML, Remover) */}
                              <TableCell className="align-top px-1 py-1.5 text-center w-[192px] min-w-[192px]">
                                <div className="flex items-center justify-center gap-0.5">
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span tabIndex={isLockedByStatus ? -1 : undefined}>
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => handleDuplicateLine(line.id)}
                                          disabled={isSaving || isLockedByStatus}
                                          aria-label="Duplicar linha"
                                          className="text-stone-400 hover:text-stone-700 h-9 w-8 p-0 inline-flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                          <Copy className="w-4 h-4" />
                                        </Button>
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">Duplicar</TooltipContent>
                                  </Tooltip>
                                  {/* Gera XML (tipo_mov) — toggle de dois estados no grupo de ações */}
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span
                                        tabIndex={isLockedByStatus ? -1 : undefined}
                                        className="inline-flex items-center justify-center h-9 px-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                                      >
                                        <Checkbox
                                          ref={(el) =>
                                            setGridRef(
                                              `${line.id}_tipo_mov`,
                                              el as unknown as HTMLElement | null,
                                            )
                                          }
                                          id={`gera-xml-${line.id}`}
                                          checked={parseXmlFlag(line.tipo_mov)}
                                          onCheckedChange={(checked: boolean | 'indeterminate') => {
                                            const ligado = checked === true
                                            const proximo: TipoMovValor = ligado
                                              ? 'Gera XML'
                                              : 'Nao Gera XML'
                                            updateLineField(line.id, 'tipo_mov', proximo)
                                            advanceGridField(line.id, 'tipo_mov')
                                          }}
                                          disabled={isSaving || isLockedByStatus}
                                          className="h-5 w-5"
                                          aria-label={`Selecione para emitir XML — linha ${idx + 1}`}
                                        />
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="text-xs">
                                      Selecione para emitir XML
                                    </TooltipContent>
                                  </Tooltip>

                                  {/* APONTAMENTO DE RH / FREELANCER (Fábio, 07/12/2026)
                                      Mesmo padrão e mesma linha do "Emitir XML": um
                                      seletor por OCORRÊNCIA, com tooltip, e que só
                                      aparece quando o favorecido tem perfil.
                                      A flag é ADITIVA: continua no financeiro.
                                      O destino vem do perfil, nunca da mão. */}
                                  {favorecidoTemPerfilApontamento && (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <span
                                          tabIndex={isLockedByStatus ? -1 : undefined}
                                          className="inline-flex items-center justify-center h-9 px-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                                        >
                                          <span
                                            tabIndex={isLockedByStatus ? -1 : undefined}
                                            className="inline-flex items-center gap-0.5 rounded-md px-1"
                                          >
                                            <UserCheck
                                              className="w-3 h-3 text-amber-600"
                                              aria-hidden="true"
                                            />
                                            <Checkbox
                                              id={`aponta-folha-${line.id}`}
                                              checked={line.aponta_folha === true}
                                              onCheckedChange={(checked) =>
                                                updateLineField(
                                                  line.id,
                                                  'aponta_folha',
                                                  checked === true,
                                                )
                                              }
                                              disabled={isSaving || isLockedByStatus}
                                              className="h-5 w-5 rounded-full border-amber-500 data-[state=checked]:bg-amber-500 data-[state=checked]:border-amber-500 data-[state=checked]:text-white shadow-sm"
                                              aria-label={`Marcar apontamento nesta ocorrência — linha ${idx + 1}`}
                                            />
                                          </span>
                                        </span>
                                      </TooltipTrigger>
                                      <TooltipContent side="top" className="text-xs max-w-[240px]">
                                        {destinoApontamento === 'funcionario'
                                          ? 'Lançar em Apontamentos de RH (Funcionário)'
                                          : 'Lançar em Apuração Freelancer'}
                                        <span className="block text-[10px] text-muted-foreground">
                                          Continua no financeiro. A ocorrência passa a constar no
                                          livro.
                                        </span>
                                      </TooltipContent>
                                    </Tooltip>
                                  )}
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span tabIndex={isLockedByStatus ? -1 : undefined}>
                                        <Button
                                          ref={(el) => setGridRef(`${line.id}_remove`, el)}
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          onClick={() => handleRemoveLine(line.id)}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault()
                                              advanceGridField(line.id, 'remove')
                                            }
                                          }}
                                          disabled={isSaving || isLockedByStatus}
                                          aria-label="Remover item"
                                          className="text-stone-400 hover:text-red-600 h-9 w-8 p-0 inline-flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                          <Trash2 className="w-4 h-4" />
                                        </Button>
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">Remover linha</TooltipContent>
                                  </Tooltip>
                                </div>
                              </TableCell>
                            </TableRow>
                          )
                        })}
                      </TableBody>
                    </Table>
                  </TooltipProvider>
                </div>

                {/* Grid Footer */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddLine}
                    disabled={isSaving || isLockedByStatus}
                    aria-label="Adicionar linha"
                    className="gap-2 min-h-[44px] text-xs font-medium w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-4 h-4 text-primary" />
                    Adicionar linha
                  </Button>

                  <div className="flex items-center gap-3 bg-stone-50 border border-stone-200 px-4 py-2 rounded-lg w-full sm:w-auto justify-between sm:justify-end">
                    <span className="text-xs font-semibold text-stone-600 uppercase tracking-wider">
                      Total do Lote:
                    </span>
                    {divergenciaValor ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-base font-bold font-mono text-red-600">
                          {formatCurrency(batchTotal)}
                        </span>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="inline-flex cursor-help">
                                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="text-xs">
                              {`Divergência de ${formatCurrency(
                                Math.round(
                                  Math.abs((draftSummary?.valor ?? 0) - batchTotal) * 100,
                                ) / 100,
                              )} — valor esperado do XML: ${formatCurrency(draftSummary?.valor ?? 0)}`}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </div>
                    ) : (
                      <span className="text-base font-bold font-mono text-stone-900">
                        {formatCurrency(batchTotal)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* HOST DA GRADE DE PARCELAS NA EDIÇÃO (10/12/2026).
                  O host do portal vive, na criação, dentro do bloco de rateio —
                  que na EDIÇÃO não é renderizado (rateio é decisão de origem).
                  Sem host, o createPortal cai no fallback e o card de parcelas
                  vai para o fim do <aside>, depois da Conferência: no lote do
                  Gimba ficou em top≈19.545px e ninguém via a grade, embora ela
                  estivesse inteira no DOM.
                  Aqui o host existe nos DOIS modos, logo abaixo da grade de itens. */}
              {isEditingExisting && !duplicateLoteId && editableParcelas.length > 0 && (
                <div
                  ref={setParcelasHostEdicao}
                  className="flex-1 min-w-0 flex flex-col justify-start empty:hidden"
                />
              )}

              {/* RATEIO SÓ NA CRIAÇÃO (Fábio, 16/11/2026).
          O painel aparecia também na EDIÇÃO, mas o salvamento só existe no
          caminho de criação (`if (isCreationFlow && rateioAtivo)`). Na edição
          o usuário ligava o rateio, distribuía os percentuais, salvava — e o
          rateio era descartado EM SILÊNCIO, gravando tudo numa filial só.
          Pior: num lote já rateado (mestre + filhos), salvar pela edição normal
          pode tratar o mestre como lançamento comum e deixar os filhos órfãos.
          Rateio é decisão de ORIGEM: se a divisão estava errada, exclui e refaz. */}
              {(isCreationFlow || Boolean(duplicateLoteId)) && (
                <div className="flex flex-col lg:flex-row gap-3 items-start">
                  <div
                    ref={setParcelasHost}
                    className="flex-1 min-w-0 flex flex-col justify-start empty:hidden"
                  />
                  <div className="w-full lg:w-[300px] lg:shrink-0 flex flex-col">
                    <div className="bg-white border border-stone-200/80 rounded-lg overflow-hidden flex flex-col">
                      <RateioBloco
                        conta={lines[0]?.conta || ''}
                        valorTotal={batchTotal}
                        data={header.data || ''}
                        descricao={lines[0]?.descricao || ''}
                        contaPagamento={header.conta_pagamento || ''}
                        observacao=""
                        ativo={rateioAtivo}
                        percentuais={rateioPercentuais}
                        onToggleChange={(v) => {
                          // Bloqueio cruzado (Fábio, 14/11/2026): ligar o rateio com
                          // parcelamento ativo descartaria as parcelas em silêncio
                          // (a rota de rateio não conhece parcelas de pagamento).
                          // Ao ligar o rateio, o parcelamento é desligado e avisado.
                          setRateioAtivo(v)
                          if (v && header.recorrencia === 'Mais de uma vez') {
                            setHeader((prev) => ({
                              ...prev,
                              recorrencia: 'Nao se repete',
                              num_parcelas: '2',
                            }))
                            setEditableParcelas([])
                            toast({
                              title: 'Parcelamento desativado',
                              description:
                                'Rateio e parcelamento não se combinam: o rateio grava um lançamento por filial, sem parcelas.',
                            })
                          }
                        }}
                        onPercentuaisChange={setRateioPercentuais}
                        incompatibleFiliais={rateioIncompatibilidadeInfo.filiaisFaltantes}
                        compacto
                      />
                    </div>

                    {/* Aviso inline de incompatibilidade de conta com filiais do rateio ou rótulo não mapeado */}
                    {(rateioIncompatibilidadeInfo.temIncompatibilidade ||
                      rateioIncompatibilidadeInfo.temNaoMapeado) && (
                      <div
                        role="alert"
                        aria-live="polite"
                        className="flex items-start gap-2 p-2.5 rounded-lg border border-destructive/30 bg-destructive/5 text-destructive text-xs leading-relaxed"
                      >
                        <AlertTriangle
                          className="w-4 h-4 text-destructive shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="flex-1">
                          <span className="font-semibold block text-destructive mb-0.5">
                            {rateioIncompatibilidadeInfo.temNaoMapeado
                              ? 'Rótulo de rateio não mapeado'
                              : 'Incompatibilidade de conta e filial'}
                          </span>
                          <span className="text-muted-foreground/80 dark:text-muted-foreground/75">
                            {rateioIncompatibilidadeInfo.mensagem}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* HOST DA GRADE DE PARCELAS NA EDIÇÃO (10/12/2026).
                  O host de cima (`setParcelasHost`) vive dentro do bloco
                  `isCreationFlow || duplicateLoteId`, que na EDIÇÃO não existe.
                  Sem host, o createPortal cai no fallback e o card de parcelas é
                  renderizado dentro do <aside>, DEPOIS da Conferência — no lote do
                  Gimba em top≈19.545px, fora da vista. A grade existia no DOM e
                  ninguém a via.
                  Agora o host existe nos dois modos. */}
              {isEditingExisting && !duplicateLoteId && editableParcelas.length > 0 && (
                <div
                  ref={setParcelasHost}
                  className="flex-1 min-w-0 flex flex-col justify-start empty:hidden"
                />
              )}

              {!isCreationFlow && isRateioParcelaEdit && (
                <div>
                  <RateioBloco
                    conta={lines[0]?.conta || ''}
                    valorTotal={batchTotal}
                    data={header.data || ''}
                    descricao={lines[0]?.descricao || ''}
                    contaPagamento={header.conta_pagamento || ''}
                    observacao=""
                    readOnlyIndicator
                  />
                  <p className="text-[11px] text-stone-500 mt-1.5 pl-1">
                    Parcela de rateio — exclua ou gerencie pelo rateio completo na lista de
                    lançamentos
                  </p>
                </div>
              )}

              {/* Informações Adicionais (Collapsible - reservado abaixo dos lançamentos) */}
              <Collapsible
                open={informacoesAdicionaisOpen}
                onOpenChange={setInformacoesAdicionaisOpen}
                className="bg-stone-50/70 border border-stone-200 rounded-xl"
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    aria-label="Informações Adicionais"
                    className="w-full flex items-center justify-between p-4 text-xs font-semibold text-stone-800 hover:text-stone-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:rounded-xl"
                  >
                    <span>Informações Adicionais</span>
                    <ChevronDown
                      className={cn(
                        'w-4 h-4 text-stone-500 transition-transform duration-200',
                        informacoesAdicionaisOpen && 'rotate-180',
                      )}
                    />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent className="px-4 pb-4 pt-1 border-t border-stone-200/60">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    {/* Conciliado */}
                    <div className="space-y-1">
                      <div className="h-6 hidden sm:block" />
                      <div className="flex items-center space-x-2 min-h-[44px]">
                        <Checkbox
                          id="header-conciliado"
                          checked={header.conciliado}
                          onCheckedChange={(checked) =>
                            setHeader((prev) => ({ ...prev, conciliado: Boolean(checked) }))
                          }
                          disabled={isSaving || isLockedByStatus}
                          aria-label="Conciliado"
                        />
                        <Label
                          htmlFor="header-conciliado"
                          className={cn(
                            'text-xs font-medium cursor-pointer select-none text-stone-700',
                            isLockedByStatus && 'cursor-not-allowed opacity-60',
                          )}
                        >
                          Conciliado
                        </Label>
                      </div>
                    </div>

                    {/* Transf Mogo */}
                    <div className="space-y-1">
                      <div className="h-6 flex items-center">
                        <Label
                          htmlFor="header-transf-mogo"
                          className="text-xs font-semibold text-stone-700"
                        >
                          Transf Mogo
                        </Label>
                      </div>
                      <SimpleCombobox
                        id="header-transf-mogo"
                        value={header.transf_mogo}
                        onChange={(val) =>
                          setHeader((prev) => ({
                            ...prev,
                            transf_mogo: (val || 'Pendente') as 'Pendente' | 'Confirmado' | 'Erro',
                          }))
                        }
                        options={[
                          { value: 'Pendente', label: 'Pendente' },
                          { value: 'Confirmado', label: 'Confirmado' },
                          { value: 'Erro', label: 'Erro' },
                        ]}
                        disabled={isSaving || isLockedByStatus}
                        ariaLabel="Transferência Mogo"
                      />
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>

            {/* Live Summary Panel (F360 style skeleton for creation flow) */}
            {/* 13/11/2026 — o modo DUPLICAR também precisa desta lateral: é nela que vivem
                os hospedeiros (conferenciaHost / parcelasCamposHost) do retrofit. Sem ela,
                os portais caem no fallback e Conferência + campos de Parcelas voltam a
                empilhar na coluna esquerda, empurrando a grade. */}
            {(isCreationFlow || isEditingExisting || Boolean(duplicateLoteId)) && (
              <aside
                role="complementary"
                aria-label="Resumo ao vivo do lançamento"
                className="w-full lg:w-[330px] lg:shrink-0 flex flex-col bg-stone-50/70 border border-stone-200 rounded-xl p-3 space-y-3 overflow-y-auto max-h-[40vh] lg:max-h-full"
              >
                {/* Alerta de Data Atípica (não bloqueante) — limiar de 180 dias / >6 meses */}
                {dataAtipicaInfo.isAtipica && (
                  <div
                    role="alert"
                    aria-live="polite"
                    className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 flex items-start gap-2 text-amber-900"
                  >
                    <AlertTriangle
                      className="w-4 h-4 text-amber-600 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div className="text-[11px] leading-tight">
                      <span className="font-semibold block text-amber-950 mb-0.5">
                        Data atípica detectada
                      </span>
                      <span>
                        A data informada (
                        <strong className="font-semibold text-amber-950">
                          {dataAtipicaInfo.dataBr || header.data}
                        </strong>
                        ) está a mais de seis meses ({dataAtipicaInfo.diferencaDias} dias) de
                        distância de hoje. Por favor, confirme que a data é intencional antes de
                        salvar.
                      </span>
                    </div>
                  </div>
                )}

                {/* Alerta de Divergência de Valor (não bloqueante) */}
                {divergenceInfo.hasDivergence && (
                  <div className="bg-amber-50 border border-amber-300 rounded-lg p-2.5 flex items-start gap-2 text-amber-900">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="text-[11px] leading-tight">
                      <span className="font-semibold block text-amber-950 mb-0.5">
                        Divergência de valor
                      </span>
                      <span>
                        O total informado ({formatCurrency(batchTotal)}) difere do documento
                        original ({formatCurrency(divergenceInfo.refValue)} — diferença de{' '}
                        {formatCurrency(divergenceInfo.divergenceDiff)}).
                      </span>
                    </div>
                  </div>
                )}

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-stone-800">
                    Resumo do Lançamento
                  </h3>
                  <p className="text-[11px] text-stone-500">
                    Simulação ao vivo das parcelas e dados
                  </p>
                </div>

                {/* Validações ao vivo (indicadores inline não-bloqueantes) */}
                <div className="bg-white border border-stone-200/80 rounded-lg p-2.5 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600">
                      Validações
                    </span>
                    {panelValidations.isValid ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        Tudo válido
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                        {panelValidations.errors.length}{' '}
                        {panelValidations.errors.length === 1 ? 'pendência' : 'pendências'}
                      </span>
                    )}
                  </div>

                  {(!panelValidations.isValid ||
                    (panelValidations.avisos && panelValidations.avisos.length > 0)) && (
                    <ul className="space-y-1 pt-1 border-t border-stone-100">
                      {panelValidations.errors.map((err, idx) => (
                        <li
                          key={`panel-val-err-${idx}`}
                          className="flex items-start gap-1.5 text-[11px] text-amber-800 leading-tight"
                        >
                          <span className="text-amber-500 font-bold shrink-0">•</span>
                          <span>{err}</span>
                        </li>
                      ))}
                      {panelValidations.avisos &&
                        panelValidations.avisos.map((aviso, idx) => (
                          <li
                            key={`panel-val-aviso-${idx}`}
                            className="flex items-start gap-1.5 text-[11px] text-amber-900/90 leading-tight bg-amber-50/60 p-1.5 rounded border border-amber-200/70"
                          >
                            <AlertTriangle
                              className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5"
                              aria-hidden="true"
                            />
                            <div className="flex-1">
                              <span className="font-semibold text-amber-950 text-[10px] uppercase tracking-wide mr-1">
                                Aviso consultivo:
                              </span>
                              <span>{aviso}</span>
                            </div>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>

                {/* General summary */}
                <div className="bg-white border border-stone-200/80 rounded-lg p-2 space-y-1 text-xs">
                  <div className="flex justify-between items-start gap-2 py-0.5">
                    <span className="text-[11px] text-stone-500 font-medium">Descrição:</span>
                    <span
                      className="font-semibold text-stone-900 text-right truncate max-w-[250px]"
                      title={lines[0]?.descricao?.trim() || 'Lançamento em Lote'}
                    >
                      {lines[0]?.descricao?.trim() || 'Lançamento em Lote'}
                    </span>
                  </div>
                  <div className="flex justify-between items-start gap-2 py-0.5">
                    <span className="text-[11px] text-stone-500 font-medium">Favorecido:</span>
                    <span
                      className="font-semibold text-stone-900 text-right truncate max-w-[250px]"
                      title={(() => {
                        const favId = (header.favorecido || lines[0]?.favorecido || '').trim()
                        if (!favId) return '—'
                        const opt =
                          combinedFavorecidosOptions.find((o) => o?.value === favId) ||
                          knownFavorecidosRef.current.get(favId)
                        return opt?.label || favId
                      })()}
                    >
                      {(() => {
                        const favId = (header.favorecido || lines[0]?.favorecido || '').trim()
                        if (!favId) return '—'
                        const opt =
                          combinedFavorecidosOptions.find((o) => o?.value === favId) ||
                          knownFavorecidosRef.current.get(favId)
                        return opt?.label || favId
                      })()}
                    </span>
                  </div>
                  <div className="flex justify-between items-start gap-2 py-0.5">
                    <span className="text-[11px] text-stone-500 font-medium">Conta:</span>
                    <span
                      className="font-semibold text-stone-900 text-right truncate max-w-[250px]"
                      title={
                        header.conta_pagamento
                          ? filteredContasPagamentoOptions.find(
                              (o) => o.value === header.conta_pagamento,
                            )?.label ||
                            rawContasPagamento.find((c) => c.id === header.conta_pagamento)?.nome ||
                            header.conta_pagamento
                          : '—'
                      }
                    >
                      {header.conta_pagamento
                        ? filteredContasPagamentoOptions.find(
                            (o) => o.value === header.conta_pagamento,
                          )?.label ||
                          rawContasPagamento.find((c) => c.id === header.conta_pagamento)?.nome ||
                          header.conta_pagamento
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline gap-2 pt-1 border-t border-stone-100">
                    <span className="text-[11px] text-stone-500 font-medium">Valor Total:</span>
                    <span className="font-mono font-bold text-stone-900 text-sm">
                      {formatCurrency(batchTotal)}
                    </span>
                  </div>
                  {/* Datas */}
                  <div className="pt-1 border-t border-stone-100 space-y-0.5 text-[11px]">
                    <div className="flex justify-between text-stone-600 py-0.5">
                      <span>Competência:</span>
                      <span className="font-mono font-medium text-stone-800">
                        {formatIsoToDateShort(header.data) || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between text-stone-600 py-0.5">
                      <span>Vencimento:</span>
                      <span className="font-mono font-medium text-stone-800">
                        {formatIsoToDateShort(header.vencimento_lote) || '—'}
                      </span>
                    </div>
                    <div className="flex justify-between text-stone-600 py-0.5">
                      <span>Pagamento:</span>
                      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-50 text-amber-800 border border-amber-200">
                        Em aberto
                      </span>
                    </div>
                  </div>{' '}
                </div>

                {/* Hospedeiros do espaço vazio (13/11/2026): Conferência e os campos de
                    parcelas descem para cá. Vazio e sem borda quando não há conteúdo. */}
                <div
                  ref={setParcelasCamposHost}
                  className="empty:hidden shrink-0"
                  aria-live="off"
                />
                <div ref={setConferenciaHost} className="empty:hidden shrink-0" aria-live="off" />

                {/* Installments Table / Cascade */}
                {(() => {
                  const numParcelasInput =
                    header.recorrencia === 'Mais de uma vez' ? parseInt(header.num_parcelas, 10) : 1
                  const hasMultipleParcelasIndicated =
                    (!isNaN(numParcelasInput) && numParcelasInput > 1) ||
                    Boolean(header.parcelas_xml && header.parcelas_xml.length > 1)
                  const shouldShowParcelasCard =
                    !loadingEditData &&
                    (editableParcelas.length > 1 ||
                      hasMultipleParcelasIndicated ||
                      (useEditorV2 && editableParcelas.length > 0))

                  if (!shouldShowParcelasCard) return null

                  // Quantas PARCELAS existem de fato (o total de linhas do grid
                  // inclui uma por ITEM de cada parcela — ver o agrupamento abaixo).
                  const novoTotalParcelas = (() => {
                    const s = new Set<number>()
                    editableParcelas.forEach((p, i) => s.add(Number(p.numero) || i + 1))
                    return s.size || editableParcelas.length
                  })()
                  const parcelasCard = (
                    <div className="bg-white border border-stone-200/80 rounded-lg overflow-hidden flex flex-col">
                      <div className="px-2.5 py-1.5 bg-stone-100/70 border-b border-stone-200/70 flex items-center justify-between">
                        <div className="flex items-baseline gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600">
                            {isMultiLineInstallments
                              ? `Parcelas do lote — total do lote (${novoTotalParcelas})`
                              : `Parcelas (${novoTotalParcelas})`}
                          </span>
                          {hasPreservedManualEdits && (
                            <span className="text-[10px] text-muted-foreground/45 dark:text-muted-foreground/40 font-normal">
                              Valores editados preservados
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  tabIndex={isMultiLineInstallments ? 0 : undefined}
                                  className="inline-flex"
                                >
                                  <Button
                                    type="button"
                                    variant={hasPendingRecalculate ? 'default' : 'ghost'}
                                    size="sm"
                                    onClick={handleRecalculateCascade}
                                    disabled={isMultiLineInstallments}
                                    className={cn(
                                      'h-6 px-2 text-[10px] transition-colors',
                                      isMultiLineInstallments
                                        ? 'opacity-50 cursor-not-allowed text-stone-400 hover:bg-transparent'
                                        : hasPendingRecalculate
                                          ? 'bg-[#2e6073] hover:bg-[#254f5f] text-[#f6f1ea] font-semibold shadow-xs'
                                          : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/60',
                                    )}
                                    title={
                                      isMultiLineInstallments
                                        ? 'Recalcular parcelas está disponível apenas para lotes com um único item'
                                        : hasPendingRecalculate
                                          ? 'Há alterações manuais de parcelas pendentes de recálculo'
                                          : 'Recalcular parcelas a partir do cabeçalho mantendo edições manuais'
                                    }
                                    aria-label={
                                      isMultiLineInstallments
                                        ? 'Recalcular parcelas está disponível apenas para lotes com um único item'
                                        : hasPendingRecalculate
                                          ? 'Recalcular parcelas (há alterações manuais não recalculadas)'
                                          : 'Recalcular parcelas a partir do cabeçalho mantendo edições manuais'
                                    }
                                  >
                                    Recalcular
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="text-xs max-w-xs">
                                {isMultiLineInstallments
                                  ? 'Recalcular parcelas está disponível apenas para lotes com um único item'
                                  : hasPendingRecalculate
                                    ? 'Há alterações manuais de parcelas pendentes de recálculo'
                                    : 'Recalcular parcelas a partir do cabeçalho mantendo edições manuais'}
                              </TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                          {header.recorrencia === 'Mais de uma vez' && (
                            <span className="text-[10px] text-stone-500 font-medium">
                              {header.intervalo_dias ? `${header.intervalo_dias}d` : '30d'}{' '}
                              intervalo
                            </span>
                          )}
                        </div>
                      </div>

                      {isMultiLineInstallments && (
                        <div
                          role="alert"
                          aria-live="polite"
                          className="px-2.5 py-2 bg-amber-50/90 border-b border-amber-200/80 text-amber-900 text-[11px] leading-tight flex items-start gap-1.5"
                        >
                          <span className="font-semibold shrink-0">Aviso:</span>
                          <span>
                            Com mais de um item, as parcelas exibidas são o TOTAL do lote. Você pode
                            editar valor, vencimento e competência de qualquer parcela; cada item
                            recebe a sua parte na proporção. A soma tem de fechar com o total do
                            lote para o botão Salvar liberar.
                          </span>
                        </div>
                      )}

                      {useEditorV2 ? (
                        <div className="p-2 space-y-2">
                          <div className="text-[11px] font-medium text-muted-foreground/60">
                            Editor de parcelas (beta)
                          </div>
                          <ParcelasEditor
                            parcelas={editableParcelas.map((p, idx) => ({
                              index: idx,
                              dueDate: p.vencimento ? p.vencimento.slice(0, 10) : '',
                              competenceDate: p.data_competencia
                                ? p.data_competencia.slice(0, 10)
                                : '',
                              value: p.valor,
                            }))}
                            totalLote={batchTotal}
                            onValueChange={(index, val) => {
                              const digitsOnly = val.replace(/\D/g, '')
                              const numericVal = digitsOnly ? parseInt(digitsOnly, 10) / 100 : 0
                              setEditableParcelas((prev) => {
                                const next = [...prev]
                                if (next[index]) {
                                  next[index] = {
                                    ...next[index],
                                    valor: numericVal,
                                    edited: true,
                                  }
                                }
                                return next
                              })
                              setManuallyEditedParcelas((prev) => {
                                const next = new Set(prev)
                                next.add(index)
                                return next
                              })
                            }}
                            onCompetenceDateChange={(index, val) => {
                              setEditableParcelas((prev) => {
                                const next = [...prev]
                                if (next[index]) {
                                  next[index] = {
                                    ...next[index],
                                    data_competencia: val || null,
                                    edited: true,
                                  }
                                }
                                return next
                              })
                              setManuallyEditedParcelas((prev) => {
                                const next = new Set(prev)
                                next.add(index)
                                return next
                              })
                            }}
                            onDueDateChange={(index, val) => {
                              setEditableParcelas((prev) => {
                                const next = [...prev]
                                if (next[index]) {
                                  next[index] = {
                                    ...next[index],
                                    vencimento: val || null,
                                    edited: true,
                                  }
                                }
                                return next
                              })
                              setManuallyEditedParcelas((prev) => {
                                const next = new Set(prev)
                                next.add(index)
                                return next
                              })
                            }}
                          />
                        </div>
                      ) : (
                        <>
                          <div className="max-h-[220px] overflow-y-auto">
                            <Table className="text-xs table-fixed w-full">
                              <TableHeader>
                                <TableRow className="border-b border-stone-100 hover:bg-transparent">
                                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 w-[45px]">
                                    Parc.
                                  </TableHead>
                                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 w-[80px]">
                                    Vencimento
                                  </TableHead>
                                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 w-[80px]">
                                    Competência
                                  </TableHead>
                                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 text-right w-[86px]">
                                    Valor (R$)
                                  </TableHead>
                                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 text-right w-[50px]">
                                    Pct (%)
                                  </TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {(() => {
                                  // UMA LINHA POR PARCELA (10/12/2026).
                                  //
                                  // DEFEITO MEDIDO no lote do Gimba (2 itens x 3 parcelas
                                  // = 6 registros): a grade abria com SEIS linhas e o
                                  // cabeçalho dizia "1/6, 1/6, 2/6, 2/6..." — duas por
                                  // parcela, cada uma com o valor de UM item. O rodapé
                                  // fechava (R$ 403,79) mas o operador lia 6 parcelas.
                                  //
                                  // A hidratação continua com um item por REGISTRO (é o
                                  // que o save precisa para gravar cada item na sua
                                  // parcela). Aqui, só a EXIBIÇÃO agrupa por `numero`:
                                  // uma linha por parcela, com a soma dos itens.
                                  const gruposPorNumero = new Map<
                                    number,
                                    { numero: number; indices: number[]; valor: number }
                                  >()
                                  editableParcelas.forEach((p, i) => {
                                    const num = Number(p.numero) || i + 1
                                    const g = gruposPorNumero.get(num)
                                    if (g) {
                                      g.indices.push(i)
                                      g.valor = Math.round((g.valor + (p.valor || 0)) * 100) / 100
                                    } else {
                                      gruposPorNumero.set(num, {
                                        numero: num,
                                        indices: [i],
                                        valor: p.valor || 0,
                                      })
                                    }
                                  })
                                  const grupos = Array.from(gruposPorNumero.values()).sort(
                                    (a, b) => a.numero - b.numero,
                                  )
                                  const totalParcelasGrupo = grupos.length
                                  const sumParcelas = grupos.reduce((acc, g) => acc + g.valor, 0)
                                  void editableParcelas
                                  return grupos.map((grupo) => {
                                    const idx = grupo.indices[0]
                                    const parcela = {
                                      ...editableParcelas[idx],
                                      valor: grupo.valor,
                                    }
                                    const pct =
                                      sumParcelas > 0 ? (parcela.valor / sumParcelas) * 100 : 0
                                    const draftVencKey = `${idx}-vencimento`
                                    const draftCompKey = `${idx}-competencia`
                                    const displayVenc =
                                      parcelaDateDrafts[draftVencKey] !== undefined
                                        ? parcelaDateDrafts[draftVencKey]
                                        : formatIsoToDateShort(parcela.vencimento)
                                    const displayComp =
                                      parcelaDateDrafts[draftCompKey] !== undefined
                                        ? parcelaDateDrafts[draftCompKey]
                                        : formatIsoToDateShort(parcela.data_competencia)

                                    return (
                                      <TableRow
                                        key={`editable-p-${parcela.numero}-${idx}`}
                                        className="border-b border-stone-100/70 last:border-b-0 hover:bg-stone-50/60"
                                      >
                                        <TableCell className="py-1 px-1 font-mono text-[11px] text-stone-600 whitespace-nowrap">
                                          {parcela.numero}/{totalParcelasGrupo}
                                        </TableCell>
                                        <TableCell className="py-1 px-1">
                                          <Input
                                            type="text"
                                            inputMode="numeric"
                                            maxLength={8}
                                            placeholder="dd/mm/aa"
                                            value={displayVenc}
                                            onChange={(e) => {
                                              const masked = maskDateShort(e.target.value)
                                              setParcelaDateDrafts((prev) => ({
                                                ...prev,
                                                [draftVencKey]: masked,
                                              }))
                                              const parsedIso = parseDateShort(masked)
                                              const currentIso = parcela.vencimento
                                                ? parcela.vencimento.slice(0, 10)
                                                : null
                                              if (parsedIso && parsedIso !== currentIso) {
                                                setEditableParcelas((prev) =>
                                                  recalculateFollowingInstallments(
                                                    prev,
                                                    idx,
                                                    parsedIso,
                                                    header.intervalo_dias,
                                                  ),
                                                )
                                                setManuallyEditedParcelas((prev) => {
                                                  const next = new Set(prev)
                                                  next.add(idx)
                                                  return next
                                                })
                                                // FIX 11/11/2026: marca o vencimento como DIGITADO
                                                // (âncora). Sem isso, o efeito de sincronização e
                                                // o Recalcular tratavam a data como descartável.
                                                setManuallyVctoParcelas((prev) => {
                                                  const next = new Set(prev)
                                                  next.add(idx)
                                                  return next
                                                })
                                              }
                                            }}
                                            onBlur={() => {
                                              const draft = parcelaDateDrafts[draftVencKey]
                                              if (draft !== undefined) {
                                                const parsedIso = parseDateShort(draft)
                                                if (parsedIso) {
                                                  const currentIso = parcela.vencimento
                                                    ? parcela.vencimento.slice(0, 10)
                                                    : null
                                                  if (parsedIso !== currentIso) {
                                                    setEditableParcelas((prev) =>
                                                      recalculateFollowingInstallments(
                                                        prev,
                                                        idx,
                                                        parsedIso,
                                                        header.intervalo_dias,
                                                      ),
                                                    )
                                                    setManuallyEditedParcelas((prev) => {
                                                      const next = new Set(prev)
                                                      next.add(idx)
                                                      return next
                                                    })
                                                    setManuallyVctoParcelas((prev) => {
                                                      const next = new Set(prev)
                                                      next.add(idx)
                                                      return next
                                                    })
                                                  }
                                                }
                                                setParcelaDateDrafts((prev) => {
                                                  const next = { ...prev }
                                                  delete next[draftVencKey]
                                                  return next
                                                })
                                              }
                                            }}
                                            className={cn(
                                              'h-7 text-[11px] font-mono px-1 py-0.5 w-full border-stone-200 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                              'bg-white',
                                            )}
                                            aria-label={`Vencimento parcela ${parcela.numero}`}
                                          />
                                        </TableCell>
                                        <TableCell className="py-1 px-1">
                                          <Input
                                            type="text"
                                            inputMode="numeric"
                                            maxLength={8}
                                            placeholder="dd/mm/aa"
                                            value={displayComp}
                                            onChange={(e) => {
                                              const masked = maskDateShort(e.target.value)
                                              setParcelaDateDrafts((prev) => ({
                                                ...prev,
                                                [draftCompKey]: masked,
                                              }))
                                              const parsedIso = parseDateShort(masked)
                                              const currentIso = parcela.data_competencia
                                                ? parcela.data_competencia.slice(0, 10)
                                                : null
                                              if (parsedIso && parsedIso !== currentIso) {
                                                setEditableParcelas((prev) => {
                                                  const next = [...prev]
                                                  if (next[idx]) {
                                                    next[idx] = {
                                                      ...next[idx],
                                                      data_competencia: parsedIso,
                                                      edited: true,
                                                    }
                                                  }
                                                  return next
                                                })
                                                setManuallyEditedParcelas((prev) => {
                                                  const next = new Set(prev)
                                                  next.add(idx)
                                                  return next
                                                })
                                                setManuallyDatedParcelas((prev) => {
                                                  const next = new Set(prev)
                                                  next.add(idx)
                                                  return next
                                                })
                                              }
                                            }}
                                            onBlur={() => {
                                              const draft = parcelaDateDrafts[draftCompKey]
                                              if (draft !== undefined) {
                                                const parsedIso = parseDateShort(draft)
                                                if (parsedIso) {
                                                  const currentIso = parcela.data_competencia
                                                    ? parcela.data_competencia.slice(0, 10)
                                                    : null
                                                  if (parsedIso !== currentIso) {
                                                    setEditableParcelas((prev) => {
                                                      const next = [...prev]
                                                      if (next[idx]) {
                                                        next[idx] = {
                                                          ...next[idx],
                                                          data_competencia: parsedIso,
                                                          edited: true,
                                                        }
                                                      }
                                                      return next
                                                    })
                                                    setManuallyEditedParcelas((prev) => {
                                                      const next = new Set(prev)
                                                      next.add(idx)
                                                      return next
                                                    })
                                                    setManuallyDatedParcelas((prev) => {
                                                      const next = new Set(prev)
                                                      next.add(idx)
                                                      return next
                                                    })
                                                  }
                                                }
                                                setParcelaDateDrafts((prev) => {
                                                  const next = { ...prev }
                                                  delete next[draftCompKey]
                                                  return next
                                                })
                                              }
                                            }}
                                            className={cn(
                                              'h-7 text-[11px] font-mono px-1 py-0.5 w-full border-stone-200 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                              'bg-white',
                                            )}
                                            aria-label={`Competência parcela ${parcela.numero}`}
                                          />
                                        </TableCell>
                                        <TableCell className="py-1 px-1 text-right w-[86px]">
                                          <Input
                                            type="text"
                                            inputMode="decimal"
                                            placeholder="0,00"
                                            value={(() => {
                                              if (parcelaValueDrafts[idx] !== undefined) {
                                                return parcelaValueDrafts[idx]
                                              }
                                              if (
                                                parcela.valor !== undefined &&
                                                parcela.valor !== null
                                              ) {
                                                return formatCurrencyBR(parcela.valor)
                                              }
                                              return ''
                                            })()}
                                            onFocus={() => {
                                              if (parcelaValueDrafts[idx] === undefined) {
                                                const initial =
                                                  parcela.valor !== undefined &&
                                                  parcela.valor !== null
                                                    ? formatCurrencyBR(parcela.valor)
                                                    : ''
                                                setParcelaValueDrafts((prev) => ({
                                                  ...prev,
                                                  [idx]: initial,
                                                }))
                                              }
                                            }}
                                            onChange={(e) => {
                                              const digitsOnly = e.target.value.replace(/\D/g, '')
                                              if (!digitsOnly) {
                                                setParcelaValueDrafts((prev) => ({
                                                  ...prev,
                                                  [idx]: '',
                                                }))
                                                setEditableParcelas((prev) => {
                                                  const next = [...prev]
                                                  if (next[idx]) {
                                                    next[idx] = {
                                                      ...next[idx],
                                                      valor: 0,
                                                      edited: true,
                                                    }
                                                  }
                                                  return next
                                                })
                                                setManuallyEditedParcelas((prev) => {
                                                  const next = new Set(prev)
                                                  next.add(idx)
                                                  return next
                                                })
                                                setManuallyValuedParcelas((prev) => {
                                                  const next = new Set(prev)
                                                  next.add(idx)
                                                  return next
                                                })
                                                return
                                              }

                                              const cents = parseInt(digitsOnly, 10)
                                              const numericVal = cents / 100
                                              const masked = formatCurrencyBR(numericVal)
                                              const parsed = parseCurrencyBR(masked) ?? numericVal

                                              setParcelaValueDrafts((prev) => ({
                                                ...prev,
                                                [idx]: masked,
                                              }))
                                              setEditableParcelas((prev) => {
                                                const next = [...prev]
                                                if (next[idx]) {
                                                  next[idx] = {
                                                    ...next[idx],
                                                    valor: parsed,
                                                    edited: true,
                                                  }
                                                }
                                                return next
                                              })
                                              setManuallyEditedParcelas((prev) => {
                                                const next = new Set(prev)
                                                next.add(idx)
                                                return next
                                              })
                                              setManuallyValuedParcelas((prev) => {
                                                const next = new Set(prev)
                                                next.add(idx)
                                                return next
                                              })
                                            }}
                                            onBlur={() => {
                                              setParcelaValueDrafts((prev) => {
                                                const next = { ...prev }
                                                delete next[idx]
                                                return next
                                              })
                                            }}
                                            className={cn(
                                              'h-7 text-[11px] font-mono font-semibold text-right px-1.5 py-0.5 w-full border-stone-200 text-stone-900 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                                              'bg-white',
                                            )}
                                            aria-label={`Valor parcela ${parcela.numero}`}
                                          />
                                        </TableCell>
                                        <TableCell className="py-1 px-1 font-mono text-[10px] text-stone-500 text-right whitespace-nowrap">
                                          {pct.toFixed(1)}%
                                        </TableCell>
                                      </TableRow>
                                    )
                                  })
                                })()}
                              </TableBody>
                            </Table>
                          </div>

                          {/* Footer: Total and Diferença */}
                          {(() => {
                            const sumCascade = editableParcelas.reduce(
                              (acc, p) => acc + (p.valor || 0),
                              0,
                            )
                            const roundedSum = Math.round(sumCascade * 100) / 100
                            const roundedBatch = Math.round(batchTotal * 100) / 100
                            const diff = Math.round((roundedSum - roundedBatch) * 100) / 100
                            const isMatch = Math.abs(diff) < 0.005

                            return (
                              <div className="bg-stone-50 border-t border-stone-200/80 px-2.5 py-2 space-y-1 text-xs">
                                <div className="flex justify-between items-baseline">
                                  <span className="text-[11px] font-bold text-stone-700">
                                    Total:
                                  </span>
                                  <span className="font-mono font-bold text-stone-900">
                                    {formatCurrency(roundedSum)}
                                  </span>
                                </div>
                                <div className="flex justify-between items-baseline">
                                  <span className="text-[11px] font-medium text-stone-500">
                                    Diferença:
                                  </span>
                                  <span
                                    className={cn(
                                      'font-mono text-[11px] font-bold',
                                      isMatch ? 'text-emerald-700' : 'text-amber-700',
                                    )}
                                  >
                                    {isMatch ? 'R$ 0,00' : formatCurrency(diff)}
                                  </span>
                                </div>
                              </div>
                            )
                          })()}
                        </>
                      )}
                    </div>
                  )

                  // Renderiza no hospedeiro da coluna esquerda quando ele existir;
                  // sem hospedeiro (painel isolado), mantém no próprio painel.
                  // Na EDIÇÃO, o host próprio tem prioridade: o host da criação
                  // continua montado (bloco de rateio) e disputava o mesmo slot,
                  // fazendo o portal cair num <div> de 5px que ninguém vê.
                  const hostDoCard = parcelasHostEdicao || parcelasHost
                  return hostDoCard ? ReactDOM.createPortal(parcelasCard, hostDoCard) : parcelasCard
                })()}
              </aside>
            )}
          </div>
        )}

        <DialogFooter className="shrink-0 border-t pt-3 flex flex-col sm:flex-row gap-2 justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSaving}
            className="min-h-[44px] w-full sm:w-auto"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={
              isSaving ||
              loadingEditData ||
              isSeriesEmpty ||
              filiaisOptions.length === 0 ||
              (isCreationFlow && !panelValidations.isValid) ||
              Boolean(
                contaPagamentoMismatch &&
                String(header.tipo || '')
                  .trim()
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '') !== 'transferencia',
              ) ||
              recorrenciaBloqueada ||
              // TRAVA DE 100%: a soma das parcelas tem de fechar com o total do lote.
              !somaParcelasFechada
            }
            className="min-h-[44px] w-full sm:w-auto bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs font-medium"
          >
            {isSaving ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Salvando...
              </span>
            ) : editSeriesId ? (
              'Salvar Série'
            ) : isSingleItemEdit ? (
              'Salvar Lançamento'
            ) : (
              'Salvar Lote'
            )}
          </Button>
        </DialogFooter>

        {/* Diálogo de confirmação para substituição do lote atual por dados do XML ou PDF */}
        <AlertDialog open={showReplaceDialog} onOpenChange={setShowReplaceDialog}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Substituir lote atual?</AlertDialogTitle>
              <AlertDialogDescription>
                {pendingReplaceType === 'pdf'
                  ? 'O lote atual será substituído pelos dados do PDF. Deseja continuar?'
                  : 'O lote atual será substituído pelos dados do XML. Deseja continuar?'}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel
                onClick={() => {
                  setPendingXmlText(null)
                  setPendingPdfDataUrl(null)
                  setShowReplaceDialog(false)
                  if (xmlFileInputRef.current) {
                    xmlFileInputRef.current.value = ''
                  }
                  if (pdfFileInputRef.current) {
                    pdfFileInputRef.current.value = ''
                  }
                }}
              >
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={async () => {
                  if (pendingReplaceType === 'pdf') {
                    const dataToImport = pendingPdfDataUrl
                    setPendingPdfDataUrl(null)
                    setShowReplaceDialog(false)
                    if (dataToImport) {
                      await executePdfImport(dataToImport)
                    }
                  } else {
                    const textToImport = pendingXmlText
                    setPendingXmlText(null)
                    setShowReplaceDialog(false)
                    if (textToImport) {
                      await executeXmlImport(textToImport)
                    }
                  }
                }}
              >
                Sim, substituir
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Diálogo inline de Favorecido */}
        <FavorecidoDialog
          open={favorecidoDialogOpen}
          onOpenChange={setFavorecidoDialogOpen}
          favorecido={favorecidoEditingRecord}
          activeTipos={tiposFavorecidoList}
          tiposMap={tiposFavorecidoMap}
          onSubmit={handleSaveFavorecido}
          submitting={favorecidoIsSubmitting || favorecidoIsLoadingRecord}
        />

        {/* Diálogo de confirmação para choque de NF com rascunho automático ativo */}
        <AlertDialog
          open={showNfeShockDialog}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              setShowNfeShockDialog(false)
              setNfeShockMatch(null)
              pendingPayloadsToSaveRef.current = null
            }
          }}
        >
          <AlertDialogContent className="max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-amber-600 font-bold tracking-wide">
                Possível duplicata de NF
              </AlertDialogTitle>
              <AlertDialogDescription className="text-stone-700 text-sm space-y-3">
                {nfeShockMatch && (
                  <div className="bg-amber-50/70 border border-amber-200/80 rounded-lg p-3 text-xs space-y-1.5 text-stone-800">
                    <div>
                      <span className="font-semibold text-stone-900">Nota Fiscal:</span>{' '}
                      {nfeShockMatch.documento}
                    </div>
                    <div>
                      <span className="font-semibold text-stone-900">Favorecido:</span>{' '}
                      {nfeShockMatch.favorecidoNome}
                    </div>
                    <div>
                      <span className="font-semibold text-stone-900">Valor:</span>{' '}
                      {formatCurrency(nfeShockMatch.valor)}
                    </div>
                    <div>
                      <span className="font-semibold text-stone-900">Parcela:</span>{' '}
                      {nfeShockMatch.parcela}
                    </div>
                    <div>
                      <span className="font-semibold text-stone-900">Data:</span>{' '}
                      {nfeShockMatch.data}
                    </div>
                  </div>
                )}
                <p>
                  Já existe um rascunho automático ativo desta nota. Salvar novamente pode criar
                  duplicata na DRE.
                </p>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 sm:gap-2">
              <AlertDialogCancel
                autoFocus
                onClick={() => {
                  setShowNfeShockDialog(false)
                  setNfeShockMatch(null)
                  pendingPayloadsToSaveRef.current = null
                }}
              >
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                className="bg-primary hover:bg-[#731e34] text-primary-foreground"
                onClick={async () => {
                  const payloads = pendingPayloadsToSaveRef.current
                  setShowNfeShockDialog(false)
                  setNfeShockMatch(null)
                  pendingPayloadsToSaveRef.current = null
                  if (payloads && payloads.length > 0) {
                    await commitPayloads(payloads)
                  }
                }}
              >
                Salvar mesmo assim
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Diálogo de ALERTA no estilo F360 para possível duplicidade */}
        <AlertDialog
          open={showDuplicatesDialog}
          onOpenChange={(isOpen) => {
            if (!isOpen) {
              // Fechar via escape ou clique fora aborta o salvamento sem gravar nada
              setShowDuplicatesDialog(false)
              setDuplicateMatches([])
              setDuplicateTotalCount(0)
              pendingPayloadsToSaveRef.current = null
            }
          }}
        >
          <AlertDialogContent className="max-w-lg">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-amber-600 font-bold tracking-wide">
                ALERTA
              </AlertDialogTitle>
              <AlertDialogDescription className="text-stone-700 text-sm space-y-3">
                <p>
                  Foi encontrado um possível lançamento duplicado (mesmo documento, valor, filial e
                  favorecido). Deseja continuar mesmo assim?
                </p>
                {duplicateMatches.length > 0 && (
                  <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 space-y-2 text-xs">
                    <div className="font-semibold text-stone-800">
                      Lançamento(s) similar(es) encontrado(s):
                    </div>
                    <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {duplicateMatches.map((m) => {
                        const dateFormatted = isoToBRDate(m.data) || m.data || '-'
                        const favDisplay = m.favorecidoNome || 'Favorecido não informado'
                        const docDisplay = m.documento ? `Doc: ${m.documento}` : 'Sem documento'
                        const valDisplay = formatCurrency(m.valor)
                        return (
                          <li
                            key={m.id}
                            className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 border-b border-stone-200/70 pb-1.5 last:border-b-0 last:pb-0 text-stone-700"
                          >
                            <div className="min-w-0 flex-1 break-words">
                              <span className="font-medium text-stone-900">{dateFormatted}</span>
                              {' — '}
                              <span>{favDisplay}</span>
                              {m.filial ? ` (${m.filial})` : ''}
                              {' · '}
                              <span className="text-stone-500 font-mono break-all">
                                {docDisplay}
                              </span>
                            </div>
                            <span className="font-semibold text-stone-900 shrink-0 sm:pt-0.5">
                              {valDisplay}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                    {duplicateTotalCount > duplicateMatches.length && (
                      <p className="text-[11px] text-stone-500 italic pt-1">
                        e {duplicateTotalCount - duplicateMatches.length} outro(s) lançamento(s)
                        similar(es)
                      </p>
                    )}
                  </div>
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter className="gap-2 sm:gap-2">
              <AlertDialogCancel
                onClick={() => {
                  setShowDuplicatesDialog(false)
                  setDuplicateMatches([])
                  setDuplicateTotalCount(0)
                  pendingPayloadsToSaveRef.current = null
                }}
              >
                Não
              </AlertDialogCancel>
              <AlertDialogAction
                className="bg-primary hover:bg-[#731e34] text-primary-foreground"
                onClick={async () => {
                  const payloads = pendingPayloadsToSaveRef.current
                  setShowDuplicatesDialog(false)
                  setDuplicateMatches([])
                  setDuplicateTotalCount(0)
                  pendingPayloadsToSaveRef.current = null
                  if (payloads && payloads.length > 0) {
                    await commitPayloads(payloads)
                  }
                }}
              >
                Sim, continuar
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </DialogContent>
    </Dialog>
  )
}
