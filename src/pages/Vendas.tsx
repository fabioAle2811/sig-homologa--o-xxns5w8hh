import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  RotateCcw,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
  Search,
  FilterX,
  Store,
  Loader2,
  Inbox,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  X,
  Check,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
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
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/use-debounce'

import { cn } from '@/lib/utils'
import {
  listVendas,
  getVendaSummary,
  listDistinctModalidades,
  createVenda,
  updateVenda,
  deleteVenda,
  reativarVenda,
  toggleVendaValidado,
  bulkValidateVendas,
  bulkDeleteVendas,
  syncLancamentoGranularVenda,
  type Venda,
  type VendaFilters,
  type VendaCanal,
  type VendaFilial,
  type VendaTipoOperacao,
  type VendaDescontoOrigem,
  type VendaInput,
} from '@/services/vendas'
import { listCadastrosByTipo } from '@/services/cadastros'
import { fetchFiliais, type FilialListItem } from '@/services/filiais'
import type { CadastroGeralItem } from '@/types/cadastrosGerais'
import {
  digitsToCurrencyString,
  formatCurrencyValue,
  parseCurrencyInput,
} from '@/lib/mascara-moeda'
import { ModalCombobox } from '@/components/ModalCombobox'
import { MultiSelectFilter } from '@/components/MultiSelectFilter'
import { DateRangeNav } from '@/components/DateRangeNav'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'

const CANAIS: VendaCanal[] = ['Mesa', 'Balcão', 'Delivery', 'Comanda']
const TIPOS_OPERACAO: VendaTipoOperacao[] = ['Venda', 'Outras Receitas']
const ORIGENS_DESCONTO: VendaDescontoOrigem[] = ['IFood', 'Estabelecimento']
const PAGE_SIZE_OPTIONS = [75, 150, 300]

const fmtBRL = (n: number): string =>
  (typeof n === 'number' && !isNaN(n) ? n : 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })

const fmtData = (iso: unknown): string => {
  if (!iso) return '—'
  const str = String(iso).trim().slice(0, 10)
  const parts = str.split('-')
  if (parts.length === 3 && parts[0].length === 4) {
    const [y, m, d] = parts
    return `${d}/${m}/${y.slice(-2)}`
  }
  return str || '—'
}

