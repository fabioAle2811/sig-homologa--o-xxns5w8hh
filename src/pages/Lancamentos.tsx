import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import {
  Plus,
  Upload,
  Search,
  FilterX,
  TrendingUp,
  TrendingDown,
  DollarSign,
  CheckCircle2,
  Circle,
  Trash2,
  ChevronLeft,
  ChevronRight,
  FileText,
  X,
  AlertCircle,
  RefreshCw,
  Loader2,
  Check,
  ChevronsUpDown,
  ChevronsLeft,
  ChevronsRight,
  Package,
  ChevronUp,
  ChevronDown,
  Copy,
  Repeat,
  XCircle,
  Banknote,
  RotateCcw,
  AlertTriangle,
  Clock,
  Inbox,
  CheckSquare,
  Edit,
  Unlink,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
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

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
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
import { Skeleton } from '@/components/ui/skeleton'
import pb from '@/lib/pocketbase/client'
import { LancamentoLote, SimpleCombobox } from '@/components/LancamentoLote'
import type { ComboboxOption } from '@/components/LancamentoLote'

import { useSearchParams } from 'react-router-dom'
import { useToast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import { useDebounce } from '@/hooks/use-debounce'
import { useAuth } from '@/context/AuthContext'
import { useLancamentos, useUpdateLancamento } from '@/hooks/use-lancamentos'
import {
  exportarMogo,
  pararRecorrencia,
  retomarRecorrencia,
  getEditIdForLancamento,
  invalidateSummaryCache,
} from '@/services/lancamentos'
import { liquidarLancamento, liquidarLancamentosBatch } from '@/services/liquidacao'
import type { Lancamento } from '@/types/lancamentos'
import { fetchFiliais } from '@/services/filiais'
import type { LancamentoFilters } from '@/services/lancamentos'
import { cn } from '@/lib/utils'
import {
  digitsToCurrencyString,
  formatCurrencyValue,
  parseCurrencyInput,
} from '@/lib/mascara-moeda'
import { rejeitarLancamento } from '@/services/nfe-import-auto'
import { NfeCorrecaoModal } from '@/components/NfeCorrecaoModal'
import { RateioBadge, ExcluirRateioAction } from '@/components/RateioAcoes'
import { extrairMensagemErro } from '@/lib/mensagem-erro'
import { distribuicaoTaxasLote } from '@/lib/liquidacao-lote'
import { deveExibirBadgeDataAtipica, avaliarDataAtipica } from '@/lib/data-atipica'
import { FILTRO_PENDENTE_CONFERENCIA } from '@/lib/regras-fila'

const PAGE_SIZE_OPTIONS = [75, 150, 300] as const

// Paleta suave e elegante de 8 cores para marcação visual determinística de lotes
// Tons dessaturados que combinam perfeitamente com o tema stone/terracotta do app:
// 1. Azul acinzentado / Slate blue
// 2. Verde sálvia / Sage green
// 3. Âmbar suave / Warm amber
// 4. Terracota suave / Warm terracotta
// 5. Roxo acinzentado / Muted mauve
// 6. Teal suave / Soft teal
// 7. Oliva suave / Soft olive
// 8. Coral rosa acinzentado / Dusty rose
interface LoteColorConfig {
  borderColor: string
  bgTint: string
  hoverBgTint: string
}

/* PADRAO GRAFITE (18/11/2026): a tabela NAO se colore por lote.
   Antes eram 8 cores pasteis sorteadas por hash do lote tingindo a linha
   inteira (verde, ambar, terracota, malva, teal, oliva, rosa) — era o maior
   sinal de amadorismo da tela. Agora a linha fica neutra e o agrupamento
   por lote aparece so como uma barra vertical de 2px a esquerda: a mesma
   informacao, sem ruido de cor. */
const LOTE_PALETTE: readonly LoteColorConfig[] = [
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
  // As entradas seguintes existem apenas para satisfazer o indice do hash;
  // todas apontam para o mesmo marcador neutro.
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
  {
    borderColor: 'rgba(17, 20, 24, 0.35)',
    bgTint: 'transparent',
    hoverBgTint: 'transparent',
  },
]

const NEUTRO: LoteColorConfig = {
  borderColor: 'rgba(17, 20, 24, 0.35)',
  bgTint: 'transparent',
  hoverBgTint: 'transparent',
}

// Algoritmo DJB2 para hash estável e determinístico de string -> índice na paleta
function getLoteColor(loteId: unknown): LoteColorConfig | null {
  if (typeof loteId !== 'string') {
    return NEUTRO
  }
  const trimmed = loteId.trim()
  if (!trimmed) {
    return NEUTRO
  }

  let hash = 5381
  for (let i = 0; i < trimmed.length; i++) {
    hash = ((hash << 5) + hash + trimmed.charCodeAt(i)) | 0
  }
  const index = Math.abs(hash) % LOTE_PALETTE.length
  return LOTE_PALETTE[index]
}

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

function formatCurrency(val: number): string {
  return currencyFormatter.format(val || 0)
}

// Defensive date normalizer helper
function safeNormalizeDateString(val: unknown): string {
  if (typeof val === 'string') {
    return val.trim()
  }
  if (val instanceof Date && !isNaN(val.getTime())) {
    try {
      return val.toISOString().slice(0, 10)
    } catch {
      return ''
    }
  }
  return ''
}

function formatDate(dateStr: unknown): string {
  try {
    const str = safeNormalizeDateString(dateStr)
    if (!str || typeof str !== 'string' || str.length < 10) return '-'
    const isoDatePart = typeof str.slice === 'function' ? str.slice(0, 10) : ''
    if (!isoDatePart || typeof isoDatePart.split !== 'function') return '-'
    const parts = isoDatePart.split('-')
    if (
      Array.isArray(parts) &&
      parts.length === 3 &&
      typeof parts[0] === 'string' &&
      parts[0].length === 4
    ) {
      const [year, month, day] = parts
      return `${day}/${month}/${year}`
    }
    return str
  } catch {
    return '-'
  }
}

function formatDateShortYear(dateStr: unknown): string {
  try {
    const str = safeNormalizeDateString(dateStr)
    if (!str || typeof str !== 'string' || str.length < 10) return '-'
    const isoDatePart = typeof str.slice === 'function' ? str.slice(0, 10) : ''
    if (!isoDatePart || typeof isoDatePart.split !== 'function') return '-'
    const parts = isoDatePart.split('-')
    if (
      Array.isArray(parts) &&
      parts.length === 3 &&
      typeof parts[0] === 'string' &&
      parts[0].length === 4
    ) {
      const [year, month, day] = parts
      const shortYear =
        typeof year === 'string' && typeof year.slice === 'function' ? year.slice(-2) : year
      return `${day}/${month}/${shortYear}`
    }
    return str
  } catch {
    return '-'
  }
}
interface LancamentosLocalBoundaryProps {
  children: React.ReactNode
  onRetry?: () => void
}

interface LancamentosLocalBoundaryState {
  hasError: boolean
  error: Error | null
  retryCount: number
}

class LancamentosClassErrorBoundary extends React.Component<
  LancamentosLocalBoundaryProps,
  LancamentosLocalBoundaryState
> {
  constructor(props: LancamentosLocalBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null, retryCount: 0 }
  }

  static getDerivedStateFromError(error: Error): Partial<LancamentosLocalBoundaryState> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[LancamentosLocalBoundary] Erro de renderização capturado:', error, errorInfo)
  }

  handleReset = () => {
    this.setState((prev) => ({ hasError: false, error: null, retryCount: prev.retryCount + 1 }))
    if (this.props.onRetry) {
      this.props.onRetry()
    }
  }

  render() {
    if (this.state.hasError) {
      const err = this.state.error
      const errorMsg = err?.message || String(err || 'Erro desconhecido')
      return (
        <div
          className="space-y-6 animate-in fade-in duration-300 p-4 sm:p-6"
          key={this.state.retryCount}
        >
          <div className="flex flex-col items-center gap-4 py-12 px-4 text-center bg-card rounded-xl border border-stone-200 shadow-sm max-w-xl mx-auto">
            <AlertCircle className="w-12 h-12 text-destructive" />
            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">
                Não foi possível exibir os lançamentos
              </h2>
              <p className="text-sm text-muted-foreground">
                Ocorreu uma instabilidade pontual ao renderizar esta seção. Clique em tentar
                novamente para restaurar a exibição sem recarregar a URL.
              </p>
              {errorMsg && (
                <div className="p-3 mt-2 bg-destructive/10 text-destructive text-xs font-mono text-left rounded-md break-all max-h-32 overflow-y-auto">
                  {errorMsg}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 mt-2">
              <Button
                type="button"
                onClick={this.handleReset}
                className="gap-2 bg-primary text-white hover:bg-primary/90 h-11 min-h-[44px] px-5 font-semibold"
              >
                <RefreshCw className="w-4 h-4" /> Tentar novamente
              </Button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

function formatLocalDate(d: unknown): string {
  try {
    if (d instanceof Date && !isNaN(d.getTime())) {
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return `${y}-${m}-${day}`
    }
    if (typeof d === 'string' && d.trim().length >= 10) {
      return d.trim().slice(0, 10)
    }
    const now = new Date()
    const y = now.getFullYear()
    const m = String(now.getMonth() + 1).padStart(2, '0')
    const day = String(now.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  } catch {
    return ''
  }
}

// Helpers para janela padrão de competência (±60 dias)
function getTodayMinus60Days(): string {
  const d = new Date()
  d.setDate(d.getDate() - 60)
  return formatLocalDate(d)
}

function getTodayPlus60Days(): string {
  const d = new Date()
  d.setDate(d.getDate() + 60)
  return formatLocalDate(d)
}

export default function Lancamentos() {
  const [boundaryKey, setBoundaryKey] = useState<number>(0)
  const handleBoundaryRetry = useCallback(() => {
    setBoundaryKey((k) => k + 1)
  }, [])

  return (
    <LancamentosClassErrorBoundary key={boundaryKey} onRetry={handleBoundaryRetry}>
      <LancamentosContent />
    </LancamentosClassErrorBoundary>
  )
}

function LancamentosContent() {
  const { user } = useAuth()
  const { toast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  // Estado do diálogo Parar recorrência
  const [stopRecorrenciaTarget, setStopRecorrenciaTarget] = useState<Lancamento | null>(null)
  // Fábio 08/11: estado do diálogo Retomar série (encerrada_em)
  const [retomarRecorrenciaTarget, setRetomarRecorrenciaTarget] = useState<Lancamento | null>(null)
  const [retomandoRecorrencia, setRetomandoRecorrencia] = useState(false)
  const [stoppingRecorrencia, setStoppingRecorrencia] = useState<boolean>(false)

  // Estado do Popover da badge de recorrência "R"
  const [recurrencePopoverId, setRecurrencePopoverId] = useState<string | null>(null)

  // Estados de ordenação server-side (default: data desc)
  const [sortField, setSortField] = useState<string>('data')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')

  // Estado das abas de conferência ('todos' | 'aprovados' | 'pendentes' | 'dre')
  // 'dre' = camada DRE de vendas (lotes dre-vendas-*, receita gerencial) — fora do
  // diário por padrão (modelo contábil: banco é conciliação, DRE é gerencial)
  const [listingStatus, setListingStatus] = useState<'todos' | 'aprovados' | 'pendentes' | 'dre'>(
    'aprovados',
  )
  const [pendingCount, setPendingCount] = useState<number>(0)

  // Modal de edição inline compartilhada (NfeCorrecaoModal)
  const [correcaoModalOpen, setCorrecaoModalOpen] = useState(false)
  const [correcaoLancamento, setCorrecaoLancamento] = useState<Lancamento | null>(null)

  // Diálogo de confirmação para rejeitar rascunho
  const [rejectConfirmOpen, setRejectConfirmOpen] = useState(false)
  const [rejectTarget, setRejectTarget] = useState<Lancamento | null>(null)
  const [rejecting, setRejecting] = useState(false)

  // Desconciliação de conciliação órfã (conciliado=true sem conciliado_mov_id)
  const [desconciliarConfirmOpen, setDesconciliarConfirmOpen] = useState(false)
  const [desconciliarTarget, setDesconciliarTarget] = useState<Lancamento | null>(null)
  const [desconciliandoId, setDesconciliandoId] = useState<string | null>(null)

  // Loading para ações de aprovação
  const [approvingIds, setApprovingIds] = useState<Set<string>>(new Set())
  const [approvingBatch, setApprovingBatch] = useState(false)
  const [reativandoIds, setReativandoIds] = useState<Set<string>>(new Set())

  // Guarda para disparar o auto-open via query param lancamento_id apenas uma vez por transição/valor
  const handledLancamentoParamRef = useRef<string | null>(null)

  // Carrega contagem de rascunhos pendentes de conferência
  const refreshPendingCount = useCallback(async () => {
    try {
      const res = await pb.collection('lancamentos').getList(1, 1, {
        // Filtro vem do módulo central de regras da fila de conferência.
        filter: FILTRO_PENDENTE_CONFERENCIA,
        fields: 'id',
        requestKey: null,
      })
      setPendingCount(res.totalItems || 0)
    } catch (err) {
      console.warn('Erro ao carregar contagem de pendentes de conferência:', err)
    }
  }, [])

  useEffect(() => {
    refreshPendingCount()
  }, [refreshPendingCount])

  // Estados dos filtros da Toolbar
  const [dataDe, setDataDe] = useState<string>(() => getTodayMinus60Days())
  const [dataAte, setDataAte] = useState<string>(() => getTodayPlus60Days())
  const [vencimentoDe, setVencimentoDe] = useState<string>('')
  const [vencimentoAte, setVencimentoAte] = useState<string>('')
  const [dataPgtoDe, setDataPgtoDe] = useState<string>('')
  const [dataPgtoAte, setDataPgtoAte] = useState<string>('')
  const [filialFilter, setFilialFilter] = useState<string>('Todas')
  const [tipoFilter, setTipoFilter] = useState<string>('Todos')
  const [conciliadoFilter, setConciliadoFilter] = useState<string>('Todos')
  const [liquidadoFilter, setLiquidadoFilter] = useState<
    'Todos' | 'Liquidados' | 'Pendentes' | 'A Vencer D30' | 'Vencidos D30'
  >('Todos')
  const [validadoFilter, setValidadoFilter] = useState<'Todos' | 'Validados' | 'Pendentes'>('Todos')
  const [buscaInput, setBuscaInput] = useState<string>('')
  const [favorecidoFilter, setFavorecidoFilter] = useState<string>('')

  // FIX 2b: Saneamento defensivo de parâmetros legados de URL (fornecedor / fornecedor_id -> favorecido)
  useEffect(() => {
    const rawFornecedor = searchParams.get('fornecedor') || searchParams.get('fornecedor_id')
    if (rawFornecedor && rawFornecedor.trim()) {
      const targetVal = rawFornecedor.trim()
      setFavorecidoFilter(targetVal)
      const newParams = new URLSearchParams(searchParams)
      newParams.delete('fornecedor')
      newParams.delete('fornecedor_id')
      newParams.set('favorecido', targetVal)
      setSearchParams(newParams, { replace: true })
    }
  }, [searchParams, setSearchParams])
  const [contaPagamentoFilter, setContaPagamentoFilter] = useState<string>('')
  const [tipoMovFilter, setTipoMovFilter] = useState<string>('')
  const [transfMogoFilter, setTransfMogoFilter] = useState<string>('Todos')
  const [filiaisList, setFiliaisList] = useState<
    Array<{ id: string; nome: string; rotuloCurto: string }>
  >([])
  const [filiaisMap, setFiliaisMap] = useState<Record<string, string>>({})
  const [loadingFiliais, setLoadingFiliais] = useState<boolean>(true)

  useEffect(() => {
    let isMounted = true
    setLoadingFiliais(true)
    fetchFiliais()
      .then((lista) => {
        if (!isMounted) return
        const ativas = (Array.isArray(lista) ? lista : []).filter(
          (f) => f && f.ativa !== false && f.status !== 'Inativa' && f.status !== 'Rascunho',
        )

        const getRotuloCurto = (nomeOficial: string): string => {
          const trimmed = (nomeOficial || '').trim()
          if (!trimmed) return ''
          const stripped = trimmed.replace(/\s+Santo\s+Disco$/i, '').trim()
          return stripped || trimmed
        }

        const map: Record<string, string> = {}
        const items = ativas.map((f) => {
          const rotulo = getRotuloCurto(f.nome) || f.nome
          map[f.id] = rotulo
          return {
            id: f.id,
            nome: f.nome,
            rotuloCurto: rotulo,
          }
        })

        // Também inclui no map filiais inativas para exibição de histórico se houver
        for (const f of Array.isArray(lista) ? lista : []) {
          if (f?.id && !map[f.id]) {
            map[f.id] = getRotuloCurto(f.nome) || f.nome
          }
        }

        setFiliaisList(items)
        setFiliaisMap(map)
        setLoadingFiliais(false)
      })
      .catch((err) => {
        if (!isMounted) return
        console.warn('[Lancamentos] Erro ao carregar filiais:', err)
        setLoadingFiliais(false)
        toast({
          title: 'Nao foi possivel carregar as filiais',
          description: extrairMensagemErro(err),
          variant: 'destructive',
        })
      })

    return () => {
      isMounted = false
    }
  }, [toast])

  // Opções para os filtros da toolbar (SimpleCombobox)
  const [favorecidoOptions, setFavorecidoOptions] = useState<ComboboxOption[]>([])
  const defaultFavorecidoOptionsRef = useRef<ComboboxOption[]>([])
  const selectedFavorecidoOptionRef = useRef<ComboboxOption | null>(null)
  const [loadingFavorecidos, setLoadingFavorecidos] = useState<boolean>(false)

  // Opções para Item do Plano de Contas (SimpleCombobox)
  const [itemFilter, setItemFilter] = useState<string>('')
  const [recorrenteFilter, setRecorrenteFilter] = useState<'Todos' | 'Sim' | 'Nao'>('Todos')
  const [parceladoFilter, setParceladoFilter] = useState<'Todos' | 'Sim' | 'Nao'>('Todos')
  const [rateioFilter, setRateioFilter] = useState<'Todos' | 'Rateio' | 'Nao rateio'>('Todos')
  // Houston 08/11: inativos (duplicados de faxina / histórico morto) saem da lista por padrão.
  // Toggle "Inativos" no filtro de Validar para resgate manual (botão Reativar acessível quando ligado).
  // v0.0.2551: o checkbox virou ALTERNADOR — desmarcado = só ativos;
  // marcado = SOMENTE inativos (ativo=false), nunca a lista completa.
  const [mostrarInativos, setMostrarInativos] = useState<boolean>(false)
  const [itemPlanoContasOptions, setItemPlanoContasOptions] = useState<ComboboxOption[]>([])
  const [loadingItensPlanoContas, setLoadingItensPlanoContas] = useState<boolean>(false)

  const [rawContasPagamento, setRawContasPagamento] = useState<ComboboxOption[]>([])
  const [loadingFiltros, setLoadingFiltros] = useState<boolean>(true)

  // Debounce nos filtros (~400ms) para evitar disparos prematuros em escolhas rápidas (ex: De e Até)
  const debouncedDataDe = useDebounce(dataDe, 400)
  const debouncedDataAte = useDebounce(dataAte, 400)
  const debouncedVencimentoDe = useDebounce(vencimentoDe, 400)
  const debouncedVencimentoAte = useDebounce(vencimentoAte, 400)
  const debouncedDataPgtoDe = useDebounce(dataPgtoDe, 400)
  const debouncedDataPgtoAte = useDebounce(dataPgtoAte, 400)
  const debouncedFilialFilter = useDebounce(filialFilter, 400)
  const debouncedTipoFilter = useDebounce(tipoFilter, 400)
  const debouncedConciliadoFilter = useDebounce(conciliadoFilter, 400)
  const debouncedLiquidadoFilter = useDebounce(liquidadoFilter, 400)
  const debouncedValidadoFilter = useDebounce(validadoFilter, 400)
  const debouncedFavorecidoFilter = useDebounce(favorecidoFilter, 400)
  const debouncedContaPagamentoFilter = useDebounce(contaPagamentoFilter, 400)
  const debouncedTipoMovFilter = useDebounce(tipoMovFilter, 400)
  const debouncedTransfMogoFilter = useDebounce(transfMogoFilter, 400)
  const debouncedItemFilter = useDebounce(itemFilter, 400)
  const debouncedRecorrenteFilter = useDebounce(recorrenteFilter, 400)
  const debouncedParceladoFilter = useDebounce(parceladoFilter, 400)
  const debouncedRateioFilter = useDebounce(rateioFilter, 400)
  // Debounce textual de 300ms
  const debouncedBusca = useDebounce(buscaInput, 300)

  // Montagem do objeto de filtros debouncados para o hook com try/catch
  const activeFilters = useMemo<LancamentoFilters>(() => {
    try {
      const f: LancamentoFilters = {}
      if (debouncedDataDe) f.data_de = debouncedDataDe
      if (debouncedDataAte) f.data_ate = debouncedDataAte
      if (debouncedVencimentoDe) f.vencimento_de = debouncedVencimentoDe
      if (debouncedVencimentoAte) f.vencimento_ate = debouncedVencimentoAte
      if (debouncedDataPgtoDe) f.data_pgto_de = debouncedDataPgtoDe
      if (debouncedDataPgtoAte) f.data_pgto_ate = debouncedDataPgtoAte
      if (debouncedFilialFilter !== 'Todas') f.filial = debouncedFilialFilter
      if (debouncedTipoFilter !== 'Todos') f.tipo = debouncedTipoFilter
      if (debouncedConciliadoFilter === 'Conciliados') f.conciliado = true
      if (debouncedConciliadoFilter === 'Nao Conciliados') f.conciliado = false
      if (debouncedLiquidadoFilter !== 'Todos') f.liquidado = debouncedLiquidadoFilter
      if (debouncedValidadoFilter !== 'Todos') f.validado = debouncedValidadoFilter
      if (listingStatus === 'pendentes') {
        f.aguardando_aprovacao = true
        // Blindagem da fila de conferência: só é pendente quando aguardando_aprovacao
        // é true E validado é false (registro já validado sai da fila).
        f.validado = 'Pendentes'
      } else if (listingStatus === 'aprovados') {
        f.aguardando_aprovacao = false
      }
      // Houston 08/11: oculta inativos por padrão (regra dos zumbis do service, L492)
      // v0.0.2551: o checkbox virou alternador — desmarcado = só ativos;
      // marcado = SOMENTE inativos (somente_inativos → ativo = false), não a lista completa.
      if (mostrarInativos) f.somente_inativos = true
      else f.somente_ativos = true
      // No modo 'todos', nenhuma restrição sobre aguardando_aprovacao é injetada
      // Aba "DRE de vendas": mostra APENAS a camada gerencial (lotes dre-vendas-*)
      if (listingStatus === 'dre') {
        f.somente_dre_vendas = true
      }
      if (debouncedBusca?.trim()) f.busca = debouncedBusca.trim()
      if (debouncedFavorecidoFilter) f.favorecido = debouncedFavorecidoFilter
      if (debouncedContaPagamentoFilter) f.conta_pagamento = debouncedContaPagamentoFilter
      if (debouncedTipoMovFilter) f.tipo_mov = debouncedTipoMovFilter
      if (debouncedTransfMogoFilter && debouncedTransfMogoFilter !== 'Todos') {
        f.transf_mogo = debouncedTransfMogoFilter
      }
      if (debouncedItemFilter) {
        f.item = debouncedItemFilter
      }
      if (debouncedRecorrenteFilter && debouncedRecorrenteFilter !== 'Todos') {
        f.recorrente = debouncedRecorrenteFilter
      }
      if (debouncedParceladoFilter && debouncedParceladoFilter !== 'Todos') {
        f.parcelado = debouncedParceladoFilter
      }
      if (debouncedRateioFilter && debouncedRateioFilter !== 'Todos') {
        f.rateio = debouncedRateioFilter
      }

      // Ordenação server-side com tiebreaker ',lote_id,parcela_atual'
      // Colunas ordenadas no frontend (validado, liquidado) usam ordenação padrão por data no backend
      if (sortField) {
        if (sortField === 'validado' || sortField === 'liquidado') {
          f.sort = '-data,lote_id,parcela_atual'
        } else {
          const prefix = sortDir === 'desc' ? '-' : ''
          f.sort = `${prefix}${sortField},lote_id,parcela_atual`
        }
      }
      return f
    } catch {
      return {}
    }
  }, [
    debouncedDataDe,
    debouncedDataAte,
    debouncedVencimentoDe,
    debouncedVencimentoAte,
    debouncedDataPgtoDe,
    debouncedDataPgtoAte,
    debouncedFilialFilter,
    debouncedTipoFilter,
    debouncedConciliadoFilter,
    debouncedLiquidadoFilter,
    debouncedValidadoFilter,
    debouncedBusca,
    debouncedFavorecidoFilter,
    debouncedContaPagamentoFilter,
    debouncedTipoMovFilter,
    debouncedTransfMogoFilter,
    debouncedItemFilter,
    debouncedRecorrenteFilter,
    debouncedParceladoFilter,
    debouncedRateioFilter,
    mostrarInativos,
    listingStatus,
    sortField,
    sortDir,
  ])

  const hasActiveFilters = useMemo(() => {
    try {
      return (
        Boolean(dataDe) ||
        Boolean(dataAte) ||
        Boolean(vencimentoDe) ||
        Boolean(vencimentoAte) ||
        Boolean(dataPgtoDe) ||
        Boolean(dataPgtoAte) ||
        filialFilter !== 'Todas' ||
        tipoFilter !== 'Todos' ||
        conciliadoFilter !== 'Todos' ||
        liquidadoFilter !== 'Todos' ||
        validadoFilter !== 'Todos' ||
        Boolean(buscaInput?.trim()) ||
        Boolean(favorecidoFilter) ||
        Boolean(contaPagamentoFilter) ||
        Boolean(tipoMovFilter) ||
        transfMogoFilter !== 'Todos' ||
        Boolean(itemFilter) ||
        recorrenteFilter !== 'Todos' ||
        parceladoFilter !== 'Todos' ||
        rateioFilter !== 'Todos'
      )
    } catch {
      return false
    }
  }, [
    dataDe,
    dataAte,
    vencimentoDe,
    vencimentoAte,
    dataPgtoDe,
    dataPgtoAte,
    filialFilter,
    tipoFilter,
    conciliadoFilter,
    liquidadoFilter,
    validadoFilter,
    buscaInput,
    favorecidoFilter,
    contaPagamentoFilter,
    tipoMovFilter,
    transfMogoFilter,
    itemFilter,
    recorrenteFilter,
    parceladoFilter,
    rateioFilter,
  ])

  // Estado de tamanho da página (default 75, opções 75, 150, 300)
  const [pageSize, setPageSize] = useState<number>(75)

  // Hook principal de lançamentos com paginação server-side e realtime debounced
  const {
    lancamentos,
    loading,
    refreshing,
    error,
    refetch,
    page: currentPage,
    totalPages,
    totalItems,
    setPage: setCurrentPage,
    summary,
    updateLancamentoLocally,
  } = useLancamentos(activeFilters, pageSize)

  const handlePageSizeChange = useCallback(
    (newSizeStr: string) => {
      const newSize = Number(newSizeStr)
      if (!isNaN(newSize) && newSize > 0) {
        setPageSize(newSize)
        setCurrentPage(1)
      }
    },
    [setCurrentPage],
  )

  const handleClearFilters = useCallback(() => {
    setDataDe(getTodayMinus60Days())
    setDataAte(getTodayPlus60Days())
    setVencimentoDe('')
    setVencimentoAte('')
    setDataPgtoDe('')
    setDataPgtoAte('')
    setFilialFilter('Todas')
    setTipoFilter('Todos')
    setConciliadoFilter('Todos')
    setLiquidadoFilter('Todos')
    setValidadoFilter('Todos')
    setBuscaInput('')
    setFavorecidoFilter('')
    setContaPagamentoFilter('')
    setTipoMovFilter('')
    setTransfMogoFilter('Todos')
    setItemFilter('')
    setRecorrenteFilter('Todos')
    setParceladoFilter('Todos')
    setRateioFilter('Todos')
    setMostrarInativos(false)
    setSortField('data')
    setSortDir('desc')
    if (defaultFavorecidoOptionsRef.current.length > 0) {
      setFavorecidoOptions(defaultFavorecidoOptionsRef.current)
    }
    selectedFavorecidoOptionRef.current = null
    setCurrentPage(1)
  }, [setCurrentPage])

  const handleSort = useCallback(
    (field: string) => {
      if (sortField === field) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
      } else {
        setSortField(field)
        setSortDir('asc')
      }
      setCurrentPage(1)
    },
    [sortField, setCurrentPage],
  )

  // Busca server-side com debounce para Favorecido (CHANGE 2)
  const handleFavorecidoSearch = useCallback(async (searchTerm: string) => {
    const term = searchTerm.trim()
    if (!term) {
      const base = defaultFavorecidoOptionsRef.current
      if (
        selectedFavorecidoOptionRef.current &&
        !base.some((o) => o.value === selectedFavorecidoOptionRef.current?.value)
      ) {
        setFavorecidoOptions([selectedFavorecidoOptionRef.current, ...base])
      } else {
        setFavorecidoOptions(base)
      }
      return
    }

    setLoadingFavorecidos(true)
    try {
      // FIX 11/11/2026: a busca exigia a FRASE INTEIRA como substring contígua —
      // "elen de so" não casava com "Elen Sousa de Seoane" (o "de" está no meio de
      // outro trecho), então a lista vinha vazia e o combobox dizia "Nenhum
      // favorecido disponível". Agora cada palavra precisa aparecer em algum campo,
      // em qualquer ordem (PocketBase ~ = contém, case-insensitive).
      const palavras = term
        .split(/\s+/)
        .map((w) => w.replace(/"/g, '\\"').trim())
        .filter(Boolean)
      const clausulas = palavras.map((w) => `(nome ~ "${w}" || cnpj ~ "${w}")`)
      const filter =
        clausulas.length > 0 ? 'ativo = true && ' + clausulas.join(' && ') : 'ativo = true'

      const res = await pb.collection('fornecedores').getList(1, 50, {
        filter,
        sort: 'nome',
        fields: 'id,nome,cnpj',
        requestKey: null,
      })

      const opts: ComboboxOption[] = (Array.isArray(res.items) ? res.items : [])
        .map((r) => {
          const id = String(r?.id || '').trim()
          const nome = String(r?.nome || '').trim()
          const cnpj = String(r?.cnpj || '').trim()
          return {
            value: id,
            label: nome,
            sublabel: cnpj || undefined,
            searchText: `${nome} ${cnpj}`.trim(),
          }
        })
        .filter((o) => Boolean(o.value && o.label))

      // Garantir que a opção selecionada permaneça visível nos resultados
      if (
        selectedFavorecidoOptionRef.current &&
        !opts.some((o) => o.value === selectedFavorecidoOptionRef.current?.value)
      ) {
        setFavorecidoOptions([selectedFavorecidoOptionRef.current, ...opts])
      } else {
        setFavorecidoOptions(opts)
      }
    } catch (err) {
      console.warn('Erro ao buscar favorecidos para filtro:', err)
    } finally {
      setLoadingFavorecidos(false)
    }
  }, [])

  const handleFavorecidoResetSearch = useCallback(() => {
    const base = defaultFavorecidoOptionsRef.current
    if (
      selectedFavorecidoOptionRef.current &&
      !base.some((o) => o.value === selectedFavorecidoOptionRef.current?.value)
    ) {
      setFavorecidoOptions([selectedFavorecidoOptionRef.current, ...base])
    } else {
      setFavorecidoOptions(base)
    }
  }, [])

  const handleFavorecidoChange = useCallback(
    (val: string) => {
      setFavorecidoFilter(val)
      if (!val) {
        selectedFavorecidoOptionRef.current = null
      } else {
        const found = favorecidoOptions.find((o) => o.value === val)
        if (found) {
          selectedFavorecidoOptionRef.current = found
        }
      }
    },
    [favorecidoOptions],
  )

  // Carrega opções dos filtros no mount com projeção leve (fields: 'id,nome,cnpj')
  useEffect(() => {
    let isMounted = true
    async function loadFiltrosData() {
      try {
        setLoadingFiltros(true)
        setLoadingItensPlanoContas(true)
        const [fornecedoresRecords, contasRecords, planoRecords] = await Promise.all([
          pb
            .collection('fornecedores')
            .getList(1, 50, {
              filter: 'ativo = true',
              sort: 'nome',
              fields: 'id,nome,cnpj',
              requestKey: null,
            })
            .then((res) => res.items)
            .catch((err) => {
              console.warn('Não foi possível carregar fornecedores para filtros:', err)
              return []
            }),
          pb
            .collection('contas_pagamento')
            .getFullList({
              filter: 'ativo = true',
              sort: 'nome',
              fields: 'id,nome,tipo',
              requestKey: null,
            })
            .catch((err) => {
              console.warn('Não foi possível carregar contas_pagamento para filtros:', err)
              return []
            }),
          // 2A (12/11/2026): projeção enxuta. A tela monta o caminho subindo por
          // conta_pai e usa nome/codigo/nivel no dropdown. `tipo` e `conta_pai_nome`
          // não são lidos em nenhum ponto desta tela — ficaram de fora.
          pb
            .collection('plano_contas_itens')
            .getFullList({
              filter: 'ativo = true',
              sort: 'codigo',
              fields: 'id,nome,codigo,nivel,conta_pai',
              requestKey: null,
            })
            .catch((err) => {
              console.warn('Não foi possível carregar plano_contas_itens para filtros:', err)
              return []
            }),
        ])

        if (!isMounted) return

        const favOpts: ComboboxOption[] = Array.isArray(fornecedoresRecords)
          ? fornecedoresRecords
              .map((r) => {
                const id = String(r?.id || '').trim()
                const nome = String(r?.nome || '').trim()
                const cnpj = String(r?.cnpj || '').trim()
                return {
                  value: id,
                  label: nome || id,
                  sublabel: cnpj || undefined,
                  searchText: `${nome} ${cnpj}`.trim(),
                }
              })
              .filter((o) => Boolean(o.value && o.label))
          : []
        defaultFavorecidoOptionsRef.current = favOpts
        setFavorecidoOptions(favOpts)

        const cpOpts: ComboboxOption[] = Array.isArray(contasRecords)
          ? contasRecords
              .map((r) => {
                const id = String(r?.id || '').trim()
                const nome = String(r?.nome || '').trim()
                const tipo = String(r?.tipo || '').trim()
                return {
                  value: id,
                  label: nome || id,
                  sublabel: tipo || undefined,
                  searchText: `${nome} ${tipo}`.trim(),
                }
              })
              .filter((o) => Boolean(o.value && o.label))
          : []
        setRawContasPagamento(cpOpts)

        // Filtra idealmente contas analíticas (nível 4 ou tipo === 'Analitica')
        // Se houver contas analíticas, usa elas; caso contrário usa todas as ativas
        const allPlano = Array.isArray(planoRecords) ? planoRecords : []
        const parentIdSet = new Set(
          allPlano.map((p) => String(p?.conta_pai || '').trim()).filter(Boolean),
        )
        const analiticas = allPlano.filter((r) => {
          const isAnaliticaType = r?.tipo === 'Analitica' || (!r?.tipo && r?.nivel === 4)
          const isLeaf = !parentIdSet.has(String(r?.id || '').trim())
          return isAnaliticaType || isLeaf
        })
        const targetPlano = analiticas.length > 0 ? analiticas : allPlano

        const itemOpts: ComboboxOption[] = targetPlano
          .map((r) => {
            const id = String(r?.id || '').trim()
            const nome = String(r?.nome || '').trim()
            const codigo = r?.codigo != null ? String(r.codigo) : ''
            const paiNome = String(r?.conta_pai_nome || '').trim()
            return {
              value: id,
              label: nome || id,
              sublabel: codigo
                ? `${codigo}${paiNome ? ` • ${paiNome}` : ''}`
                : paiNome || undefined,
              searchText: `${nome} ${codigo} ${paiNome}`.trim(),
            }
          })
          .filter((o) => Boolean(o.value && o.label))
        setItemPlanoContasOptions(itemOpts)
      } catch (err) {
        console.error('Erro ao carregar filtros:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao carregar filtros',
          description: 'Não foi possível carregar as opções dos filtros.',
        })
      } finally {
        if (isMounted) {
          setLoadingFiltros(false)
          setLoadingItensPlanoContas(false)
        }
      }
    }

    loadFiltrosData()
    return () => {
      isMounted = false
    }
  }, [toast])

  // Opções para Conta de Pagamento com try/catch
  const contaPagamentoComboboxOptions = useMemo<ComboboxOption[]>(() => {
    try {
      return Array.isArray(rawContasPagamento) ? rawContasPagamento : []
    } catch {
      return []
    }
  }, [rawContasPagamento])
  // Mutators
  const { mutate: updateLancamentoMutate } = useUpdateLancamento()

  // Modal de Liquidação de Parcela
  const [liquidarModalOpen, setLiquidarModalOpen] = useState<boolean>(false)
  const [liquidarTarget, setLiquidarTarget] = useState<Lancamento | null>(null)
  const [liquidarBulkTargets, setLiquidarBulkTargets] = useState<Lancamento[] | null>(null)
  const [bulkLiquidatingProgress, setBulkLiquidatingProgress] = useState<{
    current: number
    total: number
  } | null>(null)
  const [liquidarDataQuitacao, setLiquidarDataQuitacao] = useState<string>(() =>
    formatLocalDate(new Date()),
  )
  const [liquidarContaId, setLiquidarContaId] = useState<string>('')
  const [liquidarModo, setLiquidarModo] = useState<'taxas' | 'total'>('taxas')
  const [liquidarMulta, setLiquidarMulta] = useState<string>('')
  const [liquidarJuros, setLiquidarJuros] = useState<string>('')
  const [liquidarOutrasTaxas, setLiquidarOutrasTaxas] = useState<string>('')
  const [liquidarDesconto, setLiquidarDesconto] = useState<string>('')
  const [liquidarValorTotal, setLiquidarValorTotal] = useState<string>('')
  const [liquidarObs, setLiquidarObs] = useState<string>('')
  const [liquidandoLancamento, setLiquidandoLancamento] = useState<boolean>(false)
  const [reabrindoId, setReabrindoId] = useState<string | null>(null)
  const [divergenceAlertOpen, setDivergenceAlertOpen] = useState<boolean>(false)

  // Modal de Lançamento em Lote (Criação / Edição / Duplicação)
  const [loteModalOpen, setLoteModalOpen] = useState<boolean>(false)
  const [editLoteId, setEditLoteId] = useState<string | null>(null)
  const [openingEditId, setOpeningEditId] = useState<string | null>(null)
  const [duplicateLoteId, setDuplicateLoteId] = useState<string | null>(null)
  const [editSeriesId, setEditSeriesId] = useState<string | null>(null)
  const [editSeriesFrom, setEditSeriesFrom] = useState<string | null>(null)

  // Estado de edição inline da célula Vcto (desktop)
  const [editingVctoId, setEditingVctoId] = useState<string | null>(null)
  const [editingVctoValue, setEditingVctoValue] = useState<string>('')
  const [savingVctoId, setSavingVctoId] = useState<string | null>(null)
  const isCancellingVctoRef = useRef<boolean>(false)

  // Lançamentos já paginados no server-side com blindagem defensiva e try/catch
  const safeLancamentos = Array.isArray(lancamentos) ? lancamentos : []
  const paginatedLancamentos = useMemo(() => {
    try {
      if (!Array.isArray(safeLancamentos)) return []
      if (sortField === 'validado') {
        return [...safeLancamentos].sort((a, b) => {
          try {
            if (!a && !b) return 0
            if (!a) return 1
            if (!b) return -1
            const aVal = a?.validado ? 1 : 0
            const bVal = b?.validado ? 1 : 0
            return sortDir === 'asc' ? aVal - bVal : bVal - aVal
          } catch {
            return 0
          }
        })
      }
      if (sortField === 'liquidado') {
        return [...safeLancamentos].sort((a, b) => {
          try {
            if (!a && !b) return 0
            if (!a) return 1
            if (!b) return -1
            const aVal = a?.liquidado === true ? 1 : 0
            const bVal = b?.liquidado === true ? 1 : 0
            return sortDir === 'asc' ? aVal - bVal : bVal - aVal
          } catch {
            return 0
          }
        })
      }
      if (sortField === 'data_liquidacao') {
        // Ordenação de data_liquidacao colocando vazios por último na ordem ascendente
        return [...safeLancamentos].sort((a, b) => {
          try {
            if (!a && !b) return 0
            if (!a) return 1
            if (!b) return -1
            const aDate = a?.data_liquidacao ? String(a.data_liquidacao).trim() : ''
            const bDate = b?.data_liquidacao ? String(b.data_liquidacao).trim() : ''
            if (!aDate && !bDate) return 0
            if (!aDate) return 1 // nulos/vazios sempre ao final
            if (!bDate) return -1
            return sortDir === 'asc' ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate)
          } catch {
            return 0
          }
        })
      }
      return safeLancamentos
    } catch (err) {
      console.error('[Lancamentos] Erro na ordenação de paginatedLancamentos:', err)
      return safeLancamentos
    }
  }, [safeLancamentos, sortField, sortDir])

  // Mapa de controle de estoque por id de conta do plano de contas (controla_estoque === true)
  const [contasControlaEstoqueMap, setContasControlaEstoqueMap] = useState<Record<string, boolean>>(
    {},
  )

  // DESTAQUE DE ITEM SEM VINCULO (Fabio, 14/12/2026).
  //
  // A grade NAO muda de layout: nenhuma coluna, nenhum campo, nenhuma posicao.
  // A linha apenas acende em vermelho quando a compra esta numa conta que
  // controla estoque, tem quantidade e NAO tem item — nem `sku`/`produto` no
  // lancamento, nem `origem_id` no espelho da conta. E o unico caso em que a
  // compra existe e nao alimenta o custo medio.
  //
  // Medido em 14/12/2026, 11.942 lancamentos ativos:
  //   · conta que controla estoque + qtd>0 + SEM item em lugar nenhum = 0 hoje.
  //     Ou seja: a marca nasce apagada e so acende quando o defeito aparecer.
  //   · a condicao NAO pode ser "sem sku": 2.640 compras estao em conta
  //     contabil (Salarios 273, Licencas 140, Juros 135...) e 9.464 lancamentos
  //     sao despesa sem quantidade — marcar isso pintaria a base de vermelho
  //     sem significar nada.
  const [contasComportamentoMap, setContasComportamentoMap] = useState<
    Record<string, { controla_estoque: boolean; comportamento_item: string; origem_id: string }>
  >({})
  useEffect(() => {
    let cancelled = false
    try {
      const distinctContaIds = Array.from(
        new Set(
          paginatedLancamentos
            .map((item) => (item?.conta ? String(item.conta).trim() : ''))
            .filter((id): id is string => Boolean(id)),
        ),
      )

      const missingIds = distinctContaIds.filter((id) => !(id in contasControlaEstoqueMap))
      if (missingIds.length === 0) return

      const filterExpr = missingIds.map((id) => `id = "${id}"`).join(' || ')
      pb.collection('plano_contas_itens')
        .getFullList({
          filter: filterExpr,
          fields: 'id,controla_estoque,comportamento_item,origem_id',
          requestKey: null,
        })
        .then((records) => {
          if (cancelled) return
          setContasControlaEstoqueMap((prev) => {
            const next = { ...prev }
            for (const id of missingIds) {
              next[id] = false
            }
            for (const r of records) {
              next[r.id] = Boolean(r.controla_estoque)
            }
            return next
          })
          // Mesmos registros alimentam o destaque de item sem vinculo.
          setContasComportamentoMap((prev) => {
            const next = { ...prev }
            for (const id of missingIds) {
              next[id] = { controla_estoque: false, comportamento_item: '', origem_id: '' }
            }
            for (const r of records) {
              next[r.id] = {
                controla_estoque: Boolean(r.controla_estoque),
                comportamento_item: String(r.comportamento_item || ''),
                origem_id: String(r.origem_id || ''),
              }
            }
            return next
          })
        })
        .catch((err) => {
          console.warn('[Lancamentos] Erro ao carregar controla_estoque das contas:', err)
        })
    } catch (err) {
      console.warn('[Lancamentos] Erro ao preparar busca de contas com controla_estoque:', err)
    }

    return () => {
      cancelled = true
    }
  }, [paginatedLancamentos, contasControlaEstoqueMap])

  // Estado de seleção individual e em massa (IDs dos lançamentos)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkDeleting, setBulkDeleting] = useState<boolean>(false)
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState<boolean>(false)
  const [bulkMogoProcessing, setBulkMogoProcessing] = useState<boolean>(false)
  const [exportandoMogo, setExportandoMogo] = useState<boolean>(false)
  const [bulkValidating, setBulkValidating] = useState<boolean>(false)

  const [loteAutoImport, setLoteAutoImport] = useState<'xml' | 'pdf' | undefined>(undefined)

  // Abre LancamentoLote em modo criação
  const handleOpenCreate = useCallback(() => {
    setEditLoteId(null)
    setDuplicateLoteId(null)
    setEditSeriesId(null)
    setEditSeriesFrom(null)
    setLoteAutoImport(undefined)
    setLoteModalOpen(true)
  }, [])

  // Abre LancamentoLote em modo criação com auto-importação de XML
  const handleOpenImportXml = useCallback(() => {
    setEditLoteId(null)
    setDuplicateLoteId(null)
    setEditSeriesId(null)
    setEditSeriesFrom(null)
    setLoteAutoImport('xml')
    setLoteModalOpen(true)
  }, [])

  // Abre LancamentoLote em modo criação com auto-importação de PDF
  const handleOpenImportPdf = useCallback(() => {
    setEditLoteId(null)
    setDuplicateLoteId(null)
    setEditSeriesId(null)
    setEditSeriesFrom(null)
    setLoteAutoImport('pdf')
    setLoteModalOpen(true)
  }, [])

  // Abre LancamentoLote em modo edição: se for rascunho importado ou série "Sempre", passa SEMPRE o próprio ID individual;
  // senão se tem lote_id passa lote_id, fallback para item.id com guarda de erro
  const handleOpenEdit = useCallback(
    (item: Lancamento) => {
      try {
        if (!item || !item.id) return
        const loteIdToEdit = getEditIdForLancamento(item)

        setOpeningEditId(String(item.id).trim())
        setDuplicateLoteId(null)
        setEditSeriesId(null)
        setEditSeriesFrom(null)
        setEditLoteId(loteIdToEdit)
        setLoteModalOpen(true)
        setTimeout(() => {
          setOpeningEditId(null)
        }, 600)
      } catch (err) {
        setOpeningEditId(null)
        console.warn('[Lancamentos] Erro ao abrir edição de lote:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao abrir edição',
          description: 'Não foi possível carregar os dados deste lançamento para edição.',
        })
      }
    },
    [toast],
  )

  // Auto-abertura de lançamento a partir do query param lancamento_id
  const targetLancamentoId = searchParams.get('lancamento_id')?.trim() || null

  useEffect(() => {
    if (targetLancamentoId) {
      setListingStatus('pendentes')
    }
  }, [targetLancamentoId])

  useEffect(() => {
    if (!targetLancamentoId) {
      handledLancamentoParamRef.current = null
      return
    }

    if (handledLancamentoParamRef.current === targetLancamentoId) {
      return
    }

    if (loading) {
      return
    }

    const found = safeLancamentos.find((item) => String(item?.id).trim() === targetLancamentoId)
    if (found) {
      handledLancamentoParamRef.current = targetLancamentoId
      handleOpenEdit(found)
    } else {
      handledLancamentoParamRef.current = targetLancamentoId
    }
  }, [targetLancamentoId, loading, safeLancamentos, handleOpenEdit])

  // Editar ocorrência única de série "Sempre": SÓ o item.id (nunca lote_id)
  const handleOpenEditOcorrencia = useCallback(
    (item: Lancamento) => {
      try {
        if (!item || !item.id) return
        setDuplicateLoteId(null)
        setEditSeriesId(null)
        setEditSeriesFrom(null)
        setEditLoteId(String(item.id).trim())
        setLoteModalOpen(true)
      } catch (err) {
        console.warn('[Lancamentos] Erro ao abrir edição de ocorrência:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao abrir edição',
          description: 'Não foi possível carregar os dados desta ocorrência para edição.',
        })
      }
    },
    [toast],
  )

  // Editar série inteira "Sempre": editSeriesId = item.recorrencia_id e editSeriesFrom = item.vencimento
  const handleOpenEditSerie = useCallback(
    (item: Lancamento) => {
      try {
        if (!item || !item.recorrencia_id) {
          toast({
            variant: 'destructive',
            title: 'Erro ao abrir série',
            description: 'Identificador de recorrência não encontrado para este lançamento.',
          })
          return
        }
        setDuplicateLoteId(null)
        setEditLoteId(null)
        setEditSeriesId(String(item.recorrencia_id).trim())
        setEditSeriesFrom(item.vencimento ? String(item.vencimento).trim() : '')
        setLoteModalOpen(true)
      } catch (err) {
        console.warn('[Lancamentos] Erro ao abrir edição de série:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao abrir série',
          description: 'Não foi possível carregar a série para edição.',
        })
      }
    },
    [toast],
  )

  // Duplicar lançamento selecionado: abre o registro no formulário pré-preenchido em modo criação
  const handleDuplicateSelected = useCallback(() => {
    if (selectedIds.size !== 1) return
    const selectedId = Array.from(selectedIds)[0]
    if (!selectedId) return

    // Localiza o lançamento entre os já carregados
    const found = safeLancamentos.find((l) => String(l?.id) === selectedId)
    const rawLoteId = found && typeof found.lote_id === 'string' ? found.lote_id.trim() : ''
    const targetLoteId = rawLoteId || selectedId

    setEditLoteId(null)
    setEditSeriesId(null)
    setEditSeriesFrom(null)
    setDuplicateLoteId(targetLoteId)
    setLoteAutoImport(undefined)
    setLoteModalOpen(true)
  }, [selectedIds, safeLancamentos])

  const handleCloseLoteModal = useCallback(() => {
    setLoteModalOpen(false)
    setEditLoteId(null)
    setOpeningEditId(null)
    setDuplicateLoteId(null)
    setEditSeriesId(null)
    setEditSeriesFrom(null)
    setLoteAutoImport(undefined)
    refetch()
  }, [refetch])

  const handleToggleValidado = async (item: Lancamento) => {
    if (!item || !item.id) return
    const itemId = String(item.id).trim()
    if (!itemId) return

    const prevValidado = item?.validado === true
    const nextValidado = !prevValidado

    // Se a intenção for desvalidar (de true para false), impede se estiver liquidado ou conciliado
    if (prevValidado && !nextValidado) {
      const isLiquidado = item.liquidado === true
      const rawConciliadoMovId = (item as unknown as { conciliado_mov_id?: string | null })
        .conciliado_mov_id
      const isConciliado =
        item.conciliado === true ||
        (typeof rawConciliadoMovId === 'string' && rawConciliadoMovId.trim() !== '')

      if (isLiquidado || isConciliado) {
        toast({
          variant: 'destructive',
          title: 'Ação não permitida',
          description: 'Reabra a liquidação antes de desvalidar',
        })
        return
      }
    }

    // VALID POR ITEM NO PARCELADO (Fábio, 09/12/2026).
    //
    // Num lote parcelado a linha da grade é (item x parcela), então validar UMA
    // linha significava "chegaram os 8 copos da parcela 1", que não existe: a
    // mercadoria chega uma vez. O VALID passa a agir sobre TODAS as parcelas do
    // mesmo item, e não sobre as dos outros itens da mesma compra.
    //
    // A IDENTIDADE SOZINHA NÃO BASTA — MEDIDO, e é o que me pegou: 5 dos 71
    // lotes ativos têm DOIS itens diferentes com a MESMA descrição na mesma
    // parcela ("Giro Sicredi via Santo Disco": R$ 4.088,87 de amortização e
    // R$ 1.706,88 de juros; o mesmo no "Categoria"). Casar só por
    // sku/produto/descrição juntava os dois e o clique validava o LOTE INTEIRO
    // — exatamente o que o dono proibiu ("comprei 5, recebi 3" não pode virar
    // "recebi tudo").
    //
    // O discriminador é `valor_peso_kg`, a razão valor/peso gravada em cada
    // linha: é CONSTANTE por item e DIFERENTE entre os dois (196.265,91 x
    // 81.930,57 no Giro; 3.583,33 x 490,22 no Categoria). Medido nos 71 lotes,
    // como discriminador de ocorrência:
    //   só a base ................. 64 de 71 seguros
    //   base + valor (2 casas) .... 46 de 71 (o arredondamento entre parcelas
    //                                muda o valor: 416,67 / 416,66 / 416,656)
    //   base + valor_peso_kg ...... 69 de 71  <- é este
    //
    // Antes tentei numerar a ocorrência pela ordem do id dentro da parcela: NÃO
    // funciona, a ordem muda entre parcelas (medido no Categoria, as parcelas 3
    // a 11 invertiam #0 e #1).
    //
    // Quando a chave não fecha o lote inteiro, a validação age SÓ na linha
    // tocada: é o comportamento antigo e nunca inventa. Sobram 2 casos:
    // `auto_rec_1793790016670_6` (lote incompleto) e `cd23d290` (sku numa
    // parcela e vazio na outra).
    //
    // Compra de 1 parcela NÃO entra aqui: lá a linha já é o item.
    const loteIdItem = typeof item.lote_id === 'string' ? item.lote_id.trim() : ''
    const numParcelasItem = typeof item.num_parcelas === 'number' ? item.num_parcelas : 0
    const textoDoCampo = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
    const identidadeBaseDoItem = (r: Lancamento): string => {
      const sku = textoDoCampo(r.sku)
      const produto = textoDoCampo(r.produto)
      if (sku || produto) return `item:${sku}|${produto}`
      const codigoXml = textoDoCampo((r as { codigo_xml?: unknown }).codigo_xml)
      if (codigoXml) return `cod:${codigoXml}`
      const chave = textoDoCampo(r.chave_acesso)
      if (chave) return `nf:${chave}`
      return `dp:${textoDoCampo(r.descricao).toLowerCase()}`
    }

    // Devolve, por id, a chave do item no lote e se aquela linha está liquidada.
    const chaveDoItemDe = (r: Lancamento): string => {
      const n = Number((r as { valor_peso_kg?: unknown }).valor_peso_kg ?? 0)
      const vpkg = Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
      return `${identidadeBaseDoItem(r)}|${vpkg}`
    }
    const mapearItensDoLote = (
      linhas: Lancamento[],
    ): Map<string, { chave: string; liquidado: boolean }> => {
      const mapa = new Map<string, { chave: string; liquidado: boolean }>()
      for (const l of linhas) {
        if (!l || !l.id) continue
        mapa.set(String(l.id), { chave: chaveDoItemDe(l), liquidado: l.liquidado === true })
      }
      return mapa
    }

    let idsIrmaos: string[] = []
    let chaveDoItem = ''
    if (loteIdItem && numParcelasItem > 1) {
      let linhasDoLote: Lancamento[] | null = null
      try {
        linhasDoLote = await pb.collection('lancamentos').getFullList<Lancamento>({
          filter: `ativo=true && lote_id="${loteIdItem}"`,
          sort: 'id',
          requestKey: null,
        })
      } catch {
        linhasDoLote = null
      }

      if (linhasDoLote && linhasDoLote.length > 0) {
        const itens = mapearItensDoLote(linhasDoLote)
        const minha = itens.get(itemId)
        if (minha && minha.chave) {
          // A chave só serve se for ÚNICA por parcela e cobrir o lote inteiro:
          // cada parcela precisa ter exatamente 1 linha daquele item. Sem isso,
          // casar por chave juntaria itens que não são o mesmo.
          const porParcela = new Map<number, Map<string, number>>()
          linhasDoLote.forEach((l) => {
            const o = itens.get(String(l.id))
            if (!o) return
            const parcela = typeof l.parcela_atual === 'number' ? l.parcela_atual : 0
            if (!porParcela.has(parcela)) porParcela.set(parcela, new Map())
            const m = porParcela.get(parcela)!
            m.set(o.chave, (m.get(o.chave) ?? 0) + 1)
          })
          let chaveSegura = porParcela.size === numParcelasItem
          porParcela.forEach((m) => {
            if (!chaveSegura) return
            if (m.get(minha.chave) !== 1) chaveSegura = false
          })
          if (chaveSegura) {
            chaveDoItem = minha.chave
            idsIrmaos = linhasDoLote
              .filter((l) => {
                if (!l || String(l.id) === itemId) return false
                const o = itens.get(String(l.id))
                return Boolean(o && o.chave === chaveDoItem)
              })
              .map((l) => String(l.id))
          }
        }
      }
    }
    const idsAfetados = [itemId, ...idsIrmaos]

    // DESVALIDAR: a trava por parcela paga vale para o item inteiro. Se qualquer
    // parcela do item está liquidada, nada é reaberto — o caminho é estornar o
    // pagamento primeiro (regra que já existe, ver linhaTravadaPorParcela).
    if (prevValidado && !nextValidado && idsAfetados.length > 1 && chaveDoItem) {
      try {
        const pagas = await pb.collection('lancamentos').getFullList<Lancamento>({
          filter: `ativo=true && lote_id="${loteIdItem}" && liquidado=true`,
          sort: 'id',
          requestKey: null,
        })
        const algumaPaga = Array.from(mapearItensDoLote(pagas).values()).some(
          (o) => o.chave === chaveDoItem,
        )
        if (algumaPaga) {
          toast({
            variant: 'destructive',
            title: 'Ação não permitida',
            description:
              'Uma das parcelas deste item está paga. Desfaça a liquidação antes de desvalidar o item.',
          })
          return
        }
      } catch {
        // Não conseguindo conferir, não segue no escuro: age só na linha tocada.
        idsIrmaos = []
      }
    }

    // VALID TAMBÉM ENCERRA A FILA DE CONFERÊNCIA (Fábio, 09/12/2026).
    //
    // DEFEITO CORRIGIDO AQUI: o VALID da linha gravava só `validado`. A NF
    // nasce com aguardando_aprovacao=true (template vindo de Rascunhos /
    // Pendente conferência), e as DUAS abas se excluem:
    //   Rascunhos  -> aguardando_aprovacao=true E validado=false
    //   Aprovados  -> aguardando_aprovacao=false
    // Validar deixava validado=true com aguardando_aprovacao=true: o registro
    // saía de Rascunhos (que exige validado=false) e NÃO entrava em Aprovados
    // (que exige aguardando_aprovacao=false). Desaparecia das duas.
    // Caso real: NF 12868, BRIQUETE DE EUCALIPTO, R$ 1.350,00 (id cu7fcw0603k9ocd).
    //
    // Na linha, validar é a AÇÃO de encerrar a conferência — o verde "enviar".
    // Por isso limpa a fila também. Desvalidar NÃO mexe em aguardando_aprovacao:
    // se a linha voltar a pendente, ela reaparece em Rascunhos pela regra
    // (validado=false), sem inventar estado de fila.
    const encerraFila = nextValidado
    const camposValidacao = encerraFila
      ? { validado: true, aguardando_aprovacao: false }
      : { validado: false }

    // Atualização otimista de TODAS as linhas afetadas do item
    idsAfetados.forEach((idAfetado) => updateLancamentoLocally(idAfetado, camposValidacao))

    try {
      // A linha tocada confirma pelo registro retornado (a promise do mutate).
      const updatedRecord = await updateLancamentoMutate(itemId, camposValidacao)
      if (updatedRecord && updatedRecord.id) {
        updateLancamentoLocally(itemId, {
          ...updatedRecord,
          validado: nextValidado, // garante que o booleano otimista explícito prevaleça
        })
      }

      // Irmãs do mesmo item no lote recebem a MESMA validação.
      // Promise por linha: uma falha não desfaz as outras, e o erro aparece.
      for (const idIrmao of idsIrmaos) {
        try {
          await updateLancamentoMutate(idIrmao, camposValidacao)
        } catch {
          updateLancamentoLocally(idIrmao, { validado: prevValidado })
          toast({
            variant: 'destructive',
            title: 'Validação parcial',
            description:
              'Uma das parcelas deste item não pôde ser atualizada. Recarregue e confira.',
          })
        }
      }

      const totalAfetado = idsAfetados.length
      toast({
        title: nextValidado ? 'Lançamento validado' : 'Validação reaberta',
        description:
          totalAfetado > 1
            ? nextValidado
              ? `Item validado nas ${totalAfetado} parcelas do lote.`
              : `Item reaberto nas ${totalAfetado} parcelas do lote.`
            : nextValidado
              ? 'Lançamento marcado como validado.'
              : 'Lançamento voltou para pendente de validação.',
      })
    } catch (err: unknown) {
      // Reverter estado local em caso de erro
      idsAfetados.forEach((idAfetado) =>
        updateLancamentoLocally(idAfetado, { validado: prevValidado }),
      )
      const msg = err instanceof Error ? err.message : 'Não foi possível atualizar a validação.'
      toast({
        variant: 'destructive',
        title: 'Erro ao atualizar validação',
        description: msg,
      })
    }
  }

  // Abertura do modal de liquidação
  const handleOpenLiquidarModal = useCallback((item: Lancamento) => {
    if (!item || !item.id) return
    if (item.conciliado === true) {
      toast({
        variant: 'destructive',
        title: 'Ação não permitida',
        description: 'Desconcilie o lançamento antes de liquidar.',
      })
      return
    }
    // TRAVA DE PAGAMENTO CONDICIONAL (Fábio, 09/12/2026).
    // Parcelado: o boleto vence antes de a mercadoria chegar — pagar não
    // depende do VALID. Simples: segue exigindo validação.
    const ehParceladoLiquidar = typeof item.num_parcelas === 'number' && item.num_parcelas > 1
    if (item.validado !== true && !ehParceladoLiquidar) {
      toast({
        variant: 'destructive',
        title: 'Ação não permitida',
        description: 'O lançamento precisa ser validado antes de liquidar.',
      })
      return
    }
    setLiquidarBulkTargets(null)
    setLiquidarTarget(item)
    setLiquidarDataQuitacao(formatLocalDate(new Date()))

    // Inicializa valores da liquidação e ajustes
    setLiquidarModo('taxas')
    setLiquidarMulta(item.multa ? formatCurrencyValue(item.multa) : '')
    setLiquidarJuros(item.juros ? formatCurrencyValue(item.juros) : '')
    setLiquidarOutrasTaxas(item.outras_taxas ? formatCurrencyValue(item.outras_taxas) : '')
    setLiquidarDesconto(item.desconto ? formatCurrencyValue(item.desconto) : '')
    const itemValor = typeof item.valor === 'number' ? item.valor : Number(item.valor || 0)
    setLiquidarValorTotal(
      item.valor_liquidacao
        ? String(item.valor_liquidacao)
        : !isNaN(itemValor)
          ? String(itemValor)
          : '0',
    )
    setLiquidarObs(item.obs_liquidacao ? String(item.obs_liquidacao).slice(0, 200) : '')

    // Pré-seleciona a conta de pagamento do lançamento quando presente
    let preselectedContaId = ''
    if (typeof item.conta_pagamento === 'string' && item.conta_pagamento.trim()) {
      preselectedContaId = item.conta_pagamento.trim()
    } else if (
      item.conta_pagamento &&
      typeof item.conta_pagamento === 'object' &&
      'id' in (item.conta_pagamento as Record<string, unknown>)
    ) {
      preselectedContaId = String((item.conta_pagamento as { id?: string }).id || '').trim()
    } else if (typeof item.conta_liquidacao === 'string' && item.conta_liquidacao.trim()) {
      preselectedContaId = item.conta_liquidacao.trim()
    } else if (
      item.conta_liquidacao &&
      typeof item.conta_liquidacao === 'object' &&
      'id' in (item.conta_liquidacao as Record<string, unknown>)
    ) {
      preselectedContaId = String((item.conta_liquidacao as { id?: string }).id || '').trim()
    }
    setLiquidarContaId(preselectedContaId)
    setLiquidarModalOpen(true)
  }, [])

  // Abertura do modal de liquidação em lote
  const handleOpenBulkLiquidarModal = useCallback((items: Lancamento[]) => {
    if (!items || items.length === 0) return

    // Validação prévia: não permite abrir se houver lançamentos inativos, não validados ou conciliados
    const hasInativo = items.some((item) => item.ativo === false)
    const hasNaoValidado = items.some((item) => item.validado !== true)
    const hasConciliado = items.some(
      (item) =>
        Boolean(item.conciliado) ||
        (typeof item.conciliado_mov_id === 'string' && item.conciliado_mov_id.trim() !== ''),
    )

    if (hasInativo || hasNaoValidado || hasConciliado) {
      const reasons: string[] = []
      if (hasInativo) {
        reasons.push('reative os lançamentos inativos')
      }
      if (hasConciliado) {
        reasons.push('desconcilie os lançamentos conciliados')
      }
      if (hasNaoValidado) {
        reasons.push('valide os lançamentos pendentes')
      }
      const desc =
        reasons.length === 1
          ? reasons[0].charAt(0).toUpperCase() + reasons[0].slice(1) + ' antes de liquidar em lote.'
          : reasons
              .slice(0, -1)
              .map((r) => r.charAt(0).toUpperCase() + r.slice(1))
              .join(', ') +
            ' e ' +
            reasons[reasons.length - 1] +
            ' antes de liquidar em lote.'

      toast({
        variant: 'destructive',
        title: 'Liquidação em lote não permitida',
        description: desc,
      })
      return
    }
    const firstItem = items[0]
    setLiquidarTarget(null)
    setLiquidarBulkTargets(items)
    setLiquidarDataQuitacao(formatLocalDate(new Date()))

    // Inicializa valores da liquidação e taxas zeradas para o lote
    setLiquidarModo('taxas')
    setLiquidarMulta('')
    setLiquidarJuros('')
    setLiquidarOutrasTaxas('')
    setLiquidarDesconto('')
    setLiquidarValorTotal('')
    setLiquidarObs('')

    // Prefill da conta de liquidação a partir do conta_pagamento do primeiro item elegível
    let preselectedContaId = ''
    if (firstItem) {
      if (typeof firstItem.conta_pagamento === 'string' && firstItem.conta_pagamento.trim()) {
        preselectedContaId = firstItem.conta_pagamento.trim()
      } else if (
        firstItem.conta_pagamento &&
        typeof firstItem.conta_pagamento === 'object' &&
        'id' in (firstItem.conta_pagamento as Record<string, unknown>)
      ) {
        preselectedContaId = String((firstItem.conta_pagamento as { id?: string }).id || '').trim()
      } else if (
        typeof firstItem.conta_liquidacao === 'string' &&
        firstItem.conta_liquidacao.trim()
      ) {
        preselectedContaId = firstItem.conta_liquidacao.trim()
      } else if (
        firstItem.conta_liquidacao &&
        typeof firstItem.conta_liquidacao === 'object' &&
        'id' in (firstItem.conta_liquidacao as Record<string, unknown>)
      ) {
        preselectedContaId = String((firstItem.conta_liquidacao as { id?: string }).id || '').trim()
      }
    }
    setLiquidarContaId(preselectedContaId)
    setLiquidarModalOpen(true)
  }, [])

  // Helper para obter o ID da conta de pagamento original de um lançamento
  const getLancamentoContaPagamentoId = (item: Lancamento | null | undefined): string => {
    if (!item) return ''
    if (typeof item.conta_pagamento === 'string' && item.conta_pagamento.trim()) {
      return item.conta_pagamento.trim()
    }
    if (
      item.conta_pagamento &&
      typeof item.conta_pagamento === 'object' &&
      'id' in (item.conta_pagamento as Record<string, unknown>)
    ) {
      return String((item.conta_pagamento as { id?: string }).id || '').trim()
    }
    return ''
  }

  // Execução direta da liquidação após checagem (ou confirmação) de divergência
  const executeLiquidar = async () => {
    // 1. MODO EM LOTE
    if (liquidarBulkTargets && liquidarBulkTargets.length > 0) {
      const dataQuitacao = (liquidarDataQuitacao || '').trim()
      if (!dataQuitacao) {
        toast({
          variant: 'destructive',
          title: 'Data obrigatória',
          description: 'Informe a data de quitação.',
        })
        return
      }

      const contaId = (liquidarContaId || '').trim()
      if (!contaId) {
        toast({
          variant: 'destructive',
          title: 'Conta obrigatória',
          description: 'Selecione a conta de liquidação.',
        })
        return
      }

      const numMulta = parseCurrencyInput(liquidarMulta) ?? 0
      const numJuros = parseCurrencyInput(liquidarJuros) ?? 0
      const numOutrasTaxas = parseCurrencyInput(liquidarOutrasTaxas) ?? 0
      const numDesconto = parseCurrencyInput(liquidarDesconto) ?? 0

      if (numMulta < 0 || numJuros < 0 || numOutrasTaxas < 0 || numDesconto < 0) {
        toast({
          variant: 'destructive',
          title: 'Valor inválido',
          description: 'Valores de multa, juros, taxas ou desconto não podem ser negativos.',
        })
        return
      }

      const selectedContaObj = rawContasPagamento.find((c) => c.value === contaId)
      const contaNome = selectedContaObj?.label || ''

      const targetsToProcess = [...liquidarBulkTargets]
      const totalCount = targetsToProcess.length
      const targetIds = targetsToProcess.map((t) => String(t.id).trim()).filter(Boolean)

      setLiquidandoLancamento(true)
      setBulkLiquidatingProgress({ current: 0, total: totalCount })

      try {
        let singleValNum: number | undefined = undefined
        if (liquidarModo === 'total') {
          const numTotal = parseFloat(liquidarValorTotal.replace(',', '.')) || 0
          if (numTotal > 0) {
            singleValNum = Math.round(numTotal * 100) / 100
          }
        }

        const res = await liquidarLancamentosBatch(targetIds, {
          liquidado: true,
          data_liquidacao: dataQuitacao,
          conta_liquidacao: contaId,
          modo: liquidarModo,
          valor_liquidacao: singleValNum,
          multa: liquidarModo === 'taxas' ? numMulta : 0,
          juros: liquidarModo === 'taxas' ? numJuros : 0,
          outras_taxas: liquidarModo === 'taxas' ? numOutrasTaxas : 0,
          desconto: liquidarModo === 'taxas' ? numDesconto : 0,
          obs_liquidacao: liquidarObs.trim().slice(0, 200),
        })

        const failedList: string[] = Array.isArray(res?.failed_ids) ? res.failed_ids : []
        const successCount =
          typeof res?.count === 'number' ? res.count : totalCount - failedList.length
        const sharedLiqId = res?.liquidacao_id || undefined

        // Atualização local de todos os itens com sucesso
        // v0.0.1790 (bug R$ 0,01 duplicado): espelha a DISTRIBUIÇÃO do lote
        // (taxas caem inteiras no primeiro item liquidado com sucesso) — mesma
        // regra do hook backend, para que a soma local bata com o Total exibido
        // no modal e com o que o banco grava.
        const successTargets = targetsToProcess.filter(
          (item) => !failedList.includes(String(item.id).trim()),
        )
        const distribuicao =
          liquidarModo === 'taxas'
            ? distribuicaoTaxasLote(
                successTargets.map((item) => ({
                  id: String(item.id).trim(),
                  valor: typeof item.valor === 'number' ? item.valor : Number(item.valor || 0),
                  natureza: String(item.natureza || ''),
                  tipo: String(item.tipo || ''),
                })),
                {
                  multa: numMulta,
                  juros: numJuros,
                  outras_taxas: numOutrasTaxas,
                  desconto: numDesconto,
                },
              )
            : []
        const taxaById = new Map(distribuicao.map((d) => [d.id, d]))

        for (const item of successTargets) {
          const itemId = String(item.id).trim()
          const rawItemVal = typeof item.valor === 'number' ? item.valor : Number(item.valor || 0)
          const itemOrigVal = !isNaN(rawItemVal) ? rawItemVal : 0

          let itemSettledTotal = 0
          let itemMulta = 0
          let itemJuros = 0
          let itemOutras = 0
          let itemDesconto = 0
          if (liquidarModo === 'total') {
            itemSettledTotal = singleValNum && singleValNum > 0 ? singleValNum : itemOrigVal
          } else {
            const dist = taxaById.get(itemId)
            itemMulta = dist?.multa ?? 0
            itemJuros = dist?.juros ?? 0
            itemOutras = dist?.outras_taxas ?? 0
            itemDesconto = dist?.desconto ?? 0
            itemSettledTotal =
              Math.round((itemOrigVal + itemMulta + itemJuros + itemOutras - itemDesconto) * 100) /
              100
          }

          updateLancamentoLocally(itemId, {
            liquidado: true,
            data_liquidacao: dataQuitacao,
            conta_liquidacao: contaId,
            conta_liquidacao_nome: contaNome,
            valor_liquidacao: itemSettledTotal,
            multa: liquidarModo === 'taxas' ? itemMulta : 0,
            juros: liquidarModo === 'taxas' ? itemJuros : 0,
            outras_taxas: liquidarModo === 'taxas' ? itemOutras : 0,
            desconto: liquidarModo === 'taxas' ? itemDesconto : 0,
            liquidacao_id: sharedLiqId,
            obs_liquidacao: liquidarObs.trim().slice(0, 200),
          })
        }

        setLiquidarModalOpen(false)
        setLiquidarBulkTargets(null)

        if (failedList.length === 0) {
          toast({
            title: `${successCount} lançamentos liquidados com sucesso`,
          })
          setSelectedIds(new Set())
        } else if (successCount > 0 && failedList.length > 0) {
          toast({
            title: `${successCount} de ${totalCount} lançamentos liquidados com sucesso`,
            description: `Não foi possível liquidar ${failedList.length} lançamentos`,
            action: (
              <ToastAction
                altText="Tentar novamente"
                onClick={() => {
                  const retryItems = safeLancamentos.filter(
                    (l) => l?.id && failedList.includes(String(l.id).trim()),
                  )
                  if (retryItems.length > 0) {
                    handleOpenBulkLiquidarModal(retryItems)
                  }
                }}
              >
                Tentar novamente
              </ToastAction>
            ),
          })
          setSelectedIds(new Set(failedList))
        } else {
          toast({
            variant: 'destructive',
            title: 'Não foi possível liquidar os lançamentos',
            description: `Não foi possível liquidar ${failedList.length} lançamentos`,
            action: (
              <ToastAction
                altText="Tentar novamente"
                onClick={() => {
                  const retryItems = safeLancamentos.filter(
                    (l) => l?.id && failedList.includes(String(l.id).trim()),
                  )
                  if (retryItems.length > 0) {
                    handleOpenBulkLiquidarModal(retryItems)
                  }
                }}
              >
                Tentar novamente
              </ToastAction>
            ),
          })
          setSelectedIds(new Set(failedList))
        }

        await refetch()
      } catch (bulkErr) {
        console.error('[Lancamentos] Erro geral na liquidação em lote:', bulkErr)
        toast({
          variant: 'destructive',
          title: 'Erro na liquidação',
          description: 'Não foi possível processar a liquidação em lote.',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                void executeLiquidar()
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLiquidandoLancamento(false)
        setBulkLiquidatingProgress(null)
      }
      return
    }

    // 2. MODO INDIVIDUAL
    if (!liquidarTarget || !liquidarTarget.id) return
    if (liquidarTarget.conciliado === true) {
      toast({
        variant: 'destructive',
        title: 'Ação não permitida',
        description: 'Desconcilie o lançamento antes de liquidar.',
      })
      setLiquidarModalOpen(false)
      setLiquidarTarget(null)
      return
    }
    const targetId = String(liquidarTarget.id).trim()
    if (!targetId) return

    const dataQuitacao = (liquidarDataQuitacao || '').trim()
    if (!dataQuitacao) {
      toast({
        variant: 'destructive',
        title: 'Data obrigatória',
        description: 'Informe a data de quitação.',
      })
      return
    }

    const contaId = (liquidarContaId || '').trim()
    if (!contaId) {
      toast({
        variant: 'destructive',
        title: 'Conta obrigatória',
        description: 'Selecione a conta de liquidação.',
      })
      return
    }

    const rawOrigVal =
      typeof liquidarTarget.valor === 'number'
        ? liquidarTarget.valor
        : Number(liquidarTarget.valor || 0)
    const origVal = !isNaN(rawOrigVal) ? rawOrigVal : 0

    const numMulta = parseCurrencyInput(liquidarMulta) ?? 0
    const numJuros = parseCurrencyInput(liquidarJuros) ?? 0
    const numOutrasTaxas = parseCurrencyInput(liquidarOutrasTaxas) ?? 0
    const numDesconto = parseCurrencyInput(liquidarDesconto) ?? 0

    if (numMulta < 0 || numJuros < 0 || numOutrasTaxas < 0 || numDesconto < 0) {
      toast({
        variant: 'destructive',
        title: 'Valor inválido',
        description: 'Valores de multa, juros, taxas ou desconto não podem ser negativos.',
      })
      return
    }

    let calculatedSettledTotal = 0
    if (liquidarModo === 'total') {
      const numTotal = parseFloat(liquidarValorTotal.replace(',', '.')) || 0
      if (numTotal <= 0) {
        toast({
          variant: 'destructive',
          title: 'Valor inválido',
          description: 'O valor de liquidação informado deve ser maior que zero.',
        })
        return
      }
      calculatedSettledTotal = Math.round(numTotal * 100) / 100
    } else {
      calculatedSettledTotal =
        Math.round((origVal + numMulta + numJuros + numOutrasTaxas - numDesconto) * 100) / 100
      if (calculatedSettledTotal < 0) {
        toast({
          variant: 'destructive',
          title: 'Valor inválido',
          description: 'O valor total liquidado não pode ser negativo.',
        })
        return
      }
    }

    // Snapshot para rollback
    const prevLiquidado = Boolean(liquidarTarget.liquidado)
    const prevDataLiquidacao = liquidarTarget.data_liquidacao || undefined
    const prevContaLiquidacao = liquidarTarget.conta_liquidacao
    const prevContaLiquidacaoNome = liquidarTarget.conta_liquidacao_nome
    const prevValorLiquidacao = liquidarTarget.valor_liquidacao
    const prevMulta = liquidarTarget.multa
    const prevJuros = liquidarTarget.juros
    const prevOutrasTaxas = liquidarTarget.outras_taxas
    const prevDesconto = liquidarTarget.desconto
    const prevLiquidacaoId = liquidarTarget.liquidacao_id
    const prevObsLiquidacao = liquidarTarget.obs_liquidacao

    const selectedContaObj = rawContasPagamento.find((c) => c.value === contaId)
    const contaNome = selectedContaObj?.label || ''

    // Atualização otimista
    updateLancamentoLocally(targetId, {
      liquidado: true,
      data_liquidacao: dataQuitacao,
      conta_liquidacao: contaId,
      conta_liquidacao_nome: contaNome,
      valor_liquidacao: calculatedSettledTotal,
      multa: liquidarModo === 'taxas' ? numMulta : 0,
      juros: liquidarModo === 'taxas' ? numJuros : 0,
      outras_taxas: liquidarModo === 'taxas' ? numOutrasTaxas : 0,
      desconto: liquidarModo === 'taxas' ? numDesconto : 0,
      obs_liquidacao: liquidarObs.trim().slice(0, 200),
    })

    setLiquidandoLancamento(true)
    try {
      const res = await liquidarLancamento(targetId, {
        liquidado: true,
        data_liquidacao: dataQuitacao,
        conta_liquidacao: contaId,
        modo: liquidarModo,
        valor_liquidacao: calculatedSettledTotal,
        multa: liquidarModo === 'taxas' ? numMulta : 0,
        juros: liquidarModo === 'taxas' ? numJuros : 0,
        outras_taxas: liquidarModo === 'taxas' ? numOutrasTaxas : 0,
        desconto: liquidarModo === 'taxas' ? numDesconto : 0,
        obs_liquidacao: liquidarObs.trim().slice(0, 200),
      })

      if (res && res.record) {
        updateLancamentoLocally(targetId, {
          liquidado: true,
          data_liquidacao: res.record.data_liquidacao || dataQuitacao,
          conta_liquidacao: res.record.conta_liquidacao || contaId,
          conta_liquidacao_nome: contaNome,
          valor_liquidacao: res.record.valor_liquidacao ?? calculatedSettledTotal,
          multa: res.record.multa ?? (liquidarModo === 'taxas' ? numMulta : 0),
          juros: res.record.juros ?? (liquidarModo === 'taxas' ? numJuros : 0),
          outras_taxas: res.record.outras_taxas ?? (liquidarModo === 'taxas' ? numOutrasTaxas : 0),
          desconto: res.record.desconto ?? (liquidarModo === 'taxas' ? numDesconto : 0),
          liquidacao_id: res.record.liquidacao_id || undefined,
          obs_liquidacao: res.record.obs_liquidacao ?? liquidarObs.trim().slice(0, 200),
        })
      }

      setLiquidarModalOpen(false)
      setLiquidarTarget(null)

      if (res?.has_ajustes) {
        refetch()
        toast({
          title: 'Lançamento liquidado com sucesso',
          description: 'Ajustes gerados conforme o plano de contas',
        })
      } else {
        toast({
          title: 'Lançamento liquidado com sucesso',
        })
      }
    } catch {
      // Rollback otimista
      updateLancamentoLocally(targetId, {
        liquidado: prevLiquidado,
        data_liquidacao: prevDataLiquidacao,
        conta_liquidacao: prevContaLiquidacao,
        conta_liquidacao_nome: prevContaLiquidacaoNome,
        valor_liquidacao: prevValorLiquidacao,
        multa: prevMulta,
        juros: prevJuros,
        outras_taxas: prevOutrasTaxas,
        desconto: prevDesconto,
        liquidacao_id: prevLiquidacaoId,
        obs_liquidacao: prevObsLiquidacao,
      })

      setLiquidarModalOpen(true)

      toast({
        variant: 'destructive',
        title: 'Não foi possível atualizar a liquidação',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void executeLiquidar()
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setLiquidandoLancamento(false)
    }
  }

  // Ponto de entrada do botão Liquidar: verifica divergência de conta antes de prosseguir
  const handleConfirmLiquidar = async () => {
    const chosenContaId = (liquidarContaId || '').trim()

    // 1. MODO EM LOTE
    if (liquidarBulkTargets && liquidarBulkTargets.length > 0) {
      const hasDivergence = liquidarBulkTargets.some((item) => {
        const origConta = getLancamentoContaPagamentoId(item)
        return origConta !== chosenContaId
      })

      if (hasDivergence) {
        setDivergenceAlertOpen(true)
        return
      }

      await executeLiquidar()
      return
    }

    // 2. MODO INDIVIDUAL
    if (liquidarTarget) {
      const origConta = getLancamentoContaPagamentoId(liquidarTarget)
      if (origConta !== chosenContaId) {
        setDivergenceAlertOpen(true)
        return
      }

      await executeLiquidar()
      return
    }
  }

  // Ação Reabrir (direto, sem dialog)
  const handleReabrirLancamento = async (item: Lancamento) => {
    if (!item || !item.id) return
    if (item.conciliado === true) {
      toast({
        variant: 'destructive',
        title: 'Ação não permitida',
        description: 'Desconcilie o lançamento antes de reabrir a liquidação.',
      })
      return
    }
    const itemId = String(item.id).trim()
    if (!itemId) return

    // Snapshot para rollback
    const prevLiquidado = Boolean(item.liquidado)
    const prevDataLiquidacao = item.data_liquidacao || undefined
    const prevContaLiquidacao = item.conta_liquidacao
    const prevContaLiquidacaoNome = item.conta_liquidacao_nome
    const prevValorLiquidacao = item.valor_liquidacao
    const prevMulta = item.multa
    const prevJuros = item.juros
    const prevOutrasTaxas = item.outras_taxas
    const prevDesconto = item.desconto
    const prevLiquidacaoId = item.liquidacao_id

    // Atualização otimista imediata
    updateLancamentoLocally(itemId, {
      liquidado: false,
      data_liquidacao: undefined,
      conta_liquidacao: undefined,
      conta_liquidacao_nome: undefined,
      valor_liquidacao: null,
      multa: 0,
      juros: 0,
      outras_taxas: 0,
      desconto: 0,
      liquidacao_id: undefined,
      obs_liquidacao: undefined,
    })
    setReabrindoId(itemId)
    try {
      const res = await liquidarLancamento(itemId, {
        liquidado: false,
      })

      if (res && res.record) {
        updateLancamentoLocally(itemId, {
          liquidado: false,
          data_liquidacao: undefined,
          conta_liquidacao: undefined,
          conta_liquidacao_nome: undefined,
          valor_liquidacao: null,
          multa: 0,
          juros: 0,
          outras_taxas: 0,
          desconto: 0,
          liquidacao_id: null,
        })
      }

      // Ao reabrir, os ajustes derivados são deletados do banco -> recarrega lista
      refetch()

      toast({
        title: 'Liquidação desfeita com sucesso',
      })
    } catch {
      // Rollback otimista
      updateLancamentoLocally(itemId, {
        liquidado: prevLiquidado,
        data_liquidacao: prevDataLiquidacao,
        conta_liquidacao: prevContaLiquidacao,
        conta_liquidacao_nome: prevContaLiquidacaoNome,
        valor_liquidacao: prevValorLiquidacao,
        multa: prevMulta,
        juros: prevJuros,
        outras_taxas: prevOutrasTaxas,
        desconto: prevDesconto,
        liquidacao_id: prevLiquidacaoId,
      })

      toast({
        variant: 'destructive',
        title: 'Não foi possível atualizar a liquidação',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleReabrirLancamento(item)
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setReabrindoId((cur) => (cur === itemId ? null : cur))
    }
  }

  // Desconcilia lançamento com conciliação órfã (conciliado=true sem movimento vinculado).
  // Remove apenas o vínculo de conciliação — não altera validado, liquidado, valor, data etc.
  const handleDesconciliarLancamento = useCallback(
    async (item: Lancamento) => {
      if (!item || !item.id) return
      const safeId = String(item.id)
      setDesconciliandoId(safeId)
      try {
        const updatedRecord = await updateLancamentoMutate(safeId, {
          conciliado: false,
          conciliado_mov_id: '',
        })
        if (updatedRecord && typeof updatedRecord === 'object') {
          updateLancamentoLocally(safeId, updatedRecord)
        } else {
          updateLancamentoLocally(safeId, {
            conciliado: false,
            conciliado_mov_id: '',
          })
        }
        toast({
          title: 'Lançamento desconciliado com sucesso',
        })
        refetch()
        refreshPendingCount()
      } catch (err: unknown) {
        console.error(`[Lancamentos] Erro ao desconciliar lançamento ${safeId}:`, err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível desconciliar o lançamento',
          description: extrairMensagemErro(err),
        })
      } finally {
        setDesconciliandoId((cur) => (cur === safeId ? null : cur))
      }
    },
    [updateLancamentoMutate, updateLancamentoLocally, toast, refetch, refreshPendingCount],
  )

  // Edição inline da célula Vcto (desktop)
  const handleStartEditVcto = useCallback(
    (item: Lancamento) => {
      const id = String(item?.id || '')
      if (!id || savingVctoId) return
      // Se já está editando este mesmo registro, não reinicializa
      if (editingVctoId === id) return

      const raw = typeof item.vencimento === 'string' ? item.vencimento.trim() : ''
      const initialIso = raw ? raw.slice(0, 10) : ''
      isCancellingVctoRef.current = false
      setEditingVctoId(id)
      setEditingVctoValue(initialIso)
    },
    [editingVctoId, savingVctoId],
  )

  const handleCancelEditVcto = useCallback(() => {
    isCancellingVctoRef.current = true
    setEditingVctoId(null)
    setEditingVctoValue('')
  }, [])

  const handleSaveVcto = useCallback(
    async (item: Lancamento, overrideValue?: string) => {
      // Se o usuário apertou Esc, o blur subsequente não deve salvar
      if (isCancellingVctoRef.current) {
        isCancellingVctoRef.current = false
        return
      }

      const id = String(item?.id || '')
      if (!id) {
        setEditingVctoId(null)
        setEditingVctoValue('')
        return
      }

      // Evita duplo envio
      if (savingVctoId === id) return

      const val = (overrideValue !== undefined ? overrideValue : editingVctoValue).trim()

      // Fechar a edição inline imediatamente (ou deixar em loading)
      const currentRaw =
        typeof item.vencimento === 'string' ? item.vencimento.trim().slice(0, 10) : ''

      // Validação: deve ser formato YYYY-MM-DD válido.
      // Se vazio ou inválido, cancela e restaura o anterior
      if (!val || !/^\d{4}-\d{2}-\d{2}$/.test(val)) {
        setEditingVctoId(null)
        setEditingVctoValue('')
        return
      }

      const [y, m, d] = val.split('-').map(Number)
      const dateObj = new Date(Date.UTC(y, m - 1, d))
      if (
        isNaN(dateObj.getTime()) ||
        dateObj.getUTCFullYear() !== y ||
        dateObj.getUTCMonth() !== m - 1 ||
        dateObj.getUTCDate() !== d
      ) {
        setEditingVctoId(null)
        setEditingVctoValue('')
        return
      }

      // Se o valor não mudou, apenas fecha sem disparar request
      if (val === currentRaw) {
        setEditingVctoId(null)
        setEditingVctoValue('')
        return
      }

      const isoCompleto = `${val} 00:00:00.000Z`
      setSavingVctoId(id)
      setEditingVctoId(null)
      setEditingVctoValue('')

      try {
        await pb.collection('lancamentos').update(id, {
          vencimento: isoCompleto,
        })
        // Cache do resumo precisa ser limpo: a escrita alterou data (vencimento), os totais devem bater com a lista.
        try {
          invalidateSummaryCache()
        } catch {
          /* invalidação do resumo não pode quebrar a escrita */
        }
        // Sucesso: realtime atualiza a linha; toast apenas em erro conforme requisito
      } catch (err: unknown) {
        console.error(`[Lancamentos] Erro ao salvar vencimento id ${id}:`, err)
        toast({
          variant: 'destructive',
          title: 'Erro ao atualizar vencimento',
          description: 'Não foi possível salvar o vencimento.',
        })
      } finally {
        setSavingVctoId(null)
      }
    },
    [editingVctoValue, savingVctoId, toast],
  )

  // Limpar seleção ao mudar de página ou filtros ativos; também cancela edição pendente
  useEffect(() => {
    setSelectedIds(new Set())
    setEditingVctoId(null)
    setEditingVctoValue('')
  }, [currentPage, activeFilters])

  // IDs visíveis na página atual
  const visibleItemIds = useMemo(() => {
    try {
      if (!Array.isArray(paginatedLancamentos)) return []
      return paginatedLancamentos
        .map((item) => (item && item.id != null ? String(item.id).trim() : ''))
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    } catch (err) {
      console.error('[Lancamentos] Erro em visibleItemIds:', err)
      return []
    }
  }, [paginatedLancamentos])

  // Estado de seleção do cabeçalho: checked | indeterminate | unchecked
  const isAllSelected = useMemo(() => {
    try {
      if (!Array.isArray(visibleItemIds) || visibleItemIds.length === 0) return false
      return visibleItemIds.every((id) => selectedIds instanceof Set && selectedIds.has(id))
    } catch {
      return false
    }
  }, [visibleItemIds, selectedIds])

  const isSomeSelected = useMemo(() => {
    try {
      if (!Array.isArray(visibleItemIds) || visibleItemIds.length === 0) return false
      const count = visibleItemIds.filter(
        (id) => selectedIds instanceof Set && selectedIds.has(id),
      ).length
      return count > 0 && count < visibleItemIds.length
    } catch {
      return false
    }
  }, [visibleItemIds, selectedIds])

  // Toggle individual
  const handleToggleSelectOne = useCallback((id: string) => {
    if (!id || typeof id !== 'string') return
    const safeId = id.trim()
    if (!safeId) return
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(safeId)) {
        next.delete(safeId)
      } else {
        next.add(safeId)
      }
      return next
    })
  }, [])

  // Toggle selecionar todos os visíveis
  const handleToggleSelectAll = useCallback(() => {
    if (visibleItemIds.length === 0) return
    setSelectedIds((prev) => {
      const allSelected = visibleItemIds.every((id) => prev.has(id))
      const next = new Set(prev)
      if (allSelected) {
        // Desmarca todos os visíveis
        visibleItemIds.forEach((id) => next.delete(id))
      } else {
        // Marca todos os visíveis
        visibleItemIds.forEach((id) => next.add(id))
      }
      return next
    })
  }, [visibleItemIds])

  // Limpar toda a seleção
  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  // Somatório dos lançamentos selecionados (a partir da lista carregada / segura) com try/catch
  const selectedItemsData = useMemo(() => {
    try {
      const itemsMap = new Map<string, Lancamento>()
      if (Array.isArray(safeLancamentos)) {
        for (const item of safeLancamentos) {
          if (!item || item.id == null) continue
          const safeId = String(item.id).trim()
          if (safeId) {
            itemsMap.set(safeId, item)
          }
        }
      }
      const list: Lancamento[] = []
      let creditos = 0
      let debitos = 0

      if (selectedIds instanceof Set) {
        selectedIds.forEach((id) => {
          if (!id || typeof id !== 'string') return
          const found = itemsMap.get(id.trim())
          if (!found || found.id == null) return
          list.push(found)

          const rawVal =
            typeof found.valor === 'number'
              ? found.valor
              : found.valor != null
                ? Number(found.valor)
                : 0
          const val = typeof rawVal === 'number' && !isNaN(rawVal) ? rawVal : 0

          const recNat =
            typeof found.natureza === 'string'
              ? found.natureza.trim()
              : found.natureza != null
                ? String(found.natureza).trim()
                : ''
          const normNat = recNat
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')

          const rawTipo =
            typeof found.tipo === 'string'
              ? found.tipo.trim()
              : found.tipo != null
                ? String(found.tipo).trim()
                : ''

          const effectiveNat =
            normNat === 'credito'
              ? 'Credito'
              : normNat === 'debito'
                ? 'Debito'
                : rawTipo === 'Credito'
                  ? 'Credito'
                  : 'Debito'

          if (effectiveNat === 'Credito') {
            creditos += val
          } else {
            debitos += val
          }
        })
      }

      return {
        list,
        count: list.length,
        totalValor: creditos - debitos,
      }
    } catch (err) {
      console.error('[Lancamentos] Erro em selectedItemsData:', err)
      return {
        list: [],
        count: 0,
        totalValor: 0,
      }
    }
  }, [safeLancamentos, selectedIds])

  // Elegibilidade das ações em lote calculada sobre os itens selecionados com try/catch
  const {
    hasEligibleMarcarMogo,
    hasEligibleExportarMogo,
    hasEligibleReverterPendente,
    hasEligibleValidar,
    eligibleLiquidarItems,
    ineligibleLiquidarCount,
    hasEligibleLiquidar,
    isBulkLiquidarDisabled,
    bulkLiquidarTooltipText,
    eligibleExcluirItems,
    ineligibleExcluirCount,
    hasEligibleExcluir,
    eligibleExcluirTotalValor,
  } = useMemo(() => {
    try {
      let eligibleMarcarOuExportar = false
      let eligibleReverter = false
      let eligibleValidar = false
      const eligibleLiquidar: Lancamento[] = []
      let ineligibleLiquidar = 0
      let hasConciliadoLiquidar = false
      let hasNaoValidadoLiquidar = false
      const eligibleExcluir: Lancamento[] = []
      let ineligibleExcluir = 0
      let eligibleExcluirCreditos = 0
      let eligibleExcluirDebitos = 0

      if (Array.isArray(selectedItemsData?.list)) {
        for (const item of selectedItemsData.list) {
          if (!item || item.id == null) continue

          const isItemConciliado =
            Boolean(item.conciliado) ||
            (typeof item.conciliado_mov_id === 'string' && item.conciliado_mov_id.trim() !== '')
          const isItemValidado = item.validado === true

          if (isItemConciliado) {
            hasConciliadoLiquidar = true
          }
          // TRAVA DE PAGAMENTO CONDICIONAL (Fábio, 09/12/2026).
          // Compra PARCELADA não exige validação para liquidar: o boleto
          // vence antes de a mercadoria chegar, e isso é rotina. A trava
          // continua valendo para o lançamento simples (1 parcela).
          const itemEhParcelado = typeof item.num_parcelas === 'number' && item.num_parcelas > 1
          if (!isItemValidado && !itemEhParcelado) {
            hasNaoValidadoLiquidar = true
          }

          const tipoMov = typeof item.tipo_mov === 'string' ? item.tipo_mov.trim() : ''
          const transfMogo =
            typeof item.transf_mogo === 'string' && item.transf_mogo.trim() !== ''
              ? item.transf_mogo.trim()
              : 'Pendente'

          if (!eligibleMarcarOuExportar && tipoMov === 'Gera XML' && transfMogo === 'Pendente') {
            eligibleMarcarOuExportar = true
          }
          if (!eligibleReverter && transfMogo !== 'Pendente') {
            eligibleReverter = true
          }
          if (!eligibleValidar && (item.validado !== true || Boolean(item.aguardando_aprovacao))) {
            eligibleValidar = true
          }

          // Elegível para liquidação em lote (Fábio, 09/12/2026): parcelado
          // NÃO exige validação — só a parcela não liquidada. Simples segue
          // exigindo validado === true.
          const itemEhParceladoLiquidar =
            typeof item.num_parcelas === 'number' && item.num_parcelas > 1
          if ((item.validado === true || itemEhParceladoLiquidar) && item.liquidado !== true) {
            eligibleLiquidar.push(item)
          } else {
            ineligibleLiquidar++
          }

          // Elegível para exclusão em lote: item NÃO liquidado (liquidado !== true)
          if (item.liquidado !== true) {
            eligibleExcluir.push(item)

            const rawVal =
              typeof item.valor === 'number'
                ? item.valor
                : item.valor != null
                  ? Number(item.valor)
                  : 0
            const val = typeof rawVal === 'number' && !isNaN(rawVal) ? rawVal : 0

            const recNat =
              typeof item.natureza === 'string'
                ? item.natureza.trim()
                : item.natureza != null
                  ? String(item.natureza).trim()
                  : ''
            const normNat = recNat
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')

            const rawTipo =
              typeof item.tipo === 'string'
                ? item.tipo.trim()
                : item.tipo != null
                  ? String(item.tipo).trim()
                  : ''

            const effectiveNat =
              normNat === 'credito'
                ? 'Credito'
                : normNat === 'debito'
                  ? 'Debito'
                  : rawTipo === 'Credito'
                    ? 'Credito'
                    : 'Debito'

            if (effectiveNat === 'Credito') {
              eligibleExcluirCreditos += val
            } else {
              eligibleExcluirDebitos += val
            }
          } else {
            ineligibleExcluir++
          }
        }
      }

      let hasInativoLiquidar = false
      if (Array.isArray(selectedItemsData?.list)) {
        for (const item of selectedItemsData.list) {
          if (item && item.ativo === false) {
            hasInativoLiquidar = true
            break
          }
        }
      }

      const bulkLiquidarReasons: string[] = []
      if (hasInativoLiquidar) {
        bulkLiquidarReasons.push('Reative os lançamentos inativos antes de liquidar em lote')
      }
      if (hasConciliadoLiquidar) {
        bulkLiquidarReasons.push('Desconcilie os lançamentos conciliados antes de liquidar em lote')
      }
      if (hasNaoValidadoLiquidar) {
        bulkLiquidarReasons.push('Valide os lançamentos pendentes antes de liquidar em lote')
      }

      const bulkLiquidarTooltip = bulkLiquidarReasons.join('. ')

      const hasInvalidItemForLiquidar =
        hasInativoLiquidar || hasConciliadoLiquidar || hasNaoValidadoLiquidar

      return {
        hasEligibleMarcarMogo: eligibleMarcarOuExportar,
        hasEligibleExportarMogo: eligibleMarcarOuExportar,
        hasEligibleReverterPendente: eligibleReverter,
        hasEligibleValidar: eligibleValidar,
        eligibleLiquidarItems: eligibleLiquidar,
        ineligibleLiquidarCount: ineligibleLiquidar,
        hasEligibleLiquidar: eligibleLiquidar.length > 0,
        isBulkLiquidarDisabled: hasInvalidItemForLiquidar || eligibleLiquidar.length === 0,
        bulkLiquidarTooltipText: bulkLiquidarTooltip,
        eligibleExcluirItems: eligibleExcluir,
        ineligibleExcluirCount: ineligibleExcluir,
        hasEligibleExcluir: eligibleExcluir.length > 0 && ineligibleExcluir === 0,
        eligibleExcluirTotalValor: eligibleExcluirCreditos - eligibleExcluirDebitos,
      }
    } catch (err) {
      console.error('[Lancamentos] Erro em hasEligible*:', err)
      return {
        hasEligibleMarcarMogo: false,
        hasEligibleExportarMogo: false,
        hasEligibleReverterPendente: false,
        hasEligibleValidar: false,
        eligibleLiquidarItems: [],
        ineligibleLiquidarCount: 0,
        hasEligibleLiquidar: false,
        isBulkLiquidarDisabled: true,
        bulkLiquidarTooltipText: '',
        eligibleExcluirItems: [],
        ineligibleExcluirCount: 0,
        hasEligibleExcluir: false,
        eligibleExcluirTotalValor: 0,
      }
    }
  }, [selectedItemsData?.list])

  // Ação de reativação de lançamento inativo (sempre habilitada para item.ativo === false)
  const handleReativarLancamento = useCallback(
    async (item: Lancamento) => {
      if (!item || !item.id) return
      const safeId = String(item.id)
      setReativandoIds((prev) => new Set(prev).add(safeId))
      try {
        const updatedRecord = await updateLancamentoMutate(safeId, {
          ativo: true,
        })
        if (updatedRecord && typeof updatedRecord === 'object') {
          updateLancamentoLocally(safeId, updatedRecord)
        } else {
          updateLancamentoLocally(safeId, {
            ativo: true,
          })
        }
        toast({
          title: 'Lançamento reativado — já pode ser liquidado.',
        })
        refetch()
      } catch (err: unknown) {
        console.error(`[Lancamentos] Erro ao reativar lançamento ${safeId}:`, err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível reativar o lançamento',
          description: extrairMensagemErro(err),
        })
      } finally {
        setReativandoIds((prev) => {
          const next = new Set(prev)
          next.delete(safeId)
          return next
        })
      }
    },
    [updateLancamentoMutate, updateLancamentoLocally, toast, refetch],
  )

  // Handler do clique na ação Liquidar da barra flutuante
  const handleBarLiquidarClick = useCallback(() => {
    if (!hasEligibleLiquidar || isBulkLiquidarDisabled) return

    handleOpenBulkLiquidarModal(selectedItemsData.list)
  }, [
    hasEligibleLiquidar,
    isBulkLiquidarDisabled,
    selectedItemsData?.list,
    handleOpenBulkLiquidarModal,
  ])

  // Handler do clique na ação Excluir da barra flutuante
  const handleBarExcluirClick = useCallback(() => {
    if (!hasEligibleExcluir) return

    setBulkDeleteConfirmOpen(true)
  }, [hasEligibleExcluir])

  // Execução da exclusão em massa (filtro defensivo liquidado !== true mantido por segurança)
  const handleExecuteBulkDelete = async () => {
    if (!hasEligibleExcluir || eligibleExcluirItems.length === 0) {
      setBulkDeleteConfirmOpen(false)
      return
    }
    setBulkDeleting(true)
    const itemsToDelete = eligibleExcluirItems.filter((item) => item.liquidado !== true)
    const idsToDelete = itemsToDelete.map((item) => String(item.id || '').trim()).filter(Boolean)
    const failedIds: string[] = []
    let successCount = 0

    try {
      for (const id of idsToDelete) {
        try {
          await pb.collection('lancamentos').delete(id)
          // Cache do resumo precisa ser limpo: a exclusão altera os totais, eles devem bater com a lista.
          try {
            invalidateSummaryCache()
          } catch {
            /* invalidação do resumo não pode quebrar a escrita */
          }
          successCount++
        } catch (itemErr) {
          console.error(`[Lancamentos] Falha ao deletar id ${id}:`, itemErr)
          failedIds.push(id)
        }
      }

      const remainingSelectedIds = new Set<string>(failedIds)

      if (successCount > 0 && failedIds.length === 0) {
        toast({
          title: 'Lançamentos excluídos',
          description: `${successCount} lançamento(s) excluído(s) com sucesso.`,
        })
        setSelectedIds(remainingSelectedIds)
      } else if (successCount > 0 && failedIds.length > 0) {
        toast({
          variant: 'destructive',
          title: 'Exclusão parcial',
          description: `${successCount} excluído(s). Falha ao excluir ${failedIds.length} lançamento(s).`,
        })
        setSelectedIds(remainingSelectedIds)
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao excluir lançamentos',
          description: 'Não foi possível excluir os lançamentos selecionados.',
        })
      }

      await refetch()
    } catch (bulkErr) {
      console.error('[Lancamentos] Erro geral na exclusão em massa:', bulkErr)
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir lançamentos',
        description: 'Ocorreu um erro inesperado durante a exclusão.',
      })
    } finally {
      setBulkDeleting(false)
      setBulkDeleteConfirmOpen(false)
    }
  }

  // Execução em lote: Marcar p/ Mogo ("Confirmado" apenas para tipo_mov === 'Gera XML' e transf_mogo === 'Pendente')
  const handleBulkMarcarMogo = async () => {
    if (selectedItemsData.count === 0) return

    const eligibleItems: Lancamento[] = []
    let nonGeraXmlCount = 0
    let alreadyProcessedCount = 0

    for (const item of selectedItemsData.list) {
      if (!item || item.id == null) continue
      const tipoMov = typeof item.tipo_mov === 'string' ? item.tipo_mov.trim() : ''
      const transfMogo =
        typeof item.transf_mogo === 'string' && item.transf_mogo.trim() !== ''
          ? item.transf_mogo.trim()
          : 'Pendente'

      if (tipoMov !== 'Gera XML') {
        nonGeraXmlCount++
      } else if (transfMogo !== 'Pendente') {
        alreadyProcessedCount++
      } else {
        eligibleItems.push(item)
      }
    }

    const totalIgnored = nonGeraXmlCount + alreadyProcessedCount
    const ignoredReasons: string[] = []
    if (nonGeraXmlCount > 0) {
      ignoredReasons.push(`${nonGeraXmlCount} selecionado(s) ignorado(s) por não serem Gera XML`)
    }
    if (alreadyProcessedCount > 0) {
      ignoredReasons.push(
        `${alreadyProcessedCount} selecionado(s) ignorado(s) por não estarem Pendentes`,
      )
    }
    const ignoredSuffix = totalIgnored > 0 ? ` (${ignoredReasons.join(', ')})` : ''

    if (eligibleItems.length === 0) {
      toast({
        title: 'Nenhum lançamento elegível',
        description: `Nenhum dos lançamentos selecionados pode ser marcado para o Mogo${ignoredSuffix}.`,
      })
      return
    }

    setBulkMogoProcessing(true)
    const failedIds: string[] = []
    let successCount = 0

    try {
      for (const item of eligibleItems) {
        const id = String(item.id)
        try {
          await pb.collection('lancamentos').update(id, {
            transf_mogo: 'Confirmado',
          })
          // Cache do resumo precisa ser limpo: a escrita altera a linha, os totais devem bater com a lista.
          try {
            invalidateSummaryCache()
          } catch {
            /* invalidação do resumo não pode quebrar a escrita */
          }
          successCount++
        } catch (itemErr) {
          console.error(`[Lancamentos] Falha ao marcar p/ Mogo id ${id}:`, itemErr)
          failedIds.push(id)
        }
      }

      if (successCount > 0 && failedIds.length === 0) {
        toast({
          title: 'Exportação Mogo marcada',
          description: `${successCount} lançamento(s) marcado(s) para exportação para o Mogo com sucesso.${ignoredSuffix}`,
        })
        setSelectedIds(new Set())
      } else if (successCount > 0 && failedIds.length > 0) {
        toast({
          variant: 'destructive',
          title: 'Atualização parcial Mogo',
          description: `${successCount} marcado(s). Falha ao atualizar ${failedIds.length} lançamento(s).${ignoredSuffix}`,
        })
        setSelectedIds(new Set(failedIds))
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao marcar para o Mogo',
          description: `Não foi possível marcar os lançamentos selecionados.${ignoredSuffix}`,
        })
      }

      await refetch()
    } catch (bulkErr) {
      console.error('[Lancamentos] Erro geral ao marcar p/ Mogo em massa:', bulkErr)
      toast({
        variant: 'destructive',
        title: 'Erro ao atualizar status Mogo',
        description: 'Ocorreu um erro inesperado durante a atualização.',
      })
    } finally {
      setBulkMogoProcessing(false)
    }
  }

  // Exportação Mogo: chama o endpoint POST /backend/v1/mogo/exportar para os selecionados e dispara downloads
  const handleExportarMogo = async () => {
    if (exportandoMogo) return
    const idsToExport = Array.from(selectedIds)
    if (idsToExport.length === 0) return

    setExportandoMogo(true)
    try {
      const res = await exportarMogo(idsToExport)

      if (res.files && res.files.length > 0) {
        // Dispara download de cada arquivo com delay defensivo entre sucessivos
        for (let i = 0; i < res.files.length; i++) {
          const file = res.files[i]
          const blob = new Blob([file.xmlContent], { type: 'application/xml;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const link = document.createElement('a')
          link.href = url
          link.download = file.nome || `transferencia_mogo_${i + 1}.xml`
          document.body.appendChild(link)
          link.click()
          document.body.removeChild(link)
          setTimeout(() => URL.revokeObjectURL(url), 1000)

          if (i < res.files.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 300))
          }
        }

        const filesCount = res.count || res.files.length
        const updatedCount = res.updatedLancamentos ?? 0
        const filesLabel = filesCount === 1 ? '1 arquivo gerado' : `${filesCount} arquivos gerados`
        const lancLabel =
          updatedCount === 1 ? '1 lançamento atualizado' : `${updatedCount} lançamentos atualizados`

        const ignoredCount = res.ignoredCount ?? 0
        const ignoredSuffix =
          ignoredCount > 0
            ? ` (${ignoredCount} selecionado(s) ignorado(s) por não estarem pendentes ou não serem Gera XML)`
            : ''

        toast({
          title: 'Exportação concluída',
          description: `${filesLabel} e ${lancLabel}.${ignoredSuffix}`,
        })

        setSelectedIds(new Set())
        await refetch()
      } else {
        toast({
          title: 'Exportação Mogo',
          description: res.message || 'Nenhum lançamento pendente para exportar',
        })
      }
    } catch {
      toast({
        variant: 'destructive',
        title: 'Erro na exportação',
        description: 'Não foi possível exportar para o Mogo',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleExportarMogo()
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setExportandoMogo(false)
    }
  }

  // Execução em lote: Reverter p/ Pendente (transf_mogo !== 'Pendente')
  const handleBulkReverterPendente = async () => {
    if (selectedItemsData.count === 0) return

    const eligibleItems: Lancamento[] = []
    let alreadyPendenteCount = 0

    for (const item of selectedItemsData.list) {
      if (!item || item.id == null) continue
      const transfMogo =
        typeof item.transf_mogo === 'string' && item.transf_mogo.trim() !== ''
          ? item.transf_mogo.trim()
          : 'Pendente'
      if (transfMogo !== 'Pendente') {
        eligibleItems.push(item)
      } else {
        alreadyPendenteCount++
      }
    }

    const ignoredSuffix =
      alreadyPendenteCount > 0
        ? ` (${alreadyPendenteCount} selecionado(s) ignorado(s) por já estarem Pendentes)`
        : ''

    if (eligibleItems.length === 0) {
      toast({
        title: 'Nenhum lançamento elegível',
        description: `Nenhum dos lançamentos selecionados necessita de reversão${ignoredSuffix}.`,
      })
      return
    }

    setBulkMogoProcessing(true)
    const failedIds: string[] = []
    let successCount = 0

    try {
      for (const item of eligibleItems) {
        const id = String(item.id)
        try {
          await pb.collection('lancamentos').update(id, {
            transf_mogo: 'Pendente',
          })
          // Resumo invalidado porque os totais precisam bater com a lista após qualquer escrita.
          try {
            invalidateSummaryCache()
          } catch {
            /* invalidação do resumo não pode quebrar a escrita */
          }
          successCount++
        } catch (itemErr) {
          console.error(`[Lancamentos] Falha ao reverter p/ Pendente id ${id}:`, itemErr)
          failedIds.push(id)
        }
      }

      if (successCount > 0 && failedIds.length === 0) {
        toast({
          title: 'Status Mogo revertido',
          description: `${successCount} lançamento(s) revertido(s) para Pendente com sucesso.${ignoredSuffix}`,
        })
        setSelectedIds(new Set())
      } else if (successCount > 0 && failedIds.length > 0) {
        toast({
          variant: 'destructive',
          title: 'Reversão parcial',
          description: `${successCount} revertido(s). Falha ao reverter ${failedIds.length} lançamento(s).${ignoredSuffix}`,
        })
        setSelectedIds(new Set(failedIds))
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao reverter status Mogo',
          description: `Não foi possível reverter os lançamentos selecionados.${ignoredSuffix}`,
        })
      }

      await refetch()
    } catch (bulkErr) {
      console.error('[Lancamentos] Erro geral ao reverter p/ Pendente em massa:', bulkErr)
      toast({
        variant: 'destructive',
        title: 'Erro ao atualizar status Mogo',
        description: 'Ocorreu um erro inesperado durante a reversão.',
      })
    } finally {
      setBulkMogoProcessing(false)
    }
  }

  // Execução em lote: Enviar selecionados (aguardando_aprovacao = false e editado = false)
  const handleBulkValidar = async (overrideIds?: string[]) => {
    if (bulkValidating) return
    const rawIds =
      Array.isArray(overrideIds) && overrideIds.length > 0 ? overrideIds : Array.from(selectedIds)

    if (rawIds.length === 0) return

    // Filtra para operar sobre itens ainda NÃO validados ou pendentes de conferência (aguardando_aprovacao === true)
    const idsToProcess = rawIds.filter((id) => {
      const cleanId = String(id).trim()
      const item = safeLancamentos.find((l) => String(l?.id).trim() === cleanId)
      return !item || item.validado !== true || Boolean(item.aguardando_aprovacao)
    })

    if (idsToProcess.length === 0) return

    setBulkValidating(true)
    const failedIds: string[] = []
    let successCount = 0

    // Passo 6: Verificar se itens a aprovar têm data atípica (>180 dias) e disparar UM único toast citando a quantidade
    try {
      const atipicos = idsToProcess.filter((id) => {
        const cleanId = String(id).trim()
        const match = safeLancamentos.find((l) => String(l?.id).trim() === cleanId)
        if (!match || !match.data) return false
        return avaliarDataAtipica(match.data).isAtipica
      })

      if (atipicos.length === 1) {
        const itemAtipico = safeLancamentos.find(
          (l) => String(l?.id).trim() === String(atipicos[0]).trim(),
        )
        const atipicaRes = avaliarDataAtipica(itemAtipico?.data)
        toast({
          title: 'Data parece atípica',
          description: `1 lançamento selecionado possui data (${atipicaRes.dataBr || itemAtipico?.data}) a mais de 6 meses de hoje. Confirme se é intencional.`,
        })
      } else if (atipicos.length > 1) {
        toast({
          title: 'Datas parecem atípicas',
          description: `${atipicos.length} lançamentos selecionados possuem datas a mais de 6 meses de hoje. Confirme se são intencionais.`,
        })
      }
    } catch (warnErr) {
      console.warn(
        '[Lancamentos] Falha defensiva ao calcular toast de data atípica em lote:',
        warnErr,
      )
    }

    try {
      for (const id of idsToProcess) {
        const cleanId = String(id).trim()
        if (!cleanId) continue

        try {
          const updatedRecord = await updateLancamentoMutate(cleanId, {
            aguardando_aprovacao: false,
            editado: false,
            validado: true,
          })
          if (updatedRecord && typeof updatedRecord === 'object' && updatedRecord.id) {
            updateLancamentoLocally(cleanId, updatedRecord)
          } else {
            updateLancamentoLocally(cleanId, {
              aguardando_aprovacao: false,
              editado: false,
            })
          }
          successCount++
        } catch (itemErr) {
          console.error(`[Lancamentos] Falha ao enviar id ${cleanId}:`, itemErr)
          failedIds.push(cleanId)
        }
      }

      const totalTarget = idsToProcess.length

      if (successCount === totalTarget) {
        toast({
          title: 'Enviados para Lançamentos',
        })
        setSelectedIds(new Set())
        refetch()
        refreshPendingCount()
      } else if (successCount > 0 && failedIds.length > 0) {
        toast({
          variant: 'destructive',
          title: `${successCount} de ${totalTarget} lançamentos enviados com sucesso`,
          description: `Não foi possível enviar ${failedIds.length} lançamento(s).`,
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                void handleBulkValidar(failedIds)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
        // Preserva a seleção apenas dos IDs que falharam para permitir retry fácil
        setSelectedIds(new Set(failedIds))
        refetch()
        refreshPendingCount()
      } else {
        toast({
          variant: 'destructive',
          title: 'Não foi possível enviar os lançamentos',
          description: `Não foi possível enviar ${failedIds.length} lançamento(s).`,
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                void handleBulkValidar(failedIds)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
        setSelectedIds(new Set(failedIds))
      }
    } catch (bulkErr) {
      console.error('[Lancamentos] Erro inesperado no envio em massa:', bulkErr)
      toast({
        variant: 'destructive',
        title: 'Não foi possível enviar os lançamentos',
        description: 'Ocorreu um erro ao processar o envio.',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleBulkValidar(idsToProcess)
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setBulkValidating(false)
    }
  }

  // Totais globais do filtro calculados no backend/hook com blindagem defensiva contra undefined/NaN
  const totalCreditos =
    typeof summary?.totalCreditos === 'number' && !isNaN(summary.totalCreditos)
      ? summary.totalCreditos
      : Number(summary?.totalCreditos) || 0
  const totalDebitos =
    typeof summary?.totalDebitos === 'number' && !isNaN(summary.totalDebitos)
      ? summary.totalDebitos
      : Number(summary?.totalDebitos) || 0
  const saldo =
    typeof summary?.saldo === 'number' && !isNaN(summary.saldo)
      ? summary.saldo
      : Number(summary?.saldo) || 0
  const totalXmlEstoque =
    typeof summary?.totalXmlEstoque === 'number' && !isNaN(summary.totalXmlEstoque)
      ? summary.totalXmlEstoque
      : Number(summary?.totalXmlEstoque) || 0
  const totalValidados =
    typeof summary?.totalValidados === 'number' && !isNaN(summary.totalValidados)
      ? summary.totalValidados
      : Number(summary?.totalValidados) || 0
  const totalRegistros =
    typeof summary?.totalRegistros === 'number' && !isNaN(summary.totalRegistros)
      ? summary.totalRegistros
      : Number(summary?.totalRegistros) || 0

  // Cálculo do percentual de lançamentos validados derivado do resumo do filtro ativo (mesma base dos 4 cards)
  const { percentualValidadosDisplay, percentualValidadosSubtitle } = useMemo(() => {
    if (!totalRegistros || totalRegistros === 0) {
      return {
        percentualValidadosDisplay: '—',
        percentualValidadosSubtitle: 'Nenhum lançamento',
      }
    }

    const pct = Math.round((totalValidados / totalRegistros) * 100)

    return {
      percentualValidadosDisplay: `${pct}%`,
      percentualValidadosSubtitle: `${totalValidados} de ${totalRegistros} validados`,
    }
  }, [totalValidados, totalRegistros])

  // Truncagem segura
  const truncateText = (text: unknown, max: number) => {
    if (text == null) return ''
    const str = typeof text === 'string' ? text : String(text)
    if (str.length <= max) return str
    return (typeof str.slice === 'function' ? str.slice(0, max) : '') + '...'
  }

  // Execução da parada de recorrência
  const handleConfirmPararRecorrencia = async () => {
    if (!stopRecorrenciaTarget) return
    const recId =
      typeof stopRecorrenciaTarget.recorrencia_id === 'string' &&
      stopRecorrenciaTarget.recorrencia_id.trim()
        ? stopRecorrenciaTarget.recorrencia_id.trim()
        : String(stopRecorrenciaTarget.id || '').trim()

    if (!recId) {
      toast({
        variant: 'destructive',
        title: 'Erro',
        description: 'Não foi possível identificar a série de recorrência.',
      })
      return
    }

    setStoppingRecorrencia(true)
    try {
      await pararRecorrencia(recId)
      toast({
        title: 'Recorrência parada com sucesso',
        description: 'Novas ocorrências desta série não serão mais geradas.',
      })
      setStopRecorrenciaTarget(null)
      await refetch()
    } catch (err) {
      console.error('[Lancamentos] Falha ao parar recorrência:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao parar recorrência',
        description: 'Não foi possível parar a recorrência',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void handleConfirmPararRecorrencia()
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setStoppingRecorrencia(false)
    }
  }

  // Execução da retomada de série encerrada (Fábio 08/11)
  const handleConfirmRetomarRecorrencia = async () => {
    if (!retomarRecorrenciaTarget) return
    const recId =
      typeof retomarRecorrenciaTarget.recorrencia_id === 'string' &&
      retomarRecorrenciaTarget.recorrencia_id.trim()
        ? retomarRecorrenciaTarget.recorrencia_id.trim()
        : String(retomarRecorrenciaTarget.id || '').trim()

    if (!recId) {
      toast({
        variant: 'destructive',
        title: 'Erro',
        description: 'Não foi possível identificar a série de recorrência.',
      })
      return
    }

    setRetomandoRecorrencia(true)
    try {
      await retomarRecorrencia(recId)
      toast({
        title: 'Série retomada',
        description: 'Novas ocorrências voltarão a ser geradas no próximo ciclo do motor.',
      })
      setRetomarRecorrenciaTarget(null)
      await refetch()
    } catch (err) {
      console.error('[Lancamentos] Falha ao retomar recorrência:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao retomar recorrência',
        description: 'Não foi possível retomar a recorrência',
      })
    } finally {
      setRetomandoRecorrencia(false)
    }
  }

  // Helper para extrair apenas o último nível do caminho hierárquico da conta (Ex: "CUSTOS OPERACIONAIS > ALIMENTAÇÃO > Alho" -> "Alho")
  const getLastLevelAccount = useCallback((caminhoOuNome: unknown): string => {
    try {
      if (caminhoOuNome == null) return 'Item não identificado'
      const str = String(caminhoOuNome).trim()
      if (!str || str === 'undefined' || str === 'null') return 'Item não identificado'
      if (str.includes('>')) {
        const parts = str.split('>')
        // Filtra partes vazias ou inválidas de trás para frente
        for (let i = parts.length - 1; i >= 0; i--) {
          const seg = (parts[i] || '').trim()
          if (seg && seg !== 'undefined' && seg !== 'null') {
            return seg
          }
        }
        return 'Item não identificado'
      }
      if (str.includes(' / ')) {
        const parts = str.split(' / ')
        for (let i = parts.length - 1; i >= 0; i--) {
          const seg = (parts[i] || '').trim()
          if (seg && seg !== 'undefined' && seg !== 'null') {
            return seg
          }
        }
        return 'Item não identificado'
      }
      return str || 'Item não identificado'
    } catch {
      return 'Item não identificado'
    }
  }, [])

  return (
    <div className={cn('space-y-4', selectedIds.size > 0 ? 'pb-24' : '')}>
      {/* A. HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-[#1C1917]">
            Lançamentos
          </h1>
          <p className="text-xs lg:text-sm text-muted-foreground">
            Gestão e controle de receitas, despesas e conciliação contábil.
          </p>
        </div>
      </div>

      {/* LINHA DE CONTROLES: ABAS À ESQUERDA + BOTÕES DE AÇÃO À DIREITA */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* GRUPO DE ABAS / PILLS: Todos, Aprovados, Pendente conferência, DRE de vendas */}
        <div className="flex items-center gap-1.5 p-1 bg-stone-100/90 rounded-xl border border-stone-200/80 w-fit">
          <button
            type="button"
            onClick={() => {
              setListingStatus('todos')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'todos'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'todos'}
          >
            Todos
          </button>
          <button
            type="button"
            onClick={() => {
              setListingStatus('aprovados')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'aprovados'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'aprovados'}
          >
            Aprovados
          </button>
          <button
            type="button"
            onClick={() => {
              setListingStatus('pendentes')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'pendentes'
                ? 'bg-white text-amber-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'pendentes'}
          >
            <span>Pendente conferência</span>
            {pendingCount > 0 && (
              <Badge
                variant="secondary"
                className="bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px] px-1.5 py-0 min-w-[20px] justify-center"
              >
                {pendingCount}
              </Badge>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setListingStatus('dre')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'dre'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'dre'}
          >
            DRE de vendas
          </button>
        </div>

        {/* BOTÕES DE AÇÃO: Importar XML, Importar PDF, Duplicar, Novo Lançamento */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <Button
            type="button"
            onClick={handleOpenImportXml}
            className="w-full sm:w-auto shrink-0 gap-2 min-h-[44px] bg-[#f6f1ea] hover:bg-[#ede5dc] text-[#1b0714] border border-[#b8aab4] shadow-xs text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#2e6073]"
            aria-label="Importar XML"
          >
            <Upload className="w-3.5 h-3.5 text-[#1b0714]" />
            Importar XML
          </Button>
          <Button
            type="button"
            onClick={handleOpenImportPdf}
            className="w-full sm:w-auto shrink-0 gap-2 min-h-[44px] bg-[#f6f1ea] hover:bg-[#ede5dc] text-[#1b0714] border border-[#b8aab4] shadow-xs text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#2e6073]"
            aria-label="Importar PDF"
          >
            <FileText className="w-3.5 h-3.5 text-[#1b0714]" />
            Importar PDF
          </Button>
          <Button
            type="button"
            onClick={handleDuplicateSelected}
            disabled={selectedIds.size !== 1}
            title={
              selectedIds.size === 1
                ? 'Duplicar lançamento selecionado'
                : 'Selecione exatamente 1 lançamento para duplicar'
            }
            className="w-full sm:w-auto shrink-0 gap-2 min-h-[44px] bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 disabled:opacity-50 disabled:pointer-events-none shadow-xs text-xs font-semibold focus-visible:ring-2 focus-visible:ring-stone-400"
            aria-label="Duplicar lançamento selecionado"
          >
            <Copy className="w-3.5 h-3.5 text-stone-600" />
            Duplicar
          </Button>
          <Button
            type="button"
            onClick={handleOpenCreate}
            aria-label="Novo Lançamento"
            title="Novo Lançamento"
            className="w-8 h-8 min-h-[32px] min-w-[32px] p-0 shrink-0 bg-foreground hover:bg-foreground/90 text-background"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
          </Button>
        </div>
      </div>

      {/* B. TOOLBAR DE FILTROS - Sticky, compacta e ampliada com as margens da tabela */}
      <div className="sticky top-14 lg:top-2 z-20 bg-card p-3 rounded-sm border border-[#eceef1]  space-y-2.5">
        {refreshing && (
          <div className="flex items-center gap-2 text-xs text-[#C2410C] font-medium bg-orange-50/70 border border-orange-200/60 rounded-md px-2.5 py-1 animate-in fade-in duration-150">
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
            <span>Atualizando lançamentos...</span>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-[repeat(24,minmax(0,1fr))] gap-2.5 items-end">
          {/* 1. Filial: Santo Disco, Spazio, BSide */}
          <div className="lg:col-span-4 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium">Filial</Label>
            <Select value={filialFilter} onValueChange={setFilialFilter} disabled={loadingFiliais}>
              <SelectTrigger
                className="h-8 text-xs disabled:opacity-60"
                aria-label="Filtrar por filial"
              >
                <SelectValue placeholder="Todas">
                  {loadingFiliais
                    ? 'Carregando filiais...'
                    : filialFilter === 'Todas'
                      ? 'Todas'
                      : filiaisMap[filialFilter] || filialFilter}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todas">Todas</SelectItem>
                {filiaisList.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    {f.rotuloCurto}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* 2. Competência: De e Até */}
          <div className="lg:col-span-4 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium">Competência</Label>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                id="filter-de"
                type="date"
                title="Competência De"
                placeholder="De"
                value={dataDe}
                onChange={(e) => setDataDe(e.target.value)}
                className="h-8 text-xs px-1.5"
                aria-label="Competência De"
              />
              <Input
                id="filter-ate"
                type="date"
                title="Competência Até"
                placeholder="Até"
                value={dataAte}
                onChange={(e) => setDataAte(e.target.value)}
                className="h-8 text-xs px-1.5"
                aria-label="Competência Até"
              />
            </div>
          </div>

          {/* 3. Vencimento: De e Até */}
          <div className="lg:col-span-4 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium">Vencimento</Label>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                id="filter-vencimento-de"
                type="date"
                title="Vencimento De"
                placeholder="De"
                value={vencimentoDe}
                onChange={(e) => setVencimentoDe(e.target.value)}
                className="h-8 text-xs px-1.5"
                aria-label="Vencimento De"
              />
              <Input
                id="filter-vencimento-ate"
                type="date"
                title="Vencimento Até"
                placeholder="Até"
                value={vencimentoAte}
                onChange={(e) => setVencimentoAte(e.target.value)}
                className="h-8 text-xs px-1.5"
                aria-label="Vencimento Até"
              />
            </div>
          </div>

          {/* 4. Data Pgto: De e Até */}
          <div className="lg:col-span-4 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium">Data Pgto</Label>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                id="filter-pgto-de"
                type="date"
                title="Data Pgto De"
                placeholder="De"
                value={dataPgtoDe}
                onChange={(e) => setDataPgtoDe(e.target.value)}
                className="h-8 text-xs px-2"
                aria-label="Data Pgto De"
              />
              <Input
                id="filter-pgto-ate"
                type="date"
                title="Data Pgto Até"
                placeholder="Até"
                value={dataPgtoAte}
                onChange={(e) => setDataPgtoAte(e.target.value)}
                className="h-8 text-xs px-2"
                aria-label="Data Pgto Até"
              />
            </div>
          </div>

          {/* 5. Tipo: Todos, Credito, Debito */}
          <div className="lg:col-span-2 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium">Tipo</Label>
            <Select value={tipoFilter} onValueChange={setTipoFilter}>
              <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por tipo">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Credito">Crédito</SelectItem>
                <SelectItem value="Debito">Débito</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 6. Conciliado: Todos, Conciliados, Nao Conciliados */}
          <div className="lg:col-span-2 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium">Conciliado</Label>
            <Select value={conciliadoFilter} onValueChange={setConciliadoFilter}>
              <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por conciliação">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Conciliados">Conciliados</SelectItem>
                <SelectItem value="Nao Conciliados">Não Conciliados</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 7. Liquidado: Todos, Liquidados, Pendentes */}
          <div className="lg:col-span-2 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium">Liquidado</Label>
            <Select
              value={liquidadoFilter}
              onValueChange={(
                val: 'Todos' | 'Liquidados' | 'Pendentes' | 'A Vencer D30' | 'Vencidos D30',
              ) => setLiquidadoFilter(val)}
            >
              <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por status de liquidação">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Liquidados">Liquidados</SelectItem>
                <SelectItem value="Pendentes">Pendentes</SelectItem>
                <SelectItem value="A Vencer D30">A Vencer D30</SelectItem>
                <SelectItem value="Vencidos D30">Vencidos D30</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 8. Validação: Todos, Validados, Pendentes + toggle Inativos (Houston 08/11) */}
          <div className="lg:col-span-2 space-y-1">
            <Label className="text-[11px] text-muted-foreground font-medium flex items-center justify-between">
              Validar
              <label
                className="flex items-center gap-1.5 cursor-pointer select-none"
                title="Mostrar lançamentos inativados (duplicados de faxina, histórico morto)"
              >
                <input
                  type="checkbox"
                  checked={mostrarInativos}
                  onChange={(e) => setMostrarInativos(e.target.checked)}
                  className="h-3 w-3 accent-stone-700"
                />
                <span className="text-[10px] text-muted-foreground">Inativos</span>
              </label>
            </Label>
            <Select
              value={validadoFilter}
              onValueChange={(val: 'Todos' | 'Validados' | 'Pendentes') => setValidadoFilter(val)}
            >
              <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por status de validação">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Validados">Validados</SelectItem>
                <SelectItem value="Pendentes">Pendentes</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Linha 2 de Filtros: Favorecido, Item, Conta Pagamento, Tipo Mov., Transf. Mogo, Pagamentos Recorrentes, Parcelados, Buscar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-[repeat(24,minmax(0,1fr))] gap-2.5 pt-2 border-t border-stone-100 items-end">
          {/* 1. Favorecido (SimpleCombobox com busca no servidor) */}
          <div className="lg:col-span-4 space-y-1">
            <Label
              htmlFor="filter-favorecido"
              className="text-[11px] text-muted-foreground font-medium"
            >
              Favorecido
            </Label>
            <SimpleCombobox
              id="filter-favorecido"
              value={favorecidoFilter}
              onChange={handleFavorecidoChange}
              options={favorecidoOptions}
              placeholder="Todos os favorecidos"
              loading={loadingFavorecidos || loadingFiltros}
              loadingMessage="Buscando favorecidos..."
              emptyStateMessage="Nenhum favorecido disponível"
              noResultsMessage="Nenhum favorecido encontrado"
              compact
              clearable
              ariaLabel="Filtrar por favorecido"
              onSearchChange={handleFavorecidoSearch}
              onResetSearch={handleFavorecidoResetSearch}
              searchDebounceMs={300}
              triggerClassName="h-8 text-xs min-h-[32px]"
            />
          </div>

          {/* 2. Item (SimpleCombobox buscando contas ativas analíticas) */}
          <div className="lg:col-span-4 space-y-1">
            <Label
              htmlFor="filter-item-plano-contas"
              className="text-[11px] text-muted-foreground font-medium"
            >
              Item (Plano de Contas)
            </Label>
            <SimpleCombobox
              id="filter-item-plano-contas"
              value={itemFilter}
              onChange={setItemFilter}
              options={itemPlanoContasOptions}
              placeholder="Todos os itens"
              loading={loadingItensPlanoContas}
              loadingMessage="Carregando itens..."
              emptyStateMessage="Nenhum item disponível"
              noResultsMessage="Nenhum item encontrado"
              compact
              clearable
              ariaLabel="Filtrar por item do plano de contas"
              triggerClassName="h-8 text-xs min-h-[32px]"
            />
          </div>

          {/* 3. Conta Pagamento (SimpleCombobox com busca local) */}
          <div className="lg:col-span-3 space-y-1">
            <Label
              htmlFor="filter-conta-pagamento"
              className="text-[11px] text-muted-foreground font-medium"
            >
              Conta Pagamento
            </Label>
            <SimpleCombobox
              id="filter-conta-pagamento"
              value={contaPagamentoFilter}
              onChange={setContaPagamentoFilter}
              options={contaPagamentoComboboxOptions}
              placeholder="Todas as contas"
              loading={loadingFiltros}
              loadingMessage="Carregando contas..."
              emptyStateMessage="Nenhuma conta de pagamento"
              noResultsMessage="Nenhuma conta encontrada"
              compact
              clearable
              ariaLabel="Filtrar por conta de pagamento"
              triggerClassName="h-8 text-xs min-h-[32px]"
            />
          </div>

          {/* 4. Tipo Mov. */}
          <div className="lg:col-span-2 space-y-1">
            <Label
              htmlFor="filter-tipo-mov"
              className="text-[11px] text-muted-foreground font-medium"
            >
              Tipo Mov.
            </Label>
            <Select
              value={tipoMovFilter || 'todos'}
              onValueChange={(val) => setTipoMovFilter(val === 'todos' ? '' : val)}
            >
              <SelectTrigger
                id="filter-tipo-mov"
                className="h-8 text-xs"
                aria-label="Filtrar por tipo de movimento"
              >
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="Gera XML">Gera XML</SelectItem>
                <SelectItem value="Nao Gera XML">Não Gera XML</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 5. Transf. Mogo */}
          <div className="lg:col-span-2 space-y-1">
            <Label
              htmlFor="filter-transf-mogo"
              className="text-[11px] text-muted-foreground font-medium"
            >
              Transf. Mogo
            </Label>
            <Select value={transfMogoFilter} onValueChange={setTransfMogoFilter}>
              <SelectTrigger
                id="filter-transf-mogo"
                className="h-8 text-xs"
                aria-label="Filtrar por Transf. Mogo"
              >
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Pendente">Pendente</SelectItem>
                <SelectItem value="Confirmado">Confirmado</SelectItem>
                <SelectItem value="Erro">Erro</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 6. Pagamentos Recorrentes (Dropdown: Todos, Sim, Não) */}
          <div className="lg:col-span-2 space-y-1">
            <Label
              htmlFor="filter-recorrente"
              className="text-[11px] text-muted-foreground font-medium whitespace-nowrap truncate"
              title="Pagamentos Recorrentes"
            >
              Recorrentes
            </Label>
            <Select
              value={recorrenteFilter}
              onValueChange={(val: 'Todos' | 'Sim' | 'Nao') => setRecorrenteFilter(val)}
            >
              <SelectTrigger
                id="filter-recorrente"
                className="h-8 text-xs"
                aria-label="Filtrar por pagamentos recorrentes"
              >
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Sim">Sim</SelectItem>
                <SelectItem value="Nao">Não</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 7. Parcelados (Dropdown: Todos, Sim, Não) */}
          <div className="lg:col-span-2 space-y-1">
            <Label
              htmlFor="filter-parcelado"
              className="text-[11px] text-muted-foreground font-medium"
            >
              Parcelados
            </Label>
            <Select
              value={parceladoFilter}
              onValueChange={(val: 'Todos' | 'Sim' | 'Nao') => setParceladoFilter(val)}
            >
              <SelectTrigger
                id="filter-parcelado"
                className="h-8 text-xs"
                aria-label="Filtrar por parcelados"
              >
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Sim">Sim</SelectItem>
                <SelectItem value="Nao">Não</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 8. Rateio (Dropdown: Todos, Rateio, Não rateio) */}
          <div className="lg:col-span-2 space-y-1">
            <Label
              htmlFor="filter-rateio"
              className="text-[11px] text-muted-foreground font-medium"
            >
              Rateio
            </Label>
            <Select
              value={rateioFilter}
              onValueChange={(val: 'Todos' | 'Rateio' | 'Nao rateio') => setRateioFilter(val)}
            >
              <SelectTrigger
                id="filter-rateio"
                className="h-8 text-xs"
                aria-label="Filtrar por rateio"
              >
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Rateio">Rateio</SelectItem>
                <SelectItem value="Nao rateio">Não rateio</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 9. Campo de Busca Compacto e Limpar Filtros */}
          <div className="lg:col-span-3 flex items-end gap-2">
            <div className="flex-1 min-w-0 max-w-full lg:max-w-[176px] space-y-1">
              <Label
                htmlFor="search-input"
                className="text-[11px] text-muted-foreground font-medium"
              >
                Buscar
              </Label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="search-input"
                  type="text"
                  placeholder="Descrição, documento..."
                  value={buscaInput}
                  onChange={(e) => setBuscaInput(e.target.value)}
                  className="h-8 pl-8 text-xs"
                />
              </div>
            </div>

            {hasActiveFilters && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={handleClearFilters}
                    className="h-8 w-8 text-stone-600 hover:text-stone-900 shrink-0 self-end"
                    aria-label="Limpar filtros"
                  >
                    <FilterX className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">Limpar filtros</p>
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        {/* Seletor de Ordenação compacto para mobile (visível apenas em telas pequenas) */}
        <div className="flex md:hidden items-center gap-2 pt-1">
          <Label htmlFor="sort-mobile" className="text-xs text-stone-600 shrink-0 font-medium">
            Ordenar por:
          </Label>
          <Select
            value={`${sortField}_${sortDir}`}
            onValueChange={(val) => {
              const [f, d] = val.split('_')
              setSortField(f)
              setSortDir(d as 'asc' | 'desc')
              setCurrentPage(1)
            }}
          >
            <SelectTrigger id="sort-mobile" className="h-8 text-xs w-[180px] bg-white">
              <SelectValue placeholder="Ordenar por" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="data_asc">Competência (Mais antiga)</SelectItem>
              <SelectItem value="data_desc">Competência (Mais recente)</SelectItem>
              <SelectItem value="conta.nome_asc">Item (A-Z)</SelectItem>
              <SelectItem value="conta.nome_desc">Item (Z-A)</SelectItem>
              <SelectItem value="vencimento_asc">Vencimento (Mais antigo)</SelectItem>
              <SelectItem value="vencimento_desc">Vencimento (Mais recente)</SelectItem>
              <SelectItem value="descricao_asc">Descrição (A-Z)</SelectItem>
              <SelectItem value="descricao_desc">Descrição (Z-A)</SelectItem>
              <SelectItem value="filial_asc">Filial (A-Z)</SelectItem>
              <SelectItem value="filial_desc">Filial (Z-A)</SelectItem>
              <SelectItem value="favorecido.nome_asc">Favorecido (A-Z)</SelectItem>
              <SelectItem value="favorecido.nome_desc">Favorecido (Z-A)</SelectItem>
              <SelectItem value="conta_pagamento.nome_asc">Conta Pag. (A-Z)</SelectItem>
              <SelectItem value="conta_pagamento.nome_desc">Conta Pag. (Z-A)</SelectItem>
              <SelectItem value="transf_mogo_asc">Mov. (A-Z)</SelectItem>
              <SelectItem value="transf_mogo_desc">Mov. (Z-A)</SelectItem>
              <SelectItem value="tipo_asc">Tipo (A-Z)</SelectItem>
              <SelectItem value="tipo_desc">Tipo (Z-A)</SelectItem>
              <SelectItem value="valor_asc">Valor (Menor primeiro)</SelectItem>
              <SelectItem value="valor_desc">Valor (Maior primeiro)</SelectItem>
              <SelectItem value="conciliado_asc">Conciliado (Não primeiro)</SelectItem>
              <SelectItem value="conciliado_desc">Conciliado (Sim primeiro)</SelectItem>
              <SelectItem value="liquidado_asc">Liquidado (Pendente primeiro)</SelectItem>
              <SelectItem value="liquidado_desc">Liquidado (Liquidado primeiro)</SelectItem>
              <SelectItem value="validado_asc">Validar (Pendente primeiro)</SelectItem>
              <SelectItem value="validado_desc">Validar (Validado primeiro)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* C. BARRA DE RESUMO (5 CARDS REATIVOS REDUZIDOS ~20%, ALINHADOS COM O FILTRO E TABELA) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {/* 1. Total Créditos */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              Total Créditos
            </CardTitle>
            <div className="p-1 rounded-md bg-emerald-50 text-emerald-600 shrink-0">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-emerald-700 truncate">
                {formatCurrency(totalCreditos)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">Entradas no período</p>
          </CardContent>
        </Card>

        {/* 2. Total Débitos */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              Total Débitos
            </CardTitle>
            <div className="p-1 rounded-md bg-rose-50 text-rose-600 shrink-0">
              <TrendingDown className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-rose-700 truncate">
                {formatCurrency(totalDebitos)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">Saídas no período</p>
          </CardContent>
        </Card>

        {/* 3. Saldo Líquido */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">Saldo</CardTitle>
            <div
              className={cn(
                'p-1 rounded-md shrink-0',
                saldo >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600',
              )}
            >
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div
                className={cn(
                  'text-base sm:text-lg font-bold truncate',
                  saldo >= 0 ? 'text-emerald-700' : 'text-rose-700',
                )}
              >
                {formatCurrency(saldo)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
              Créditos menos débitos
            </p>
          </CardContent>
        </Card>

        {/* 4. Total XML Estoque */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              Total XML Estoque
            </CardTitle>
            <div className="p-1 rounded-md bg-blue-50 text-blue-600 shrink-0">
              <Package className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-blue-700 truncate">
                {formatCurrency(totalXmlEstoque)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">Movimentos Gera XML</p>
          </CardContent>
        </Card>

        {/* 5. % Validados */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              % Validados
            </CardTitle>
            <div className="p-1 rounded-md bg-violet-50 text-violet-600 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-16" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-violet-700 truncate">
                {percentualValidadosDisplay}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
              {percentualValidadosSubtitle}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* F. ESTADOS UX & TABELA */}

      {/* 1. LOADING: Skeleton na tabela/cards */}
      {loading && (
        <div className="bg-white rounded-xl border border-stone-200/80 shadow-xs p-4 space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between py-3 border-b border-stone-100 last:border-0"
            >
              <div className="space-y-1.5 w-1/3">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-5 w-20" />
            </div>
          ))}
        </div>
      )}

      {/* 2. ERROR */}
      {!loading && error && (
        <div className="rounded-xl border border-red-200 bg-red-50/50 p-8 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <div className="space-y-1">
            <h3 className="font-semibold text-stone-900 text-lg">
              Nao foi possivel carregar os lancamentos
            </h3>
            <p className="text-sm text-stone-600 max-w-md mx-auto">{error}</p>
          </div>
          <Button
            variant="outline"
            onClick={() => refetch()}
            className="gap-2 min-h-[42px] border-stone-300"
          >
            <RefreshCw className="w-4 h-4" />
            Tentar novamente
          </Button>
        </div>
      )}

      {/* 3. EMPTY STATE */}
      {!loading && !error && lancamentos.length === 0 && (
        <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50/60 p-12 text-center space-y-4">
          {listingStatus === 'pendentes' ? (
            <>
              <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
                <Inbox className="w-7 h-7" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="font-semibold text-stone-900 text-lg">
                  Nenhuma nota pendente de conferência
                </h3>
                <p className="text-sm text-muted-foreground">
                  Todas as notas fiscais importadas já foram conferidas e aprovadas, ou nenhuma nota
                  foi importada ainda.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="w-14 h-14 rounded-full bg-stone-100 text-[#C2410C] flex items-center justify-center mx-auto">
                <FileText className="w-7 h-7" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="font-semibold text-stone-900 text-lg">
                  {hasActiveFilters
                    ? 'Nenhum lançamento encontrado para os filtros aplicados'
                    : 'Nenhum lançamento encontrado'}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {hasActiveFilters
                    ? 'Tente ajustar os filtros ou redefinir a busca para visualizar os registros.'
                    : 'Crie seu primeiro lançamento financeiro'}
                </p>
              </div>
              {hasActiveFilters ? (
                <Button
                  variant="outline"
                  onClick={handleClearFilters}
                  className="gap-2 min-h-[44px]"
                >
                  <FilterX className="w-4 h-4" />
                  Limpar filtros
                </Button>
              ) : (
                <Button
                  onClick={handleOpenCreate}
                  className="gap-2 min-h-[44px] bg-[#2e6073] hover:bg-[#24505f] text-[#f6f1ea]"
                >
                  <Plus className="w-4 h-4" />
                  Novo Lançamento
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {/* 4. SUCCESS: TABELA / CARDS (COM PAGINAÇÃO) */}
      {!loading && !error && lancamentos.length > 0 && (
        <div
          className={cn(
            'space-y-4 animate-in fade-in duration-200 transition-opacity',
            refreshing && 'opacity-60 pointer-events-none',
          )}
        >
          {/* Desktop Table View */}
          <div
            className={cn(
              'grafite-lanc hidden md:block bg-card rounded-sm border border-[#eceef1] overflow-hidden',
              listingStatus === 'pendentes' && 'grafite-lanc--rascunhos',
            )}
          >
            <Table className="table-fixed w-full">
              <TableHeader className="bg-foreground">
                <TableRow className="h-8 border-0">
                  <TableHead
                    scope="col"
                    className="w-[40px] py-1.5 px-1 text-center text-background"
                  >
                    {/* O -m-3 antigo empurrava o checkbox para fora da celula e ele
                        sumia no fundo tinta. Borda clara para aparecer no header. */}
                    <div className="flex items-center justify-center h-6">
                      <Checkbox
                        checked={isAllSelected ? true : isSomeSelected ? 'indeterminate' : false}
                        onCheckedChange={handleToggleSelectAll}
                        aria-label="Selecionar todos os lançamentos visíveis"
                        className="border-background/70 bg-transparent data-[state=checked]:bg-background data-[state=checked]:border-background data-[state=checked]:text-foreground data-[state=indeterminate]:bg-background data-[state=indeterminate]:border-background data-[state=indeterminate]:text-foreground focus-visible:ring-background"
                      />
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('filial')}
                    className="w-[80px] min-w-[80px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>Filial</span>
                      {sortField === 'filial' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('data')}
                    className="w-[70px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>Data</span>
                      {sortField === 'data' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="w-[50px] min-w-[50px] py-1.5 px-0.5 text-[10.5px] font-medium uppercase tracking-wide text-background select-none"
                  >
                    <div className="flex items-center gap-1">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-help inline-block underline decoration-dotted underline-offset-2">
                            Compet
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="text-xs">Data Competência</p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    className={cn(
                      'w-[42px] min-w-[42px] py-1.5 px-0.5 text-[10.5px] font-medium uppercase tracking-wide text-background select-none',
                      listingStatus === 'pendentes' && 'hidden',
                    )}
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="cursor-help inline-block underline decoration-dotted underline-offset-2">
                          Parc
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p className="text-xs">Parcela ou Pagamento Recorrente</p>
                      </TooltipContent>
                    </Tooltip>
                  </TableHead>
                  <TableHead
                    scope="col"
                    className="w-[26px] min-w-[26px] py-1.5 px-0 text-center text-background select-none"
                    aria-label="Indicador de estoque"
                    title="Indicador de estoque"
                  >
                    <div className="flex items-center justify-center">
                      <Package
                        className="w-3.5 h-3.5 text-stone-400"
                        aria-label="Indicador de estoque"
                      />
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('conta.nome')}
                    className="w-[130px] min-w-[130px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>Item</span>
                      {sortField === 'conta.nome' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('descricao')}
                    className="w-[130px] min-w-[130px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>Descrição</span>
                      {sortField === 'descricao' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('vencimento')}
                    className="w-[96px] min-w-[96px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>Vcto</span>
                      {sortField === 'vencimento' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('favorecido.nome')}
                    className="w-[98px] min-w-[98px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center gap-1">
                      <span>Favorecido</span>
                      {sortField === 'favorecido.nome' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('conta_pagamento.nome')}
                    className={cn(
                      'w-[100px] min-w-[100px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
                      listingStatus === 'pendentes' && 'hidden',
                    )}
                  >
                    <div className="flex items-center gap-1">
                      <span>Conta Pag.</span>
                      {sortField === 'conta_pagamento.nome' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('transf_mogo')}
                    className={cn(
                      'w-[30px] min-w-[30px] max-w-[30px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
                      listingStatus === 'pendentes' && 'hidden',
                    )}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span title="Movimento Mogo / XML">Mov</span>
                      {sortField === 'transf_mogo' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('valor')}
                    className="w-[96px] text-right py-1.5 px-1.5 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Valor</span>
                      {sortField === 'valor' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('conciliado')}
                    className={cn(
                      'w-[40px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
                      listingStatus === 'pendentes' && 'hidden',
                    )}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span title="Conciliado">Conc</span>
                      {sortField === 'conciliado' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('validado')}
                    className="w-[52px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span title="Validar">Valid</span>
                      {sortField === 'validado' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('data_liquidacao')}
                    className={cn(
                      'w-[44px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
                      listingStatus === 'pendentes' && 'hidden',
                    )}
                  >
                    <div className="flex items-center justify-center gap-1">
                      <span title="Pagamento">Pgt</span>
                      {sortField === 'data_liquidacao' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                  <TableHead
                    scope="col"
                    onClick={() => handleSort('liquidado')}
                    className={cn(
                      'text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
                      listingStatus === 'pendentes'
                        ? 'w-[96px] min-w-[96px]'
                        : 'w-[40px] min-w-[40px]',
                    )}
                    title={listingStatus === 'pendentes' ? 'Ações' : 'Liquidar'}
                  >
                    <div className="flex items-center justify-center gap-1">
                      {listingStatus === 'pendentes' ? (
                        <span>Ações</span>
                      ) : (
                        <Banknote className="w-3.5 h-3.5" aria-label="Liquidar" />
                      )}
                      {sortField === 'liquidado' ? (
                        sortDir === 'asc' ? (
                          <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
                        )
                      ) : null}
                    </div>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedLancamentos.map((item) => {
                  if (!item || typeof item !== 'object') return null
                  const safeId = item.id ? String(item.id) : ''
                  if (!safeId) return null

                  try {
                    const safeExpand =
                      item &&
                      typeof (item as any).expand === 'object' &&
                      (item as any).expand !== null
                        ? (item as any).expand
                        : {}
                    const caminhoCompleto = String(
                      item?.conta_caminho ||
                        item?.conta_nome ||
                        (safeExpand?.conta &&
                        typeof safeExpand.conta === 'object' &&
                        'nome' in safeExpand.conta
                          ? safeExpand.conta.nome
                          : '') ||
                        (safeExpand?.plano_contas &&
                        typeof safeExpand.plano_contas === 'object' &&
                        'nome' in safeExpand.plano_contas
                          ? safeExpand.plano_contas.nome
                          : '') ||
                        '—',
                    )
                    // Mostrar apenas o último nível do Plano de Contas
                    const lastLevelItem =
                      getLastLevelAccount(caminhoCompleto) || 'Item não identificado'
                    const displayItem = truncateText(lastLevelItem, 35)

                    // DESTAQUE: compra numa conta que controla estoque, com quantidade,
                    // sem item em lugar nenhum. Nenhuma coluna nova — so a linha em vermelho.
                    const comportamentoDaConta = String(
                      contasComportamentoMap[String(item?.conta || '')]?.comportamento_item || '',
                    )
                    const contaControlaEstoque =
                      Boolean(
                        contasComportamentoMap[String(item?.conta || '')]?.controla_estoque,
                      ) ||
                      contasControlaEstoqueMap[String(item?.conta || '')] === true ||
                      comportamentoDaConta === 'insumo_estoque'
                    const semItemNoLancamento =
                      !String(item?.sku || '').trim() && !String(item?.produto || '').trim()
                    const semItemNaConta = !String(
                      safeExpand?.conta?.origem_id ||
                        contasComportamentoMap[String(item?.conta || '')]?.origem_id ||
                        '',
                    ).trim()
                    const temQuantidade = Number(item?.qtd || 0) > 0
                    const itemSemVinculo =
                      contaControlaEstoque && temQuantidade && semItemNoLancamento && semItemNaConta

                    const safeDescricao = item?.descricao != null ? String(item.descricao) : ''
                    const displayDesc = truncateText(safeDescricao, 25)

                    const rawNatureza =
                      typeof item?.natureza === 'string' ? item.natureza.trim() : ''
                    const normNatureza =
                      typeof rawNatureza.toLowerCase === 'function'
                        ? rawNatureza
                            .toLowerCase()
                            .normalize('NFD')
                            .replace(/[\u0300-\u036f]/g, '')
                        : ''
                    const rawTipo = typeof item?.tipo === 'string' ? item.tipo : ''
                    const rawTipoLower =
                      typeof rawTipo.toLowerCase === 'function' ? rawTipo.toLowerCase() : ''
                    const isCredito =
                      normNatureza === 'credito'
                        ? true
                        : normNatureza === 'debito'
                          ? false
                          : rawTipoLower.includes('credito') || rawTipoLower.includes('crédito')

                    // Extração defensiva de favorecido
                    let favorecidoRawNome = ''
                    if (typeof item?.favorecido_nome === 'string' && item.favorecido_nome.trim()) {
                      favorecidoRawNome = item.favorecido_nome.trim()
                    } else if (
                      safeExpand?.favorecido &&
                      typeof safeExpand?.favorecido === 'object' &&
                      'nome' in safeExpand.favorecido &&
                      safeExpand.favorecido.nome
                    ) {
                      favorecidoRawNome = String(safeExpand.favorecido.nome || '').trim()
                    } else if (
                      safeExpand?.fornecedor &&
                      typeof safeExpand?.fornecedor === 'object' &&
                      'nome' in safeExpand.fornecedor &&
                      safeExpand.fornecedor.nome
                    ) {
                      favorecidoRawNome = String(safeExpand.fornecedor.nome || '').trim()
                    } else if (
                      typeof item.favorecido === 'object' &&
                      item.favorecido !== null &&
                      'nome' in (item.favorecido as Record<string, unknown>)
                    ) {
                      favorecidoRawNome = String(
                        (item.favorecido as { nome?: unknown })?.nome || '',
                      ).trim()
                    } else if (typeof item.favorecido === 'string' && item.favorecido.trim()) {
                      favorecidoRawNome = item.favorecido.trim()
                    }
                    const displayFavorecido = favorecidoRawNome
                      ? truncateText(favorecidoRawNome, 38)
                      : '—'

                    // Extração defensiva de conta de pagamento original
                    let contaPagRawNome = ''
                    if (
                      typeof item.conta_pagamento_nome === 'string' &&
                      item.conta_pagamento_nome.trim()
                    ) {
                      contaPagRawNome = item.conta_pagamento_nome.trim()
                    } else if (
                      safeExpand?.conta_pagamento &&
                      typeof safeExpand?.conta_pagamento === 'object' &&
                      'nome' in safeExpand.conta_pagamento
                    ) {
                      contaPagRawNome = String(safeExpand?.conta_pagamento?.nome || '').trim()
                    } else if (
                      typeof item.conta_pagamento === 'object' &&
                      item.conta_pagamento !== null &&
                      'nome' in (item.conta_pagamento as Record<string, unknown>)
                    ) {
                      contaPagRawNome = String(
                        (item.conta_pagamento as { nome?: unknown })?.nome || '',
                      ).trim()
                    } else if (
                      typeof item.conta_pagamento === 'string' &&
                      item.conta_pagamento.trim()
                    ) {
                      contaPagRawNome = item.conta_pagamento.trim()
                    }

                    // Extração defensiva de conta de liquidação
                    let contaLiqRawNome = ''
                    if (
                      typeof item.conta_liquidacao_nome === 'string' &&
                      item.conta_liquidacao_nome.trim()
                    ) {
                      contaLiqRawNome = item.conta_liquidacao_nome.trim()
                    } else if (
                      safeExpand?.conta_liquidacao &&
                      typeof safeExpand?.conta_liquidacao === 'object' &&
                      'nome' in safeExpand.conta_liquidacao
                    ) {
                      contaLiqRawNome = String(safeExpand?.conta_liquidacao?.nome || '').trim()
                    } else if (
                      typeof item.conta_liquidacao === 'object' &&
                      item.conta_liquidacao !== null &&
                      'nome' in (item.conta_liquidacao as Record<string, unknown>)
                    ) {
                      contaLiqRawNome = String(
                        (item.conta_liquidacao as { nome?: unknown })?.nome || '',
                      ).trim()
                    }

                    // Se não tiver nome resolvido ainda mas tem ID em conta_liquidacao, busca nas opções
                    const rawContaLiqId =
                      typeof item.conta_liquidacao === 'string' && item.conta_liquidacao.trim()
                        ? item.conta_liquidacao.trim()
                        : item.conta_liquidacao &&
                            typeof item.conta_liquidacao === 'object' &&
                            'id' in (item.conta_liquidacao as Record<string, unknown>)
                          ? String((item.conta_liquidacao as { id?: string }).id || '').trim()
                          : ''

                    if (!contaLiqRawNome && rawContaLiqId) {
                      const matchedConta = rawContasPagamento.find((c) => c.value === rawContaLiqId)
                      if (matchedConta?.label) {
                        contaLiqRawNome = matchedConta.label.trim()
                      }
                    }

                    const hasContaLiquidacao = Boolean(contaLiqRawNome || rawContaLiqId)
                    const isLiquidadoRow = Boolean(item?.liquidado)

                    // Resolução dos IDs para comparação confiável
                    const rawContaPagId =
                      typeof item.conta_pagamento === 'string' && item.conta_pagamento.trim()
                        ? item.conta_pagamento.trim()
                        : item.conta_pagamento &&
                            typeof item.conta_pagamento === 'object' &&
                            'id' in (item.conta_pagamento as Record<string, unknown>)
                          ? String((item.conta_pagamento as { id?: string }).id || '').trim()
                          : ''

                    // Quando liquidado e possui conta de liquidação, exibe a conta de liquidação
                    const showLiquidationAccount = isLiquidadoRow && hasContaLiquidacao
                    const finalContaPagNome = showLiquidationAccount
                      ? contaLiqRawNome || contaPagRawNome
                      : contaPagRawNome

                    // O marcador aparece quando a conta exibida é a de liquidação e difere da original
                    const isContaDiferente =
                      showLiquidationAccount &&
                      (rawContaLiqId && rawContaPagId
                        ? rawContaLiqId !== rawContaPagId
                        : Boolean(
                            contaLiqRawNome &&
                            contaPagRawNome &&
                            contaLiqRawNome !== contaPagRawNome,
                          ))

                    const displayContaPag = finalContaPagNome
                      ? truncateText(finalContaPagNome, 35)
                      : '—'

                    const rawFilial = item.filial ? String(item.filial) : ''
                    const safeFilial = rawFilial ? filiaisMap[rawFilial] || rawFilial : '—'
                    const safeDocumento = item.documento ? String(item.documento) : ''
                    const rawVal =
                      typeof item.valor === 'number' ? item.valor : Number(item.valor || 0)
                    const safeValor = !isNaN(rawVal) ? rawVal : 0
                    const isConciliado = Boolean(item?.conciliado)
                    const isValidado = item?.validado === true
                    const isLiquidado = Boolean(item?.liquidado)
                    // TRAVA DE PAGAMENTO CONDICIONAL (Fábio, 09/12/2026): numa compra
                    // parcelada o boleto vence antes de a mercadoria chegar. Sem esta
                    // isenção o ícone de liquidar ficaria desabilitado na linha, mesmo
                    // com a regra do handleOpenLiquidarModal já liberada.
                    const isParceladoLiquidar =
                      typeof item?.num_parcelas === 'number' && item.num_parcelas > 1
                    const validacaoLiberadaLiquidar = isValidado || isParceladoLiquidar
                    // Conciliação órfã: marcado conciliado sem movimento vinculado
                    const isConciliacaoOrfa =
                      isConciliado &&
                      !(
                        typeof item?.conciliado_mov_id === 'string' &&
                        item.conciliado_mov_id.trim() !== ''
                      )
                    const rawTipoMov = typeof item?.tipo_mov === 'string' ? item.tipo_mov : ''
                    const isXml = rawTipoMov.trim() === 'Gera XML'
                    const safeTransfMogo =
                      typeof item.transf_mogo === 'string' ? item.transf_mogo.trim() : 'Pendente'
                    const safeItemData = safeNormalizeDateString(item.data)

                    const loteColor = getLoteColor(item.lote_id)
                    const hasLote = Boolean(loteColor)

                    const isRecorrenteLote =
                      item.recorrencia === 'Mais de uma vez' && Boolean(item.lote_id)
                    const parcelaAtual =
                      typeof item.parcela_atual === 'number' && !isNaN(item.parcela_atual)
                        ? item.parcela_atual
                        : 0
                    const numParcelas =
                      typeof item.num_parcelas === 'number' && !isNaN(item.num_parcelas)
                        ? item.num_parcelas
                        : 0
                    const showParcelaBadge = isRecorrenteLote && parcelaAtual > 0 && numParcelas > 0

                    const rowStyle: React.CSSProperties = {}
                    if (selectedIds.has(safeId)) {
                      // Se selecionado, mantém o background de seleção destacado
                    } else if (hasLote && loteColor) {
                      rowStyle.backgroundColor = loteColor.bgTint
                    } else if (isRecorrenteLote) {
                      rowStyle.backgroundColor = 'rgba(254, 243, 199, 0.25)'
                    }

                    if (hasLote && loteColor) {
                      rowStyle.boxShadow = `inset 0 0 0 1px ${loteColor.borderColor}`
                    } else if (itemSemVinculo) {
                      // DESTAQUE DE ITEM SEM VINCULO: so a barra a esquerda + o fundo
                      // levemente rosado. Nao altera altura, padding nem alinhamento
                      // (a altura vem do h-10 da TableRow).
                      rowStyle.boxShadow = 'inset 3px 0 0 0 #B3261E'
                      if (!selectedIds.has(safeId)) {
                        rowStyle.backgroundColor = '#FDF3F2'
                      }
                    }

                    return (
                      <TableRow
                        key={safeId}
                        style={rowStyle}
                        className={cn(
                          'h-10 transition-colors border-b border-stone-100',
                          !hasLote && 'hover:bg-stone-50/70',
                          selectedIds.has(safeId) && 'bg-orange-50/40',
                          itemSemVinculo && 'hover:bg-[#FBE9E7]',
                        )}
                      >
                        <TableCell className="w-[44px] py-1.5 px-3 text-center">
                          <div className="flex items-center justify-center min-w-[44px] min-h-[44px] -m-3">
                            <Checkbox
                              checked={selectedIds.has(safeId)}
                              onCheckedChange={() => handleToggleSelectOne(safeId)}
                              aria-label={`Selecionar lançamento ${safeDescricao || displayItem || safeId}`}
                              className="data-[state=checked]:bg-[#C2410C] data-[state=checked]:border-[#C2410C] focus-visible:ring-[#C2410C]"
                            />
                          </div>
                        </TableCell>
                        <TableCell className="py-1.5 px-3 whitespace-nowrap">
                          <Badge
                            variant="secondary"
                            className="text-[10px] font-normal py-0 px-1.5 bg-stone-100 text-stone-700 hover:bg-stone-100"
                          >
                            {safeFilial}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium text-stone-700 text-xs whitespace-nowrap py-1.5 px-3">
                          {safeItemData ? formatDateShortYear(safeItemData) : '—'}
                        </TableCell>
                        <TableCell className="font-medium text-stone-700 text-xs whitespace-nowrap py-1.5 px-1.5">
                          {item.data_competencia && safeNormalizeDateString(item.data_competencia)
                            ? formatDateShortYear(item.data_competencia)
                            : ''}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'w-[48px] min-w-[48px] py-1.5 px-1',
                            listingStatus === 'pendentes' && 'hidden',
                          )}
                        >
                          {showParcelaBadge || item.recorrencia === 'Sempre' ? (
                            <div className="w-[44px] inline-flex items-center gap-1">
                              {showParcelaBadge && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] font-medium border-amber-300 bg-amber-100/70 text-amber-800 py-0 px-1 shrink-0"
                                >
                                  {parcelaAtual}/{numParcelas}
                                </Badge>
                              )}
                              {item.recorrencia === 'Sempre' &&
                                (user?.role === 'Admin' ? (
                                  <Popover
                                    open={recurrencePopoverId === safeId}
                                    onOpenChange={(open) =>
                                      setRecurrencePopoverId(open ? safeId : null)
                                    }
                                  >
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <PopoverTrigger asChild>
                                          <button
                                            type="button"
                                            aria-label="Recorrente"
                                            onClick={(e) => {
                                              e.preventDefault()
                                              e.stopPropagation()
                                            }}
                                            className={cn(
                                              'text-[10px] font-medium py-0 px-1.5 shrink-0 inline-flex items-center gap-1 rounded-full border transition-colors cursor-pointer select-none',
                                              'focus:outline-hidden focus:ring-2 focus:ring-stone-400 focus:ring-offset-1',
                                              item.ativo !== false
                                                ? 'bg-amber-100/70 border-amber-300 text-amber-800 hover:bg-amber-200/80 hover:border-amber-400'
                                                : 'bg-stone-100 border-stone-300 text-stone-600 hover:bg-stone-200/80 hover:border-stone-400',
                                            )}
                                          >
                                            <Repeat className="w-3 h-3 pointer-events-none" />
                                            <span className="pointer-events-none">R</span>
                                          </button>
                                        </PopoverTrigger>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        <p className="text-xs">
                                          {item.ativo !== false
                                            ? 'Lançamento recorrente'
                                            : 'Recorrência parada'}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                    <PopoverContent
                                      align="start"
                                      side="bottom"
                                      sideOffset={4}
                                      onClick={(e) => e.stopPropagation()}
                                      className="w-48 p-1 shadow-md border border-stone-200 bg-white text-stone-900 rounded-md"
                                    >
                                      <div className="flex flex-col py-0.5">
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            setRecurrencePopoverId(null)
                                            handleOpenEditOcorrencia(item)
                                          }}
                                          className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-stone-100 text-stone-800 transition-colors cursor-pointer"
                                        >
                                          Editar ocorrência
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation()
                                            setRecurrencePopoverId(null)
                                            handleOpenEditSerie(item)
                                          }}
                                          className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-stone-100 text-stone-800 transition-colors cursor-pointer"
                                        >
                                          Editar série
                                        </button>
                                        {item.ativo !== false && !item.encerrada_em && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              setRecurrencePopoverId(null)
                                              setStopRecorrenciaTarget(item)
                                            }}
                                            className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-rose-50 text-rose-600 hover:text-rose-700 transition-colors cursor-pointer"
                                          >
                                            Parar recorrência
                                          </button>
                                        )}
                                        {item.encerrada_em && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              setRecurrencePopoverId(null)
                                              setRetomarRecorrenciaTarget(item)
                                            }}
                                            className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-emerald-50 text-emerald-700 hover:text-emerald-800 transition-colors cursor-pointer"
                                          >
                                            Retomar série
                                          </button>
                                        )}
                                      </div>
                                    </PopoverContent>
                                  </Popover>
                                ) : (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Badge
                                        variant="outline"
                                        aria-label="Recorrente"
                                        className={cn(
                                          'text-[10px] font-medium py-0 px-1.5 shrink-0 inline-flex items-center gap-1',
                                          item.ativo !== false
                                            ? 'bg-amber-100/70 border-amber-300 text-amber-800'
                                            : 'bg-stone-100 border-stone-300 text-stone-600',
                                        )}
                                      >
                                        <Repeat className="w-3 h-3" />
                                        <span>R</span>
                                      </Badge>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p className="text-xs">
                                        {item.ativo !== false
                                          ? 'Lançamento recorrente'
                                          : 'Recorrência parada'}
                                      </p>
                                    </TooltipContent>
                                  </Tooltip>
                                ))}
                            </div>
                          ) : null}
                        </TableCell>
                        {/* Coluna dedicada para Indicador de Estoque */}
                        <TableCell className="w-[28px] min-w-[28px] py-1.5 px-0 text-center">
                          <div className="flex items-center justify-center w-full">
                            {item.sku ||
                            item.produto ||
                            Boolean(item.conta && contasControlaEstoqueMap[item.conta]) ? (
                              <span
                                className="inline-flex items-center justify-center shrink-0 text-emerald-600/70"
                                title="Vínculo de estoque ativo. Este lançamento alimenta custo médio móvel e inventário."
                                aria-label="Vínculo de estoque ativo. Este lançamento alimenta custo médio móvel e inventário."
                              >
                                <Package className="w-3.5 h-3.5" aria-hidden="true" />
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        {/* Coluna "Item" com largura expandida e início alinhado */}
                        <TableCell className="text-xs text-stone-800 py-1.5 px-3 min-w-[180px]">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {Boolean(item.aguardando_aprovacao) && !item.editado && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold border-amber-300 bg-amber-50 text-amber-800 py-0 px-1.5 shrink-0"
                              >
                                Pendente conferência
                              </Badge>
                            )}
                            {/* BADGE "CONFERIDO" (Fábio, 14/12/2026).
                                O texto continua "Editado" porque é o que o dono lê e
                                reconhece, mas a fonte MUDOU: antes lia `editado`, que
                                passou a significar só "registro alterado depois de
                                criado" (hook). Num rascunho, salvar APAGA e RECRIA —
                                então `editado` era sempre falso ali e o badge nunca
                                aparecia. `conferido` é a marca verdadeira: "este veio
                                de um rascunho que eu abri, conferi e salvei". */}
                            {listingStatus === 'pendentes' && Boolean(item.conferido) && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold border-blue-300 bg-blue-50 text-blue-800 py-0 px-1.5 shrink-0"
                              >
                                Editado
                              </Badge>
                            )}
                            {deveExibirBadgeDataAtipica(item.data, item) && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold border-amber-300 bg-amber-50 text-amber-800 py-0 px-1.5 shrink-0"
                                title="Data com mais de 6 meses de distância de hoje"
                                aria-label="Data atípica (mais de 6 meses de distância de hoje)"
                              >
                                Data atípica
                              </Badge>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                handleOpenEdit(item)
                              }}
                              title={`Caminho completo: ${caminhoCompleto}${item.conta_codigo != null ? ` (${item.conta_codigo})` : ''}\nClique para editar`}
                              className={cn(
                                'text-left font-medium hover:text-[#C2410C] hover:underline focus:outline-hidden focus:text-[#C2410C] transition-colors truncate block max-w-[280px]',
                                itemSemVinculo ? 'text-[#B3261E] font-semibold' : 'text-stone-900',
                              )}
                            >
                              {itemSemVinculo && (
                                <span aria-hidden="true" className="mr-1">
                                  ▲
                                </span>
                              )}
                              {displayItem}
                            </button>
                          </div>
                        </TableCell>
                        <TableCell
                          className="text-xs text-stone-700 py-1.5 px-3 w-[90px] max-w-[120px]"
                          title={safeDescricao || undefined}
                        >
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="truncate block max-w-[110px]">
                              {displayDesc || '—'}
                            </span>
                            {item.ativo === false && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-medium py-0 px-1.5 bg-stone-100/80 border-stone-300 text-stone-500 shrink-0"
                              >
                                Inativo
                              </Badge>
                            )}
                            <RateioBadge lancamento={item} />
                          </div>
                          {safeDocumento && (
                            <span className="block text-[10px] text-stone-400 truncate">
                              NF: {safeDocumento}
                            </span>
                          )}
                        </TableCell>
                        <TableCell
                          className={cn(
                            /* 130px, nao 72px (Fabio, 21/11). A celula media 72px
                               mas o input de edicao declarava `w-[128px]`: ele
                               TRANSBORDAVA 76px para a direita e, como as celulas
                               sao pintadas na ordem do DOM, a coluna FAVORECIDO
                               (a seguinte) pintava POR CIMA. Resultado medido: o
                               elemento no ponto do icone do calendario era o SPAN
                               da coluna vizinha, nao o input — o clique caia fora,
                               o `onBlur` disparava e o editor fechava antes do
                               seletor abrir. Só dava para digitar. Largura da
                               celula agora comporta o input inteiro. */
                            'text-xs text-stone-700 whitespace-nowrap py-1 px-1 w-[96px] min-w-[96px]',
                            editingVctoId !== safeId &&
                              savingVctoId !== safeId &&
                              'cursor-pointer hover:bg-stone-100/70 rounded-xs transition-colors',
                          )}
                          onClick={() => {
                            if (editingVctoId !== safeId && savingVctoId !== safeId) {
                              handleStartEditVcto(item)
                            }
                          }}
                          title={
                            editingVctoId === safeId || savingVctoId === safeId
                              ? undefined
                              : 'Clique para editar o vencimento'
                          }
                        >
                          {savingVctoId === safeId ? (
                            <div className="flex items-center gap-1.5 text-muted-foreground py-0.5">
                              <Loader2 className="w-3 h-3 animate-spin text-[#C2410C]" />
                              <span className="text-[11px]">Salvando...</span>
                            </div>
                          ) : editingVctoId === safeId ? (
                            <div onClick={(e) => e.stopPropagation()} className="flex items-center">
                              {/* CALENDARIO PRECISA ABRIR (Fabio, 21/11).
                                  Antes so dava para DIGITAR: o input declarava
                                  `w-[128px]` dentro de uma celula de 72px e o
                                  excedente ficava coberto pela coluna FAVORECIDO
                                  (pintada depois no DOM). O icone nativo do
                                  calendario caia FORA da area clicavel: o clique
                                  acertava o SPAN da coluna vizinha, o `onBlur`
                                  disparava e o editor fechava antes do seletor
                                  abrir. A tabela tambem declara 1250px numa area
                                  de 1038 (table-fixed comprime), entao largura em
                                  px nunca e garantida. Fix:
                                  · `w-full` — o input obedece a celula, nunca
                                    transborda para a coluna vizinha;
                                  · `onClick` chama `showPicker()` — o seletor abre
                                    por gesto do usuario, nao depende de acertar
                                    o icone de 16px;
                                  · `onBlur` so SALVA se o valor mudou, e o
                                    `showPicker` roda antes, entao abrir o
                                    calendario nao fecha o editor. */}
                              <Input
                                type="date"
                                autoFocus
                                value={editingVctoValue}
                                onChange={(e) => setEditingVctoValue(e.target.value)}
                                onClick={(e) => {
                                  const el = e.currentTarget
                                  if (typeof el.showPicker === 'function') {
                                    try {
                                      el.showPicker()
                                    } catch (_) {
                                      /* navegador sem suporte: o campo continua
                                         digitavel, so nao abre o calendario */
                                    }
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    void handleSaveVcto(item, editingVctoValue)
                                  } else if (e.key === 'Escape') {
                                    e.preventDefault()
                                    handleCancelEditVcto()
                                  }
                                }}
                                onBlur={() => {
                                  if (
                                    editingVctoValue !== safeNormalizeDateString(item.vencimento)
                                  ) {
                                    void handleSaveVcto(item, editingVctoValue)
                                  } else {
                                    handleCancelEditVcto()
                                  }
                                }}
                                className="h-7 text-[11px] w-full min-w-0 px-0.5 py-0 bg-card border-border tabular-nums"
                                aria-label="Editar data de vencimento"
                              />
                            </div>
                          ) : safeNormalizeDateString(item.vencimento) ? (
                            formatDateShortYear(item.vencimento)
                          ) : (
                            '—'
                          )}
                        </TableCell>
                        <TableCell
                          className="text-xs text-stone-700 py-1.5 px-3 w-[130px] min-w-[130px]"
                          title={favorecidoRawNome || undefined}
                        >
                          <span className="truncate block max-w-[125px]">{displayFavorecido}</span>
                        </TableCell>
                        <TableCell
                          className={cn(
                            'text-xs text-stone-700 py-1.5 px-1 w-[124px] max-w-[124px]',
                            listingStatus === 'pendentes' && 'hidden',
                          )}
                          title={
                            isContaDiferente
                              ? `${finalContaPagNome} (Liquidado em conta diferente: original ${contaPagRawNome || 'não informada'})`
                              : finalContaPagNome || undefined
                          }
                        >
                          <div className="flex items-center gap-1 max-w-[132px]">
                            <span className="truncate block max-w-[118px]">{displayContaPag}</span>
                            {isContaDiferente && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span
                                    className="inline-flex items-center justify-center shrink-0 cursor-help"
                                    title="Liquidado em conta diferente"
                                    aria-label="Liquidado em conta diferente"
                                  >
                                    <span
                                      className="w-2 h-2 rounded-full bg-amber-500 ring-2 ring-amber-100"
                                      aria-hidden="true"
                                    />
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">Liquidado em conta diferente</p>
                                </TooltipContent>
                              </Tooltip>
                            )}
                          </div>
                        </TableCell>
                        <TableCell
                          className={cn(
                            'py-1.5 px-0 whitespace-nowrap w-[34px]',
                            listingStatus === 'pendentes' && 'hidden',
                          )}
                        >
                          <div className="flex items-center justify-center gap-0 w-[32px] mx-auto">
                            {/* Slot Esquerdo: XML fixo à esquerda */}
                            <div className="w-[20px] flex items-center justify-center shrink-0">
                              {isXml ? (
                                <Badge className="text-[9px] font-semibold bg-blue-100 text-blue-700 border-blue-200 hover:bg-blue-100 px-1 py-0">
                                  XML
                                </Badge>
                              ) : null}
                            </div>
                            {/* Slot Direito: Mogo fixo à direita */}
                            <div className="w-[20px] flex items-center justify-center shrink-0">
                              {safeTransfMogo === 'Confirmado' ? (
                                <Badge className="text-[9px] font-semibold bg-emerald-100 text-emerald-700 border-emerald-200 hover:bg-emerald-100 px-1 py-0">
                                  Mogo
                                </Badge>
                              ) : safeTransfMogo === 'Erro' ? (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Badge className="text-[9px] font-semibold bg-rose-100 text-rose-700 border-rose-200 hover:bg-rose-100 px-1 py-0 cursor-help">
                                      Erro
                                    </Badge>
                                  </TooltipTrigger>
                                  <TooltipContent className="max-w-xs break-words whitespace-pre-wrap">
                                    <p className="text-xs">
                                      {item.mogo_erro_motivo && item.mogo_erro_motivo.trim()
                                        ? item.mogo_erro_motivo.trim()
                                        : 'Falha na exportação para o Mogo'}
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell
                          className={cn(
                            'text-right font-semibold text-xs whitespace-nowrap py-1.5 px-3',
                            isCredito ? 'text-emerald-600' : 'text-rose-600',
                          )}
                        >
                          {isCredito ? '+' : '-'} {formatCurrency(safeValor)}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'text-center py-1.5 px-1',
                            listingStatus === 'pendentes' && 'hidden',
                          )}
                        >
                          <div
                            className={cn(
                              'inline-flex items-center justify-center h-7 w-7 select-none',
                              isConciliado && 'opacity-60 cursor-not-allowed',
                            )}
                            title={isConciliado ? 'Conciliado' : 'Não conciliado'}
                            aria-label={isConciliado ? 'Conciliado' : 'Não conciliado'}
                          >
                            {isConciliado ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 fill-emerald-50" />
                            ) : (
                              <Circle className="w-4 h-4 text-stone-400" />
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-center py-1.5 px-1">
                          {(() => {
                            const isBloqueadoDesvalidar =
                              Boolean(item?.liquidado) ||
                              Boolean(item?.conciliado) ||
                              (typeof item?.conciliado_mov_id === 'string' &&
                                item.conciliado_mov_id.trim() !== '')

                            if (isValidado && isBloqueadoDesvalidar) {
                              return (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="inline-block" tabIndex={0}>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        disabled
                                        className="h-7 w-7 opacity-60 cursor-not-allowed pointer-events-none"
                                        aria-label="Reabra a liquidação antes de desvalidar"
                                      >
                                        <CheckCircle2 className="w-4 h-4 text-emerald-600 fill-emerald-50" />
                                      </Button>
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p className="text-xs">
                                      Reabra a liquidação antes de desvalidar
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              )
                            }

                            return (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                onClick={() => handleToggleValidado(item)}
                                className="h-7 w-7 hover:bg-stone-100"
                                title={
                                  isValidado
                                    ? 'Validado (clique para reabrir)'
                                    : 'Pendente de validação (clique para validar)'
                                }
                                aria-label={isValidado ? 'Validado' : 'Pendente de validação'}
                              >
                                {isValidado ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 fill-emerald-50" />
                                ) : (
                                  <XCircle className="w-4 h-4 text-rose-500 fill-rose-50" />
                                )}
                              </Button>
                            )
                          })()}
                        </TableCell>
                        {/* Coluna Pgto (data de quitação/liquidação) */}
                        <TableCell
                          className={cn(
                            'text-center py-1.5 px-2 text-xs text-stone-700 whitespace-nowrap',
                            listingStatus === 'pendentes' && 'hidden',
                          )}
                        >
                          {isLiquidado && safeNormalizeDateString(item.data_liquidacao)
                            ? formatDateShortYear(item.data_liquidacao)
                            : '—'}
                        </TableCell>
                        {/* Coluna Ações: 96px na edição de rascunho (dois botões + gaps),
                            40px nas demais abas. A largura menor cortava Editar/Enviar. */}
                        <TableCell
                          className={cn(
                            'text-center py-1.5 px-0',
                            listingStatus === 'pendentes' ? 'w-[96px] min-w-[96px]' : 'w-[52px]',
                          )}
                        >
                          <div className="flex items-center justify-center gap-1">
                            {item.ativo === false && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={reativandoIds.has(safeId)}
                                    onClick={() => handleReativarLancamento(item)}
                                    className="h-7 px-2 text-xs font-medium gap-1 border-stone-300 text-stone-700 bg-stone-50 hover:bg-stone-100 hover:text-stone-900"
                                    aria-label="Reativar lançamento"
                                  >
                                    {reativandoIds.has(safeId) ? (
                                      <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-stone-600" />
                                    ) : (
                                      <RotateCcw className="w-3.5 h-3.5 shrink-0 text-stone-600" />
                                    )}
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">Registro inativo — clique para reativar</p>
                                </TooltipContent>
                              </Tooltip>
                            )}
                            {listingStatus === 'pendentes' || Boolean(item.aguardando_aprovacao) ? (
                              <div className="flex items-center justify-center gap-1">
                                {/* O acesso à edição é pelo clique na linha (Fábio, 08/12):
                                    o botão Editar é redundante na aba Pendente conferência. */}
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={approvingIds.has(safeId)}
                                  onClick={async () => {
                                    setApprovingIds((prev) => new Set(prev).add(safeId))
                                    try {
                                      // Passo 6: se data for atípica (>180 dias), emitir toast consultivo não-bloqueante
                                      const atipicaRes = avaliarDataAtipica(item.data)
                                      if (atipicaRes.isAtipica) {
                                        toast({
                                          title: 'Data parece atípica',
                                          description: `A data deste lançamento (${atipicaRes.dataBr || item.data}) está a mais de 6 meses de hoje. Confirme se é intencional.`,
                                        })
                                      }

                                      const updatedRecord = await updateLancamentoMutate(safeId, {
                                        aguardando_aprovacao: false,
                                        editado: false,
                                      })
                                      if (updatedRecord && typeof updatedRecord === 'object') {
                                        updateLancamentoLocally(safeId, updatedRecord)
                                      } else {
                                        updateLancamentoLocally(safeId, {
                                          aguardando_aprovacao: false,
                                          editado: false,
                                        })
                                      }
                                      toast({
                                        title: 'Enviado para Lançamentos',
                                      })
                                      refetch()
                                      refreshPendingCount()
                                    } catch (err: any) {
                                      toast({
                                        variant: 'destructive',
                                        title: 'Não foi possível enviar o lançamento',
                                        description: 'Por favor, tente novamente.',
                                      })
                                    } finally {
                                      setApprovingIds((prev) => {
                                        const next = new Set(prev)
                                        next.delete(safeId)
                                        return next
                                      })
                                    }
                                  }}
                                  className="h-7 w-7 p-0 border-emerald-300 text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100"
                                  title="Enviar lançamento"
                                  aria-label="Enviar lançamento"
                                >
                                  {approvingIds.has(safeId) ? (
                                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => {
                                    setRejectTarget(item)
                                    setRejectConfirmOpen(true)
                                  }}
                                  className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                                  title="Rejeitar e remover nota fiscal"
                                  aria-label="Rejeitar nota fiscal"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </Button>
                              </div>
                            ) : isLiquidado ? (
                              isConciliado ? (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="inline-block" tabIndex={0}>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        disabled
                                        className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                                        aria-label="Desconcilie o lançamento antes de reabrir a liquidação"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                      </Button>
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p className="text-xs">
                                      Desconcilie o lançamento antes de reabrir a liquidação
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              ) : (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={reabrindoId === safeId}
                                  onClick={() => handleReabrirLancamento(item)}
                                  className="h-7 w-7 p-0 border-emerald-300 text-emerald-700 bg-emerald-50/60 hover:bg-emerald-100/80 hover:text-emerald-800"
                                  title={`Liquidado${safeNormalizeDateString(item?.data_liquidacao) ? ` em ${formatDate(item?.data_liquidacao)}` : ''} (clique para reabrir)`}
                                  aria-label="Reabrir liquidação"
                                >
                                  {reabrindoId === safeId ? (
                                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                </Button>
                              )
                            ) : item.ativo === false ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-block" tabIndex={0}>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled
                                      className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                                      aria-label="Lançamento inativo — reative antes de liquidar"
                                    >
                                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                                    </Button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">
                                    Lançamento inativo — reative antes de liquidar
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            ) : isConciliado && isConciliacaoOrfa ? (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={desconciliandoId === safeId}
                                onClick={() => {
                                  setDesconciliarTarget(item)
                                  setDesconciliarConfirmOpen(true)
                                }}
                                className="h-7 w-7 p-0 border-amber-300 text-amber-700 bg-amber-50/70 hover:bg-amber-100"
                                title="Conciliação sem movimento vinculado (clique para desconciliar)"
                                aria-label="Desconciliar lançamento"
                              >
                                {desconciliandoId === safeId ? (
                                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                ) : (
                                  <Unlink className="w-3.5 h-3.5 shrink-0" />
                                )}
                              </Button>
                            ) : isConciliado ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-block" tabIndex={0}>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled
                                      className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                                      aria-label="Desconcilie o lançamento antes de liquidar"
                                    >
                                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                                    </Button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">
                                    Desconcilie o lançamento antes de liquidar
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            ) : !validacaoLiberadaLiquidar ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-block" tabIndex={0}>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      disabled
                                      className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                                      aria-label="Valide o lançamento antes de liquidar"
                                    >
                                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                                    </Button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">Valide o lançamento antes de liquidar</p>
                                </TooltipContent>
                              </Tooltip>
                            ) : (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenLiquidarModal(item)}
                                className="h-7 w-7 p-0 text-stone-700 hover:text-stone-900 border-stone-200 bg-stone-50/60 hover:bg-stone-100"
                                title="Não liquidado (clique para liquidar)"
                                aria-label="Liquidar lançamento"
                              >
                                <Banknote className="w-3.5 h-3.5 shrink-0 text-[#C2410C]" />
                              </Button>
                            )}
                            <ExcluirRateioAction lancamento={item} onDeleted={refetch} />
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  } catch (rowErr) {
                    console.error('Erro defensivo ao renderizar linha de lançamento:', rowErr, item)
                    return null
                  }
                })}
              </TableBody>
            </Table>

            {/* Footer da tabela */}
            <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-stone-200/80 gap-3 text-xs text-muted-foreground">
              <div className="flex items-center gap-3">
                <div>
                  Mostrando{' '}
                  <span className="font-medium text-stone-800">
                    {totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1} –{' '}
                    {Math.min(totalItems, currentPage * pageSize)}
                  </span>{' '}
                  de <span className="font-medium text-stone-800">{totalItems}</span> lançamentos
                </div>
                <div className="flex items-center gap-1.5 pl-2 border-l border-stone-200">
                  <span className="text-xs text-muted-foreground hidden sm:inline">
                    Lançamentos por página
                  </span>
                  <Select
                    value={String(pageSize)}
                    onValueChange={handlePageSizeChange}
                    disabled={loading}
                  >
                    <SelectTrigger
                      className="h-8 w-[72px] text-xs bg-white border-stone-200 text-stone-800"
                      aria-label="Selecionar quantidade de lançamentos por página"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAGE_SIZE_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={String(opt)}>
                          {opt}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex items-center gap-1 sm:gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage <= 1 || loading}
                  aria-label="Primeira página"
                  title="Primeira página"
                  className="h-8 px-2 gap-1 text-xs"
                >
                  <ChevronsLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Primeira</span>
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1 || loading}
                  aria-label="Página anterior"
                  title="Página anterior"
                  className="h-8 px-2.5 gap-1 text-xs"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span className="hidden sm:inline">Anterior</span>
                </Button>
                <span className="px-2 font-medium text-stone-700 whitespace-nowrap">
                  {currentPage} de {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages || loading}
                  aria-label="Próxima página"
                  title="Próxima página"
                  className="h-8 px-2.5 gap-1 text-xs"
                >
                  <span className="hidden sm:inline">Próxima</span>
                  <ChevronRight className="w-4 h-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage >= totalPages || loading}
                  aria-label="Última página"
                  title="Última página"
                  className="h-8 px-2 gap-1 text-xs"
                >
                  <span className="hidden sm:inline">Última</span>
                  <ChevronsRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </div>

          {/* Mobile Card View (< md) */}
          <div className="md:hidden space-y-3">
            {paginatedLancamentos.map((item) => {
              if (!item || typeof item !== 'object') return null
              const safeId = item.id ? String(item.id) : ''
              if (!safeId) return null

              try {
                const safeExpand =
                  item && typeof (item as any).expand === 'object' && (item as any).expand !== null
                    ? (item as any).expand
                    : {}
                const caminhoCompleto = String(
                  item?.conta_caminho ||
                    item?.conta_nome ||
                    (safeExpand?.conta &&
                    typeof safeExpand.conta === 'object' &&
                    'nome' in safeExpand.conta
                      ? safeExpand.conta.nome
                      : '') ||
                    (safeExpand?.plano_contas &&
                    typeof safeExpand.plano_contas === 'object' &&
                    'nome' in safeExpand.plano_contas
                      ? safeExpand.plano_contas.nome
                      : '') ||
                    '—',
                )
                const lastLevelItem =
                  getLastLevelAccount(caminhoCompleto) || 'Item não identificado'
                const rawNatureza = typeof item?.natureza === 'string' ? item.natureza.trim() : ''
                const normNatureza =
                  typeof rawNatureza.toLowerCase === 'function'
                    ? rawNatureza
                        .toLowerCase()
                        .normalize('NFD')
                        .replace(/[\u0300-\u036f]/g, '')
                    : ''
                const rawTipo = typeof item?.tipo === 'string' ? item.tipo : ''
                const rawTipoLower =
                  typeof rawTipo.toLowerCase === 'function' ? rawTipo.toLowerCase() : ''
                const isCredito =
                  normNatureza === 'credito'
                    ? true
                    : normNatureza === 'debito'
                      ? false
                      : rawTipoLower.includes('credito') || rawTipoLower.includes('crédito')
                const rawTipoMov = typeof item?.tipo_mov === 'string' ? item.tipo_mov : ''
                const safeTransfMogoMobile =
                  typeof item?.transf_mogo === 'string' ? item.transf_mogo.trim() : 'Pendente'
                const safeItemDataMobile = safeNormalizeDateString(item?.data)

                let favorecidoRawNome = ''
                if (typeof item?.favorecido_nome === 'string' && item.favorecido_nome.trim()) {
                  favorecidoRawNome = item.favorecido_nome.trim()
                } else if (
                  safeExpand?.favorecido &&
                  typeof safeExpand?.favorecido === 'object' &&
                  'nome' in safeExpand.favorecido &&
                  safeExpand.favorecido.nome
                ) {
                  favorecidoRawNome = String(safeExpand.favorecido.nome || '').trim()
                } else if (
                  safeExpand?.fornecedor &&
                  typeof safeExpand?.fornecedor === 'object' &&
                  'nome' in safeExpand.fornecedor &&
                  safeExpand.fornecedor.nome
                ) {
                  favorecidoRawNome = String(safeExpand.fornecedor.nome || '').trim()
                } else if (
                  typeof item.favorecido === 'object' &&
                  item.favorecido !== null &&
                  'nome' in (item.favorecido as Record<string, unknown>)
                ) {
                  favorecidoRawNome = String(
                    (item.favorecido as { nome?: unknown })?.nome || '',
                  ).trim()
                } else if (typeof item.favorecido === 'string' && item.favorecido.trim()) {
                  favorecidoRawNome = item.favorecido.trim()
                }

                const safeDescricao = item.descricao ? String(item.descricao) : ''
                const safeDocumento = item.documento ? String(item.documento) : ''
                const rawFilialMobile = item?.filial ? String(item.filial) : ''
                const safeFilial = rawFilialMobile
                  ? filiaisMap[rawFilialMobile] || rawFilialMobile
                  : '—'
                const rawVal =
                  typeof item?.valor === 'number' ? item.valor : Number(item?.valor || 0)
                const safeValor = !isNaN(rawVal) ? rawVal : 0
                const isConciliado = Boolean(item?.conciliado)
                const isValidado = item?.validado === true
                const isLiquidadoMobile = Boolean(item?.liquidado)
                // Conciliação órfã: marcado conciliado sem movimento vinculado
                const isConciliacaoOrfa =
                  isConciliado &&
                  !(
                    typeof item?.conciliado_mov_id === 'string' &&
                    item.conciliado_mov_id.trim() !== ''
                  )

                const loteColor = getLoteColor(item.lote_id)
                const hasLote = Boolean(loteColor)

                const isRecorrenteLote =
                  item.recorrencia === 'Mais de uma vez' && Boolean(item.lote_id)
                const parcelaAtual =
                  typeof item.parcela_atual === 'number' && !isNaN(item.parcela_atual)
                    ? item.parcela_atual
                    : 0
                const numParcelas =
                  typeof item.num_parcelas === 'number' && !isNaN(item.num_parcelas)
                    ? item.num_parcelas
                    : 0
                const showParcelaBadge = isRecorrenteLote && parcelaAtual > 0 && numParcelas > 0

                const cardStyle: React.CSSProperties = {}
                if (selectedIds.has(safeId)) {
                  // Se selecionado, mantém estilo de seleção
                } else if (hasLote && loteColor) {
                  cardStyle.backgroundColor = loteColor.bgTint
                  cardStyle.borderColor = loteColor.borderColor
                } else if (isRecorrenteLote) {
                  cardStyle.backgroundColor = 'rgba(254, 243, 199, 0.25)'
                }

                return (
                  <Card
                    key={safeId}
                    style={cardStyle}
                    className={cn(
                      'p-3.5 border-stone-200/80 bg-white shadow-xs space-y-2.5 transition-colors',
                      !hasLote && isRecorrenteLote && 'bg-amber-50/25 border-amber-200/60',
                      selectedIds.has(safeId) && 'border-orange-300 bg-orange-50/20',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <div className="flex items-center justify-center min-w-[44px] min-h-[44px] -m-2.5 shrink-0">
                          <Checkbox
                            checked={selectedIds.has(safeId)}
                            onCheckedChange={() => handleToggleSelectOne(safeId)}
                            aria-label={`Selecionar lançamento ${lastLevelItem || safeDocumento || safeId}`}
                            className="data-[state=checked]:bg-[#C2410C] data-[state=checked]:border-[#C2410C] focus-visible:ring-[#C2410C]"
                          />
                        </div>
                        {Boolean(
                          item.sku ||
                          item.produto ||
                          (item.conta && contasControlaEstoqueMap[item.conta]),
                        ) && (
                          <div className="pt-0.5 shrink-0">
                            <span
                              className="inline-flex items-center justify-center shrink-0 text-emerald-600/70"
                              title="Vínculo de estoque ativo. Este lançamento alimenta custo médio móvel e inventário."
                              aria-label="Vínculo de estoque ativo. Este lançamento alimenta custo médio móvel e inventário."
                            >
                              <Package className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                          </div>
                        )}
                        <div className="space-y-0.5">
                          <span className="text-[11px] font-semibold text-stone-500">
                            {safeItemDataMobile ? formatDate(safeItemDataMobile) : '—'}
                          </span>
                          <div className="flex items-center gap-2">
                            {/* Indicadores de recorrência e parcelas (visíveis quando presentes) */}
                            {(showParcelaBadge || item.recorrencia === 'Sempre') && (
                              <div className="shrink-0 inline-flex items-center gap-1">
                                {showParcelaBadge && (
                                  <Badge
                                    variant="outline"
                                    className="text-[10px] font-medium border-amber-300 bg-amber-100/70 text-amber-800 py-0 px-1.5 shrink-0"
                                  >
                                    {parcelaAtual}/{numParcelas}
                                  </Badge>
                                )}
                                {item.recorrencia === 'Sempre' &&
                                  (user?.role === 'Admin' ? (
                                    <Popover
                                      open={recurrencePopoverId === `mobile-${safeId}`}
                                      onOpenChange={(open) =>
                                        setRecurrencePopoverId(open ? `mobile-${safeId}` : null)
                                      }
                                    >
                                      <Tooltip>
                                        <TooltipTrigger asChild>
                                          <PopoverTrigger asChild>
                                            <button
                                              type="button"
                                              aria-label="Recorrente"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                              }}
                                              className={cn(
                                                'text-[10px] font-medium py-0 px-1.5 shrink-0 inline-flex items-center gap-1 rounded-full border transition-colors cursor-pointer select-none',
                                                'focus:outline-hidden focus:ring-2 focus:ring-stone-400 focus:ring-offset-1',
                                                item.ativo !== false
                                                  ? 'bg-amber-100/70 border-amber-300 text-amber-800 hover:bg-amber-200/80 hover:border-amber-400'
                                                  : 'bg-stone-100 border-stone-300 text-stone-600 hover:bg-stone-200/80 hover:border-stone-400',
                                              )}
                                            >
                                              <Repeat className="w-3 h-3 pointer-events-none" />
                                              <span className="pointer-events-none">R</span>
                                            </button>
                                          </PopoverTrigger>
                                        </TooltipTrigger>
                                        <TooltipContent>
                                          <p className="text-xs">
                                            {item.ativo !== false
                                              ? 'Lançamento recorrente'
                                              : 'Recorrência parada'}
                                          </p>
                                        </TooltipContent>
                                      </Tooltip>
                                      <PopoverContent
                                        align="start"
                                        side="bottom"
                                        sideOffset={4}
                                        onClick={(e) => e.stopPropagation()}
                                        className="w-48 p-1 shadow-md border border-stone-200 bg-white text-stone-900 rounded-md"
                                      >
                                        <div className="flex flex-col py-0.5">
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              setRecurrencePopoverId(null)
                                              handleOpenEditOcorrencia(item)
                                            }}
                                            className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-stone-100 text-stone-800 transition-colors cursor-pointer"
                                          >
                                            Editar ocorrência
                                          </button>
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              setRecurrencePopoverId(null)
                                              handleOpenEditSerie(item)
                                            }}
                                            className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-stone-100 text-stone-800 transition-colors cursor-pointer"
                                          >
                                            Editar série
                                          </button>
                                          {item.ativo !== false && !item.encerrada_em && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                setRecurrencePopoverId(null)
                                                setStopRecorrenciaTarget(item)
                                              }}
                                              className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-rose-50 text-rose-600 hover:text-rose-700 transition-colors cursor-pointer"
                                            >
                                              Parar recorrência
                                            </button>
                                          )}
                                          {item.encerrada_em && (
                                            <button
                                              type="button"
                                              onClick={(e) => {
                                                e.stopPropagation()
                                                setRecurrencePopoverId(null)
                                                setRetomarRecorrenciaTarget(item)
                                              }}
                                              className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-emerald-50 text-emerald-700 hover:text-emerald-800 transition-colors cursor-pointer"
                                            >
                                              Retomar série
                                            </button>
                                          )}
                                        </div>
                                      </PopoverContent>
                                    </Popover>
                                  ) : (
                                    <Tooltip>
                                      <TooltipTrigger asChild>
                                        <Badge
                                          variant="outline"
                                          aria-label="Recorrente"
                                          className={cn(
                                            'text-[10px] font-medium py-0 px-1.5 shrink-0 inline-flex items-center gap-1',
                                            item.ativo !== false
                                              ? 'bg-amber-100/70 border-amber-300 text-amber-800'
                                              : 'bg-stone-100 border-stone-300 text-stone-600',
                                          )}
                                        >
                                          <Repeat className="w-3 h-3" />
                                          <span>R</span>
                                        </Badge>
                                      </TooltipTrigger>
                                      <TooltipContent>
                                        <p className="text-xs">
                                          {item.ativo !== false
                                            ? 'Lançamento recorrente'
                                            : 'Recorrência parada'}
                                        </p>
                                      </TooltipContent>
                                    </Tooltip>
                                  ))}
                              </div>
                            )}

                            {Boolean(item.aguardando_aprovacao) && !item.editado && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold border-amber-300 bg-amber-50 text-amber-800 py-0 px-1.5 shrink-0"
                              >
                                Pendente conferência
                              </Badge>
                            )}
                            {listingStatus === 'pendentes' && Boolean(item.editado) && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold border-blue-300 bg-blue-50 text-blue-800 py-0 px-1.5 shrink-0"
                              >
                                Editado
                              </Badge>
                            )}
                            {deveExibirBadgeDataAtipica(item.data, item) && (
                              <Badge
                                variant="outline"
                                className="text-[10px] font-semibold border-amber-300 bg-amber-50 text-amber-800 py-0 px-1.5 shrink-0"
                                title="Data com mais de 6 meses de distância de hoje"
                                aria-label="Data atípica (mais de 6 meses de distância de hoje)"
                              >
                                Data atípica
                              </Badge>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                handleOpenEdit(item)
                              }}
                              className="text-left text-sm font-semibold text-stone-900 leading-snug hover:text-[#C2410C] transition-colors block truncate"
                              title={`Caminho completo: ${caminhoCompleto}${item.conta_codigo != null ? ` (${item.conta_codigo})` : ''}\nClique para editar`}
                            >
                              {truncateText(lastLevelItem, 40)}
                            </button>
                          </div>
                        </div>
                      </div>
                      <ExcluirRateioAction lancamento={item} onDeleted={refetch} />
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {safeDescricao && (
                        <p className="text-xs text-stone-600 line-clamp-2">{safeDescricao}</p>
                      )}
                      {item.ativo === false && (
                        <Badge
                          variant="outline"
                          className="text-[10px] font-medium py-0 px-1.5 bg-stone-100/80 border-stone-300 text-stone-500 shrink-0"
                        >
                          Inativo
                        </Badge>
                      )}
                      <RateioBadge lancamento={item} />
                    </div>

                    {favorecidoRawNome ? (
                      <p className="text-xs text-stone-500 truncate" title={favorecidoRawNome}>
                        {favorecidoRawNome}
                      </p>
                    ) : null}

                    {safeDocumento && (
                      <p className="text-[11px] text-stone-400">NF: {safeDocumento}</p>
                    )}

                    <div className="pt-2 border-t border-stone-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge
                          variant="secondary"
                          className="text-[10px] font-normal bg-stone-100 text-stone-700 py-0 px-1.5"
                        >
                          {safeFilial}
                        </Badge>
                        {safeNormalizeDateString(item.vencimento) ? (
                          <span className="text-[10px] text-stone-500 font-medium">
                            Venc: {formatDateShortYear(item.vencimento)}
                          </span>
                        ) : null}
                        {isLiquidadoMobile && safeNormalizeDateString(item.data_liquidacao) ? (
                          <Badge
                            variant="secondary"
                            className="text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 py-0 px-1.5"
                          >
                            Pgto: {formatDateShortYear(item.data_liquidacao)}
                          </Badge>
                        ) : null}
                        {rawTipoMov.trim() === 'Gera XML' ? (
                          <Badge className="text-[9px] font-semibold bg-blue-100 text-blue-700 border-blue-200 hover:bg-blue-100 px-1 py-0">
                            XML
                          </Badge>
                        ) : null}
                        {safeTransfMogoMobile === 'Confirmado' ? (
                          <Badge className="text-[9px] font-semibold bg-emerald-100 text-emerald-700 border-emerald-200 hover:bg-emerald-100 px-1 py-0">
                            Mogo
                          </Badge>
                        ) : safeTransfMogoMobile === 'Erro' ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Badge className="text-[9px] font-semibold bg-rose-100 text-rose-700 border-rose-200 hover:bg-rose-100 px-1 py-0 cursor-help">
                                Erro
                              </Badge>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs break-words whitespace-pre-wrap">
                              <p className="text-xs">
                                {item.mogo_erro_motivo && item.mogo_erro_motivo.trim()
                                  ? item.mogo_erro_motivo.trim()
                                  : 'Falha na exportação para o Mogo'}
                              </p>
                            </TooltipContent>
                          </Tooltip>
                        ) : null}
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[10px] font-medium border py-0 px-1.5',
                            isCredito
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200',
                          )}
                        >
                          {isCredito ? 'Crédito' : 'Débito'}
                        </Badge>
                        {item.ativo === false && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={reativandoIds.has(safeId)}
                                onClick={() => handleReativarLancamento(item)}
                                className="h-8 px-2 text-xs font-medium gap-1 border-stone-300 text-stone-700 bg-stone-50 hover:bg-stone-100 hover:text-stone-900"
                                aria-label="Reativar lançamento"
                              >
                                {reativandoIds.has(safeId) ? (
                                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-stone-600" />
                                ) : (
                                  <RotateCcw className="w-3.5 h-3.5 shrink-0 text-stone-600" />
                                )}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>
                              <p className="text-xs">Registro inativo — clique para reativar</p>
                            </TooltipContent>
                          </Tooltip>
                        )}
                        {listingStatus === 'pendentes' || Boolean(item.aguardando_aprovacao) ? (
                          <div className="flex items-center gap-1.5 ml-auto">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={openingEditId === safeId}
                              onClick={() => {
                                handleOpenEdit(item)
                              }}
                              className="h-8 px-2 text-xs font-medium gap-1 text-stone-700 bg-stone-50 border-stone-200"
                              title="Editar rascunho"
                              aria-label="Editar rascunho"
                            >
                              {openingEditId === safeId ? (
                                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-stone-600" />
                              ) : (
                                <Edit className="w-3.5 h-3.5 text-stone-600" />
                              )}
                              <span>Editar</span>
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={approvingIds.has(safeId)}
                              onClick={async () => {
                                setApprovingIds((prev) => new Set(prev).add(safeId))
                                try {
                                  const updatedRecord = await updateLancamentoMutate(safeId, {
                                    aguardando_aprovacao: false,
                                    editado: false,
                                  })
                                  if (updatedRecord && typeof updatedRecord === 'object') {
                                    updateLancamentoLocally(safeId, updatedRecord)
                                  } else {
                                    updateLancamentoLocally(safeId, {
                                      aguardando_aprovacao: false,
                                      editado: false,
                                    })
                                  }
                                  toast({
                                    title: 'Enviado para Lançamentos',
                                  })
                                  refetch()
                                  refreshPendingCount()
                                } catch (err: any) {
                                  toast({
                                    variant: 'destructive',
                                    title: 'Não foi possível enviar o lançamento',
                                    description: 'Por favor, tente novamente.',
                                  })
                                } finally {
                                  setApprovingIds((prev) => {
                                    const next = new Set(prev)
                                    next.delete(safeId)
                                    return next
                                  })
                                }
                              }}
                              className="h-8 px-2 text-xs font-medium gap-1 border-emerald-300 text-emerald-700 bg-emerald-50"
                              title="Enviar rascunho"
                              aria-label="Enviar rascunho"
                            >
                              {approvingIds.has(safeId) ? (
                                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>Enviar</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setRejectTarget(item)
                                setRejectConfirmOpen(true)
                              }}
                              className="h-8 w-8 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                              title="Rejeitar nota fiscal"
                              aria-label="Rejeitar nota fiscal"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </div>
                        ) : (
                          <>
                            <div
                              className={cn(
                                'flex items-center gap-1 text-[11px] text-stone-600 ml-1 min-h-[32px] px-1 select-none',
                                isConciliado && 'opacity-60 cursor-not-allowed',
                              )}
                              aria-label={isConciliado ? 'Conciliado' : 'Não conciliado'}
                              title={isConciliado ? 'Conciliado' : 'Não conciliado'}
                            >
                              {isConciliado ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 fill-emerald-50" />
                              ) : null}
                              <span className="text-[10px]">
                                {isConciliado ? 'Conciliado' : 'Pendente'}
                              </span>
                            </div>
                            {isLiquidadoMobile ? (
                              isConciliado ? (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <span className="inline-flex" tabIndex={0}>
                                      <button
                                        type="button"
                                        disabled
                                        className="flex items-center gap-1 text-[11px] rounded-md px-2 min-h-[32px] font-medium transition-colors bg-stone-100 text-stone-400 border border-stone-200 opacity-60 cursor-not-allowed pointer-events-none"
                                        aria-label="Desconcilie o lançamento antes de reabrir a liquidação"
                                      >
                                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                      </button>
                                    </span>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    <p className="text-xs">
                                      Desconcilie o lançamento antes de reabrir a liquidação
                                    </p>
                                  </TooltipContent>
                                </Tooltip>
                              ) : (
                                <button
                                  type="button"
                                  disabled={reabrindoId === safeId}
                                  onClick={() => handleReabrirLancamento(item)}
                                  className="flex items-center gap-1 text-[11px] rounded-md px-2 min-h-[32px] font-medium transition-colors bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100/80 disabled:opacity-50"
                                  aria-label="Reabrir"
                                  title="Clique para reabrir liquidação"
                                >
                                  {reabrindoId === safeId ? (
                                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                  ) : (
                                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                                  )}
                                </button>
                              )
                            ) : item.ativo === false ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex" tabIndex={0}>
                                    <button
                                      type="button"
                                      disabled
                                      className="flex items-center gap-1 text-[11px] rounded-md px-2 min-h-[32px] font-medium transition-colors text-stone-400 border border-stone-200 bg-stone-100 opacity-60 cursor-not-allowed pointer-events-none"
                                      aria-label="Lançamento inativo — reative antes de liquidar"
                                    >
                                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                                      <span className="text-[10px]">Liquidar</span>
                                    </button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">
                                    Lançamento inativo — reative antes de liquidar
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            ) : isConciliado && isConciliacaoOrfa ? (
                              <button
                                type="button"
                                disabled={desconciliandoId === safeId}
                                onClick={() => {
                                  setDesconciliarTarget(item)
                                  setDesconciliarConfirmOpen(true)
                                }}
                                className="flex items-center gap-1 text-[11px] rounded-md px-2 min-h-[32px] font-medium transition-colors border border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100 disabled:opacity-50"
                                aria-label="Desconciliar lançamento"
                                title="Conciliação sem movimento vinculado (clique para desconciliar)"
                              >
                                {desconciliandoId === safeId ? (
                                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                                ) : (
                                  <Unlink className="w-3.5 h-3.5 shrink-0" />
                                )}
                                <span className="text-[10px]">Desconciliar</span>
                              </button>
                            ) : isConciliado ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex" tabIndex={0}>
                                    <button
                                      type="button"
                                      disabled
                                      className="flex items-center gap-1 text-[11px] rounded-md px-2 min-h-[32px] font-medium transition-colors text-stone-400 border border-stone-200 bg-stone-100 opacity-60 cursor-not-allowed pointer-events-none"
                                      aria-label="Desconcilie o lançamento antes de liquidar"
                                    >
                                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                                      <span className="text-[10px]">Liquidar</span>
                                    </button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">
                                    Desconcilie o lançamento antes de liquidar
                                  </p>
                                </TooltipContent>
                              </Tooltip>
                            ) : !isValidado ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="inline-flex" tabIndex={0}>
                                    <button
                                      type="button"
                                      disabled
                                      className="flex items-center gap-1 text-[11px] rounded-md px-2 min-h-[32px] font-medium transition-colors text-stone-400 border border-stone-200 bg-stone-100 opacity-60 cursor-not-allowed pointer-events-none"
                                      aria-label="Valide o lançamento antes de liquidar"
                                    >
                                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                                      <span className="text-[10px]">Liquidar</span>
                                    </button>
                                  </span>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p className="text-xs">Valide o lançamento antes de liquidar</p>
                                </TooltipContent>
                              </Tooltip>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleOpenLiquidarModal(item)}
                                className="flex items-center gap-1 text-[11px] rounded-md px-2 min-h-[32px] font-medium transition-colors text-stone-600 hover:text-stone-900 hover:bg-stone-100"
                                aria-label="Liquidar"
                                title="Clique para liquidar lançamento"
                              >
                                <Banknote className="w-3.5 h-3.5 shrink-0" />
                                <span className="text-[10px]">Liquidar</span>
                              </button>
                            )}
                          </>
                        )}
                      </div>

                      <div
                        className={cn(
                          'font-bold text-sm whitespace-nowrap',
                          isCredito ? 'text-emerald-600' : 'text-rose-600',
                        )}
                      >
                        {isCredito ? '+' : '-'} {formatCurrency(safeValor)}
                      </div>
                    </div>
                  </Card>
                )
              } catch (cardErr) {
                console.error('Erro defensivo ao renderizar card mobile:', cardErr, item)
                return null
              }
            })}

            {/* Paginação Mobile */}
            <div className="flex items-center justify-between p-3 bg-white rounded-lg border border-stone-200/80 text-xs text-muted-foreground gap-2">
              <span className="truncate">
                {totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1} –{' '}
                {Math.min(totalItems, currentPage * pageSize)} de {totalItems}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(1)}
                  disabled={currentPage <= 1 || loading}
                  aria-label="Primeira página"
                  title="Primeira página"
                  className="h-7 px-1.5"
                >
                  <ChevronsLeft className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1 || loading}
                  aria-label="Página anterior"
                  title="Página anterior"
                  className="h-7 px-1.5"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </Button>
                <span className="px-1 font-medium text-stone-700 whitespace-nowrap">
                  {currentPage}/{totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages || loading}
                  aria-label="Próxima página"
                  title="Próxima página"
                  className="h-7 px-1.5"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(totalPages)}
                  disabled={currentPage >= totalPages || loading}
                  aria-label="Última página"
                  title="Última página"
                  className="h-7 px-1.5"
                >
                  <ChevronsRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Barra de Ações Contextual em Lote (exibida SOMENTE quando selectedIds.size > 0) */}
      {selectedIds.size > 0 && (
        <div
          role="region"
          aria-label="Ações contextuais para lançamentos selecionados"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-2rem)] w-auto max-w-[96vw] lg:max-w-[1400px] bg-stone-900/95 backdrop-blur-md text-white px-3.5 sm:px-4 py-2.5 rounded-2xl shadow-2xl border border-stone-800 animate-in fade-in slide-in-from-bottom-4 duration-200"
        >
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 sm:gap-3.5">
            {/* Bloco Contador + Total */}
            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <span className="inline-flex items-center justify-center bg-[#C2410C] text-white text-xs font-bold px-2 py-0.5 rounded-full shrink-0">
                {selectedItemsData.count}
              </span>
              <div className="text-xs sm:text-sm whitespace-nowrap">
                <span className="font-semibold text-stone-100">
                  {selectedItemsData.count === 1
                    ? '1 selecionado'
                    : `${selectedItemsData.count} selecionados`}
                </span>
                <span className="mx-2 text-stone-500">•</span>
                <span className="text-stone-300">
                  Total:{' '}
                  <strong className="text-white font-semibold">
                    {formatCurrency(selectedItemsData.totalValor)}
                  </strong>
                </span>
              </div>
            </div>

            {/* Grupo de Ações: Limpar PRIMEIRO à esquerda, ações intermediárias, e Excluir isolado à direita */}
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 sm:gap-2 ml-auto">
              {/* 1. Limpar - primeira ação no lado esquerdo */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearSelection}
                disabled={
                  bulkDeleting ||
                  bulkMogoProcessing ||
                  exportandoMogo ||
                  bulkValidating ||
                  approvingBatch
                }
                aria-label="Limpar seleção de lançamentos"
                className="h-11 min-h-[44px] px-3 bg-stone-800/80 hover:bg-stone-700 border-stone-700 text-stone-200 hover:text-white text-xs gap-1.5 shrink-0 font-medium focus-visible:ring-stone-400"
              >
                <X className="w-3.5 h-3.5 text-stone-400" />
                <span>Limpar</span>
              </Button>

              {/* Quando na aba Pendente conferência: ações de Validar Selecionados e Rejeitar Selecionados */}
              {listingStatus === 'pendentes' ? (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={approvingBatch || selectedIds.size === 0}
                    onClick={() => void handleBulkValidar()}
                    className="h-11 min-h-[44px] px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5 shrink-0 focus-visible:ring-emerald-500 shadow-sm"
                  >
                    {bulkValidating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    <span>Enviar selecionados ({selectedIds.size})</span>
                  </Button>

                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    disabled={approvingBatch || bulkValidating || selectedIds.size === 0}
                    onClick={() => {
                      // Se tem 1, abre o target; se tem múltiplos, usa o primeiro como target ou abre confirmação
                      const firstId = Array.from(selectedIds)[0]
                      const matchItem = lancamentos.find((l) => l.id === firstId)
                      if (matchItem) {
                        setRejectTarget(matchItem)
                        setRejectConfirmOpen(true)
                      }
                    }}
                    className="h-11 min-h-[44px] px-3.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs gap-1.5 shrink-0 focus-visible:ring-rose-500 shadow-sm"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Rejeitar</span>
                  </Button>
                </>
              ) : (
                <>
                  {/* Duplicar (quando apenas 1 selecionado) */}
                  {selectedItemsData.count === 1 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDuplicateSelected}
                      disabled={
                        bulkDeleting || bulkMogoProcessing || exportandoMogo || bulkValidating
                      }
                      aria-label="Duplicar lançamento selecionado"
                      className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium shrink-0 focus-visible:ring-stone-400"
                    >
                      <Copy className="w-3.5 h-3.5 text-orange-400" />
                      <span>Duplicar</span>
                    </Button>
                  )}

                  {/* 2. Exportar Mogo */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleExportarMogo}
                          disabled={
                            bulkDeleting ||
                            bulkMogoProcessing ||
                            exportandoMogo ||
                            bulkValidating ||
                            !hasEligibleExportarMogo
                          }
                          aria-label="Exportar lançamentos selecionados para o Mogo"
                          title={
                            !hasEligibleExportarMogo
                              ? 'Nenhum selecionado é Gera XML pendente para exportar'
                              : undefined
                          }
                          className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                        >
                          {exportandoMogo ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Package className="w-3.5 h-3.5 text-orange-400" />
                          )}
                          <span>Exportar Mogo</span>
                        </Button>
                      </span>
                    </TooltipTrigger>
                    {!hasEligibleExportarMogo && (
                      <TooltipContent>
                        <p className="text-xs">
                          Nenhum selecionado é Gera XML pendente para exportar
                        </p>
                      </TooltipContent>
                    )}
                  </Tooltip>

                  {/* 3. Marcar p/ Mogo */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleBulkMarcarMogo}
                          disabled={
                            bulkDeleting ||
                            bulkMogoProcessing ||
                            exportandoMogo ||
                            bulkValidating ||
                            !hasEligibleMarcarMogo
                          }
                          aria-label="Marcar selecionados para exportação Mogo"
                          title={
                            !hasEligibleMarcarMogo
                              ? 'Nenhum selecionado é Gera XML pendente'
                              : undefined
                          }
                          className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                        >
                          {bulkMogoProcessing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Package className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                          <span>Marcar p/ Mogo</span>
                        </Button>
                      </span>
                    </TooltipTrigger>
                    {!hasEligibleMarcarMogo && (
                      <TooltipContent>
                        <p className="text-xs">Nenhum selecionado é Gera XML pendente</p>
                      </TooltipContent>
                    )}
                  </Tooltip>

                  {/* 4. Reverter p/ Pendente */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleBulkReverterPendente}
                          disabled={
                            bulkDeleting ||
                            bulkMogoProcessing ||
                            exportandoMogo ||
                            bulkValidating ||
                            !hasEligibleReverterPendente
                          }
                          aria-label="Reverter status Mogo dos selecionados para Pendente"
                          title={
                            !hasEligibleReverterPendente
                              ? 'Nenhum selecionado está elegível para reverter'
                              : undefined
                          }
                          className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                        >
                          {bulkMogoProcessing ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                          )}
                          <span>Reverter p/ Pendente</span>
                        </Button>
                      </span>
                    </TooltipTrigger>
                    {!hasEligibleReverterPendente && (
                      <TooltipContent>
                        <p className="text-xs">Nenhum selecionado está elegível para reverter</p>
                      </TooltipContent>
                    )}
                  </Tooltip>

                  {/* 5. Liquidar */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0" tabIndex={0}>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={handleBarLiquidarClick}
                          disabled={
                            bulkDeleting ||
                            bulkMogoProcessing ||
                            exportandoMogo ||
                            bulkValidating ||
                            liquidandoLancamento ||
                            isBulkLiquidarDisabled
                          }
                          aria-label={
                            !isBulkLiquidarDisabled
                              ? `Liquidar ${eligibleLiquidarItems.length} lançamentos elegíveis`
                              : bulkLiquidarTooltipText || 'Liquidar lançamentos selecionados'
                          }
                          className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                        >
                          {liquidandoLancamento ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Liquidando...</span>
                            </>
                          ) : (
                            <>
                              <Banknote className="w-3.5 h-3.5 text-[#FB923C]" />
                              <span>Liquidar</span>
                            </>
                          )}
                        </Button>
                      </span>
                    </TooltipTrigger>
                    {isBulkLiquidarDisabled && (
                      <TooltipContent>
                        <p className="text-xs">
                          {bulkLiquidarTooltipText ||
                            'Nenhum lançamento selecionado está apto para liquidação (precisam estar validados e não liquidados)'}
                        </p>
                      </TooltipContent>
                    )}
                  </Tooltip>
                  {/* 6. Enviar selecionados */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleBulkValidar()}
                          disabled={
                            bulkDeleting ||
                            bulkMogoProcessing ||
                            exportandoMogo ||
                            bulkValidating ||
                            liquidandoLancamento ||
                            listingStatus === 'aprovados' ||
                            !hasEligibleValidar
                          }
                          aria-label={
                            listingStatus === 'aprovados'
                              ? 'Ação indisponível na aba Aprovados (itens já validados)'
                              : hasEligibleValidar
                                ? `Enviar lançamentos selecionados`
                                : 'Enviar selecionados (todos já validados)'
                          }
                          title={
                            listingStatus === 'aprovados'
                              ? 'Ação indisponível na aba Aprovados (todos os itens já estão aprovados)'
                              : !hasEligibleValidar
                                ? 'Todos os lançamentos selecionados já estão validados'
                                : 'Enviar lançamentos selecionados para Lançamentos'
                          }
                          className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                        >
                          {bulkValidating ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Enviando...</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 fill-emerald-950/40" />
                              <span>Enviar selecionados</span>
                            </>
                          )}
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p className="text-xs">
                        {listingStatus === 'aprovados'
                          ? 'Ação indisponível na aba Aprovados (todos os itens já estão aprovados)'
                          : !hasEligibleValidar
                            ? 'Todos os lançamentos selecionados já estão validados'
                            : 'Enviar lançamentos selecionados para Lançamentos'}
                      </p>
                    </TooltipContent>
                  </Tooltip>

                  {/* Divisor vertical explícito para isolar a zona destrutiva */}
                  <div className="h-6 w-px bg-stone-700/80 mx-1 shrink-0" aria-hidden="true" />

                  {/* 7. Excluir selecionados (ISOLADO À DIREITA) */}
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex shrink-0">
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={handleBarExcluirClick}
                          disabled={
                            bulkDeleting ||
                            bulkMogoProcessing ||
                            exportandoMogo ||
                            bulkValidating ||
                            liquidandoLancamento ||
                            !hasEligibleExcluir
                          }
                          aria-label={
                            hasEligibleExcluir
                              ? `Excluir ${eligibleExcluirItems.length} lançamento(s) selecionado(s) permanentemente`
                              : ineligibleExcluirCount > 0 && eligibleExcluirItems.length > 0
                                ? 'Exclusão indisponível: há títulos liquidados na seleção (reabra-os antes de excluir)'
                                : 'Nenhum lançamento selecionado pode ser excluído (títulos liquidados precisam ser reabertos antes)'
                          }
                          title={
                            !hasEligibleExcluir
                              ? ineligibleExcluirCount > 0 && eligibleExcluirItems.length > 0
                                ? 'Exclusão indisponível: há títulos liquidados na seleção (reabra-os antes de excluir)'
                                : 'Nenhum lançamento selecionado pode ser excluído (títulos liquidados precisam ser reabertos antes)'
                              : undefined
                          }
                          className="h-11 min-h-[44px] px-3.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs gap-1.5 focus-visible:ring-rose-500 shadow-sm shrink-0 disabled:opacity-50 disabled:pointer-events-none"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Excluir selecionados</span>
                        </Button>
                      </span>
                    </TooltipTrigger>
                    {!hasEligibleExcluir && (
                      <TooltipContent>
                        <p className="text-xs">
                          {ineligibleExcluirCount > 0 && eligibleExcluirItems.length > 0
                            ? 'Exclusão indisponível: há títulos liquidados na seleção (reabra-os antes de excluir)'
                            : 'Nenhum lançamento selecionado pode ser excluído (títulos liquidados precisam ser reabertos antes)'}
                        </p>
                      </TooltipContent>
                    )}
                  </Tooltip>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* FAB: Novo Lançamento — fixo no canto inferior direito, sempre visível durante o scroll da grade.
          Reutiliza handleOpenCreate (mesmo fluxo do botão do cabeçalho); escondido com o modal aberto;
          sobe quando a barra fixa de ações em lote (bottom-5, z-30) está visível para não cobri-la. */}
      {!loteModalOpen && (
        <button
          type="button"
          onClick={handleOpenCreate}
          aria-label="Novo Lançamento"
          title="Novo Lançamento"
          className={cn(
            'fixed right-4 lg:right-6 z-40 flex items-center justify-center rounded-full',
            'bg-[#7F1D1D] hover:bg-[#641515] text-white shadow-lg hover:shadow-xl transition-all duration-200',
            'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#7F1D1D] focus-visible:ring-offset-2',
            'h-12 w-12',
            selectedIds.size > 0 ? 'bottom-24 lg:bottom-6' : 'bottom-5 lg:bottom-6',
          )}
        >
          <Plus className="w-5 h-5 shrink-0" />
        </button>
      )}

      {/* E. MODAL DE LANÇAMENTO EM LOTE (LancamentoLote) */}
      <LancamentoLote
        open={loteModalOpen}
        onClose={handleCloseLoteModal}
        editLoteId={editLoteId}
        duplicateLoteId={duplicateLoteId}
        editSeriesId={editSeriesId}
        editSeriesFrom={editSeriesFrom}
        autoImport={loteAutoImport}
      />

      {/* AlertDialog de Exclusão em Massa */}
      <AlertDialog
        open={bulkDeleteConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !bulkDeleting) setBulkDeleteConfirmOpen(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Excluir {eligibleExcluirItems.length} lançamento(s) permanentemente?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span>
                Esta ação é definitiva e removerá os {eligibleExcluirItems.length} registro(s)
                elegíveis da coleção de lançamentos.
              </span>
              <span className="block font-medium text-stone-800">
                Somatório dos valores a excluir: {formatCurrency(eligibleExcluirTotalValor)}
              </span>
              <span className="block text-xs text-rose-600">
                Atenção: esta exclusão não poderá ser desfeita.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDeleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleExecuteBulkDelete}
              disabled={bulkDeleting || eligibleExcluirItems.length === 0}
              className="bg-rose-600 hover:bg-rose-700 text-white focus:ring-rose-600"
            >
              {bulkDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Excluindo…
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2" />
                  Sim, excluir {eligibleExcluirItems.length} lançamento(s)
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Diálogo de confirmação para Parar recorrência */}
      <Dialog
        open={Boolean(stopRecorrenciaTarget)}
        onOpenChange={(open) => {
          if (!open && !stoppingRecorrencia) {
            setStopRecorrenciaTarget(null)
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Parar recorrência</DialogTitle>
            <DialogDescription className="text-stone-600 pt-2">
              Isso impede a geração de novas ocorrências desta série. O histórico já gerado será
              mantido. Deseja continuar?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={stoppingRecorrencia}
              onClick={() => setStopRecorrenciaTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={stoppingRecorrencia}
              onClick={() => {
                void handleConfirmPararRecorrencia()
              }}
              className="gap-2"
            >
              {stoppingRecorrencia && <Loader2 className="w-4 h-4 animate-spin" />}
              Parar recorrência
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de confirmação para Retomar série (Fábio 08/11) */}
      <Dialog
        open={Boolean(retomarRecorrenciaTarget)}
        onOpenChange={(open) => {
          if (!open && !retomandoRecorrencia) {
            setRetomarRecorrenciaTarget(null)
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Retomar série</DialogTitle>
            <DialogDescription className="text-stone-600 pt-2">
              A série volta a gerar ocorrências no próximo ciclo do motor (03h). O histórico
              permanece intacto. Deseja continuar?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={retomandoRecorrencia}
              onClick={() => setRetomarRecorrenciaTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={retomandoRecorrencia}
              onClick={() => {
                void handleConfirmRetomarRecorrencia()
              }}
              className="gap-2"
            >
              {retomandoRecorrencia && <Loader2 className="w-4 h-4 animate-spin" />}
              Retomar série
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Liquidação de Parcela (F360 style) */}
      <Dialog
        open={liquidarModalOpen}
        onOpenChange={(open) => {
          if (!open && !liquidandoLancamento) {
            setLiquidarModalOpen(false)
            setLiquidarTarget(null)
            setLiquidarBulkTargets(null)
          }
        }}
      >
        <DialogContent
          className="max-w-2xl w-full p-6 text-stone-900"
          aria-describedby="liquidar-dialog-description"
        >
          <DialogHeader className="space-y-1">
            <DialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <Banknote className="w-5 h-5 text-[#C2410C]" />
              {liquidarBulkTargets && liquidarBulkTargets.length > 0
                ? 'Liquidar Lançamentos'
                : 'Liquidar Parcela'}
            </DialogTitle>
            {liquidarBulkTargets && liquidarBulkTargets.length > 0 ? (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#C2410C]">
                  Liquidando {liquidarBulkTargets.length} lançamentos
                </p>
                <DialogDescription
                  id="liquidar-dialog-description"
                  className="text-xs text-stone-500"
                >
                  Defina a data de quitação e a conta para liquidar os {liquidarBulkTargets.length}{' '}
                  lançamentos selecionados.
                </DialogDescription>
              </div>
            ) : (
              <DialogDescription
                id="liquidar-dialog-description"
                className="text-xs text-stone-500"
              >
                Confira os dados do lançamento e informe a data de quitação e a conta utilizada para
                a liquidação.
              </DialogDescription>
            )}
          </DialogHeader>

          {/* Renderização em Modo em Lote ou Modo Individual */}
          {(() => {
            const isBulk = Boolean(liquidarBulkTargets && liquidarBulkTargets.length > 0)
            if (!isBulk && !liquidarTarget) return null

            // Cálculos para o painel esquerdo e direito
            const bulkItems = isBulk ? liquidarBulkTargets || [] : []
            // O total do lote considera o SINAL por natureza (crédito soma, débito subtrai),
            // igual à barra inferior de seleção e igual à lista de itens do modal —
            // antes somava valores brutos (absolutos) e o total do modal contradizia
            // a barra ("R$ 1.788,37" vs "-R$ 1.505,57").
            const bulkTotalValor = isBulk
              ? bulkItems.reduce((acc, cur) => {
                  const val = typeof cur.valor === 'number' ? cur.valor : Number(cur.valor || 0)
                  if (isNaN(val)) return acc
                  const nat = String(cur.natureza ?? '')
                    .trim()
                    .toLowerCase()
                  const norm = nat.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                  const isCredito =
                    norm === 'credito' ||
                    (norm !== 'debito' && String(cur.tipo ?? '').trim() === 'Credito')
                  return acc + (isCredito ? val : -val)
                }, 0)
              : 0

            const safeExpand =
              !isBulk &&
              liquidarTarget &&
              typeof (liquidarTarget as any).expand === 'object' &&
              (liquidarTarget as any).expand !== null
                ? (liquidarTarget as any).expand
                : {}

            const targetDesc =
              !isBulk && liquidarTarget?.descricao ? String(liquidarTarget.descricao).trim() : ''
            const targetDoc =
              !isBulk && liquidarTarget?.documento ? String(liquidarTarget.documento).trim() : ''
            const displayDescricao = targetDesc || targetDoc || '—'

            let favorecidoNome = ''
            if (!isBulk && liquidarTarget) {
              if (
                typeof liquidarTarget.favorecido_nome === 'string' &&
                liquidarTarget.favorecido_nome.trim()
              ) {
                favorecidoNome = liquidarTarget.favorecido_nome.trim()
              } else if (
                safeExpand?.favorecido &&
                typeof safeExpand?.favorecido === 'object' &&
                'nome' in safeExpand.favorecido
              ) {
                favorecidoNome = String(safeExpand?.favorecido?.nome || '').trim()
              } else if (
                safeExpand?.fornecedor &&
                typeof safeExpand?.fornecedor === 'object' &&
                'nome' in safeExpand.fornecedor
              ) {
                favorecidoNome = String(safeExpand?.fornecedor?.nome || '').trim()
              } else if (
                typeof liquidarTarget.favorecido === 'object' &&
                liquidarTarget.favorecido !== null &&
                'nome' in (liquidarTarget.favorecido as Record<string, unknown>)
              ) {
                favorecidoNome = String(
                  (liquidarTarget.favorecido as { nome?: unknown })?.nome || '',
                ).trim()
              } else if (
                typeof liquidarTarget.favorecido === 'string' &&
                liquidarTarget.favorecido.trim()
              ) {
                favorecidoNome = liquidarTarget.favorecido.trim()
              }
            }

            const targetVcto =
              !isBulk && liquidarTarget ? safeNormalizeDateString(liquidarTarget.vencimento) : ''
            const displayVcto = targetVcto ? formatDate(targetVcto) : '—'

            const rawVal = isBulk
              ? bulkTotalValor
              : liquidarTarget
                ? typeof liquidarTarget.valor === 'number'
                  ? liquidarTarget.valor
                  : Number(liquidarTarget.valor || 0)
                : 0
            const displayValor = formatCurrency(!isNaN(rawVal) ? rawVal : 0)

            const targetMeioPgto =
              !isBulk && liquidarTarget?.tipo_pgto ? String(liquidarTarget.tipo_pgto).trim() : '—'

            const rawTargetFilial =
              !isBulk && liquidarTarget?.filial ? String(liquidarTarget.filial).trim() : ''
            const targetFilial = rawTargetFilial
              ? filiaisMap[rawTargetFilial] || rawTargetFilial
              : '—'

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                {/* Coluna Esquerda: Resumo (Bulk lista compacta ou Individual completo) */}
                <div className="rounded-lg border border-stone-200 bg-stone-50/60 p-4 space-y-3 flex flex-col justify-between">
                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold text-stone-500 uppercase tracking-wider border-b border-stone-200 pb-2">
                      {isBulk ? `Itens Selecionados (${bulkItems.length})` : 'Resumo do Lançamento'}
                    </h4>

                    {isBulk ? (
                      <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                        {bulkItems.map((bItem, idx) => {
                          const bDesc = bItem.descricao || bItem.documento || `Item ${idx + 1}`
                          const bRawVal =
                            typeof bItem.valor === 'number' ? bItem.valor : Number(bItem.valor || 0)
                          const bVal = !isNaN(bRawVal) ? bRawVal : 0
                          return (
                            <div
                              key={bItem.id || idx}
                              className="flex items-center justify-between text-xs py-1.5 px-2 rounded-md bg-white border border-stone-200/70"
                            >
                              <span
                                className="font-medium text-stone-800 truncate mr-2"
                                title={String(bDesc)}
                              >
                                {String(bDesc)}
                              </span>
                              <span className="font-semibold text-stone-900 shrink-0">
                                {formatCurrency(bVal)}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2 text-xs">
                        <div>
                          <span className="text-stone-500 block text-[11px]">Descrição</span>
                          <span className="font-medium text-stone-900 break-words">
                            {displayDescricao}
                          </span>
                        </div>

                        <div>
                          <span className="text-stone-500 block text-[11px]">Favorecido</span>
                          <span className="font-medium text-stone-900 break-words">
                            {favorecidoNome || '—'}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div>
                            <span className="text-stone-500 block text-[11px]">Vencimento</span>
                            <span className="font-medium text-stone-900">{displayVcto}</span>
                          </div>
                          <div>
                            <span className="text-stone-500 block text-[11px]">Valor</span>
                            <span className="font-bold text-stone-900">{displayValor}</span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div>
                            <span className="text-stone-500 block text-[11px]">Documento</span>
                            <span className="font-medium text-stone-900">{targetDoc || '—'}</span>
                          </div>
                          <div>
                            <span className="text-stone-500 block text-[11px]">Filial</span>
                            <span className="font-medium text-stone-900">{targetFilial}</span>
                          </div>
                        </div>

                        <div className="pt-1">
                          <span className="text-stone-500 block text-[11px]">
                            Meio de Pagamento
                          </span>
                          <span className="font-medium text-stone-900">{targetMeioPgto}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {isBulk && (
                    <div className="pt-3 border-t border-stone-200 flex items-center justify-between text-xs">
                      <span className="font-semibold text-stone-600">Total dos Itens</span>
                      <span className="font-bold text-sm text-stone-900">
                        {formatCurrency(bulkTotalValor)}
                      </span>
                    </div>
                  )}
                </div>

                {/* Coluna Direita: Campos Editáveis */}
                <div className="space-y-4 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="data_quitacao" className="text-xs font-medium text-stone-800">
                        Data de Quitação <span className="text-rose-500">*</span>
                      </Label>
                      <Input
                        id="data_quitacao"
                        type="date"
                        value={liquidarDataQuitacao}
                        onChange={(e) => setLiquidarDataQuitacao(e.target.value)}
                        disabled={liquidandoLancamento}
                        required
                        className="h-10 text-sm bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                      />
                    </div>

                    {(() => {
                      // STEP 1: Restringe contas no modal de liquidação a não-cartão
                      // (somente Conta Corrente, PIX, Dinheiro).
                      // Mantém a conta atualmente selecionada caso já seja de cartão, exibindo aviso.
                      const modalContas = rawContasPagamento.filter((c) => {
                        const isCard =
                          c.sublabel === 'Cartao Credito' || c.sublabel === 'Cartao Debito'
                        return !isCard || c.value === liquidarContaId
                      })
                      const selectedContaObj = rawContasPagamento.find(
                        (c) => c.value === liquidarContaId,
                      )
                      const isSelectedCard =
                        selectedContaObj?.sublabel === 'Cartao Credito' ||
                        selectedContaObj?.sublabel === 'Cartao Debito'

                      return (
                        <div className="space-y-1.5">
                          <Label
                            htmlFor="conta_liquidacao"
                            className="text-xs font-medium text-stone-800"
                          >
                            Conta de liquidação <span className="text-rose-500">*</span>
                          </Label>
                          {modalContas.length === 0 ? (
                            <div className="text-xs text-stone-500 p-2.5 rounded-md border border-dashed border-stone-200 bg-stone-50">
                              Nenhuma conta cadastrada
                            </div>
                          ) : (
                            <Select
                              value={liquidarContaId}
                              onValueChange={setLiquidarContaId}
                              disabled={liquidandoLancamento}
                            >
                              <SelectTrigger
                                id="conta_liquidacao"
                                className="h-10 text-sm bg-white border-stone-200 text-stone-900 focus:ring-[#C2410C]"
                              >
                                <SelectValue placeholder="Selecione a conta" />
                              </SelectTrigger>
                              <SelectContent>
                                {modalContas.map((c) => (
                                  <SelectItem key={c.value} value={c.value}>
                                    {c.label} {c.sublabel ? `(${c.sublabel})` : ''}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                          {isSelectedCard && (
                            <p className="text-[11px] text-amber-600 font-medium pt-0.5">
                              Conta de cartão não pode ser usada em novas liquidações
                            </p>
                          )}
                        </div>
                      )
                    })()}

                    {/* STEP 3: Observação da liquidação (opcional) com contador ao vivo de caracteres (máx 200) */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label
                          htmlFor="obs_liquidacao"
                          className="text-xs font-medium text-stone-800"
                        >
                          Observação da liquidação (opcional)
                        </Label>
                        <span className="text-[11px] text-stone-500 font-mono">
                          {liquidarObs.length}/200
                        </span>
                      </div>
                      <Textarea
                        id="obs_liquidacao"
                        value={liquidarObs}
                        onChange={(e) => setLiquidarObs(e.target.value.slice(0, 200))}
                        maxLength={200}
                        rows={2}
                        disabled={liquidandoLancamento}
                        placeholder="Adicione uma observação sobre esta liquidação..."
                        className="text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C] resize-none placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                      />
                    </div>

                    {/* Bloco Valor da Liquidação */}
                    {(() => {
                      const origVal = !isNaN(rawVal) ? rawVal : 0
                      const numMulta = parseCurrencyInput(liquidarMulta) ?? 0
                      const numJuros = parseCurrencyInput(liquidarJuros) ?? 0
                      const numOutrasTaxas = parseCurrencyInput(liquidarOutrasTaxas) ?? 0
                      const numDesconto = parseCurrencyInput(liquidarDesconto) ?? 0
                      const numTotal = parseFloat(liquidarValorTotal.replace(',', '.')) || 0

                      const hasNegativeError =
                        numMulta < 0 || numJuros < 0 || numOutrasTaxas < 0 || numDesconto < 0

                      let calculatedTotal = 0
                      let totalError = ''

                      if (liquidarModo === 'taxas') {
                        // Encargos (multa/juros/outras taxas) aumentam o valor pago e desconto diminui.
                        // A base do lote é assinada (débito = negativo), então o delta das taxas
                        // segue o sinal do fluxo: em um pagamento, juros aumentam a magnitude paga.
                        const feeDelta = numMulta + numJuros + numOutrasTaxas - numDesconto
                        const flowSign = origVal < 0 ? -1 : 1
                        calculatedTotal = Math.round((origVal + flowSign * feeDelta) * 100) / 100
                        if (hasNegativeError) {
                          totalError = 'Taxas e desconto não podem ser negativos.'
                        } else if (calculatedTotal < 0) {
                          totalError = isBulk ? '' : 'O total liquidado não pode ser negativo.'
                        }
                      } else {
                        calculatedTotal = Math.round(numTotal * 100) / 100
                        if (numTotal <= 0 && liquidarValorTotal.trim() !== '') {
                          totalError = 'O valor de liquidação deve ser maior que zero.'
                        }
                      }

                      return (
                        <div className="rounded-lg border border-stone-200 bg-stone-50/40 p-3.5 space-y-3">
                          <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wider">
                            Valor da Liquidação
                          </h4>

                          <RadioGroup
                            value={liquidarModo}
                            onValueChange={(v) => {
                              const nextModo = v as 'taxas' | 'total'
                              setLiquidarModo(nextModo)
                              if (nextModo === 'total' && !liquidarValorTotal) {
                                // O total informado é a magnitude paga (valor_liquidacao é
                                // gravado positivo), nunca o fluxo líquido assinado.
                                setLiquidarValorTotal(String(Math.abs(origVal)))
                              }
                            }}
                            className="flex items-center gap-6 pt-0.5"
                            disabled={liquidandoLancamento}
                          >
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem
                                value="taxas"
                                id="modo-taxas"
                                className="text-[#C2410C] focus-visible:ring-[#C2410C]"
                              />
                              <Label
                                htmlFor="modo-taxas"
                                className="text-xs font-medium text-stone-800 cursor-pointer"
                              >
                                Informar taxas
                              </Label>
                            </div>
                            <div className="flex items-center space-x-2">
                              <RadioGroupItem
                                value="total"
                                id="modo-total"
                                className="text-[#C2410C] focus-visible:ring-[#C2410C]"
                              />
                              <Label
                                htmlFor="modo-total"
                                className="text-xs font-medium text-stone-800 cursor-pointer"
                              >
                                Informar total
                              </Label>
                            </div>
                          </RadioGroup>

                          {liquidarModo === 'taxas' ? (
                            <div className="grid grid-cols-2 gap-2.5 pt-1">
                              <div className="space-y-1">
                                <Label
                                  htmlFor="input-multa"
                                  className="text-[11px] font-medium text-stone-700"
                                >
                                  Multa
                                </Label>
                                <Input
                                  id="input-multa"
                                  type="text"
                                  inputMode="numeric"
                                  value={liquidarMulta}
                                  onChange={(e) =>
                                    setLiquidarMulta(digitsToCurrencyString(e.target.value))
                                  }
                                  disabled={liquidandoLancamento}
                                  className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                  placeholder="0,00"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label
                                  htmlFor="input-juros"
                                  className="text-[11px] font-medium text-stone-700"
                                >
                                  Juros
                                </Label>
                                <Input
                                  id="input-juros"
                                  type="text"
                                  inputMode="numeric"
                                  value={liquidarJuros}
                                  onChange={(e) =>
                                    setLiquidarJuros(digitsToCurrencyString(e.target.value))
                                  }
                                  disabled={liquidandoLancamento}
                                  className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                  placeholder="0,00"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label
                                  htmlFor="input-outras-taxas"
                                  className="text-[11px] font-medium text-stone-700"
                                >
                                  Outras taxas
                                </Label>
                                <Input
                                  id="input-outras-taxas"
                                  type="text"
                                  inputMode="numeric"
                                  value={liquidarOutrasTaxas}
                                  onChange={(e) =>
                                    setLiquidarOutrasTaxas(digitsToCurrencyString(e.target.value))
                                  }
                                  disabled={liquidandoLancamento}
                                  className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                  placeholder="0,00"
                                />
                              </div>
                              <div className="space-y-1">
                                <Label
                                  htmlFor="input-desconto"
                                  className="text-[11px] font-medium text-stone-700"
                                >
                                  Desconto
                                </Label>
                                <Input
                                  id="input-desconto"
                                  type="text"
                                  inputMode="numeric"
                                  value={liquidarDesconto}
                                  onChange={(e) =>
                                    setLiquidarDesconto(digitsToCurrencyString(e.target.value))
                                  }
                                  disabled={liquidandoLancamento}
                                  className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                  placeholder="0,00"
                                />
                              </div>
                            </div>
                          ) : (
                            <div className="space-y-1 pt-1">
                              <Label
                                htmlFor="input-valor-liquidacao"
                                className="text-[11px] font-medium text-stone-700"
                              >
                                Valor de Liquidação
                              </Label>
                              <Input
                                id="input-valor-liquidacao"
                                type="number"
                                step="0.01"
                                min="0.01"
                                value={liquidarValorTotal}
                                onChange={(e) => setLiquidarValorTotal(e.target.value)}
                                disabled={liquidandoLancamento}
                                className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                placeholder="0,00"
                              />
                            </div>
                          )}

                          {/* Linha Total (somente leitura) */}
                          <div className="pt-2 border-t border-stone-200 flex items-center justify-between text-xs">
                            <span className="font-semibold text-stone-700">Total</span>
                            <span
                              className={cn(
                                'font-bold text-sm',
                                totalError ? 'text-rose-600' : 'text-stone-900',
                              )}
                            >
                              {formatCurrency(!isNaN(calculatedTotal) ? calculatedTotal : 0)}
                            </span>
                          </div>

                          {totalError && (
                            <p className="text-[11px] text-rose-600 font-medium">{totalError}</p>
                          )}
                        </div>
                      )
                    })()}
                  </div>

                  <DialogFooter className="gap-2 sm:gap-0 pt-4 border-t border-stone-100">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={liquidandoLancamento}
                      onClick={() => {
                        setLiquidarModalOpen(false)
                        setLiquidarTarget(null)
                        setLiquidarBulkTargets(null)
                      }}
                      className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="button"
                      disabled={
                        liquidandoLancamento ||
                        !liquidarDataQuitacao ||
                        !liquidarContaId ||
                        (() => {
                          const sel = rawContasPagamento.find((c) => c.value === liquidarContaId)
                          return (
                            sel?.sublabel === 'Cartao Credito' || sel?.sublabel === 'Cartao Debito'
                          )
                        })() ||
                        rawContasPagamento.length === 0 ||
                        (liquidarModo === 'taxas' &&
                          ((parseCurrencyInput(liquidarMulta) ?? 0) < 0 ||
                            (parseCurrencyInput(liquidarJuros) ?? 0) < 0 ||
                            (parseCurrencyInput(liquidarOutrasTaxas) ?? 0) < 0 ||
                            (parseCurrencyInput(liquidarDesconto) ?? 0) < 0 ||
                            (!isBulk &&
                              (!isNaN(rawVal) ? rawVal : 0) +
                                (parseCurrencyInput(liquidarMulta) ?? 0) +
                                (parseCurrencyInput(liquidarJuros) ?? 0) +
                                (parseCurrencyInput(liquidarOutrasTaxas) ?? 0) -
                                (parseCurrencyInput(liquidarDesconto) ?? 0) <
                                0))) ||
                        (liquidarModo === 'total' &&
                          (parseFloat(liquidarValorTotal) <= 0 ||
                            isNaN(parseFloat(liquidarValorTotal))))
                      }
                      onClick={() => {
                        void handleConfirmLiquidar()
                      }}
                      className="h-11 min-h-[44px] px-5 font-semibold bg-[#C2410C] hover:bg-[#9A3412] text-white gap-2"
                    >
                      {liquidandoLancamento ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Liquidando...</span>
                        </>
                      ) : (
                        <>
                          <Banknote className="w-4 h-4" />
                          <span>Liquidar</span>
                        </>
                      )}
                    </Button>
                  </DialogFooter>
                </div>
              </div>
            )
          })()}
        </DialogContent>
      </Dialog>

      {/* Alerta de Divergência de Conta */}
      <AlertDialog
        open={divergenceAlertOpen}
        onOpenChange={(open) => {
          if (!open && !liquidandoLancamento) {
            setDivergenceAlertOpen(false)
          }
        }}
      >
        <AlertDialogContent className="max-w-md w-full p-6 text-stone-900">
          <AlertDialogHeader className="space-y-2">
            <AlertDialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Atenção
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-stone-600">
              Deseja liquidar em conta diferente do Lançamento? Todos os títulos assumirão a mesma
              conta e data de liquidação.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-4">
            <AlertDialogCancel
              disabled={liquidandoLancamento}
              onClick={() => {
                setDivergenceAlertOpen(false)
              }}
              className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={liquidandoLancamento}
              onClick={() => {
                setDivergenceAlertOpen(false)
                void executeLiquidar()
              }}
              className="h-11 min-h-[44px] px-5 font-semibold bg-[#C2410C] hover:bg-[#9A3412] text-white"
            >
              Liquidar e alterar conta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* MODAL DE EDIÇÃO INLINE COMPARTILHADA (NfeCorrecaoModal) */}
      <NfeCorrecaoModal
        open={correcaoModalOpen}
        onOpenChange={setCorrecaoModalOpen}
        lancamento={correcaoLancamento}
        onSuccess={() => {
          refetch()
          refreshPendingCount()
        }}
      />

      {/* CONFIRMAÇÃO DE DESCONCILIAÇÃO (CONCILIAÇÃO ÓRFÃ) */}
      <AlertDialog
        open={desconciliarConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !desconciliandoId) {
            setDesconciliarConfirmOpen(false)
            setDesconciliarTarget(null)
          }
        }}
      >
        <AlertDialogContent className="max-w-md w-full p-6 text-stone-900">
          <AlertDialogHeader className="space-y-2">
            <AlertDialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Desconciliar lançamento
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-stone-600">
              O vínculo de conciliação será removido e o lançamento voltará para a fila de
              conferência. Nenhum outro campo será alterado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-4">
            <AlertDialogCancel
              disabled={Boolean(desconciliandoId)}
              onClick={() => {
                setDesconciliarConfirmOpen(false)
                setDesconciliarTarget(null)
              }}
              className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={Boolean(desconciliandoId) || !desconciliarTarget}
              onClick={async () => {
                if (!desconciliarTarget) return
                const target = desconciliarTarget
                await handleDesconciliarLancamento(target)
                setDesconciliarConfirmOpen(false)
                setDesconciliarTarget(null)
              }}
              className="h-11 min-h-[44px] px-5 font-semibold bg-amber-600 hover:bg-amber-700 text-white"
            >
              {desconciliandoId ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  <span>Desconciliando...</span>
                </>
              ) : (
                'Confirmar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* CONFIRMAÇÃO DE REJEIÇÃO DE NOTA FISCAL RASCUNHO */}
      <AlertDialog
        open={rejectConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !rejecting) {
            setRejectConfirmOpen(false)
            setRejectTarget(null)
          }
        }}
      >
        <AlertDialogContent className="max-w-md w-full p-6 text-stone-900">
          <AlertDialogHeader className="space-y-2">
            <AlertDialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
              Rejeitar Lançamento
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-stone-600">
              Deseja rejeitar este lançamento? A nota será removida.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-4">
            <AlertDialogCancel
              disabled={rejecting}
              onClick={() => {
                setRejectConfirmOpen(false)
                setRejectTarget(null)
              }}
              className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rejecting || !rejectTarget}
              onClick={async () => {
                if (!rejectTarget) return
                setRejecting(true)
                try {
                  await rejeitarLancamento(rejectTarget.id)
                  toast({
                    title: 'Lançamento rejeitado',
                    description: 'A nota fiscal foi removida com sucesso.',
                  })
                  setRejectConfirmOpen(false)
                  setRejectTarget(null)
                  // Se estava na seleção, desmarca
                  setSelectedIds((prev) => {
                    const next = new Set(prev)
                    next.delete(rejectTarget.id)
                    return next
                  })
                  refetch()
                  refreshPendingCount()
                } catch (err: any) {
                  toast({
                    variant: 'destructive',
                    title: 'Não foi possível rejeitar o lançamento',
                    description: 'Por favor, tente novamente.',
                  })
                } finally {
                  setRejecting(false)
                }
              }}
              className="h-11 min-h-[44px] px-5 font-semibold bg-rose-600 hover:bg-rose-700 text-white"
            >
              {rejecting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  <span>Removendo...</span>
                </>
              ) : (
                'Rejeitar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