const getTodayISO = (): string => {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

type SortColumn =
  | 'data'
  | 'hora'
  | 'numero_pedido'
  | 'canal'
  | 'modalidade'
  | 'valor'
  | 'desconto'
  | 'desconto_origem'
  | 'cliente'
  | 'display_id_ifood'

type SortDirection = 'asc' | 'desc'

interface FormVendaState {
  filial: VendaFilial
  data: string
  numero_pedido: string
  id_ped: string
  canal: VendaCanal
  canal_detalhe: string
  origem_pedido: string
  modalidade: string
  tipo_operacao: VendaTipoOperacao
  valor: string
  desconto: string
  desconto_origem: VendaDescontoOrigem | ''
  cliente: string
  bandeira: string
  funcionario: string
  turno: string
  caixa: string
  display_id_ifood: string
  id_ifood: string
  observacao: string
  validado: boolean
}

const initialForm = (defaultFilial: VendaFilial): FormVendaState => ({
  filial: defaultFilial,
  data: getTodayISO(),
  numero_pedido: '',
  id_ped: '',
  canal: 'Mesa',
  canal_detalhe: '',
  origem_pedido: '0',
  modalidade: '',
  tipo_operacao: 'Venda',
  valor: '',
  desconto: '0',
  desconto_origem: '',
  cliente: '',
  bandeira: '',
  funcionario: '',
  turno: '',
  caixa: '',
  display_id_ifood: '',
  id_ifood: '',
  observacao: '',
  validado: false,
})

interface VendasLocalBoundaryProps {
  children: React.ReactNode
  onRetry?: () => void
}

interface VendasLocalBoundaryState {
  hasError: boolean
  error: Error | null
  retryCount: number
}

class VendasClassErrorBoundary extends React.Component<
  VendasLocalBoundaryProps,
  VendasLocalBoundaryState
> {
  constructor(props: VendasLocalBoundaryProps) {
    super(props)
    this.state = { hasError: false, error: null, retryCount: 0 }
  }

  static getDerivedStateFromError(error: Error): Partial<VendasLocalBoundaryState> {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[VendasLocalBoundary] Erro de renderização capturado:', error, errorInfo)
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
            <XCircle className="w-12 h-12 text-destructive" />
            <div className="space-y-2">
              <h2 className="text-lg font-semibold text-foreground">
                Não foi possível exibir as vendas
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
                className="gap-2 bg-primary text-primary-foreground h-11 min-h-[44px] px-5 font-semibold"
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

export default function Vendas() {
  const [boundaryKey, setBoundaryKey] = useState<number>(0)
  return (
    <VendasClassErrorBoundary key={boundaryKey} onRetry={() => setBoundaryKey((k) => k + 1)}>
      <VendasContent />
    </VendasClassErrorBoundary>
  )
}

function VendasContent() {
  const { toast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()

  const [filiaisList, setFiliaisList] = useState<FilialListItem[]>([])
  const [filiaisLoading, setFiliaisLoading] = useState(false)
  const [filiaisMap, setFiliaisMap] = useState<Record<string, string>>({})

  const [vendas, setVendas] = useState<Venda[]>([])
  const [totalItems, setTotalItems] = useState<number>(0)
  const [totalPages, setTotalPages] = useState<number>(0)
  const [summary, setSummary] = useState<{
    totalRegistros: number
    faturamento: number
    descontosIfood: number
    descontosLoja: number
    porCanal: { canal: string; valor: number; qtd: number }[]
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [toggling, setToggling] = useState<string | null>(null)

  // Paginação via URL params
  const [currentPage, setCurrentPage] = useState<number>(() => {
    const p = parseInt(searchParams.get('page') || '1', 10)
    return isNaN(p) || p < 1 ? 1 : p
  })
  const [perPage, setPerPage] = useState<number>(() => {
    const pp = parseInt(searchParams.get('perPage') || '75', 10)
    return PAGE_SIZE_OPTIONS.includes(pp) ? pp : 75
  })

  // Filtros - inicializados a partir de searchParams ou defaults
  const [filial, setFilial] = useState<string[]>(() => {
    const raw = searchParams.get('filial')
    if (raw && raw !== 'todas') {
      const parts = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (parts.length > 0) return parts
    }
    return []
  })

  // Carregar filiais no mount
  useEffect(() => {
    const carregarFiliais = async () => {
      setFiliaisLoading(true)
      try {
        const lista = await fetchFiliais()
        setFiliaisList(lista)
        const map: Record<string, string> = {}
        const validIds = new Set<string>()
        for (const f of lista) {
          if (f.id && f.nome) {
            map[f.id] = f.nome
            validIds.add(f.id)
          }
        }
        setFiliaisMap(map)
        // Se a filial da URL tiver IDs inválidos, limpa para manter seguro
        setFilial((prev) => {
          if (prev.length === 0) return prev
          const filtered = prev.filter((id) => validIds.has(id))
          return filtered
        })
      } catch (err) {
        console.error('[vendas] erro ao carregar filiais:', err)
        toast({
          title: 'Não foi possível carregar as filiais.',
          variant: 'destructive',
        })
      } finally {
        setFiliaisLoading(false)
      }
    }
    void carregarFiliais()
  }, [toast])
  const [canal, setCanal] = useState<string[]>(() => {
    const raw = searchParams.get('canal')
    if (raw && raw !== 'todos') {
      const parts = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (parts.length > 0) return parts
    }
    return []
  })
  // Período default: hoje-7 a hoje+7 (timezone local, YYYY-MM-DD), só quando a URL não traz params de data
  const temParamData = Boolean(searchParams.get('dataDe') || searchParams.get('dataAte'))
  const dataDeDefault = (() => {
    const raw = searchParams.get('dataDe')
    if (raw) return raw
    if (temParamData) return ''
    const d = new Date()
    d.setDate(d.getDate() - 7)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  })()
  const dataAteDefault = (() => {
    const raw = searchParams.get('dataAte')
    if (raw) return raw
    if (temParamData) return ''
    const d = new Date()
    d.setDate(d.getDate() + 7)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  })()
  const [dataDe, setDataDe] = useState<string>(() => dataDeDefault)
  const [dataAte, setDataAte] = useState<string>(() => dataAteDefault)
  const [statusFilter, setStatusFilter] = useState<string>(() => {
    const s = searchParams.get('status') || 'todos'
    return ['todos', 'conciliado', 'nao_conciliado'].includes(s) ? s : 'todos'
  })
  const [mostrarInativas, setMostrarInativas] = useState<boolean>(
    () => searchParams.get('inativas') === '1',
  )
  const [modalidadeFilter, setModalidadeFilter] = useState<string[]>(() => {
    const raw = searchParams.get('modalidade')
    if (raw && raw !== 'todas') {
      const parts = raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      if (parts.length > 0) return parts
    }
    return []
  })
  const [origemDescFilter, setOrigemDescFilter] = useState<string>(() => {
    const o = searchParams.get('origem_desc') || 'todas'
    return o === 'todas' || ORIGENS_DESCONTO.includes(o as VendaDescontoOrigem) ? o : 'todas'
  })

  // Opções dinâmicas de Modalidade via background fetch
  const [distinctModalidades, setDistinctModalidades] = useState<string[]>([])
  const [modalidadesLoading, setModalidadesLoading] = useState(false)

  // Opções dinâmicas de Canal via coleção cadastros (tipo=canal, ativo=true)
  const [canalOptions, setCanalOptions] = useState<string[]>([...CANAIS])
  const [canaisLoading, setCanaisLoading] = useState(false)

  // Filtros textuais com debounce de 300ms
  const [clienteInput, setClienteInput] = useState<string>(() => searchParams.get('cliente') || '')
  const debouncedCliente = useDebounce(clienteInput, 300)

  const [numPedidoInput, setNumPedidoInput] = useState<string>(
    () => searchParams.get('pedido') || '',
  )
  const debouncedNumPedido = useDebounce(numPedidoInput, 300)

  // Filtros de valor (faixa R$)
  const [valorDeInput, setValorDeInput] = useState<string>(() => searchParams.get('valorDe') || '')
  const [valorAteInput, setValorAteInput] = useState<string>(
    () => searchParams.get('valorAte') || '',
  )
  const debouncedValorDe = useDebounce(valorDeInput, 300)
  const debouncedValorAte = useDebounce(valorAteInput, 300)

  // Ordenação dinâmica
  const VALID_SORT_COLUMNS: SortColumn[] = [
    'data',
    'numero_pedido',
    'canal',
    'modalidade',
    'valor',
    'desconto',
    'desconto_origem',
    'cliente',
    'display_id_ifood',
  ]
  const [sortColumn, setSortColumn] = useState<SortColumn | null>(() => {
    const s = searchParams.get('sortCol') as SortColumn | null
    return s && VALID_SORT_COLUMNS.includes(s) ? s : null
  })
  const [sortDirection, setSortDirection] = useState<SortDirection>(() => {
    const d = searchParams.get('sortDir')
    return d === 'desc' ? 'desc' : 'asc'
  })

  // Modais de Criação e Edição
  const [createOpen, setCreateOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [editingVenda, setEditingVenda] = useState<Venda | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Opções dinâmicas de Cadastros para os modais
  const [cadastrosLoading, setCadastrosLoading] = useState(false)
  const [tipoOperacaoOptions, setTipoOperacaoOptions] = useState<CadastroGeralItem[]>([])
  const [modalidadeOptions, setModalidadeOptions] = useState<CadastroGeralItem[]>([])
  const [bandeiraOptions, setBandeiraOptions] = useState<CadastroGeralItem[]>([])

  // Estado do formulário compartilhado
  const [formData, setFormData] = useState<FormVendaState>(() =>
    initialForm((filial[0] || 'Santo Disco') as VendaFilial),
  )
  const [formErrors, setFormErrors] = useState<Record<string, string>>({})

  // Diálogo de Exclusão
  const [deletingVenda, setDeletingVenda] = useState<Venda | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Estado de seleção em massa (local Set de IDs internos)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkValidating, setBulkValidating] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false)

  // Opções de modalidade: recarregam só quando período ou filial mudam (não a cada filtro).
  // Não bloqueiam a tabela; respostas antigas são descartadas via contador de requisição.
  const filialKey = filial.join(',')
  const modalidadesReqRef = useRef(0)
  const carregarModalidades = useCallback(async () => {
    const reqId = ++modalidadesReqRef.current
    setModalidadesLoading(true)
    try {
      const filialIds = filialKey ? filialKey.split(',') : []
      const mods = await listDistinctModalidades(filialIds, dataDe, dataAte)
      if (reqId !== modalidadesReqRef.current) return
      setDistinctModalidades(mods)
    } catch (err) {
      if (reqId !== modalidadesReqRef.current) return
      console.error('[vendas] erro ao carregar opções de modalidade', err)
      setDistinctModalidades([])
      toast({
        title: 'Não foi possível carregar as modalidades',
        variant: 'destructive',
        action: (
          <Button variant="outline" size="sm" onClick={() => void carregarModalidades()}>
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      if (reqId === modalidadesReqRef.current) setModalidadesLoading(false)
    }
  }, [filialKey, dataDe, dataAte, toast])

  useEffect(() => {
    void carregarModalidades()
  }, [carregarModalidades])

  // Carregar opções de canal da coleção cadastros (tipo=canal, ativo=true) quando filial muda
  const carregarCanais = useCallback(async () => {
    setCanaisLoading(true)
    try {
      const items = await listCadastrosByTipo('canal')
      const nomes = Array.isArray(items)
        ? items.map((it) => (typeof it.nome === 'string' ? it.nome.trim() : '')).filter(Boolean)
        : []
      const unique = Array.from(new Set(nomes))
      setCanalOptions(unique.length > 0 ? unique : [...CANAIS])
    } catch (err) {
      console.warn('Erro ao carregar canais de cadastros, mantendo fallback gracioso:', err)
      toast({
        title: 'Não foi possível carregar os canais',
        variant: 'destructive',
        action: (
          <Button variant="outline" size="sm" onClick={() => void carregarCanais()}>
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setCanaisLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void carregarCanais()
  }, [carregarCanais])

  // Limpar seleção ao alterar filtros, perPage ou ordenação
  const handleFilialChange = (newFiliais: string[]) => {
    if (!newFiliais || newFiliais.length === 0) return
    setSelectedIds(new Set())
    setFilial(newFiliais)
    setCurrentPage(1)
  }
  const handleCanalChange = (newCanais: string[]) => {
    setSelectedIds(new Set())
    setCanal(newCanais)
    setCurrentPage(1)
  }
  const handleDataDeChange = (val: string) => {
    setSelectedIds(new Set())
    setDataDe(val)
    if (val && dataAte && dataAte < val) {
      setDataAte(val)
    }
    setCurrentPage(1)
  }
  const handleDataAteChange = (val: string) => {
    setSelectedIds(new Set())
    setDataAte(val)
    if (val && dataDe && dataDe > val) {
      setDataDe(val)
    }
    setCurrentPage(1)
  }
  const handleStatusChange = (val: string) => {
    setSelectedIds(new Set())
    setStatusFilter(val)
    setCurrentPage(1)
  }
  const handleMostrarInativasChange = (val: boolean) => {
    setSelectedIds(new Set())
    setMostrarInativas(val)
    setCurrentPage(1)
  }
  const handleModalidadeChange = (newModalidades: string[]) => {
    setSelectedIds(new Set())
    setModalidadeFilter(newModalidades)
    setCurrentPage(1)
  }
  const handleOrigemDescChange = (val: string) => {
    setSelectedIds(new Set())
    setOrigemDescFilter(val)
    setCurrentPage(1)
  }
  const handleClienteInputChange = (val: string) => {
    setSelectedIds(new Set())
    setClienteInput(val)
    setCurrentPage(1)
  }
  const handleNumPedidoInputChange = (val: string) => {
    setSelectedIds(new Set())
    setNumPedidoInput(val)
    setCurrentPage(1)
  }
  const handleValorDeInputChange = (val: string) => {
    setSelectedIds(new Set())
    setValorDeInput(val)
    setCurrentPage(1)
  }
  const handleValorAteInputChange = (val: string) => {
    setSelectedIds(new Set())
    setValorAteInput(val)
    setCurrentPage(1)
  }
  const handlePerPageChange = (val: string) => {
    const num = parseInt(val, 10)
    if (PAGE_SIZE_OPTIONS.includes(num)) {
      setSelectedIds(new Set())
      setPerPage(num)
      setCurrentPage(1)
    }
  }

  // Sincronizar URL params
  useEffect(() => {
    const p = new URLSearchParams()
    if (currentPage > 1) p.set('page', String(currentPage))
    if (perPage !== 75) p.set('perPage', String(perPage))
    if (filial.length > 0) {
      p.set('filial', filial.join(','))
    }
    if (canal.length > 0) {
      p.set('canal', canal.join(','))
    }
    if (dataDe) p.set('dataDe', dataDe)
    if (dataAte) p.set('dataAte', dataAte)
    if (statusFilter && statusFilter !== 'todos') p.set('status', statusFilter)
    if (mostrarInativas) p.set('inativas', '1')
    if (modalidadeFilter.length > 0) {
      p.set('modalidade', modalidadeFilter.join(','))
    }
    if (origemDescFilter && origemDescFilter !== 'todas') p.set('origem_desc', origemDescFilter)
    if (debouncedCliente) p.set('cliente', debouncedCliente)
    if (debouncedNumPedido) p.set('pedido', debouncedNumPedido)
    if (debouncedValorDe) p.set('valorDe', debouncedValorDe)
    if (debouncedValorAte) p.set('valorAte', debouncedValorAte)
    if (sortColumn) {
      p.set('sortCol', sortColumn)
      p.set('sortDir', sortDirection)
    }
    setSearchParams(p, { replace: true })
  }, [
    currentPage,
    perPage,
    filial,
    canal,
    dataDe,
    dataAte,
    statusFilter,
    mostrarInativas,
    modalidadeFilter,
    origemDescFilter,
    debouncedCliente,
    debouncedNumPedido,
    debouncedValorDe,
    debouncedValorAte,
    sortColumn,
    sortDirection,
    setSearchParams,
  ])

  // Parse numérico de valor para filtro
  const parseVal = (str: string): number | undefined => {
    if (typeof str !== 'string' || !str.trim()) return undefined
    const clean = str
      .replace(/[^\d,.-]/g, '')
      .replace(/\./g, '')
      .replace(',', '.')
    const n = parseFloat(clean)
    return isNaN(n) ? undefined : n
  }

  // String de ordenação para o backend
  const backendSort = useMemo(() => {
    if (!sortColumn) return '-data,-created'
    const prefix = sortDirection === 'desc' ? '-' : ''
    return `${prefix}${sortColumn}`
  }, [sortColumn, sortDirection])

  // Objeto de filtros ativo (sem page/perPage para permitir reuso no summary)
  const baseFilters = useMemo<VendaFilters>(() => {
    const f: VendaFilters = { filial }
    if (canal.length > 0) f.canal = canal
    if (dataDe) f.dataDe = dataDe
    if (dataAte) f.dataAte = dataAte
    if (statusFilter === 'conciliado') f.validado = true
    if (statusFilter === 'nao_conciliado') f.validado = false
    // lixeira: ver só inativas; senão só ativas (default do service é só ativas)
    f.incluir_inativas = mostrarInativas ? true : false
    if (modalidadeFilter.length > 0) f.modalidade = modalidadeFilter
    if (origemDescFilter && origemDescFilter !== 'todas') {
      f.desconto_origem = origemDescFilter as VendaDescontoOrigem
    }
    const safeCli = typeof debouncedCliente === 'string' ? debouncedCliente.trim() : ''
    if (safeCli) f.cliente = safeCli
    const safePed = typeof debouncedNumPedido === 'string' ? debouncedNumPedido.trim() : ''
    if (safePed) f.numero_pedido = safePed

    const vDe = parseVal(debouncedValorDe)
    if (vDe !== undefined) f.valorDe = vDe
    const vAte = parseVal(debouncedValorAte)
    if (vAte !== undefined) f.valorAte = vAte

    f.sort = backendSort
    return f
  }, [
    filial,
    canal,
    dataDe,
    dataAte,
    statusFilter,
    mostrarInativas,
    modalidadeFilter,
    origemDescFilter,
    debouncedCliente,
    debouncedNumPedido,
    debouncedValorDe,
    debouncedValorAte,
    backendSort,
  ])

  const carregar = useCallback(async () => {
    setLoading(true)
    try {
      const pageFilters: VendaFilters = {
        ...baseFilters,
        page: currentPage,
        perPage,
      }
      const [listResult, sum] = await Promise.all([
        listVendas(pageFilters),
        getVendaSummary(baseFilters),
      ])

      const recs = Array.isArray(listResult?.records) ? listResult.records : []
      const tot =
        typeof listResult?.totalItems === 'number' && !isNaN(listResult.totalItems)
          ? listResult.totalItems
          : 0
      const pages =
        typeof listResult?.totalPages === 'number' && !isNaN(listResult.totalPages)
          ? listResult.totalPages
          : 0

      setVendas(recs)
      setTotalItems(tot)
      setTotalPages(pages)
      // A seleção persiste entre refetches da mesma página (re-seleciona apenas os que ainda estão presentes)
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev
        const newSet = new Set<string>()
        for (const item of recs) {
          if (item?.id && prev.has(String(item.id))) {
            newSet.add(String(item.id))
          }
        }
        return newSet
      })
      setSummary(
        sum && typeof sum === 'object'
          ? {
              totalRegistros: Number(sum.totalRegistros || 0),
              faturamento: Number(sum.faturamento || 0),
              descontosIfood: Number(sum.descontosIfood || 0),
              descontosLoja: Number(sum.descontosLoja || 0),
              porCanal: Array.isArray(sum.porCanal)
                ? sum.porCanal.filter((c) => c && typeof c === 'object')
                : [],
            }
          : null,
      )
    } catch (err) {
      console.error('Erro ao carregar vendas', err)
      toast({
        title: 'Erro ao carregar vendas',
        description: 'Não foi possível carregar os dados. Clique para tentar novamente.',
        variant: 'destructive',
        action: (
          <Button variant="outline" size="sm" onClick={() => carregar()}>
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setLoading(false)
    }
  }, [baseFilters, currentPage, perPage, toast])

  useEffect(() => {
    carregar()
  }, [carregar])

  const handleToggleValidado = async (v: Venda) => {
    if (!v || !v.id) return
    const idStr = String(v.id)
    setToggling(idStr)
    try {
      const isCurrentlyValidado = Boolean(v.validado)
      await toggleVendaValidado(idStr, isCurrentlyValidado)
      setVendas((prev) =>
        prev.map((x) =>
          x && String(x.id) === idStr ? { ...x, validado: !isCurrentlyValidado } : x,
        ),
      )
      toast({
        title: !isCurrentlyValidado
          ? 'Pedido marcado como conciliado'
          : 'Pedido marcado como não conciliado',
      })
    } catch (err) {
      console.error('Erro ao alternar validação', err)
      toast({
        title: 'Erro ao alternar validação',
        description: 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setToggling(null)
    }
  }

  // Ordenação de colunas (limpa seleção conforme requisito)
  const handleSort = (col: SortColumn) => {
    setSelectedIds(new Set())
    setCurrentPage(1)
    if (sortColumn === col) {
      if (sortDirection === 'asc') {
        setSortDirection('desc')
      } else {
        setSortColumn(null)
        setSortDirection('asc')
      }
    } else {
      setSortColumn(col)
      setSortDirection('asc')
    }
  }

  const renderSortIndicator = (col: SortColumn) => {
    if (sortColumn !== col) {
      return <ArrowUpDown className="w-3.5 h-3.5 ml-1 text-muted-foreground/40 inline-block" />
    }
    return sortDirection === 'asc' ? (
      <ArrowUp className="w-3.5 h-3.5 ml-1 text-primary inline-block font-bold" />
    ) : (
      <ArrowDown className="w-3.5 h-3.5 ml-1 text-primary inline-block font-bold" />
    )
  }

  // Verifica se há filtros além dos padrões
  const hasActiveFilters = useMemo(() => {
    return (
      filial.length > 0 ||
      canal.length > 0 ||
      Boolean(dataDe) ||
      Boolean(dataAte) ||
      (Boolean(statusFilter) && statusFilter !== 'todos') ||
      mostrarInativas ||
      modalidadeFilter.length > 0 ||
      (Boolean(origemDescFilter) && origemDescFilter !== 'todas') ||
      Boolean(typeof clienteInput === 'string' && clienteInput.trim()) ||
      Boolean(typeof numPedidoInput === 'string' && numPedidoInput.trim()) ||
      Boolean(typeof valorDeInput === 'string' && valorDeInput.trim()) ||
      Boolean(typeof valorAteInput === 'string' && valorAteInput.trim())
    )
  }, [
    filial,
    canal,
    dataDe,
    dataAte,
    statusFilter,
    mostrarInativas,
    modalidadeFilter,
    origemDescFilter,
    clienteInput,
    numPedidoInput,
    valorDeInput,
    valorAteInput,
  ])

  const handleClearFilters = () => {
    setSelectedIds(new Set())
    setCanal([])
    setDataDe('')
    setDataAte('')
    setStatusFilter('todos')
    setMostrarInativas(false)
    setModalidadeFilter([])
    setOrigemDescFilter('todas')
    setClienteInput('')
    setNumPedidoInput('')
    setValorDeInput('')
    setValorAteInput('')
    setCurrentPage(1)
  }

  // Carregar opções de Cadastros a cada abertura de modal
  const carregarOpcoesCadastros = useCallback(
    async (context?: { isCreate?: boolean; currentVal?: string }) => {
      setCadastrosLoading(true)
      try {
        const [tipos, mods, bands] = await Promise.all([
          listCadastrosByTipo('tipo_operacao'),
          listCadastrosByTipo('modalidade'),
          listCadastrosByTipo('bandeira'),
        ])
        setTipoOperacaoOptions(Array.isArray(tipos) ? tipos : [])
        setModalidadeOptions(Array.isArray(mods) ? mods : [])
        setBandeiraOptions(Array.isArray(bands) ? bands : [])

        // Se estiver no modal de criação e tipo_operacao ainda não foi customizado
        if (context?.isCreate) {
          const defaultOpt = tipos.find((t) => t.nome.toLowerCase() === 'venda') || tipos[0]
          if (defaultOpt) {
            setFormData((prev) => ({
              ...prev,
              tipo_operacao: defaultOpt.nome as VendaTipoOperacao,
            }))
          }
        }
      } catch (err) {
        console.error('Erro ao carregar opções de cadastro:', err)
        toast({
          title: 'Não foi possível carregar as opções de cadastro',
          variant: 'destructive',
          action: (
            <button
              type="button"
              onClick={() => void carregarOpcoesCadastros(context)}
              className="text-xs font-semibold underline text-white hover:text-white/80 shrink-0 px-2 py-1 rounded bg-white/20 hover:bg-white/30 transition-colors"
            >
              Tentar novamente
            </button>
          ),
        })
      } finally {
        setCadastrosLoading(false)
      }
    },
    [toast],
  )

  // Abrir Modal de Criação
  const handleOpenCreate = () => {
    const firstFilial = filial[0]
    const curFilial = (firstFilial || (filiaisList[0]?.id ?? 'Santo Disco')) as VendaFilial
    const initial = initialForm(curFilial)
    initial.valor = ''
    initial.desconto = ''
    setFormData(initial)
    setFormErrors({})
    setCreateOpen(true)
    void carregarOpcoesCadastros({ isCreate: true })
  }

  // Abrir Modal de Edição
  const handleOpenEdit = (v: Venda) => {
    setEditingVenda(v)
    const formattedValor =
      typeof v.valor === 'number' && !isNaN(v.valor)
        ? digitsToCurrencyString(String(Math.round(v.valor * 100)), true)
        : ''
    const formattedDesconto =
      typeof v.desconto === 'number' && !isNaN(v.desconto) && v.desconto > 0
        ? digitsToCurrencyString(String(Math.round(v.desconto * 100)), true)
        : ''

    setFormData({
      filial: v.filial,
      data: v.data || getTodayISO(),
      numero_pedido: v.numero_pedido || '',
      id_ped: v.id_ped || '',
      canal: v.canal,
      canal_detalhe: v.canal_detalhe || '',
      origem_pedido: String(v.origem_pedido ?? 0),
      modalidade: v.modalidade || '',
      tipo_operacao: v.tipo_operacao || 'Venda',
      valor: formattedValor,
      desconto: formattedDesconto,
      desconto_origem: v.desconto_origem || '',
      cliente: v.cliente || '',
      bandeira: v.bandeira || '',
      funcionario: v.funcionario || '',
      turno: v.turno || '',
      caixa: v.caixa || '',
      display_id_ifood: v.display_id_ifood || '',
      id_ifood: v.id_ifood || '',
      observacao: v.observacao || '',
      validado: Boolean(v.validado),
    })
    setFormErrors({})
    setEditOpen(true)
    void carregarOpcoesCadastros({ isCreate: false })
  }

  // Handlers com máscara de moeda BRL (digitsToCurrencyString com prefixo R$)
  const handleValorChange = (raw: string) => {
    const masked = digitsToCurrencyString(raw, true)
    setFormData((prev) => ({ ...prev, valor: masked }))
    if (formErrors.valor) {
      setFormErrors((prev) => {
        const next = { ...prev }
        delete next.valor
        return next
      })
    }
  }

  const handleValorBlur = () => {
    const parsed = parseCurrencyInput(formData.valor)
    if (parsed == null) {
      setFormData((prev) => ({ ...prev, valor: '' }))
    } else {
      const normalized = digitsToCurrencyString(String(Math.round(parsed * 100)), true)
      setFormData((prev) => ({ ...prev, valor: normalized }))
    }
  }

  const handleDescontoChange = (raw: string) => {
    const digitsOnly = (raw || '').replace(/\D/g, '')
    if (!digitsOnly) {
      setFormData((prev) => ({ ...prev, desconto: '' }))
    } else {
      const masked = digitsToCurrencyString(raw, true)
      setFormData((prev) => ({ ...prev, desconto: masked }))
    }
    if (formErrors.desconto) {
      setFormErrors((prev) => {
        const next = { ...prev }
        delete next.desconto
        return next
      })
    }
  }

  const handleDescontoBlur = () => {
    if (!formData.desconto.trim()) {
      setFormData((prev) => ({ ...prev, desconto: '' }))
      return
    }
    const parsed = parseCurrencyInput(formData.desconto)
    if (parsed == null) {
      setFormData((prev) => ({ ...prev, desconto: '' }))
    } else {
      const normalized = digitsToCurrencyString(String(Math.round(parsed * 100)), true)
      setFormData((prev) => ({ ...prev, desconto: normalized }))
    }
  }

  // Validação do formulário
  const validateForm = (): boolean => {
    const errs: Record<string, string> = {}
    if (!formData.filial) errs.filial = 'Filial é obrigatória.'
    if (!formData.data) errs.data = 'Data é obrigatória.'
    if (!formData.canal) errs.canal = 'Canal é obrigatório.'
    if (!formData.tipo_operacao) errs.tipo_operacao = 'Tipo de operação é obrigatório.'

    const parsedVal = parseCurrencyInput(formData.valor)
    if (formData.valor.trim() === '' || parsedVal == null || parsedVal < 0) {
      errs.valor = 'Valor deve ser um número maior ou igual a 0.'
    }

    if (formData.desconto.trim() !== '') {
      const parsedDesc = parseCurrencyInput(formData.desconto)
      if (parsedDesc == null || parsedDesc < 0) {
        errs.desconto = 'Desconto deve ser maior ou igual a 0.'
      }
    }

    setFormErrors(errs)
    return Object.keys(errs).length === 0
  }

  // Submit Criar
  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validateForm()) return

    setSubmitting(true)
    try {
      const parsedVal = parseCurrencyInput(formData.valor) ?? 0
      const parsedDesc = formData.desconto.trim() ? parseCurrencyInput(formData.desconto) : null
      const origPed = parseInt(formData.origem_pedido, 10) || 0

      const input: VendaInput = {
        filial: formData.filial,
        data: formData.data,
        numero_pedido: formData.numero_pedido.trim(),
        id_ped: formData.id_ped.trim(),
        canal: formData.canal,
        canal_detalhe: formData.canal_detalhe.trim(),
        origem_pedido: origPed,
        modalidade: formData.modalidade.trim(),
        tipo_operacao: formData.tipo_operacao,
        valor: parsedVal,
        desconto: parsedDesc,
        desconto_origem: formData.desconto_origem || '',
        cliente: formData.cliente.trim(),
        bandeira: formData.bandeira.trim(),
        funcionario: formData.funcionario.trim(),
        turno: formData.turno.trim(),
        caixa: formData.caixa.trim(),
        display_id_ifood: formData.display_id_ifood.trim(),
        id_ifood: formData.id_ifood.trim(),
        observacao: formData.observacao.trim(),
        validado: formData.validado,
      }

      await createVenda(input)
      setCreateOpen(false)
      setSelectedIds(new Set())
      toast({ title: 'Pedido criado com sucesso' })
      setCurrentPage(1)
      carregar()
    } catch (err: unknown) {
      console.error('Erro ao criar venda:', err)
      const errStr = String(
        (err as { message?: string })?.message ||
          (err as { data?: { message?: string } })?.data?.message ||
          '',
      ).toLowerCase()
      if (
        errStr.includes('unique') ||
        errStr.includes('idx_vendas_lote_pedido_modalidade') ||
        errStr.includes('constraint')
      ) {
        toast({
          title: 'Já existe um pedido com este número para este lote e modalidade',
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Erro ao criar pedido',
          description: 'Verifique os dados e tente novamente.',
          variant: 'destructive',
        })
      }
    } finally {
      setSubmitting(false)
    }
  }

  // Submit Editar
  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingVenda || !validateForm()) return

    setSubmitting(true)
    try {
      const parsedVal = parseCurrencyInput(formData.valor) ?? 0
      const parsedDesc = formData.desconto.trim() ? parseCurrencyInput(formData.desconto) : null
      const origPed = parseInt(formData.origem_pedido, 10) || 0

      const input: Partial<VendaInput> = {
        filial: formData.filial,
        data: formData.data,
        numero_pedido: formData.numero_pedido.trim(),
        id_ped: formData.id_ped.trim(),
        canal: formData.canal,
        canal_detalhe: formData.canal_detalhe.trim(),
        origem_pedido: origPed,
        modalidade: formData.modalidade.trim(),
        tipo_operacao: formData.tipo_operacao,
        valor: parsedVal,
        desconto: parsedDesc,
        desconto_origem: formData.desconto_origem || '',
        cliente: formData.cliente.trim(),
        bandeira: formData.bandeira.trim(),
        funcionario: formData.funcionario.trim(),
        turno: formData.turno.trim(),
        caixa: formData.caixa.trim(),
        display_id_ifood: formData.display_id_ifood.trim(),
        id_ifood: formData.id_ifood.trim(),
        observacao: formData.observacao.trim(),
        validado: formData.validado,
      }

      await updateVenda(editingVenda.id, input)

      // Sincroniza in place os lançamentos de receita correspondentes.
      // ESCOPO OBRIGATÓRIO (fix 07/12/2026): sem filial+data a função buscava só
      // por `documento` e sobrescrevia os lançamentos do MESMO número de pedido
      // em TODOS os dias (o R58-010 existia em 10 dias de 2026).
      const pedidoDoc =
        input.numero_pedido !== undefined ? input.numero_pedido : editingVenda.numero_pedido
      if (pedidoDoc && parsedVal !== undefined) {
        try {
          const syncRes = await syncLancamentoGranularVenda(pedidoDoc, parsedVal, {
            filial: String(input.filial ?? editingVenda.filial ?? ''),
            data: String(input.data ?? editingVenda.data ?? ''),
            desconto: Number(parsedDesc ?? editingVenda.desconto ?? 0),
            modalidade: String(input.modalidade ?? editingVenda.modalidade ?? ''),
            cliente: String(input.cliente ?? editingVenda.cliente ?? ''),
          })
          if (syncRes.bloqueado || syncRes.espelhoBanco === 'blocked') {
            toast({
              title: 'Movimento já conciliado ou liquidado',
              description:
                'O pedido foi atualizado, mas o valor do lançamento correspondente na Conciliação Bancária foi preservado.',
            })
          }
        } catch (syncErr) {
          console.warn('[Vendas] Erro não-bloqueante ao sincronizar lançamento granular:', syncErr)
        }
      }

      setEditOpen(false)
      setEditingVenda(null)
      setSelectedIds(new Set())
      toast({ title: 'Pedido atualizado com sucesso' })
      setCurrentPage(1)
      carregar()
    } catch (err: unknown) {
      console.error('Erro ao atualizar venda:', err)
      const errStr = String(
        (err as { message?: string })?.message ||
          (err as { data?: { message?: string } })?.data?.message ||
          '',
      ).toLowerCase()
      if (
        errStr.includes('unique') ||
        errStr.includes('idx_vendas_lote_pedido_modalidade') ||
        errStr.includes('constraint')
      ) {
        toast({
          title: 'Já existe um pedido com este número para este lote e modalidade',
          variant: 'destructive',
        })
      } else {
        toast({
          title: 'Erro ao atualizar pedido',
          description: obterMensagemErroUnificada(err, 'Verifique os dados e tente novamente.'),
          variant: 'destructive',
        })
      }
    } finally {
      setSubmitting(false)
    }
  }

  // Confirmar Exclusão
  const handleConfirmDelete = async () => {
    if (!deletingVenda) return
    setDeleting(true)
    try {
      await deleteVenda(deletingVenda.id)
      setDeletingVenda(null)
      setSelectedIds(new Set())
      toast({ title: 'Pedido inativado (soft delete)' })
      setCurrentPage(1)
      carregar()
    } catch (err) {
      console.error('Erro ao excluir pedido:', err)
      toast({
        title: 'Erro ao excluir pedido',
        description: 'Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const handleReativar = async (v: Venda) => {
    try {
      await reativarVenda(v.id)
      toast({ title: 'Pedido reativado' })
      carregar()
    } catch (err) {
      console.error('Erro ao reativar pedido:', err)
      toast({ title: 'Erro ao reativar pedido', variant: 'destructive' })
    }
  }

  const kpiCards = useMemo(() => {
    if (!summary) return []
    return [
      { label: 'Faturamento', value: fmtBRL(summary.faturamento) },
      { label: 'Registros', value: String(summary.totalRegistros) },
      { label: 'Desconto iFood', value: fmtBRL(summary.descontosIfood) },
      { label: 'Desconto Loja', value: fmtBRL(summary.descontosLoja) },
      { label: 'Vendas Líquidas', value: fmtBRL(summary.faturamento - summary.descontosLoja) },
    ]
  }, [summary])

  // Handlers de paginação que limpam seleção conforme requisito
  const handlePageChange = (newPage: number) => {
    setSelectedIds(new Set())
    setCurrentPage(newPage)
  }

  // IDs dos registros visíveis na página atual
  const visibleIds = useMemo(() => {
    return vendas
      .map((v) => (v?.id ? String(v.id).trim() : ''))
      .filter((id): id is string => Boolean(id))
  }, [vendas])

  const isAllSelected = useMemo(() => {
    if (visibleIds.length === 0) return false
    return visibleIds.every((id) => selectedIds.has(id))
  }, [visibleIds, selectedIds])

  const isSomeSelected = useMemo(() => {
    if (visibleIds.length === 0) return false
    const count = visibleIds.filter((id) => selectedIds.has(id)).length
    return count > 0 && count < visibleIds.length
  }, [visibleIds, selectedIds])

  const handleToggleSelectOne = useCallback((id: string) => {
    if (!id) return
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

  const handleToggleSelectAll = useCallback(() => {
    if (visibleIds.length === 0) return
    setSelectedIds((prev) => {
      const allSelected = visibleIds.every((id) => prev.has(id))
      const next = new Set(prev)
      if (allSelected) {
        visibleIds.forEach((id) => next.delete(id))
      } else {
        visibleIds.forEach((id) => next.add(id))
      }
      return next
    })
  }, [visibleIds])

  // Totais dos registros selecionados na página atual
  const selectedTotals = useMemo(() => {
    if (selectedIds.size === 0 || vendas.length === 0) {
      return { totalValor: 0, totalDesconto: 0 }
    }
    let totalValor = 0
    let totalDesconto = 0
    for (const v of vendas) {
      if (v?.id && selectedIds.has(String(v.id).trim())) {
        if (typeof v.valor === 'number' && !isNaN(v.valor)) {
          totalValor += v.valor
        }
        if (typeof v.desconto === 'number' && !isNaN(v.desconto)) {
          totalDesconto += v.desconto
        }
      }
    }
    return { totalValor, totalDesconto }
  }, [vendas, selectedIds])

  // Limpar seleção imediatamente sem side effects
  const handleClearSelection = useCallback(() => {
    setSelectedIds(new Set())
  }, [])

  // Ações em lote
  const isBulkBusy = bulkValidating || bulkDeleting || loading

  const handleBulkValidar = async () => {
    if (isBulkBusy || selectedIds.size === 0) return
    const idsToProcess = Array.from(selectedIds)
    setBulkValidating(true)
    try {
      const result = await bulkValidateVendas(idsToProcess)
      if (result.successCount === result.total) {
        toast({
          title: 'Pedidos validados com sucesso',
          description:
            result.total === 1
              ? '1 pedido foi validado.'
              : `${result.total} pedidos foram validados.`,
        })
      } else if (result.successCount > 0) {
        toast({
          variant: 'destructive',
          title: 'Validação parcial',
          description: `${result.successCount} de ${result.total} pedidos validados.`,
        })
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao validar pedidos',
          description: 'Nenhum dos pedidos selecionados pôde ser validado.',
        })
      }
      handleClearSelection()
      await carregar()
    } catch (err) {
      console.error('Erro na validação em lote:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao validar pedidos',
        description: 'Tente novamente.',
      })
    } finally {
      setBulkValidating(false)
    }
  }

  const handleOpenBulkDeleteDialog = () => {
    if (isBulkBusy || selectedIds.size === 0) return
    setBulkDeleteConfirmOpen(true)
  }

  const handleConfirmBulkDelete = async () => {
    if (selectedIds.size === 0) {
      setBulkDeleteConfirmOpen(false)
      return
    }
    const idsToDelete = Array.from(selectedIds)
    setBulkDeleting(true)
    try {
      const result = await bulkDeleteVendas(idsToDelete)
      if (result.successCount === result.total) {
        toast({
          title: 'Pedidos excluídos com sucesso',
          description:
            result.total === 1
              ? '1 pedido foi excluído.'
              : `${result.total} pedidos foram excluídos.`,
        })
      } else if (result.successCount > 0) {
        toast({
          variant: 'destructive',
          title: 'Exclusão parcial',
          description: `${result.successCount} de ${result.total} pedidos excluídos.`,
        })
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao excluir pedidos',
          description: 'Não foi possível excluir os pedidos selecionados.',
        })
      }
      handleClearSelection()
      await carregar()
    } catch (err) {
      console.error('Erro na exclusão em lote:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir pedidos',
        description: 'Ocorreu um erro durante a exclusão.',
      })
    } finally {
      setBulkDeleting(false)
      setBulkDeleteConfirmOpen(false)
    }
  }

  // Índices de contagem da paginação
  const firstIndex = totalItems === 0 ? 0 : (currentPage - 1) * perPage + 1
  const lastIndex = Math.min(totalItems, currentPage * perPage)

  return (
    <div className="space-y-3.5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Vendas</h1>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Camada operacional — 1 linha por pagamento (Mogo) com canal e origem do desconto
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={carregar}
            disabled={loading}
            className="min-h-[44px] sm:min-h-[32px] h-8 text-xs"
            aria-label="Atualizar lista de vendas"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>
          <Button
            size="sm"
            onClick={handleOpenCreate}
            disabled={loading}
            className="min-h-[44px] sm:min-h-[32px] h-8 text-xs bg-primary text-primary-foreground font-medium"
            aria-label="Novo pedido"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Plus className="w-3.5 h-3.5 mr-1.5" />
            )}
            Novo pedido
          </Button>
        </div>
      </div>

      {/* FEATURE 16: COMPACT SUMMARY BAR */}
      <div className="bg-white dark:bg-stone-900 rounded-lg border border-stone-200/80 shadow-xs px-3.5 py-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          {/* Quatro estatísticas em linha única com divisores verticais sutis */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-y-2 divide-x-0 sm:divide-x divide-stone-200 dark:divide-stone-800">
            {loading && !summary
              ? Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="px-3 first:pl-0 space-y-1">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="h-5 w-24" />
                  </div>
                ))
              : kpiCards.map((k, idx) => (
                  <div
                    key={k.label}
                    className={`px-3 first:pl-0 ${
                      idx === 2 ? 'sm:border-l border-stone-200 dark:border-stone-800' : ''
                    }`}
                  >
                    <span className="text-[11px] font-medium text-muted-foreground uppercase tracking-wide block">
                      {k.label}
                    </span>
                    <span className="text-base sm:text-lg font-bold text-foreground block truncate">
                      {k.value}
                    </span>
                  </div>
                ))}
          </div>

          {/* Resumo por canal inline condensado */}
          {summary && summary.porCanal && summary.porCanal.length > 0 && (
            <div className="flex items-center gap-1.5 pt-2 lg:pt-0 border-t lg:border-t-0 border-stone-100 dark:border-stone-800 overflow-x-auto pb-1 lg:pb-0 scrollbar-none">
              <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 shrink-0 pr-1">
                <Store className="w-3.5 h-3.5 text-muted-foreground" />
                Canais:
              </span>
              <div className="flex items-center gap-1.5 flex-nowrap shrink-0">
                {summary.porCanal.map((c) => (
                  <div
                    key={c.canal}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-stone-100/80 dark:bg-stone-800/80 border border-stone-200/60 dark:border-stone-700/60 text-xs shrink-0"
                  >
                    <span className="text-[11px] text-muted-foreground font-medium">{c.canal}</span>
                    <span className="font-semibold text-foreground text-xs">{fmtBRL(c.valor)}</span>
                    <span className="text-[10px] text-muted-foreground">({c.qtd})</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FEATURE 17: PROPORTIONAL FILTER BAR */}
      <div className="sticky top-14 lg:top-2 z-20 bg-white/95 dark:bg-stone-900/95 backdrop-blur-sm p-3 rounded-lg border border-stone-200/80 shadow-sm [&_#data-de]:h-8 [&_#data-de]:min-h-[32px] [&_#data-de]:text-xs [&_#data-ate]:h-8 [&_#data-ate]:min-h-[32px] [&_#data-ate]:text-xs [&_.date-nav-btn]:h-8 [&_.date-nav-btn]:min-h-[32px] [&_.date-nav-prev]:w-8 [&_.date-nav-prev]:min-w-[32px] [&_.date-nav-next]:w-8 [&_.date-nav-next]:min-w-[32px] [&_.date-nav-today]:h-8 [&_.date-nav-today]:min-h-[32px] [&_.date-nav-today]:px-2.5 [&_.date-nav-today]:text-xs [&_button[title='Dia anterior']]:h-8 [&_button[title='Dia anterior']]:min-h-[32px] [&_button[title='Dia anterior']]:w-8 [&_button[title='Dia anterior']]:min-w-[32px] [&_button[title='Dia seguinte']]:h-8 [&_button[title='Dia seguinte']]:min-h-[32px] [&_button[title='Dia seguinte']]:w-8 [&_button[title='Dia seguinte']]:min-w-[32px] [&_.date-nav-de-col]:space-y-1 [&_.date-nav-de-col]:w-full [&_.date-nav-de-col]:sm:w-auto [&_.date-nav-de-col_input]:w-full [&_.date-nav-ate-col]:space-y-1 [&_.date-nav-ate-col]:w-full [&_.date-nav-ate-col]:sm:w-auto [&_.date-nav-ate-col_input]:w-full [&_.date-nav-label]:text-[11px] [&_.date-nav-label]:font-medium [&_.date-nav-label]:text-muted-foreground [&_.date-nav-actions-col]:h-auto [&_.date-nav-actions-col]:justify-end [&_.date-nav-actions-wrapper]:h-8 [&_.date-nav-actions-wrapper]:flex [&_.date-nav-actions-wrapper]:items-center">
        <div className="grid grid-cols-1 sm:grid-cols-[130px_130px_auto_130px_130px_130px_140px_140px_minmax(240px,1fr)] items-end gap-x-2.5 gap-y-2.5">
          {/* ================= LINHA 1 ================= */}
          {/* Colunas 1-3: Período (De, Até e Botões de navegação) */}
          <div className="contents sm:[&>.date-nav-de-col]:col-start-1 sm:[&>.date-nav-de-col]:row-start-1 sm:[&>.date-nav-ate-col]:col-start-2 sm:[&>.date-nav-ate-col]:row-start-1 sm:[&>.date-nav-actions-col]:col-start-3 sm:[&>.date-nav-actions-col]:row-start-1">
            <DateRangeNav
              dataDe={dataDe}
              dataAte={dataAte}
              onDeChange={handleDataDeChange}
              onAteChange={handleDataAteChange}
              disabled={loading}
              className="contents"
            />
          </div>

          {/* Coluna 4: Canal */}
          <div className="w-full space-y-1 sm:col-start-4 sm:row-start-1">
            <label className="text-[11px] font-medium text-muted-foreground block">Canal</label>
            <MultiSelectFilter
              label="Canal"
              options={canalOptions}
              value={canal}
              onChange={handleCanalChange}
              loading={canaisLoading}
              disabled={loading}
              placeholder="Todos"
              aria-label="Filtrar por canal"
            />
          </div>

          {/* Coluna 5: Status */}
          <div className="w-full space-y-1 sm:col-start-5 sm:row-start-1">
            <label className="text-[11px] font-medium text-muted-foreground block">Status</label>
            <Select value={statusFilter} onValueChange={handleStatusChange} disabled={loading}>
              <SelectTrigger
                className="h-8 text-xs min-h-[32px] w-full"
                aria-label="Filtrar por status"
              >
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="conciliado">Conciliado</SelectItem>
                <SelectItem value="nao_conciliado">Não conciliado</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Coluna 6: Filial */}
          <div className="w-full space-y-1 sm:col-start-6 sm:row-start-1">
            <label className="text-[11px] font-medium text-muted-foreground block">Filial</label>
            <MultiSelectFilter
              label="Filial"
              options={filiaisList.map((f) => ({ value: f.id, label: f.nome }))}
              value={filial}
              onChange={handleFilialChange}
              required
              disabled={loading || filiaisLoading}
              placeholder="Filial"
              aria-label="Filtrar por filial"
            />
          </div>

          {/* Coluna 7: Modalidade */}
          <div className="w-full space-y-1 sm:col-start-7 sm:row-start-1">
            <label className="text-[11px] font-medium text-muted-foreground block">
              Modalidade
            </label>
            <MultiSelectFilter
              label="Modalidade"
              options={distinctModalidades}
              value={modalidadeFilter}
              onChange={handleModalidadeChange}
              loading={modalidadesLoading}
              disabled={loading}
              placeholder="Todas"
              aria-label="Filtrar por modalidade"
            />
          </div>

          {/* Coluna 8: Origem do desconto */}
          <div className="w-full space-y-1 sm:col-start-8 sm:row-start-1">
            <label className="text-[11px] font-medium text-muted-foreground block">
              Origem do desconto
            </label>
            <Select
              value={origemDescFilter}
              onValueChange={handleOrigemDescChange}
              disabled={loading}
            >
              <SelectTrigger
                className="h-8 text-xs min-h-[32px] w-full"
                aria-label="Filtrar por origem do desconto"
              >
                <SelectValue placeholder="Origem do desconto" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas</SelectItem>
                <SelectItem value="IFood">IFood</SelectItem>
                <SelectItem value="Estabelecimento">Estabelecimento</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Coluna 9: Faixa de Valor (De e Até) */}
          <div className="w-full space-y-1 sm:col-start-9 sm:row-start-1">
            <label className="text-[11px] font-medium text-muted-foreground block">
              Faixa de Valor (R$)
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              <Input
                placeholder="De R$"
                value={valorDeInput}
                onChange={(e) => handleValorDeInputChange(e.target.value)}
                disabled={loading}
                className="h-8 text-xs px-2 min-h-[32px] w-full"
                aria-label="Valor de"
              />
              <Input
                placeholder="Até R$"
                value={valorAteInput}
                onChange={(e) => handleValorAteInputChange(e.target.value)}
                disabled={loading}
                className="h-8 text-xs px-2 min-h-[32px] w-full"
                aria-label="Valor até"
              />
            </div>
          </div>

          {/* ================= LINHA 2 ================= */}
          {/* Colunas 1-3: Cliente (ocupa colunas 1 a 3, terminando na borda direita da seta ChevronRight) */}
          <div className="w-full sm:col-start-1 sm:col-end-4 sm:row-start-2 space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground block">Cliente</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar cliente..."
                value={clienteInput}
                onChange={(e) => handleClienteInputChange(e.target.value)}
                disabled={loading}
                className="pl-8 h-8 text-xs min-h-[32px] w-full"
                aria-label="Buscar cliente"
              />
            </div>
          </div>

          {/* Coluna 4: Nº do pedido (exatamente sob Canal) */}
          <div className="w-full sm:col-start-4 sm:row-start-2 space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground block">
              Nº do pedido
            </label>
            <Input
              placeholder="Ex: 060923"
              value={numPedidoInput}
              onChange={(e) => handleNumPedidoInputChange(e.target.value)}
              disabled={loading}
              className="h-8 text-xs px-2 min-h-[32px] w-full"
              aria-label="Filtrar por número do pedido"
            />
          </div>

          {/* Coluna 5: Inativas (exatamente sob Status) */}
          <div className="w-full sm:col-start-5 sm:row-start-2 space-y-1">
            <label className="text-[11px] font-medium text-transparent block select-none hidden sm:block">
              Inativas
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs h-8 min-h-[32px] px-2 rounded-md border border-stone-200/80 bg-white dark:bg-stone-800 text-muted-foreground hover:text-foreground cursor-pointer select-none w-full">
              <Checkbox
                checked={mostrarInativas}
                onCheckedChange={(v) => handleMostrarInativasChange(Boolean(v))}
                disabled={loading}
                aria-label="Mostrar pedidos inativos"
                className="h-3.5 w-3.5 rounded focus-visible:ring-1 focus-visible:ring-ring shrink-0"
              />
              <span className="text-xs truncate">Inativas (lixeira)</span>
            </label>
          </div>

          {/* Coluna 6: Limpar Filtros (exatamente sob Filial) */}
          {hasActiveFilters && (
            <div className="w-full sm:col-start-6 sm:row-start-2 space-y-1">
              <label className="text-[11px] font-medium text-transparent block select-none hidden sm:block">
                Ações
              </label>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleClearFilters}
                title="Limpar filtros"
                aria-label="Limpar filtros"
                disabled={loading}
                className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground min-h-[32px] gap-1 w-full justify-start sm:justify-center border border-dashed border-stone-200/80 sm:border-transparent hover:border-stone-300"
              >
                <FilterX className="w-3.5 h-3.5" />
                <span className="inline">Limpar</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* 3. Tabela Rolável com Rodapé de Paginação */}
      <Card className="overflow-hidden border border-stone-200/80">
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            {/* `vendas-tabela` (main.css): table-fixed + 13 colunas em %.
                Antes: 10 das 13 colunas SEM largura, 2 com px fixo e conteudo
                livre — a tabela media 1346px num container de 1038 e criava
                308px de rolagem horizontal. O thead usava `bg-stone-50/80`,
                opacidade sobre token que NAO gera classe no CSS (mesma familia
                de bg-muted/40 e bg-muted/60) — por isso o cabecalho aparecia
                transparente com texto cinza. `.grafite-head` fixa tinta+Papel. */}
            <table className="w-full text-[13px] leading-tight vendas-tabela grafite-head">
              <thead>
                <tr className="h-8 border-b border-stone-200/80 select-none font-semibold leading-tight">
                  <th scope="col" className="w-[44px] py-1 px-2 text-center">
                    {/* `min-h-[44px]` aqui FORCAVA 42px em toda linha da tabela
                        (75 linhas = 3.150px de rolagem so por causa do checkbox).
                        O alvo de toque de 44px continua no checkbox pelo padrao
                        do componente; aqui o wrapper nao precisa ditar altura. */}
                    <div className="flex items-center justify-center">
                      <Checkbox
                        checked={isAllSelected ? true : isSomeSelected ? 'indeterminate' : false}
                        onCheckedChange={handleToggleSelectAll}
                        aria-label="Selecionar todos"
                        className="data-[state=checked]:bg-[#C2410C] data-[state=checked]:border-[#C2410C] focus-visible:ring-[#C2410C]"
                      />
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('data')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>Data</span>
                      {renderSortIndicator('data')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('hora')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>Hora</span>
                      {renderSortIndicator('hora')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('numero_pedido')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>Nº Pedido</span>
                      {renderSortIndicator('numero_pedido')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('canal')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>Canal</span>
                      {renderSortIndicator('canal')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('modalidade')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>Modalidade</span>
                      {renderSortIndicator('modalidade')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('valor')}
                    className="text-right font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Valor</span>
                      {renderSortIndicator('valor')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('desconto')}
                    className="text-right font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Desconto</span>
                      {renderSortIndicator('desconto')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('desconto_origem')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>Origem Desc.</span>
                      {renderSortIndicator('desconto_origem')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('cliente')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>Cliente</span>
                      {renderSortIndicator('cliente')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    onClick={() => handleSort('display_id_ifood')}
                    className="text-left font-semibold py-1.5 px-2.5 whitespace-nowrap cursor-pointer hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
                  >
                    <div className="flex items-center gap-1">
                      <span>ID iFood</span>
                      {renderSortIndicator('display_id_ifood')}
                    </div>
                  </th>
                  <th
                    scope="col"
                    className="text-center font-semibold py-1.5 px-2 whitespace-nowrap w-[64px]"
                  >
                    Validar
                  </th>
                  <th
                    scope="col"
                    className="text-center font-semibold py-1.5 px-2 whitespace-nowrap w-[56px]"
                  >
                    Ações
                  </th>
                </tr>
              </thead>
              <tbody className="transition-opacity duration-200">
                {loading ? (
                  // Estado 1: Loading com Skeleton Rows compacto (~36-40px)
                  Array.from({ length: 8 }).map((_, i) => (
                    <tr
                      key={i}
                      className={cn(
                        'border-b border-stone-200/60 dark:border-stone-800/60',
                        i % 2 === 1
                          ? 'bg-[#FAFAFA] dark:bg-stone-900/30'
                          : 'bg-white dark:bg-stone-900',
                      )}
                    >
                      <td className="py-1 px-2 text-center">
                        <Skeleton className="h-4 w-4 mx-auto rounded" />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <Skeleton className="h-3.5 w-14" />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <Skeleton className="h-3.5 w-14" />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <Skeleton className="h-3.5 w-16" />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <Skeleton className="h-4 w-16 rounded-full" />
                      </td>
                      <td className="py-1.5 px-2.5 text-right">
                        <Skeleton className="h-3.5 w-14 ml-auto" />
                      </td>
                      <td className="py-1.5 px-2.5 text-right">
                        <Skeleton className="h-3.5 w-10 ml-auto" />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <Skeleton className="h-4 w-14 rounded-full" />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <Skeleton className="h-3.5 w-28" />
                      </td>
                      <td className="py-1.5 px-2.5">
                        <Skeleton className="h-3.5 w-12" />
                      </td>
                      <td className="py-1 px-2 text-center">
                        <Skeleton className="h-4 w-4 mx-auto rounded-full" />
                      </td>
                      <td className="py-1 px-2 text-center">
                        <Skeleton className="h-4 w-4 mx-auto rounded" />
                      </td>
                    </tr>
                  ))
                ) : vendas.length === 0 ? (
                  // Estado 2: Empty State
                  <tr>
                    <td colSpan={13} className="p-12 text-center">
                      {' '}
                      {mostrarInativas ? (
                        <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                          <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-3">
                            <Trash2 className="w-6 h-6 text-muted-foreground" />
                          </div>
                          <h3 className="font-semibold text-lg mb-1">
                            Nenhum pedido inativo encontrado
                          </h3>
                          <p className="text-sm text-muted-foreground mb-4">
                            Tente ajustar os filtros ou mostrar os pedidos ativos
                          </p>
                          <Button
                            onClick={handleClearFilters}
                            className="min-h-[44px] bg-primary text-primary-foreground"
                            aria-label="Limpar filtros"
                          >
                            <FilterX className="w-4 h-4 mr-2" />
                            Limpar filtros
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-col items-center justify-center max-w-sm mx-auto">
                          <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-3">
                            <Inbox className="w-6 h-6 text-muted-foreground" />
                          </div>
                          <h3 className="font-semibold text-lg mb-1">Nenhum pedido encontrado</h3>
                          <p className="text-sm text-muted-foreground mb-4">
                            Ajuste ou limpe os filtros para visualizar os pedidos
                          </p>
                          {hasActiveFilters ? (
                            <Button
                              variant="outline"
                              onClick={handleClearFilters}
                              className="min-h-[44px]"
                              aria-label="Limpar filtros"
                            >
                              <FilterX className="w-4 h-4 mr-2" />
                              Limpar filtros
                            </Button>
                          ) : (
                            <Button
                              onClick={handleOpenCreate}
                              className="min-h-[44px] bg-primary text-primary-foreground"
                              aria-label="Novo pedido"
                            >
                              <Plus className="w-4 h-4 mr-2" />
                              Novo pedido
                            </Button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                ) : (
                  // Estado 4: Sucesso com lista renderizada no padrão compacto Lançamentos (36-40px total height)
                  vendas.map((v, idx) => {
                    if (!v || typeof v !== 'object') return null
                    const safeId = v.id ? String(v.id) : ''
                    if (!safeId) return null

                    try {
                      const safeNumeroPedido = v.numero_pedido ? String(v.numero_pedido) : ''
                      const safeCanal = v.canal ? String(v.canal) : ''
                      const safeCanalDetalhe = v.canal_detalhe ? String(v.canal_detalhe) : ''
                      const safeModalidade = v.modalidade ? String(v.modalidade) : ''
                      const safeCliente = v.cliente ? String(v.cliente) : ''
                      const safeDisplayIdIfood = v.display_id_ifood
                        ? String(v.display_id_ifood)
                        : v.id_ifood
                          ? String(v.id_ifood)
                          : ''

                      const rawVal = typeof v.valor === 'number' ? v.valor : Number(v.valor || 0)
                      const safeValor = !isNaN(rawVal) ? rawVal : 0

                      const rawDesc =
                        v.desconto !== undefined && v.desconto !== null && String(v.desconto) !== ''
                          ? typeof v.desconto === 'number'
                            ? v.desconto
                            : Number(v.desconto)
                          : undefined
                      const safeDesconto =
                        rawDesc !== undefined && !isNaN(rawDesc) ? rawDesc : undefined

                      const safeDescontoOrigem = v.desconto_origem ? String(v.desconto_origem) : ''
                      const isValidado = v.validado === true
                      const isSelected = selectedIds.has(safeId)

                      return (
                        <tr
                          key={safeId}
                          className={cn(
                            /* Sem altura fixa: a coluna CANAL tem DUAS linhas
                               (canal + detalhe) e o `h-[38px]` era menor que o
                               conteudo, entao a linha media 42px de qualquer
                               forma — o valor so mentia no CSS. O padding das
                               celulas (py-1) + leading-tight definem a altura. */
                            'border-b border-stone-200/60 dark:border-stone-800/60 transition-colors animate-in fade-in duration-200 text-[13px] leading-[1.2]',
                            isSelected
                              ? 'bg-orange-50/50 dark:bg-orange-950/20'
                              : idx % 2 === 1
                                ? 'bg-[#FAFAFA] dark:bg-stone-900/30'
                                : 'bg-white dark:bg-stone-900',
                            'hover:bg-stone-100/70 dark:hover:bg-stone-800/60',
                            v.ativo === false && 'opacity-45 line-through decoration-stone-400/60',
                          )}
                        >
                          <td className="w-[44px] py-1 px-2 text-center align-middle">
                            <div className="flex items-center justify-center">
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={() => handleToggleSelectOne(safeId)}
                                aria-label={`Selecionar pedido ${safeNumeroPedido || safeId}`}
                                className="data-[state=checked]:bg-[#C2410C] data-[state=checked]:border-[#C2410C] focus-visible:ring-[#C2410C]"
                              />
                            </div>
                          </td>
                          <td className="py-1.5 px-2.5 text-left whitespace-nowrap align-middle text-[12px] font-normal text-stone-700 dark:text-stone-300">
                            {fmtData(v.data)}
                          </td>
                          <td className="py-1.5 px-2.5 text-left whitespace-nowrap align-middle text-[12px] font-normal text-stone-500 dark:text-stone-400 tabular-nums">
                            {v.hora || '—'}
                          </td>
                          <td className="py-1 px-2.5 text-left whitespace-nowrap align-middle">
                            <div className="inline-flex items-center gap-1.5 max-w-[170px]">
                              <button
                                type="button"
                                onClick={() => handleOpenEdit(v)}
                                title={
                                  safeNumeroPedido
                                    ? `Pedido nº ${safeNumeroPedido} — Clique para editar`
                                    : 'Clique para editar este pedido'
                                }
                                aria-label={`Editar pedido ${safeNumeroPedido || 'sem número'}`}
                                className="inline-flex items-center font-medium text-[13px] text-[#C2410C]/90 hover:text-[#C2410C] dark:text-orange-400 hover:underline dark:hover:text-orange-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C2410C] rounded py-0.5 px-1 -mx-1 max-w-[120px] truncate"
                              >
                                <span className="truncate">{safeNumeroPedido || '— (sem nº)'}</span>
                              </button>
                              {mostrarInativas && v.ativo === false && (
                                <span
                                  className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-medium bg-stone-100 text-stone-500 border border-stone-200 dark:bg-stone-800 dark:text-stone-400 dark:border-stone-700 shrink-0 leading-none"
                                  title="Pedido inativo"
                                >
                                  Inativo
                                </span>
                              )}
                            </div>
                          </td>
                          <td
                            className="py-1 px-2.5 text-left whitespace-nowrap align-middle max-w-[150px]"
                            title={
                              safeCanalDetalhe
                                ? `${safeCanal || '—'} (${safeCanalDetalhe})`
                                : safeCanal || '—'
                            }
                          >
                            <div className="flex flex-col justify-center leading-tight">
                              <span className="text-[13px] font-normal text-stone-900 dark:text-stone-100 truncate block">
                                {safeCanal || '—'}
                              </span>
                              {safeCanalDetalhe ? (
                                <span className="text-[12px] leading-tight font-normal text-stone-400 dark:text-stone-500 truncate block mt-0.5 mb-0">
                                  {safeCanalDetalhe}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="py-1 px-2.5 text-left whitespace-nowrap align-middle">
                            {safeModalidade ? (
                              <span
                                className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[11px] font-medium bg-stone-100/80 text-stone-600 border border-stone-200/70 dark:bg-stone-800/60 dark:text-stone-300 dark:border-stone-700/60 max-w-[140px] truncate leading-none"
                                title={safeModalidade}
                              >
                                <span className="truncate">{safeModalidade}</span>
                              </span>
                            ) : (
                              <span className="text-[12px] text-muted-foreground">—</span>
                            )}
                          </td>
                          <td
                            className={cn(
                              'py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap align-middle text-[13px] font-normal',
                              safeValor < 0
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : 'text-stone-900 dark:text-stone-100',
                            )}
                          >
                            {fmtBRL(safeValor)}
                          </td>
                          <td
                            className={cn(
                              'py-1.5 px-2.5 text-right tabular-nums whitespace-nowrap align-middle text-[13px]',
                              safeDesconto !== undefined && safeDesconto < 0
                                ? 'text-red-600 dark:text-red-400 font-medium'
                                : safeDesconto !== undefined && safeDesconto > 0
                                  ? 'text-stone-700 dark:text-stone-300 font-normal'
                                  : 'text-muted-foreground',
                            )}
                          >
                            {safeDesconto !== undefined && safeDesconto !== 0
                              ? fmtBRL(safeDesconto)
                              : '—'}
                            {safeDesconto !== undefined &&
                              safeDesconto > 0 &&
                              (Number(v.desconto_ifood || 0) > 0 ||
                                Number(v.desconto_loja || 0) > 0) && (
                                <span
                                  className="ml-1 text-[10px] text-muted-foreground"
                                  title={`Custeio: iFood ${fmtBRL(Number(v.desconto_ifood || 0))} + loja ${fmtBRL(Number(v.desconto_loja || 0))}`}
                                >
                                  ({fmtBRL(Number(v.desconto_ifood || 0))} iFood /{' '}
                                  {fmtBRL(Number(v.desconto_loja || 0))} loja)
                                </span>
                              )}
                          </td>
                          <td className="py-1 px-2.5 text-left whitespace-nowrap align-middle">
                            {safeDescontoOrigem === 'IFood' ? (
                              <span
                                className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[11px] font-medium bg-amber-50/70 text-amber-700 border border-amber-200/60 dark:bg-amber-950/30 dark:text-amber-300/90 dark:border-amber-800/40 leading-none"
                                title="IFood (origem da campanha)"
                              >
                                IFood
                              </span>
                            ) : safeDescontoOrigem === 'Estabelecimento' ? (
                              <span
                                className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-full text-[11px] font-medium bg-stone-100/80 text-stone-600 border border-stone-200/70 dark:bg-stone-800/60 dark:text-stone-300 dark:border-stone-700/60 leading-none"
                                title="Estabelecimento"
                              >
                                Estabelecimento
                              </span>
                            ) : (
                              <span className="text-[12px] text-muted-foreground">—</span>
                            )}
                          </td>
                          <td
                            className="py-1.5 px-2.5 text-left align-middle max-w-[200px] truncate text-[13px] font-normal text-stone-800 dark:text-stone-200"
                            title={safeCliente}
                          >
                            <span className="truncate block">{safeCliente || '—'}</span>
                          </td>
                          <td
                            className="py-1.5 px-2.5 text-left align-middle max-w-[130px] truncate text-[12px] font-mono text-stone-600 dark:text-stone-400"
                            title={safeDisplayIdIfood}
                          >
                            <span className="truncate block">{safeDisplayIdIfood || '—'}</span>
                          </td>
                          <td className="py-1 px-2 text-center align-middle whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleToggleValidado(v)}
                              disabled={toggling === safeId}
                              title={isValidado ? 'Conciliado' : 'Não conciliado'}
                              aria-label={isValidado ? 'Conciliado' : 'Não conciliado'}
                              className="inline-flex items-center justify-center h-6 w-6 rounded-full hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 disabled:opacity-50"
                            >
                              {toggling === safeId ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                              ) : isValidado ? (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 text-rose-400 dark:text-rose-400/90" />
                              )}
                            </button>
                          </td>
                          <td className="py-1 px-2 text-center align-middle whitespace-nowrap w-[56px]">
                            {v.ativo === false ? (
                              <button
                                type="button"
                                onClick={() => handleReativar(v)}
                                aria-label={`Reativar pedido ${safeNumeroPedido || safeId}`}
                                title={
                                  safeNumeroPedido
                                    ? `Reativar pedido Nº ${safeNumeroPedido}`
                                    : 'Reativar este pedido'
                                }
                                className="inline-flex items-center justify-center h-6 w-6 rounded-full text-muted-foreground hover:text-emerald-600 hover:bg-emerald-500/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeletingVenda(v)}
                                aria-label={`Excluir pedido ${safeNumeroPedido || safeId}`}
                                title={
                                  safeNumeroPedido
                                    ? `Inativar pedido Nº ${safeNumeroPedido}`
                                    : 'Inativar este pedido'
                                }
                                className="inline-flex items-center justify-center h-6 w-6 rounded-full text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-destructive/50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>{' '}
                        </tr>
                      )
                    } catch (rowErr) {
                      console.error('Erro defensivo ao renderizar linha de venda:', rowErr, v)
                      return null
                    }
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* 4. Rodapé de Paginação estilo Lançamentos (some quando totalItems = 0 e não está carregando) */}
          {(loading || totalItems > 0) && (
            <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-stone-200/80 gap-3 text-xs text-muted-foreground">
              {/* Esquerda: Mostrando X – Y de Z pedidos */}
              <div className="flex items-center gap-3">
                <div>
                  Mostrando{' '}
                  <span className="font-medium text-stone-800 dark:text-stone-200">
                    {firstIndex} – {lastIndex}
                  </span>{' '}
                  de{' '}
                  <span className="font-medium text-stone-800 dark:text-stone-200">
                    {totalItems}
                  </span>{' '}
                  pedidos
                </div>
              </div>

              {/* Direita: Seletor Pedidos por página + Botões Primeira / Anterior / Indicador / Próxima / Última */}
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <div className="flex items-center gap-1.5 pr-2 border-r border-stone-200 dark:border-stone-700">
                  <span className="text-xs text-muted-foreground hidden sm:inline">
                    Pedidos por página
                  </span>
                  <Select
                    value={String(perPage)}
                    onValueChange={handlePerPageChange}
                    disabled={loading}
                  >
                    <SelectTrigger
                      className="h-9 w-[78px] text-xs bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 min-h-[44px] sm:min-h-[36px]"
                      aria-label="Selecionar quantidade de pedidos por página"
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

                <div className="flex items-center gap-1 sm:gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePageChange(1)}
                    disabled={currentPage <= 1 || loading || totalPages === 0}
                    aria-label="Primeira página"
                    title="Primeira página"
                    className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] px-2.5 gap-1 text-xs"
                  >
                    <ChevronsLeft className="w-4 h-4" />
                    <span className="hidden sm:inline">Primeira</span>
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePageChange(Math.max(1, currentPage - 1))}
                    disabled={currentPage <= 1 || loading || totalPages === 0}
                    aria-label="Página anterior"
                    title="Página anterior"
                    className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] px-2.5 gap-1 text-xs"
                  >
                    <ChevronLeft className="w-4 h-4" />
                    <span className="hidden sm:inline">Anterior</span>
                  </Button>

                  <span className="px-2 font-medium text-stone-700 dark:text-stone-300 whitespace-nowrap inline-flex items-center gap-1.5">
                    {loading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin inline-block text-primary" />
                    ) : null}
                    {currentPage} de {totalPages || 1}
                  </span>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePageChange(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage >= totalPages || loading || totalPages === 0}
                    aria-label="Próxima página"
                    title="Próxima página"
                    className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] px-2.5 gap-1 text-xs"
                  >
                    <span className="hidden sm:inline">Próxima</span>
                    <ChevronRight className="w-4 h-4" />
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handlePageChange(totalPages)}
                    disabled={currentPage >= totalPages || loading || totalPages === 0}
                    aria-label="Última página"
                    title="Última página"
                    className="min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-[36px] px-2.5 gap-1 text-xs"
                  >
                    <span className="hidden sm:inline">Última</span>
                    <ChevronsRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal Criar Pedido */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Novo Pedido</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmitCreate} className="space-y-4 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {/* Filial */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Filial <span className="text-destructive">*</span>
                </label>
                <Select
                  value={formData.filial}
                  onValueChange={(val) =>
                    setFormData((prev) => ({ ...prev, filial: val as VendaFilial }))
                  }
                >
                  <SelectTrigger className="w-full min-h-[44px] sm:min-h-[38px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {filiaisList.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.filial && (
                  <p className="text-xs text-destructive mt-1">{formErrors.filial}</p>
                )}
              </div>

              {/* Data */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Data <span className="text-destructive">*</span>
                </label>
                <Input
                  type="date"
                  value={formData.data}
                  onChange={(e) => setFormData((prev) => ({ ...prev, data: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
                {formErrors.data && (
                  <p className="text-xs text-destructive mt-1">{formErrors.data}</p>
                )}
              </div>

              {/* Canal */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Canal <span className="text-destructive">*</span>
                </label>
                <Select
                  value={formData.canal}
                  onValueChange={(val) =>
                    setFormData((prev) => ({ ...prev, canal: val as VendaCanal }))
                  }
                >
                  <SelectTrigger className="w-full min-h-[44px] sm:min-h-[38px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CANAIS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.canal && (
                  <p className="text-xs text-destructive mt-1">{formErrors.canal}</p>
                )}
              </div>

              {/* Tipo Operação */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Tipo de Operação <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <Select
                    value={formData.tipo_operacao}
                    onValueChange={(val) =>
                      setFormData((prev) => ({ ...prev, tipo_operacao: val as VendaTipoOperacao }))
                    }
                    disabled={cadastrosLoading}
                  >
                    <SelectTrigger
                      aria-label="Tipo de Operação"
                      className="w-full min-h-[44px] sm:min-h-[38px] transition-opacity duration-150"
                    >
                      <SelectValue placeholder={cadastrosLoading ? 'Carregando...' : 'Selecione'} />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const activeList = tipoOperacaoOptions.filter((t) => t.ativo !== false)
                        const hasCurrent = activeList.some((t) => t.nome === formData.tipo_operacao)
                        const displayList = [...activeList]
                        if (formData.tipo_operacao && !hasCurrent) {
                          displayList.push({
                            id: `inativo-${formData.tipo_operacao}`,
                            tipo: 'tipo_operacao',
                            nome: formData.tipo_operacao,
                            ativo: false,
                          } as CadastroGeralItem)
                        }
                        if (displayList.length === 0) {
                          return (
                            <SelectItem value={formData.tipo_operacao || 'Venda'}>
                              {formData.tipo_operacao || 'Venda'}
                            </SelectItem>
                          )
                        }
                        return displayList.map((t) => (
                          <SelectItem key={t.id} value={t.nome}>
                            {t.nome}
                            {t.ativo === false && ' (inativo)'}
                          </SelectItem>
                        ))
                      })()}
                    </SelectContent>
                  </Select>
                  {cadastrosLoading && (
                    <div className="absolute right-8 top-1/2 -translate-y-1/2 pointer-events-none">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                    </div>
                  )}
                </div>
                {formErrors.tipo_operacao && (
                  <p className="text-xs text-destructive mt-1">{formErrors.tipo_operacao}</p>
                )}
              </div>

              {/* Valor */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Valor (R$) <span className="text-destructive">*</span>
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder="R$ 0,00"
                  aria-label="Valor"
                  value={formData.valor}
                  onChange={(e) => handleValorChange(e.target.value)}
                  onFocus={(e) => {
                    const el = e.currentTarget
                    const len = el.value.length
                    requestAnimationFrame(() => el.setSelectionRange(len, len))
                  }}
                  onBlur={handleValorBlur}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
                {formErrors.valor && (
                  <p className="text-xs text-destructive mt-1">{formErrors.valor}</p>
                )}
              </div>

              {/* Desconto */}
              <div>
                <label className="text-xs font-medium block mb-1">Desconto (R$)</label>
                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder="R$ 0,00"
                  aria-label="Desconto"
                  value={formData.desconto}
                  onChange={(e) => handleDescontoChange(e.target.value)}
                  onFocus={(e) => {
                    const el = e.currentTarget
                    const len = el.value.length
                    requestAnimationFrame(() => el.setSelectionRange(len, len))
                  }}
                  onBlur={handleDescontoBlur}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
                {formErrors.desconto && (
                  <p className="text-xs text-destructive mt-1">{formErrors.desconto}</p>
                )}
              </div>

              {/* Origem Desconto */}
              <div>
                <label className="text-xs font-medium block mb-1">Origem do Desconto</label>
                <Select
                  value={formData.desconto_origem || 'none'}
                  onValueChange={(val) =>
                    setFormData((prev) => ({
                      ...prev,
                      desconto_origem: val === 'none' ? '' : (val as VendaDescontoOrigem),
                    }))
                  }
                >
                  <SelectTrigger className="w-full min-h-[44px] sm:min-h-[38px]">
                    <SelectValue placeholder="Nenhuma" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhuma</SelectItem>
                    {ORIGENS_DESCONTO.map((o) => (
                      <SelectItem key={o} value={o}>
                        {o}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Nº Pedido */}
              <div>
                <label className="text-xs font-medium block mb-1">Nº do Pedido</label>
                <Input
                  placeholder="Ex: 060923"
                  value={formData.numero_pedido}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, numero_pedido: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* ID Pedido Mogo */}
              <div>
                <label className="text-xs font-medium block mb-1">ID Ped (Mogo)</label>
                <Input
                  placeholder="Ex: 62855"
                  value={formData.id_ped}
                  onChange={(e) => setFormData((prev) => ({ ...prev, id_ped: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Canal Detalhe */}
              <div>
                <label className="text-xs font-medium block mb-1">Detalhe do Canal</label>
                <Input
                  placeholder="Ex: Mesa 12, iFood"
                  value={formData.canal_detalhe}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, canal_detalhe: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Modalidade */}
              <div>
                <label className="text-xs font-medium block mb-1">Modalidade</label>
                <ModalCombobox
                  id="create-modalidade"
                  ariaLabel="Modalidade"
                  placeholder="Ex: IFood Online, Crédito à Vista"
                  value={formData.modalidade}
                  onChange={(val) => setFormData((prev) => ({ ...prev, modalidade: val }))}
                  options={modalidadeOptions}
                  loading={cadastrosLoading}
                />
              </div>

              {/* Origem Pedido (código) */}
              <div>
                <label className="text-xs font-medium block mb-1">Origem Pedido (código)</label>
                <Input
                  type="number"
                  placeholder="0"
                  value={formData.origem_pedido}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, origem_pedido: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Cliente */}
              <div>
                <label className="text-xs font-medium block mb-1">Cliente</label>
                <Input
                  placeholder="Nome do cliente"
                  value={formData.cliente}
                  onChange={(e) => setFormData((prev) => ({ ...prev, cliente: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Bandeira */}
              <div>
                <label className="text-xs font-medium block mb-1">Bandeira</label>
                <ModalCombobox
                  id="create-bandeira"
                  ariaLabel="Bandeira"
                  placeholder="Ex: Visa, MasterCard"
                  value={formData.bandeira}
                  onChange={(val) => setFormData((prev) => ({ ...prev, bandeira: val }))}
                  options={bandeiraOptions}
                  loading={cadastrosLoading}
                />
              </div>

              {/* Funcionário */}
              <div>
                <label className="text-xs font-medium block mb-1">Funcionário</label>
                <Input
                  placeholder="Operador PDV"
                  value={formData.funcionario}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, funcionario: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Turno */}
              <div>
                <label className="text-xs font-medium block mb-1">Turno</label>
                <Input
                  placeholder="Ex: Geral, Noite"
                  value={formData.turno}
                  onChange={(e) => setFormData((prev) => ({ ...prev, turno: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Caixa */}
              <div>
                <label className="text-xs font-medium block mb-1">Caixa</label>
                <Input
                  placeholder="Ex: Principal, Bar"
                  value={formData.caixa}
                  onChange={(e) => setFormData((prev) => ({ ...prev, caixa: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Display ID iFood */}
              <div>
                <label className="text-xs font-medium block mb-1">Display ID iFood</label>
                <Input
                  placeholder="Ex: 1234"
                  value={formData.display_id_ifood}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, display_id_ifood: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* ID iFood (UUID) */}
              <div className="sm:col-span-2">
                <label className="text-xs font-medium block mb-1">ID iFood (GUID)</label>
                <Input
                  placeholder="GUID completo iFood"
                  value={formData.id_ifood}
                  onChange={(e) => setFormData((prev) => ({ ...prev, id_ifood: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Checkbox Validado */}
              <div className="flex items-center gap-2 pt-6">
                <Checkbox
                  id="create-validado"
                  checked={formData.validado}
                  onCheckedChange={(c) =>
                    setFormData((prev) => ({ ...prev, validado: Boolean(c) }))
                  }
                />
                <label
                  htmlFor="create-validado"
                  className="text-xs font-medium cursor-pointer select-none"
                >
                  Pedido Conciliado / Validado
                </label>
              </div>
            </div>

            {/* Observação */}
            <div>
              <label className="text-xs font-medium block mb-1">Observação</label>
              <Input
                placeholder="Notas internas de conferência"
                value={formData.observacao}
                onChange={(e) => setFormData((prev) => ({ ...prev, observacao: e.target.value }))}
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={submitting}
                className="min-h-[44px] sm:min-h-[36px]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] sm:min-h-[36px] bg-primary text-primary-foreground font-medium"
              >
                {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Salvar pedido
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Editar Pedido */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar Pedido</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmitEdit} className="space-y-4 pt-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {/* Filial */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Filial <span className="text-destructive">*</span>
                </label>
                <Select
                  value={formData.filial}
                  onValueChange={(val) =>
                    setFormData((prev) => ({ ...prev, filial: val as VendaFilial }))
                  }
                >
                  <SelectTrigger className="w-full min-h-[44px] sm:min-h-[38px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {filiaisList.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.filial && (
                  <p className="text-xs text-destructive mt-1">{formErrors.filial}</p>
                )}
              </div>

              {/* Data */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Data <span className="text-destructive">*</span>
                </label>
                <Input
                  type="date"
                  value={formData.data}
                  onChange={(e) => setFormData((prev) => ({ ...prev, data: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
                {formErrors.data && (
                  <p className="text-xs text-destructive mt-1">{formErrors.data}</p>
                )}
              </div>

              {/* Canal */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Canal <span className="text-destructive">*</span>
                </label>
                <Select
                  value={formData.canal}
                  onValueChange={(val) =>
                    setFormData((prev) => ({ ...prev, canal: val as VendaCanal }))
                  }
                >
                  <SelectTrigger className="w-full min-h-[44px] sm:min-h-[38px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CANAIS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {formErrors.canal && (
                  <p className="text-xs text-destructive mt-1">{formErrors.canal}</p>
                )}
              </div>

              {/* Tipo Operação */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Tipo de Operação <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <Select
                    value={formData.tipo_operacao}
                    onValueChange={(val) =>
                      setFormData((prev) => ({ ...prev, tipo_operacao: val as VendaTipoOperacao }))
                    }
                    disabled={cadastrosLoading}
                  >
                    <SelectTrigger
                      aria-label="Tipo de Operação"
                      className="w-full min-h-[44px] sm:min-h-[38px] transition-opacity duration-150"
                    >
                      <SelectValue placeholder={cadastrosLoading ? 'Carregando...' : 'Selecione'} />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const activeList = tipoOperacaoOptions.filter((t) => t.ativo !== false)
                        const hasCurrent = activeList.some((t) => t.nome === formData.tipo_operacao)
                        const displayList = [...activeList]
                        if (formData.tipo_operacao && !hasCurrent) {
                          displayList.push({
                            id: `inativo-${formData.tipo_operacao}`,
                            tipo: 'tipo_operacao',
                            nome: formData.tipo_operacao,
                            ativo: false,
                          } as CadastroGeralItem)
                        }
                        if (displayList.length === 0) {
                          return (
                            <SelectItem value={formData.tipo_operacao || 'Venda'}>
                              {formData.tipo_operacao || 'Venda'}
                            </SelectItem>
                          )
                        }
                        return displayList.map((t) => (
                          <SelectItem key={t.id} value={t.nome}>
                            {t.nome}
                            {t.ativo === false && ' (inativo)'}
                          </SelectItem>
                        ))
                      })()}
                    </SelectContent>
                  </Select>
                  {cadastrosLoading && (
                    <div className="absolute right-8 top-1/2 -translate-y-1/2 pointer-events-none">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                    </div>
                  )}
                </div>
                {formErrors.tipo_operacao && (
                  <p className="text-xs text-destructive mt-1">{formErrors.tipo_operacao}</p>
                )}
              </div>

              {/* Valor */}
              <div>
                <label className="text-xs font-medium block mb-1">
                  Valor (R$) <span className="text-destructive">*</span>
                </label>
                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder="R$ 0,00"
                  aria-label="Valor"
                  value={formData.valor}
                  onChange={(e) => handleValorChange(e.target.value)}
                  onFocus={(e) => {
                    const el = e.currentTarget
                    const len = el.value.length
                    requestAnimationFrame(() => el.setSelectionRange(len, len))
                  }}
                  onBlur={handleValorBlur}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
                {formErrors.valor && (
                  <p className="text-xs text-destructive mt-1">{formErrors.valor}</p>
                )}
              </div>

              {/* Desconto */}
              <div>
                <label className="text-xs font-medium block mb-1">Desconto (R$)</label>
                <Input
                  type="text"
                  inputMode="numeric"
                  placeholder="R$ 0,00"
                  aria-label="Desconto"
                  value={formData.desconto}
                  onChange={(e) => handleDescontoChange(e.target.value)}
                  onFocus={(e) => {
                    const el = e.currentTarget
                    const len = el.value.length
                    requestAnimationFrame(() => el.setSelectionRange(len, len))
                  }}
                  onBlur={handleDescontoBlur}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
                {formErrors.desconto && (
                  <p className="text-xs text-destructive mt-1">{formErrors.desconto}</p>
                )}
              </div>

              {/* Origem Desconto */}
              <div>
                <label className="text-xs font-medium block mb-1">Origem do Desconto</label>
                <Select
                  value={formData.desconto_origem || 'none'}
                  onValueChange={(val) =>
                    setFormData((prev) => ({
                      ...prev,
                      desconto_origem: val === 'none' ? '' : (val as VendaDescontoOrigem),
                    }))
                  }
                >
                  <SelectTrigger className="w-full min-h-[44px] sm:min-h-[38px]">
                    <SelectValue placeholder="Nenhuma" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Nenhuma</SelectItem>
                    {ORIGENS_DESCONTO.map((o) => (
                      <SelectItem key={o} value={o}>
                        {o}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Nº Pedido */}
              <div>
                <label className="text-xs font-medium block mb-1">Nº do Pedido</label>
                <Input
                  placeholder="Ex: 060923"
                  value={formData.numero_pedido}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, numero_pedido: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* ID Pedido Mogo */}
              <div>
                <label className="text-xs font-medium block mb-1">ID Ped (Mogo)</label>
                <Input
                  placeholder="Ex: 62855"
                  value={formData.id_ped}
                  onChange={(e) => setFormData((prev) => ({ ...prev, id_ped: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Canal Detalhe */}
              <div>
                <label className="text-xs font-medium block mb-1">Detalhe do Canal</label>
                <Input
                  placeholder="Ex: Mesa 12, iFood"
                  value={formData.canal_detalhe}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, canal_detalhe: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Modalidade */}
              <div>
                <label className="text-xs font-medium block mb-1">Modalidade</label>
                <ModalCombobox
                  id="edit-modalidade"
                  ariaLabel="Modalidade"
                  placeholder="Ex: IFood Online, Crédito à Vista"
                  value={formData.modalidade}
                  onChange={(val) => setFormData((prev) => ({ ...prev, modalidade: val }))}
                  options={modalidadeOptions}
                  loading={cadastrosLoading}
                />
              </div>

              {/* Origem Pedido (código) */}
              <div>
                <label className="text-xs font-medium block mb-1">Origem Pedido (código)</label>
                <Input
                  type="number"
                  placeholder="0"
                  value={formData.origem_pedido}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, origem_pedido: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Cliente */}
              <div>
                <label className="text-xs font-medium block mb-1">Cliente</label>
                <Input
                  placeholder="Nome do cliente"
                  value={formData.cliente}
                  onChange={(e) => setFormData((prev) => ({ ...prev, cliente: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Bandeira */}
              <div>
                <label className="text-xs font-medium block mb-1">Bandeira</label>
                <ModalCombobox
                  id="edit-bandeira"
                  ariaLabel="Bandeira"
                  placeholder="Ex: Visa, MasterCard"
                  value={formData.bandeira}
                  onChange={(val) => setFormData((prev) => ({ ...prev, bandeira: val }))}
                  options={bandeiraOptions}
                  loading={cadastrosLoading}
                />
              </div>

              {/* Funcionário */}
              <div>
                <label className="text-xs font-medium block mb-1">Funcionário</label>
                <Input
                  placeholder="Operador PDV"
                  value={formData.funcionario}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, funcionario: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Turno */}
              <div>
                <label className="text-xs font-medium block mb-1">Turno</label>
                <Input
                  placeholder="Ex: Geral, Noite"
                  value={formData.turno}
                  onChange={(e) => setFormData((prev) => ({ ...prev, turno: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Caixa */}
              <div>
                <label className="text-xs font-medium block mb-1">Caixa</label>
                <Input
                  placeholder="Ex: Principal, Bar"
                  value={formData.caixa}
                  onChange={(e) => setFormData((prev) => ({ ...prev, caixa: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Display ID iFood */}
              <div>
                <label className="text-xs font-medium block mb-1">Display ID iFood</label>
                <Input
                  placeholder="Ex: 1234"
                  value={formData.display_id_ifood}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, display_id_ifood: e.target.value }))
                  }
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* ID iFood (UUID) */}
              <div className="sm:col-span-2">
                <label className="text-xs font-medium block mb-1">ID iFood (GUID)</label>
                <Input
                  placeholder="GUID completo iFood"
                  value={formData.id_ifood}
                  onChange={(e) => setFormData((prev) => ({ ...prev, id_ifood: e.target.value }))}
                  className="min-h-[44px] sm:min-h-[38px]"
                />
              </div>

              {/* Checkbox Validado */}
              <div className="flex items-center gap-2 pt-6">
                <Checkbox
                  id="edit-validado"
                  checked={formData.validado}
                  onCheckedChange={(c) =>
                    setFormData((prev) => ({ ...prev, validado: Boolean(c) }))
                  }
                />
                <label
                  htmlFor="edit-validado"
                  className="text-xs font-medium cursor-pointer select-none"
                >
                  Pedido Conciliado / Validado
                </label>
              </div>
            </div>

            {/* Observação */}
            <div>
              <label className="text-xs font-medium block mb-1">Observação</label>
              <Input
                placeholder="Notas internas de conferência"
                value={formData.observacao}
                onChange={(e) => setFormData((prev) => ({ ...prev, observacao: e.target.value }))}
                className="min-h-[44px] sm:min-h-[38px]"
              />
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditOpen(false)}
                disabled={submitting}
                className="min-h-[44px] sm:min-h-[36px]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] sm:min-h-[36px] bg-primary text-primary-foreground font-medium"
              >
                {submitting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Salvar alterações
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Floating Bulk Action Bar (exibida SOMENTE quando selectedIds.size > 0) */}
      {selectedIds.size > 0 && (
        <div
          role="region"
          aria-label="Ações contextuais para pedidos selecionados"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-2rem)] w-auto lg:max-w-[1400px] bg-stone-900/95 backdrop-blur-md text-white px-3.5 sm:px-4 py-2.5 rounded-2xl shadow-2xl border border-stone-800 animate-in fade-in slide-in-from-bottom-4 duration-200"
        >
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 sm:gap-3.5">
            {/* Bloco Contador à esquerda */}
            <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
              <span className="inline-flex items-center justify-center bg-[#C2410C] text-white text-xs font-bold px-2 py-0.5 rounded-full shrink-0">
                {selectedIds.size}
              </span>
              <div className="text-xs sm:text-sm whitespace-nowrap">
                <span className="font-semibold text-stone-100">
                  {selectedIds.size === 1
                    ? '1 pedido selecionado'
                    : `${selectedIds.size} pedidos selecionados`}
                </span>
              </div>
            </div>

            {/* Divisor vertical sutil entre contador e totalizadores */}
            <div className="h-6 w-px bg-stone-700/80 shrink-0 hidden sm:block" aria-hidden="true" />

            {/* Totalizadores de Seleção (Total Valor e Total Desconto) */}
            <div
              className="flex items-center gap-3 sm:gap-4 shrink-0 flex-wrap"
              aria-label="Totais dos pedidos selecionados"
            >
              {/* Total Valor */}
              <div className="flex flex-col select-text leading-tight">
                <span className="text-[10px] sm:text-[11px] font-medium text-stone-400 uppercase tracking-wider">
                  Total Valor
                </span>
                <span
                  className="text-xs sm:text-sm font-semibold text-stone-100 tabular-nums"
                  aria-label={`Total Valor: ${fmtBRL(selectedTotals.totalValor)}`}
                >
                  {fmtBRL(selectedTotals.totalValor)}
                </span>
              </div>

              {/* Divisor sutil interno entre valor e desconto */}
              <div className="h-4 w-px bg-stone-700/60 shrink-0" aria-hidden="true" />

              {/* Total Desconto */}
              <div className="flex flex-col select-text leading-tight">
                <span className="text-[10px] sm:text-[11px] font-medium text-stone-400 uppercase tracking-wider">
                  Total Desconto
                </span>
                <span
                  className="text-xs sm:text-sm font-semibold text-stone-100 tabular-nums"
                  aria-label={`Total Desconto: ${fmtBRL(selectedTotals.totalDesconto)}`}
                >
                  {fmtBRL(selectedTotals.totalDesconto)}
                </span>
              </div>
            </div>

            {/* Divisor vertical sutil entre totalizadores e ações */}
            <div className="h-6 w-px bg-stone-700/80 shrink-0 hidden sm:block" aria-hidden="true" />

            {/* Grupo de Ações: Limpar, Validar e Excluir isolado por divisor dentro do card */}
            <div className="flex items-center gap-2 ml-auto shrink-0">
              {/* Botão Limpar */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearSelection}
                disabled={isBulkBusy}
                aria-label="Limpar seleção"
                className="h-11 min-h-[44px] px-3 bg-stone-800/80 hover:bg-stone-700 border-stone-700 text-stone-200 hover:text-white text-xs gap-1.5 shrink-0 font-medium focus-visible:ring-stone-400"
              >
                <X className="w-3.5 h-3.5 text-stone-400" />
                <span>Limpar</span>
              </Button>

              {/* Botão Validar */}
              <Button
                type="button"
                size="sm"
                onClick={handleBulkValidar}
                disabled={isBulkBusy || selectedIds.size === 0}
                aria-label="Validar pedidos selecionados"
                className="h-11 min-h-[44px] px-3.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold text-xs gap-1.5 shrink-0 focus-visible:ring-primary shadow-sm"
              >
                {bulkValidating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>Validar</span>
              </Button>

              {/* Divisor vertical sutil entre os botões de ação e o botão Excluir */}
              <div className="h-6 w-px bg-stone-700/80 mx-1 shrink-0" aria-hidden="true" />

              {/* Botão Excluir (dentro do card, apartado pelo divisor) */}
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleOpenBulkDeleteDialog}
                disabled={isBulkBusy || selectedIds.size === 0}
                aria-label="Excluir pedidos selecionados"
                className="h-11 min-h-[44px] px-3.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs gap-1.5 focus-visible:ring-rose-500 shadow-sm shrink-0"
              >
                {bulkDeleting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Excluir</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* AlertDialog de Exclusão em Massa */}
      <AlertDialog
        open={bulkDeleteConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !bulkDeleting) setBulkDeleteConfirmOpen(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir pedidos selecionados</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span>
                Inativar {selectedIds.size}{' '}
                {selectedIds.size === 1 ? 'pedido selecionado' : 'pedidos selecionados'} (soft
                delete — não é apagado, reativa na lixeira)?
              </span>
              <span className="block text-xs text-rose-600 font-medium">
                Esta ação não pode ser desfeita.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDeleting} className="min-h-[44px]">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmBulkDelete}
              disabled={bulkDeleting || selectedIds.size === 0}
              className="min-h-[44px] bg-rose-600 hover:bg-rose-700 text-white focus:ring-rose-600"
            >
              {bulkDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Excluindo…
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2" />
                  Excluir
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Diálogo de Confirmação de Exclusão Individual */}
      <AlertDialog open={Boolean(deletingVenda)} onOpenChange={(o) => !o && setDeletingVenda(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Inativar pedido (soft delete)</AlertDialogTitle>
            <AlertDialogDescription>
              O pedido Nº {deletingVenda?.numero_pedido || '—'} será marcado como INATIVO com motivo
              — não é apagado. Fica esmaecido na lixeira (toggle &quot;Inativas&quot;) e pode ser
              reativado a qualquer momento.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting} className="min-h-[44px]">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="min-h-[44px] bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Inativar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
