import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ClipboardList,
  Search,
  Plus,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ChevronUp,
  ChevronDown,
  ArrowUpDown,
  ArrowLeft,
  ArrowRight,
  Download,
  Check,
  CheckCircle,
  AlertTriangle,
  Trash2,
  User,
  Calendar,
  Layout,
  Shield,
  MapPin,
  Edit2,
  Link as LinkIcon,
  Copy,
  Check as CheckIcon,
  Share2,
  GripVertical,
} from 'lucide-react'
import { generateContagemLink, revokeContagemLink } from '@/services/contagens'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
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
  DialogDescription,
  DialogFooter,
  DialogOverlay,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { useContagens } from '@/hooks/use-contagens'
import { useContagemDetail } from '@/hooks/use-contagem-detail'
import { persistContagemItensReorder, reorderArrayWithinGroup } from '@/services/contagem-reorder'
import { useAuth } from '@/context/AuthContext'
import ErrorBoundary from '@/components/ErrorBoundary'
import { normalizeContagemParciais } from '@/lib/contagem-normalizer'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import { fetchFiliais } from '@/services/filiais'
import pb from '@/lib/pocketbase/client'
import type {
  Contagem,
  ContagemItem,
  ContagemCreateInput,
  ContagemItemUpdateInput,
  StatusContagem,
  TipoContagem,
  UnidadeContagem,
} from '@/types/contagens'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import type { Template } from '@/types/ambientes-templates'
import type { Filial } from '@/types/inventory'

/* ----------------------------- constants ----------------------------- */

const PRIMARY = 'hsl(152 62% 38%)'
const DESTRUCTIVE = 'hsl(0 84% 60%)'
const AMBER = 'hsl(35 90% 50%)'

const PAGE_SIZES = [20, 50, 100]

const UNIDADE_OPTIONS: UnidadeContagem[] = ['Santo Disco', 'Spazio Santo Disco', 'BSide']
const TIPO_OPTIONS: TipoContagem[] = ['Semanal', 'Mensal']

const UNIDADE_FILTERS = ['Todas', ...UNIDADE_OPTIONS] as const
const TIPO_FILTERS = ['Todos', ...TIPO_OPTIONS] as const
const STATUS_FILTERS = ['Todos', 'Em andamento', 'Finalizada', 'Conferida'] as const
const CONFERIDO_FILTERS = ['Todos', 'Pendentes', 'Conferidos'] as const

/* status badge config: bg/text/border as rgba-friendly hsl */
const STATUS_STYLE: Record<
  StatusContagem,
  { bg: string; text: string; border: string; label: string }
> = {
  'Em andamento': {
    bg: 'hsl(35 90% 50% / 0.15)',
    text: 'hsl(35 90% 35%)',
    border: '1px solid hsl(35 90% 50% / 0.30)',
    label: 'Em andamento',
  },
  Finalizada: {
    bg: 'hsl(152 62% 38% / 0.15)',
    text: 'hsl(152 62% 25%)',
    border: `1px solid ${PRIMARY}4D`,
    label: 'Finalizada',
  },
  Conferida: {
    bg: 'hsl(152 62% 38% / 0.15)',
    text: 'hsl(152 62% 25%)',
    border: `1px solid ${PRIMARY}4D`,
    label: 'Conferida',
  },
}

const UNIDADE_STYLE: Record<
  UnidadeContagem,
  { bg: string; text: string; border: string; label: string }
> = {
  'Santo Disco': {
    bg: '#b8aab4',
    text: '#1b0714',
    border: '1px solid #b8aab4',
    label: 'Santo Disco',
  },
  'Spazio Santo Disco': {
    bg: 'hsl(215 90% 50% / 0.12)',
    text: 'hsl(215 90% 35%)',
    border: '1px solid hsl(215 90% 50% / 0.25)',
    label: 'Spazio',
  },
  BSide: {
    bg: 'hsl(270 70% 55% / 0.12)',
    text: 'hsl(270 70% 40%)',
    border: '1px solid hsl(270 70% 55% / 0.25)',
    label: 'BSide',
  },
}

const TIPO_STYLE: Record<
  TipoContagem,
  { bg: string; text: string; border: string; label: string }
> = {
  Semanal: {
    bg: '#b8aab4',
    text: '#1b0714',
    border: '1px solid #b8aab4',
    label: 'Semanal',
  },
  Mensal: {
    bg: 'hsl(215 90% 50% / 0.15)',
    text: 'hsl(215 90% 30%)',
    border: '1px solid hsl(215 90% 50% / 0.25)',
    label: 'Mensal',
  },
}

/* ------------------------------ helpers ------------------------------ */

function toISODate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatBRDate(iso?: string | null): string {
  if (!iso) return '—'
  const part = iso.slice(0, 10)
  const [y, m, d] = part.split('-')
  if (!y || !m || !d) return part
  return `${d}/${m}/${y}`
}

function formatNumber(v: number | null | undefined, decimals = 3): string {
  if (v === null || v === undefined || isNaN(v)) return '—'
  return Number(v).toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  })
}

function formatSigned(v: number): string {
  const s = Math.abs(v).toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  })
  return v >= 0 ? `+${s}` : `-${s}`
}

type ToastKind = 'success' | 'error' | 'warning'

function styledToast(
  toastFn: ReturnType<typeof useToast>['toast'],
  kind: ToastKind,
  title: string,
  duration?: number,
) {
  const isError = kind === 'error'
  const isWarning = kind === 'warning'
  const icon = isError ? (
    <AlertCircle className="w-4 h-4 shrink-0" />
  ) : isWarning ? (
    <AlertTriangle className="w-4 h-4 shrink-0" />
  ) : (
    <CheckCircle2 className="w-4 h-4 shrink-0" />
  )
  const bg = isError ? DESTRUCTIVE : isWarning ? AMBER : PRIMARY
  toastFn({
    title: (
      <span className="flex items-center gap-2 text-white text-sm font-medium">
        {icon}
        {title}
      </span>
    ),
    className:
      'insumos-toast-in border-0 rounded-lg px-4 py-3 text-sm shadow-[0_4px_12px_rgba(0,0,0,0.15)] text-white ' +
      `bg-[${bg}]`,
    style: { background: bg },
    variant: isError ? 'destructive' : 'default',
    duration: duration ?? (isError ? 4000 : 2500),
  } as unknown as Parameters<typeof toastFn>[0])
}

/* ============================ badges ============================ */

const STATUS_BADGE_CLS =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[0.7rem] font-semibold leading-none'

function StatusBadge({ value }: { value: StatusContagem | string }) {
  const s = STATUS_STYLE[value as StatusContagem]
  if (!s) return <span className="text-muted-foreground">—</span>
  return (
    <span
      className={STATUS_BADGE_CLS}
      style={{ background: s.bg, color: s.text, border: s.border }}
    >
      {value === 'Em andamento' && (
        <span
          className="insumos-pulse w-[6px] h-[6px] rounded-full inline-block"
          style={{ background: AMBER }}
          aria-hidden
        />
      )}
      {value === 'Finalizada' && <Check className="w-3 h-3 shrink-0" />}
      {value === 'Conferida' && <CheckCircle className="w-3 h-3 shrink-0" />}
      {s.label}
    </span>
  )
}

const UNIDADE_BADGE_CLS =
  'inline-flex items-center whitespace-nowrap rounded-full px-[0.2rem] py-[0.2rem] text-[0.65rem] font-semibold leading-none'

function UnidadeBadge({ value }: { value: UnidadeContagem | string }) {
  const s = UNIDADE_STYLE[value as UnidadeContagem]
  if (!s) return <span className="text-muted-foreground">—</span>
  return (
    <span
      className={UNIDADE_BADGE_CLS}
      style={{ background: s.bg, color: s.text, border: s.border }}
    >
      {s.label}
    </span>
  )
}

function TipoBadge({ value }: { value: TipoContagem | string }) {
  const s = TIPO_STYLE[value as TipoContagem]
  if (!s) return <span className="text-muted-foreground">—</span>
  return (
    <span
      className={UNIDADE_BADGE_CLS}
      style={{ background: s.bg, color: s.text, border: s.border }}
    >
      {s.label}
    </span>
  )
}

/* ============================ progress bar ============================ */

function ProgressBar({
  conferidos,
  total,
  label,
  height = 6,
}: {
  conferidos: number
  total: number
  label: string
  height?: number
}) {
  const pct = total > 0 ? Math.round((conferidos / total) * 100) : 0
  return (
    <div className="space-y-1">
      <div
        className="w-full rounded-full overflow-hidden bg-muted"
        style={{ height }}
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label}
      >
        <div
          className="h-full rounded-full"
          style={{
            width: `${pct}%`,
            background: PRIMARY,
            transition: 'width 400ms ease-out',
          }}
        />
      </div>
      <span className="text-[0.75rem] text-muted-foreground">{label}</span>
    </div>
  )
}

/* ============================ list page ============================ */

function ContagensList() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { contagens, loading, error, refetch, createContagem, deleteContagem } = useContagens()

  /* ----- toolbar filters ----- */
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [unidadeFilter, setUnidadeFilter] = useState<string>('Todas')
  const [tipoFilter, setTipoFilter] = useState<string>('Todos')
  const [statusFilter, setStatusFilter] = useState<string>('Todos')

  useEffect(() => {
    const handler = setTimeout(() => setSearch(searchInput.trim()), 300)
    return () => clearTimeout(handler)
  }, [searchInput])

  /* ----- pagination ----- */
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(20)

  /* ----- create dialog ----- */
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  /* ----- delete confirmation ----- */
  const [deleteTarget, setDeleteTarget] = useState<Contagem | null>(null)
  const [deleting, setDeleting] = useState(false)

  const handleDelete = useCallback(async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      await deleteContagem(deleteTarget.id)
      setDeleteTarget(null)
      styledToast(toast, 'success', 'Contagem excluída.')
    } catch (err) {
      console.error(err)
      styledToast(
        toast,
        'error',
        obterMensagemErroUnificada(err, 'Não foi possível excluir a contagem. Tente novamente.'),
      )
    } finally {
      setDeleting(false)
    }
  }, [deleteTarget, deleteContagem, toast])

  /* ----- derived: filtered ----- */
  const filteredItems = useMemo(() => {
    const term = search.toLowerCase()
    return contagens.filter((c) => {
      const matchesSearch = !term || (c.responsavel || '').toLowerCase().includes(term)
      const matchesUnidade = unidadeFilter === 'Todas' || c.unidade === unidadeFilter
      const matchesTipo = tipoFilter === 'Todos' || c.tipo === tipoFilter
      const matchesStatus = statusFilter === 'Todos' || c.status === statusFilter
      return matchesSearch && matchesUnidade && matchesTipo && matchesStatus
    })
  }, [contagens, search, unidadeFilter, tipoFilter, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / perPage))
  const safePage = Math.min(page, totalPages)
  const pagedItems = useMemo(
    () => filteredItems.slice((safePage - 1) * perPage, safePage * perPage),
    [filteredItems, safePage, perPage],
  )

  useEffect(() => {
    setPage(1)
  }, [search, unidadeFilter, tipoFilter, statusFilter, perPage])

  const filtersActive =
    searchInput !== '' ||
    unidadeFilter !== 'Todas' ||
    tipoFilter !== 'Todos' ||
    statusFilter !== 'Todos'

  const handleClearFilters = useCallback(() => {
    setSearchInput('')
    setSearch('')
    setUnidadeFilter('Todas')
    setTipoFilter('Todos')
    setStatusFilter('Todos')
    setPage(1)
  }, [])

  /* ----- error toast on load failure ----- */
  useEffect(() => {
    if (error) {
      styledToast(toast, 'error', 'Não foi possível carregar as contagens. Tente novamente.')
    }
  }, [error, toast])

  /* ----- create contagem ----- */
  const handleCreate = useCallback(
    async (data: ContagemCreateInput) => {
      setSubmitting(true)
      try {
        const created = await createContagem(data)
        setDialogOpen(false)
        styledToast(toast, 'success', 'Contagem criada com sucesso')
        navigate(`/contagens/${created.id}`)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível criar a contagem. Tente novamente.'),
        )
      } finally {
        setSubmitting(false)
      }
    },
    [createContagem, toast, navigate],
  )

  /* ----- shared input focus styling ----- */
  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  /* ----- render helpers ----- */
  const renderToolbar = () => (
    <div className="bg-card border-b border-border sticky top-16 z-[5] flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="relative w-full md:w-[280px]">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Buscar por responsável..."
          disabled={loading}
          aria-label="Buscar por responsável"
          className={`h-10 rounded-lg border-border pl-10 pr-3 text-sm placeholder:text-muted-foreground ${focusCls}`}
        />
        {searchInput && (
          <button
            onClick={() => setSearchInput('')}
            aria-label="Limpar busca"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground h-8 w-8 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <Select value={unidadeFilter} onValueChange={setUnidadeFilter} disabled={loading}>
        <SelectTrigger
          className={`h-10 w-[180px] rounded-lg border-border bg-card pr-8 text-sm ${focusCls}`}
          aria-label="Filtrar por unidade"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {UNIDADE_FILTERS.map((u) => (
            <SelectItem key={u} value={u}>
              {u}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={tipoFilter} onValueChange={setTipoFilter} disabled={loading}>
        <SelectTrigger
          className={`h-10 w-[140px] rounded-lg border-border bg-card pr-8 text-sm ${focusCls}`}
          aria-label="Filtrar por tipo"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {TIPO_FILTERS.map((t) => (
            <SelectItem key={t} value={t}>
              {t}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={statusFilter} onValueChange={setStatusFilter} disabled={loading}>
        <SelectTrigger
          className={`h-10 w-[160px] rounded-lg border-border bg-card pr-8 text-sm ${focusCls}`}
          aria-label="Filtrar por status"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {STATUS_FILTERS.map((s) => (
            <SelectItem key={s} value={s}>
              {s}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {filtersActive && (
        <button
          type="button"
          onClick={handleClearFilters}
          className="text-[0.8rem] text-muted-foreground hover:text-foreground hover:underline bg-transparent px-1 py-2"
        >
          Limpar filtros
        </button>
      )}
    </div>
  )

  const renderEmptyState = () => {
    if (contagens.length === 0 && !loading && !error) {
      return (
        <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
          <ClipboardList className="w-12 h-12 text-muted-foreground" />
          <h3 className="text-lg font-semibold text-foreground">Nenhuma contagem registrada</h3>
          <p className="text-sm text-muted-foreground max-w-[320px]">
            Crie a primeira contagem de estoque para começar.
          </p>
          <Button
            onClick={() => setDialogOpen(true)}
            className="h-10 rounded-lg bg-[#2e6073] font-semibold text-[#f6f1ea] gap-2 hover:bg-[#234b5a]"
          >
            <Plus className="w-4 h-4" /> Nova Contagem
          </Button>
        </div>
      )
    }
    if (filteredItems.length === 0 && !loading) {
      return (
        <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
          <Search className="w-12 h-12 text-muted-foreground" />
          <h3 className="text-lg font-semibold text-foreground">Nenhuma contagem encontrada</h3>
          <p className="text-sm text-muted-foreground max-w-[320px]">
            Tente ajustar os filtros ou o termo de busca.
          </p>
          <button
            type="button"
            onClick={handleClearFilters}
            className="text-[0.8rem] text-muted-foreground hover:text-foreground hover:underline bg-transparent px-1 py-2"
          >
            Limpar filtros
          </button>
        </div>
      )
    }
    return null
  }

  const renderErrorState = () => (
    <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
      <AlertCircle className="w-12 h-12 text-destructive" />
      <h3 className="text-lg font-semibold text-foreground">
        Não foi possível carregar as contagens. Tente novamente.
      </h3>
      <Button variant="outline" onClick={refetch} className="mt-2 border-border">
        <RefreshCw className="w-4 h-4 mr-2" /> Tentar novamente
      </Button>
    </div>
  )

  const renderSkeletonCards = () => (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="insumos-skeleton rounded-[0.75rem] border border-border bg-card p-5"
          style={{ height: 160 }}
        />
      ))}
    </div>
  )

  const renderCard = (c: Contagem) => {
    const conferidos = c.itens_conferidos ?? 0
    const total = c.total_itens ?? 0
    const pct = total > 0 ? Math.round((conferidos / total) * 100) : 0
    const templateNome = c.expand?.templateId?.nome || null
    const ambientesCount = c.ambienteCount ?? 0

    return (
      <div
        key={c.id}
        onClick={() => navigate(`/contagens/${c.id}`)}
        className="contagens-card group relative rounded-[0.75rem] border border-border bg-card p-5 space-y-3 cursor-pointer"
      >
        {c.status === 'Em andamento' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setDeleteTarget(c)
            }}
            aria-label="Excluir contagem"
            className="absolute top-3 right-3 h-9 w-9 flex items-center justify-center rounded-lg border border-destructive/40 text-destructive bg-card hover:bg-destructive/10 transition-opacity opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive motion-reduce:transition-none"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
        <div className="space-y-2">
          <span className="text-base font-bold text-foreground">{formatBRDate(c.data)}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <UnidadeBadge value={c.unidade} />
            <TipoBadge value={c.tipo} />
          </div>

          {/* Template below Unidade */}
          <div className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Layout className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate">
              {templateNome ? (
                <span className="text-foreground font-medium">{templateNome}</span>
              ) : (
                <span className="italic text-muted-foreground">Todos os insumos</span>
              )}
            </span>
          </div>

          {/* Ambientes below Template */}
          <div className="text-xs text-muted-foreground flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
            <span>
              {ambientesCount > 0 ? (
                <span className="text-foreground font-medium">
                  {ambientesCount} {ambientesCount === 1 ? 'ambiente' : 'ambientes'}
                </span>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </span>
          </div>

          <div className="flex">
            <StatusBadge value={c.status} />
          </div>
        </div>
        <p className="text-sm text-muted-foreground mt-2">
          {c.responsavel ? (
            c.responsavel
          ) : (
            <span className="italic text-muted-foreground">Sem responsável</span>
          )}
        </p>
        <div className="space-y-2 pt-1">
          <ProgressBar
            conferidos={conferidos}
            total={total}
            label={`${conferidos} de ${total} itens (${pct}%)`}
          />
          <Button
            onClick={(e) => {
              e.stopPropagation()
              navigate(`/contagens/${c.id}`)
            }}
            className="w-full h-10 rounded-lg bg-[#2e6073] text-[#f6f1ea] text-sm font-semibold hover:bg-[#234b5a] gap-2"
          >
            Abrir <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
              Contagens de Estoque
            </h1>
            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-border bg-secondary px-2.5 py-1 text-[0.7rem] font-semibold text-secondary-foreground font-mono tabular-nums">
              {loading ? '…' : `${filteredItems.length} contagens`}
            </span>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Contagem semanal e mensal de insumos por unidade
          </p>
        </div>
        <Button
          onClick={() => setDialogOpen(true)}
          className="h-10 rounded-lg bg-[#2e6073] font-semibold text-[#f6f1ea] gap-2 hover:bg-[#234b5a]"
        >
          <Plus className="w-4 h-4" /> Nova Contagem
        </Button>
      </div>

      {/* Toolbar */}
      {renderToolbar()}

      {/* Content */}
      {error ? (
        renderErrorState()
      ) : loading ? (
        renderSkeletonCards()
      ) : filteredItems.length === 0 ? (
        renderEmptyState()
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pagedItems.map(renderCard)}
          </div>

          {/* Pagination */}
          <div className="border-t border-border bg-card px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-4 rounded-xl border">
            <span className="text-[0.8rem] text-muted-foreground">
              Exibindo <strong className="text-foreground">{pagedItems.length}</strong> de{' '}
              <strong className="text-foreground">{filteredItems.length}</strong> contagens
            </span>
            <div className="flex items-center gap-2 flex-wrap justify-center">
              <div className="flex items-center gap-2">
                <span className="text-[0.8rem] text-muted-foreground hidden sm:inline">
                  Contagens por página
                </span>
                <Select value={String(perPage)} onValueChange={(val) => setPerPage(Number(val))}>
                  <SelectTrigger className="h-9 w-[80px] text-[0.8rem] rounded-lg border-border bg-card">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((s) => (
                      <SelectItem key={s} value={String(s)}>
                        {s}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="h-5 w-px bg-border hidden sm:block" />
              <Button
                variant="outline"
                size="sm"
                disabled={safePage <= 1 || loading}
                onClick={() => setPage(1)}
                aria-label="Primeira página"
                title="Primeira página"
                className="h-9 border-border bg-card text-xs text-foreground px-2.5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronsLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={safePage <= 1 || loading}
                onClick={() => setPage(safePage - 1)}
                aria-label="Página anterior"
                className="h-9 border-border bg-card text-xs text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-4 h-4 mr-1" /> Anterior
              </Button>
              <span className="text-xs font-mono text-muted-foreground px-2">
                Página {safePage} de {totalPages || 1}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages || loading}
                onClick={() => setPage(safePage + 1)}
                aria-label="Próxima página"
                className="h-9 border-border bg-card text-xs text-foreground disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Próxima <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={safePage >= totalPages || loading}
                onClick={() => setPage(totalPages)}
                aria-label="Última página"
                title="Última página"
                className="h-9 border-border bg-card text-xs text-foreground px-2.5 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronsRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </>
      )}

      <CreateContagemDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onSubmit={handleCreate}
        submitting={submitting}
      />

      <DeleteContagemDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
      />
    </div>
  )
}

/* ============================ create dialog ============================ */

interface CreateContagemDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (data: ContagemCreateInput) => Promise<void>
  submitting: boolean
}

function CreateContagemDialog({
  open,
  onOpenChange,
  onSubmit,
  submitting,
}: CreateContagemDialogProps) {
  const [data, setData] = useState<string>(toISODate(new Date()))
  // Filial sempre pelo id do cadastro Filiais (regra Hades, 14/12/2026).
  // Filial com sem_estoque_proprio (Matriz GSD) não abre contagem e não aparece aqui.
  const [filialId, setFilialId] = useState<string>('')
  const [filiaisEstoque, setFiliaisEstoque] = useState<Filial[]>([])
  const [tipo, setTipo] = useState<TipoContagem>('Semanal')
  const [templateId, setTemplateId] = useState<string>('NONE')
  const [templatesList, setTemplatesList] = useState<Template[]>([])
  const [loadingTemplates, setLoadingTemplates] = useState(false)
  const { user } = useAuth()

  // Carrega as filiais com estoque quando o modal abre
  useEffect(() => {
    if (!open) return
    let isMounted = true
    fetchFiliais()
      .then((lista) => {
        if (!isMounted) return
        const comEstoque = (lista || []).filter((f) => f && f.ativa && !f.sem_estoque_proprio)
        setFiliaisEstoque(comEstoque)
        setFilialId((atual) =>
          atual && comEstoque.some((f) => f.id === atual) ? atual : comEstoque[0]?.id || '',
        )
      })
      .catch((err) => {
        console.error('[CreateContagemDialog] Erro ao buscar filiais:', err)
        if (isMounted) setFiliaisEstoque([])
      })
    return () => {
      isMounted = false
    }
  }, [open])

  // Load templates when selected filial changes or modal opens
  useEffect(() => {
    if (!open) return

    let isMounted = true
    const loadTemplatesForUnidade = async () => {
      setLoadingTemplates(true)
      try {
        if (filialId) {
          const list = await pb.collection('templates').getFullList<Template>({
            filter: `filialId = '${filialId}' && ativo = true`,
            sort: 'nome',
            requestKey: null,
          })
          if (isMounted) {
            setTemplatesList(list || [])
            setTemplateId('NONE')
          }
        } else {
          if (isMounted) {
            setTemplatesList([])
            setTemplateId('NONE')
          }
        }
      } catch (err) {
        console.error('[CreateContagemDialog] Erro ao buscar templates da filial:', err)
        if (isMounted) {
          setTemplatesList([])
          setTemplateId('NONE')
        }
      } finally {
        if (isMounted) {
          setLoadingTemplates(false)
        }
      }
    }

    loadTemplatesForUnidade()

    return () => {
      isMounted = false
    }
  }, [open, filialId])

  useEffect(() => {
    if (open) {
      setData(toISODate(new Date()))
      setTipo('Semanal')
      setTemplateId('NONE')
    }
  }, [open])

  const responsavel = user?.name || 'Não identificado'
  const contadorId = user?.id || null

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || !filialId) return
    await onSubmit({
      data,
      filialId,
      tipo,
      responsavel,
      status: 'Em andamento',
      total_itens: 0,
      itens_conferidos: 0,
      templateId: templateId && templateId !== 'NONE' ? templateId : null,
      contadorId: contadorId || null,
    })
  }

  const labelCls = 'text-[0.8rem] font-semibold mb-1.5 block'
  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'
  const inputCls = `h-10 rounded-lg border-border text-sm ${focusCls} bg-background`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
      <DialogContent className="sm:max-w-[480px] bg-card rounded-[0.75rem] shadow-[0_25px_50%_rgba(0,0,0,0.25)] p-6 border border-border">
        <DialogHeader className="pb-2 border-b border-border">
          <DialogTitle className="text-[1.125rem] font-bold text-foreground">
            Nova Contagem
          </DialogTitle>
          <DialogDescription className="text-sm text-muted-foreground">
            Preencha as informações para criar uma nova contagem de estoque
          </DialogDescription>
        </DialogHeader>
        {submitting ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10">
            <Loader2 className="w-6 h-6 animate-spin text-[hsl(152_62%_38%)]" />
            <p className="text-sm text-muted-foreground">Criando itens da contagem...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4 pt-4">
            <div className="space-y-1">
              <Label htmlFor="c-data" className={labelCls}>
                Data da contagem
              </Label>
              <Input
                id="c-data"
                type="date"
                required
                value={data}
                onChange={(e) => setData(e.target.value)}
                className={inputCls}
              />
            </div>

            <div className="space-y-1">
              <Label className={labelCls}>Unidade</Label>
              <Select value={filialId} onValueChange={setFilialId}>
                <SelectTrigger className={inputCls}>
                  <SelectValue placeholder="Escolha a filial" />
                </SelectTrigger>
                <SelectContent>
                  {filiaisEstoque.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Template Dropdown */}
            <div className="space-y-1">
              <Label className={labelCls}>Template</Label>
              <Select value={templateId} onValueChange={setTemplateId} disabled={loadingTemplates}>
                <SelectTrigger className={inputCls}>
                  <SelectValue placeholder="Sem template (todos os insumos)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Sem template (todos os insumos)</SelectItem>
                  {templatesList.map((tmpl) => (
                    <SelectItem key={tmpl.id} value={tmpl.id}>
                      {tmpl.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {templatesList.length === 0 && !loadingTemplates && (
                <p className="text-[11px] text-muted-foreground italic mt-1">
                  Nenhum template cadastrado para esta filial. A contagem usará todos os insumos
                  ativos.
                </p>
              )}
            </div>

            <div className="space-y-1">
              <Label className={labelCls}>Tipo de contagem</Label>
              <Select value={tipo} onValueChange={(v) => setTipo(v as TipoContagem)}>
                <SelectTrigger className={inputCls}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIPO_OPTIONS.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className={labelCls}>Responsável</Label>
              <div className="flex items-center gap-2 h-10 rounded-lg border border-border bg-muted/40 px-3">
                <Check className="w-4 h-4 text-[hsl(152_62%_38%)] shrink-0" />
                <span className="text-sm text-foreground truncate">{responsavel}</span>
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="h-11 rounded-lg border-border"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={!filialId}
                className="h-11 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Criar Contagem
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

/* ============================ detail page ============================ */

type ItemSortField = 'default' | 'item' | 'codigo' | 'categoria' | 'estoque_sistema' | 'divergencia'
type SortOrder = 'asc' | 'desc'

/* ============================ accumulator item row component ============================ */

interface ItemAccumulatorRowProps {
  item: ContagemItem
  status: StatusContagem
  shouldAutoFocus?: boolean
  onSave: (
    item: ContagemItem,
    estoqueFisico: number | null,
    parciais: number[] | null,
    conferido: boolean,
    divergencia: number | null,
  ) => Promise<void>
  // Drag and drop props
  isDraggable?: boolean
  isDragging?: boolean
  showDropTop?: boolean
  showDropBottom?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDragLeave?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: (e: React.DragEvent) => void
  onMoveUp?: () => void
  onMoveDown?: () => void
  canMoveUp?: boolean
  canMoveDown?: boolean
}

function ItemAccumulatorRow({
  item,
  status,
  shouldAutoFocus = false,
  onSave,
  isDraggable = false,
  isDragging = false,
  showDropTop = false,
  showDropBottom = false,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onMoveUp,
  onMoveDown,
  canMoveUp = false,
  canMoveDown = false,
}: ItemAccumulatorRowProps) {
  const isEmAndamento = status === 'Em andamento'
  const isConferido = item.conferido

  // Mode: 'acumular' | 'simples' - O modo padrão agora é SEMPRE 'simples'
  const [mode, setMode] = useState<'acumular' | 'simples'>('simples')
  const [isEditing, setIsEditing] = useState(!isConferido)
  const [saving, setSaving] = useState(false)

  // Accumulator mode states
  const [inputVal, setInputVal] = useState('')
  const [partials, setPartials] = useState<number[]>(() => {
    const norm = normalizeContagemParciais(item.contagem_parciais, item.estoque_fisico)
    return norm && norm.length > 0 ? norm : []
  })

  // Simple mode input state
  const [simpleInputVal, setSimpleInputVal] = useState<string>(() => {
    if (item.estoque_fisico !== null && item.estoque_fisico !== undefined) {
      return String(item.estoque_fisico)
    }
    return ''
  })

  const inputRef = useRef<HTMLInputElement>(null)

  // Sync state if item changes from outside
  useEffect(() => {
    const norm = normalizeContagemParciais(item.contagem_parciais, item.estoque_fisico)
    setPartials(norm && norm.length > 0 ? norm : [])

    if (item.estoque_fisico !== null && item.estoque_fisico !== undefined) {
      setSimpleInputVal(String(item.estoque_fisico))
    } else {
      setSimpleInputVal('')
    }

    if (item.conferido) {
      setIsEditing(false)
    }
  }, [item.contagem_parciais, item.estoque_fisico, item.conferido])

  // Auto-focus input when editing becomes true in Em andamento (apenas se shouldAutoFocus for true)
  useEffect(() => {
    if (isEmAndamento && isEditing && shouldAutoFocus) {
      const timer = setTimeout(() => {
        inputRef.current?.focus()
      }, 50)
      return () => clearTimeout(timer)
    }
  }, [isEmAndamento, isEditing, mode, shouldAutoFocus])

  const currentTotal = useMemo(() => {
    if (mode === 'simples') {
      const parsed = parseFloat(simpleInputVal.replace(',', '.'))
      return isNaN(parsed) ? 0 : parsed
    }
    return partials.reduce((acc, n) => acc + (Number(n) || 0), 0)
  }, [mode, partials, simpleInputVal])

  const div = item.divergencia
  const divColor =
    div === null
      ? 'text-muted-foreground'
      : div === 0
        ? 'text-[hsl(152_62%_38%)]'
        : div > 0
          ? 'text-[hsl(215_90%_50%)]'
          : 'text-[hsl(0_84%_60%)]'

  const handleAddPartial = () => {
    const trimmed = inputVal.trim()
    if (!trimmed) return
    const num = parseFloat(trimmed.replace(',', '.'))
    if (isNaN(num) || num <= 0) return

    setPartials((prev) => [...prev, num])
    setInputVal('')
    inputRef.current?.focus()
  }

  const handleRemovePartial = (indexToRemove: number) => {
    setPartials((prev) => prev.filter((_, idx) => idx !== indexToRemove))
  }

  const handleClearPartials = () => {
    setPartials([])
    setInputVal('')
    setSimpleInputVal('')
  }

  const handleLancar = async () => {
    let finalFisico: number | null = null
    let finalParciais: number[] | null = null

    if (mode === 'acumular') {
      if (partials.length === 0) {
        // If input has a value, include it
        const trimmed = inputVal.trim()
        if (trimmed) {
          const num = parseFloat(trimmed.replace(',', '.'))
          if (!isNaN(num) && num > 0) {
            finalParciais = [num]
            finalFisico = num
          }
        }
      } else {
        finalParciais = [...partials]
        finalFisico = partials.reduce((acc, n) => acc + (Number(n) || 0), 0)
      }
    } else {
      const trimmed = simpleInputVal.trim()
      if (trimmed !== '') {
        const parsed = parseFloat(trimmed.replace(',', '.'))
        if (!isNaN(parsed)) {
          finalFisico = parsed
          finalParciais = [parsed]
        }
      }
    }

    if (finalFisico === null) {
      finalFisico = 0
      finalParciais = [0]
    }

    const sistema = item.estoque_sistema ?? 0
    const divergencia = finalFisico - sistema

    setSaving(true)
    try {
      await onSave(item, finalFisico, finalParciais, true, divergencia)
      setIsEditing(false)
      setInputVal('')
    } catch {
      // Handled in onSave
    } finally {
      setSaving(false)
    }
  }

  const handleStartEdit = () => {
    setIsEditing(true)
  }

  const rowBorderLeft = item.conferido ? `3px solid ${PRIMARY}` : '3px solid transparent'

  // READ-ONLY VIEW for Finalizada / Conferida status OR collapsed Conferido state
  if (!isEmAndamento || (!isEditing && isConferido)) {
    return (
      <div
        className={`relative p-4 rounded-xl border border-border bg-card shadow-xs space-y-3 transition-all hover:bg-muted/30 ${
          isDragging
            ? 'opacity-40 scale-[0.99] border-dashed border-primary shadow-lg ring-2 ring-primary/20'
            : ''
        }`}
        style={{ borderLeft: rowBorderLeft }}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {showDropTop && (
          <div className="absolute -top-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
        )}
        {showDropBottom && (
          <div className="absolute -bottom-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
        )}

        {/* Row 1: Item header info & Divergência */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {isDraggable && (
              <div
                draggable
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                title="Arrastar para reordenar"
                aria-label="Arrastar para reordenar"
                className="mt-0.5 cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground p-1 -ml-1 rounded transition-colors touch-none select-none shrink-0"
              >
                <GripVertical className="w-4 h-4" />
              </div>
            )}
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-base text-foreground truncate">{item.item}</span>
                {item.codigo && (
                  <span className="font-mono text-xs text-muted-foreground">({item.codigo})</span>
                )}
              </div>
              <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                {item.categoria && <span>{item.categoria}</span>}
                {item.categoria && item.unidade_medida && <span>•</span>}
                {item.unidade_medida && <span>Unid: {item.unidade_medida}</span>}
                <span>•</span>
                <span>Sistema: {formatNumber(item.estoque_sistema)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
            <div className="text-right">
              <span className="text-[10px] uppercase font-semibold tracking-wider text-muted-foreground block">
                Físico
              </span>
              <span className="text-base font-bold font-mono text-foreground tabular-nums">
                {formatNumber(item.estoque_fisico)}
              </span>
            </div>

            <div className="text-right">
              <span className="text-[10px] uppercase font-semibold tracking-wider text-muted-foreground block">
                Divergência
              </span>
              <span className={`text-base font-bold font-mono tabular-nums ${divColor}`}>
                {formatSigned(div ?? 0)}
              </span>
            </div>

            <div className="shrink-0">
              {isEmAndamento ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleStartEdit}
                  aria-label="Editar contagem"
                  className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground gap-1 ml-1"
                >
                  <Edit2 className="w-3.5 h-3.5" /> Editar
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {/* Read-only chips list if partials exist */}
        <div>
          {(() => {
            const normParciais = normalizeContagemParciais(item.contagem_parciais)
            if (!normParciais || normParciais.length === 0) return null
            return (
              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-border/50">
                <span className="text-[11px] text-muted-foreground mr-1">Parciais:</span>
                {normParciais.map((val, idx) => (
                  <span
                    key={`contagens-readonly-partial-${idx}-${val}`}
                    className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-mono bg-muted/80 text-muted-foreground border border-border/60 opacity-85"
                  >
                    {formatNumber(val)}
                  </span>
                ))}
              </div>
            )
          })()}
        </div>
      </div>
    )
  }

  // ACCUMULATOR ACTIVE / EDITING VIEW (Status Em andamento)
  return (
    <div
      className={`relative p-4 rounded-xl border border-border bg-card shadow-xs space-y-4 transition-all ${
        isDragging
          ? 'opacity-40 scale-[0.99] border-dashed border-primary shadow-lg ring-2 ring-primary/20'
          : ''
      }`}
      style={{ borderLeft: rowBorderLeft }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {showDropTop && (
        <div className="absolute -top-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
      )}
      {showDropBottom && (
        <div className="absolute -bottom-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
      )}

      {/* Row 1: Item header info & Mode Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border/60 pb-3">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {isDraggable && (
            <div
              draggable
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              title="Arrastar para reordenar"
              aria-label="Arrastar para reordenar"
              className="mt-0.5 cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground p-1 -ml-1 rounded transition-colors touch-none select-none shrink-0"
            >
              <GripVertical className="w-4 h-4" />
            </div>
          )}
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-base text-foreground truncate">{item.item}</span>
              {item.codigo && (
                <span className="font-mono text-xs text-muted-foreground">({item.codigo})</span>
              )}
            </div>
            <div className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
              {item.categoria && <span>{item.categoria}</span>}
              {item.categoria && item.unidade_medida && <span>•</span>}
              {item.unidade_medida && <span>Unid: {item.unidade_medida}</span>}
              <span>•</span>
              <span className="font-medium text-foreground/80">
                Estoque Sistema: {formatNumber(item.estoque_sistema)}
              </span>
            </div>
          </div>
        </div>

        {/* Mode Toggle Button */}
        <div className="flex items-center gap-1 self-start sm:self-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMode(mode === 'acumular' ? 'simples' : 'acumular')}
            aria-label="Alternar modo de contagem"
            className="h-8 px-2 text-xs font-medium text-muted-foreground hover:text-foreground border border-border/70 rounded-md"
          >
            Modo:{' '}
            <strong className="ml-1 text-foreground">
              {mode === 'acumular' ? 'Acumular' : 'Simples'}
            </strong>
          </Button>
        </div>
      </div>

      {/* Row 2: Accumulator Mode */}
      {mode === 'acumular' ? (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            {/* Number input for partial */}
            <div className="flex-1 min-w-[140px]">
              <Input
                ref={inputRef}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                placeholder="0"
                aria-label="Contagem parcial"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddPartial()
                  }
                }}
                className="h-11 min-h-[44px] text-base font-mono rounded-lg border-border bg-background focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]"
              />
            </div>

            {/* Add Partial Button */}
            <Button
              type="button"
              onClick={handleAddPartial}
              disabled={!inputVal.trim() || parseFloat(inputVal.replace(',', '.')) <= 0}
              aria-label="Adicionar parcial"
              className="h-11 min-h-[44px] px-4 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-1.5 shrink-0 disabled:opacity-40"
            >
              <Plus className="w-4 h-4" /> Adicionar
            </Button>

            {/* Total Display */}
            <div className="flex items-center justify-between sm:justify-center gap-2 px-3 py-2 bg-muted/50 rounded-lg border border-border/70 min-w-[130px]">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Total:</span>
              <span className="text-lg font-bold font-mono text-foreground tabular-nums">
                {formatNumber(currentTotal)}
              </span>
            </div>

            {/* Lancar Confirm Button */}
            <Button
              type="button"
              onClick={handleLancar}
              disabled={saving || (partials.length === 0 && !inputVal.trim())}
              aria-label="Confirmar contagem"
              className="relative h-11 min-h-[44px] px-6 rounded-lg bg-[hsl(152_62%_38%)] font-bold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 shadow-xs shrink-0 w-full sm:w-auto disabled:opacity-40"
            >
              <span
                className={`inline-flex items-center gap-2 ${
                  saving ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>Lançar</span>
              </span>
              <span
                aria-hidden={!saving}
                className={`absolute inset-0 inline-flex items-center justify-center gap-2 ${
                  saving ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Lançando...</span>
              </span>
            </Button>

            {/* Limpar Button */}
            <div className="shrink-0">
              {partials.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearPartials}
                  aria-label="Limpar parciais"
                  className="h-11 min-h-[44px] px-3 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                >
                  Limpar
                </Button>
              ) : null}
            </div>
          </div>

          {/* Chips list of partials */}
          <div>
            {partials.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                <span className="text-xs text-muted-foreground mr-1">
                  Parciais ({partials.length}):
                </span>
                {partials.map((val, idx) => (
                  <div
                    key={`contagens-partial-${idx}-${val}`}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full text-xs font-mono bg-muted text-foreground border border-border shadow-2xs"
                  >
                    <span>{formatNumber(val)}</span>
                    <button
                      type="button"
                      onClick={() => handleRemovePartial(idx)}
                      aria-label={`Remover parcial ${val}`}
                      className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-muted-foreground/20 text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        /* Row 2: Simple Mode */
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 min-w-[140px]">
            <Input
              ref={inputRef}
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder="0"
              aria-label="Contagem fisica"
              value={simpleInputVal}
              onChange={(e) => setSimpleInputVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleLancar()
                }
              }}
              className="h-11 min-h-[44px] text-base font-mono rounded-lg border-border bg-background focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]"
            />
          </div>

          <Button
            type="button"
            onClick={handleLancar}
            disabled={saving || simpleInputVal.trim() === ''}
            aria-label="Confirmar contagem"
            className="relative h-11 min-h-[44px] px-6 rounded-lg bg-[hsl(152_62%_38%)] font-bold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 shadow-xs shrink-0 w-full sm:w-auto disabled:opacity-40"
          >
            <span
              className={`inline-flex items-center gap-2 ${
                saving ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              <Check className="w-4 h-4" />
              <span>Lançar</span>
            </span>
            <span
              aria-hidden={!saving}
              className={`absolute inset-0 inline-flex items-center justify-center gap-2 ${
                saving ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Lançando...</span>
            </span>
          </Button>
        </div>
      )}
    </div>
  )
}

/* ============================ contagem detail page ============================ */

function ContagemDetail({ id }: { id: string }) {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { user } = useAuth()
  const {
    contagem,
    itens,
    progress,
    summary,
    loadingContagem,
    loadingItens,
    errorContagem,
    errorItens,
    refetchItens,
    refetchContagem,
    updateContagemItem,
    validateContagem,
    deleteContagem,
  } = useContagemDetail(id)

  const { finalizeContagem, finalizeLoading } = useContagens()

  /* ----- search + filter ----- */
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [conferidoFilter, setConferidoFilter] = useState<string>('Pendentes')
  const [categoriaFilter, setCategoriaFilter] = useState<string>('Todas')

  // Collapsed sections map: group key -> isCollapsed boolean
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})

  // Drag and drop state
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null)
  const [draggingGroupKey, setDraggingGroupKey] = useState<string | null>(null)
  const [dragOverTarget, setDragOverTarget] = useState<{
    id: string
    position: 'above' | 'below'
  } | null>(null)
  const [isReordering, setIsReordering] = useState(false)

  useEffect(() => {
    const handler = setTimeout(() => setSearch(searchInput.trim()), 300)
    return () => clearTimeout(handler)
  }, [searchInput])

  /* ----- finalize dialog ----- */
  const [finalizeOpen, setFinalizeOpen] = useState(false)

  /* ----- validate confirmation dialog ----- */
  const [validateOpen, setValidateOpen] = useState(false)
  const [validating, setValidating] = useState(false)

  /* ----- delete dialog ----- */
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deletingDetail, setDeletingDetail] = useState(false)

  /* ----- share link dialog ----- */
  const [shareOpen, setShareOpen] = useState(false)
  const [shareLoading, setShareLoading] = useState(false)
  const [revokingLink, setRevokingLink] = useState(false)
  const [shareToken, setShareToken] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  const isManagerOrAdmin = user?.role === 'Admin' || user?.role === 'Gestor'

  const handleOpenShare = useCallback(async () => {
    if (!id) return
    setShareOpen(true)
    setShareLoading(true)
    try {
      const res = await generateContagemLink(id)
      setShareToken(res.token)
    } catch (err: unknown) {
      console.error(err)
      styledToast(toast, 'error', 'Não foi possível gerar o link compartilhado.')
    } finally {
      setShareLoading(false)
    }
  }, [id, toast])

  const handleCopyLink = useCallback(
    async (linkUrl: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(linkUrl)
        } else {
          const textarea = document.createElement('textarea')
          textarea.value = linkUrl
          document.body.appendChild(textarea)
          textarea.select()
          document.execCommand('copy')
          document.body.removeChild(textarea)
        }
        setCopied(true)
        styledToast(toast, 'success', 'Link copiado para a área de transferência!', 2000)
        setTimeout(() => setCopied(false), 2500)
      } catch (_) {
        styledToast(toast, 'error', 'Não foi possível copiar o link.')
      }
    },
    [toast],
  )

  const handleRevokeLink = useCallback(async () => {
    if (!id) return
    setRevokingLink(true)
    try {
      await revokeContagemLink(id)
      setShareToken(null)
      styledToast(toast, 'success', 'Link revogado com sucesso. Ele não poderá mais ser acessado.')
      setShareOpen(false)
    } catch (err: unknown) {
      console.error(err)
      styledToast(toast, 'error', 'Não foi possível revogar o link.')
    } finally {
      setRevokingLink(false)
    }
  }, [id, toast])

  /* ----- unique categorias (derived from itens) ----- */
  const categorias = useMemo(() => {
    const set = new Set<string>()
    for (const it of itens) {
      if (it.categoria) set.add(it.categoria)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [itens])

  /* ----- filtered items ----- */
  const filteredItens = useMemo(() => {
    const term = search.toLowerCase()
    return itens.filter((it) => {
      const matchesSearch =
        !term ||
        (it.item || '').toLowerCase().includes(term) ||
        (it.codigo || '').toLowerCase().includes(term)
      const matchesConferido =
        conferidoFilter === 'Todos' ||
        (conferidoFilter === 'Pendentes' && !it.conferido) ||
        (conferidoFilter === 'Conferidos' && it.conferido)
      const matchesCategoria = categoriaFilter === 'Todas' || it.categoria === categoriaFilter
      return matchesSearch && matchesConferido && matchesCategoria
    })
  }, [itens, search, conferidoFilter, categoriaFilter])

  /* Group filtered items by ambienteId */
  const groupedSections = useMemo(() => {
    const map = new Map<string, { nome: string; items: ContagemItem[] }>()
    const semAmbienteKey = '__SEM_AMBIENTE__'

    for (const it of filteredItens) {
      const ambId = it.ambienteId || null
      const ambNome = it.expand?.ambienteId?.nome || (ambId ? 'Ambiente' : 'Sem ambiente')

      const key = ambId || semAmbienteKey
      if (!map.has(key)) {
        map.set(key, {
          nome: ambId ? ambNome : 'Sem ambiente',
          items: [],
        })
      }
      map.get(key)!.items.push(it)
    }

    // Sort items inside each group by ordem ASC then by item nome ASC
    const sections: { key: string; nome: string; items: ContagemItem[] }[] = []
    for (const [key, val] of map.entries()) {
      const sorted = val.items.slice()
      sorted.sort((a, b) => {
        const oa = a.ordem ?? 0
        const ob = b.ordem ?? 0
        if (oa !== ob) return oa - ob
        return (a.item || '').localeCompare(b.item || '', 'pt-BR')
      })

      sections.push({
        key,
        nome: val.nome,
        items: sorted,
      })
    }

    // Sort sections: named environments first, 'Sem ambiente' last
    sections.sort((a, b) => {
      if (a.key === semAmbienteKey) return 1
      if (b.key === semAmbienteKey) return -1
      return a.nome.localeCompare(b.nome, 'pt-BR')
    })

    return sections
  }, [filteredItens])

  // Se o primeiro grupo com itens estiver colapsado, expande automaticamente para permitir foco no primeiro item
  useEffect(() => {
    if (groupedSections.length > 0) {
      const firstGroup = groupedSections.find((g) => g.items.length > 0)
      if (firstGroup && collapsedGroups[firstGroup.key]) {
        setCollapsedGroups((prev) => ({
          ...prev,
          [firstGroup.key]: false,
        }))
      }
    }
  }, [groupedSections, collapsedGroups])

  // Identifica o ID do primeiro item visível (respeitando grupos não colapsados)
  const firstVisibleItemId = useMemo(() => {
    for (const group of groupedSections) {
      const isCollapsed = Boolean(collapsedGroups[group.key])
      if (!isCollapsed && group.items.length > 0) {
        return group.items[0].id
      }
    }
    return null
  }, [groupedSections, collapsedGroups])

  const toggleGroupCollapse = (groupKey: string) => {
    setCollapsedGroups((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }))
  }

  /* ----- drag and drop handler ----- */
  const handleItemDragStart = (e: React.DragEvent, itemId: string, groupKey: string) => {
    e.dataTransfer.setData('text/plain', itemId)
    e.dataTransfer.effectAllowed = 'move'
    setDraggingItemId(itemId)
    setDraggingGroupKey(groupKey)
  }

  const handleItemDragOver = (e: React.DragEvent, targetId: string, groupKey: string) => {
    if (!draggingItemId || draggingItemId === targetId) return
    // Impedir drag entre ambientes diferentes
    if (draggingGroupKey !== groupKey) return

    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const offset = e.clientY - rect.top
    const position = offset < rect.height / 2 ? 'above' : 'below'
    if (!dragOverTarget || dragOverTarget.id !== targetId || dragOverTarget.position !== position) {
      setDragOverTarget({ id: targetId, position })
    }
  }

  const handleItemDragLeave = (e: React.DragEvent, targetId: string) => {
    const related = e.relatedTarget as Node | null
    if (related && (e.currentTarget as HTMLElement).contains(related)) return
    if (dragOverTarget?.id === targetId) {
      setDragOverTarget(null)
    }
  }

  const handleItemDragEnd = () => {
    setDraggingItemId(null)
    setDraggingGroupKey(null)
    setDragOverTarget(null)
  }

  const handleItemDrop = async (
    e: React.DragEvent,
    targetItem: ContagemItem,
    groupKey: string,
    groupItems: ContagemItem[],
  ) => {
    e.preventDefault()
    const sourceId = draggingItemId || e.dataTransfer.getData('text/plain')
    const targetId = targetItem.id

    if (!sourceId || sourceId === targetId || draggingGroupKey !== groupKey) {
      handleItemDragEnd()
      return
    }

    const dropPos = dragOverTarget?.position ?? 'below'
    handleItemDragEnd()

    // Mapear ordem anterior de cada item para evitar requisições extras
    const previousOrderMap = new Map<string, number | null | undefined>()
    for (const it of groupItems) {
      previousOrderMap.set(it.id, it.ordem)
    }

    // Reordenar a lista do grupo
    const reorderedGroup = reorderArrayWithinGroup(groupItems, sourceId, targetId, dropPos)

    // Atualizar no backend contagem_itens e sincronizar template de origem (se houver)
    setIsReordering(true)
    try {
      await persistContagemItensReorder({
        contagemId: id,
        templateId: contagem?.templateId,
        orderedItens: reorderedGroup.map((it) => ({
          id: it.id,
          ordem: it.ordem ?? 1,
          skuId: it.skuId,
          ambienteId: it.ambienteId,
          ordemAnterior: previousOrderMap.get(it.id),
        })),
      })
      await refetchItens()
      styledToast(toast, 'success', 'Ordem atualizada com sucesso', 1500)
    } catch (err) {
      console.error(err)
      styledToast(toast, 'error', 'Erro ao salvar nova ordem dos itens.')
    } finally {
      setIsReordering(false)
    }
  }

  /* ----- save accumulator count ----- */
  const handleSaveItemAccumulator = useCallback(
    async (
      item: ContagemItem,
      estoqueFisico: number | null,
      parciais: number[] | null,
      conferido: boolean,
      divergencia: number | null,
    ) => {
      try {
        await updateContagemItem(item.id, estoqueFisico, parciais, conferido, divergencia)
        styledToast(toast, 'success', 'Contagem lançada', 1500)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar a contagem. Tente novamente.'),
        )
        throw err
      }
    },
    [updateContagemItem, toast],
  )

  /* ----- finalize / conferir / validate ----- */
  const handleFinalize = useCallback(async () => {
    if (!id) return
    try {
      const res = await finalizeContagem(id)
      setFinalizeOpen(false)
      styledToast(toast, 'success', res.mensagem || 'Contagem finalizada.')
      await refetchContagem()
      await refetchItens()
    } catch (err) {
      console.error(err)
      styledToast(
        toast,
        'error',
        obterMensagemErroUnificada(err, 'Não foi possível finalizar a contagem. Tente novamente.'),
      )
    }
  }, [id, finalizeContagem, refetchContagem, refetchItens, toast])

  const handleValidateConfirm = useCallback(async () => {
    if (!user?.id) {
      styledToast(toast, 'error', 'Usuário não autenticado.')
      return
    }
    setValidating(true)
    try {
      await validateContagem(user.id)
      setValidateOpen(false)
      styledToast(toast, 'success', 'Contagem validada com sucesso.')
      await refetchContagem()
      await refetchItens()
    } catch (err) {
      console.error(err)
      styledToast(toast, 'error', 'Não foi possível validar a contagem. Tente novamente.')
    } finally {
      setValidating(false)
    }
  }, [user, validateContagem, refetchContagem, refetchItens, toast])

  const handleDeleteDetail = useCallback(async () => {
    setDeletingDetail(true)
    try {
      await deleteContagem()
      styledToast(toast, 'success', 'Contagem excluída.')
      navigate('/contagens')
    } catch (err) {
      console.error(err)
      styledToast(
        toast,
        'error',
        obterMensagemErroUnificada(err, 'Não foi possível excluir a contagem. Tente novamente.'),
      )
    } finally {
      setDeletingDetail(false)
    }
  }, [deleteContagem, toast, navigate])

  /* ----- export CSV ----- */
  const handleExport = useCallback(() => {
    if (!contagem) return
    const headers = [
      'Código',
      'Item',
      'Categoria',
      'Ambiente',
      'Unidade',
      'Estoque Sistema',
      'Processado',
      'Estoque Físico',
      'Divergência',
      'Conferido',
    ]
    const escape = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v)
      if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`
      return s
    }
    const rows = itens.map((it) =>
      [
        it.codigo,
        it.item,
        it.categoria,
        it.expand?.ambienteId?.nome || 'Sem ambiente',
        it.unidade_medida,
        it.estoque_sistema ?? '',
        it.processado ?? '',
        it.estoque_fisico ?? '',
        it.divergencia ?? '',
        it.conferido ? 'Sim' : 'Não',
      ]
        .map(escape)
        .join(','),
    )
    const csv = [headers.join(','), ...rows].join('\n')
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const unidadeSlug = UNIDADE_STYLE[contagem.unidade]?.label || contagem.unidade
    a.href = url
    a.download = `contagem-${contagem.data.slice(0, 10)}-${unidadeSlug}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, [contagem, itens])

  const totalItens = contagem?.total_itens ?? itens.length
  const itensConferidos = itens.filter((i) => i.conferido).length
  const canFinalize =
    contagem?.status === 'Em andamento' && totalItens > 0 && itensConferidos >= totalItens
  const itensNaoConferidos = Math.max(0, totalItens - itensConferidos)

  /* ----- error toast ----- */
  useEffect(() => {
    if (errorItens || errorContagem) {
      styledToast(toast, 'error', 'Erro ao carregar contagem. Tente novamente.')
    }
  }, [errorItens, errorContagem, toast])

  const loading = loadingContagem || loadingItens

  /* ----- UX State 3: Error with retry ----- */
  if (errorContagem && !contagem && !loading) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 px-4 text-center bg-card rounded-xl border border-border">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <h3 className="text-lg font-semibold text-foreground">
          Erro ao carregar contagem. Tente novamente.
        </h3>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => navigate('/contagens')}
            className="border-border"
          >
            <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
          </Button>
          <Button onClick={refetchContagem} className="bg-[hsl(152_62%_38%)] text-white gap-2">
            <RefreshCw className="w-4 h-4" /> Tentar novamente
          </Button>
        </div>
      </div>
    )
  }

  /* ----- UX State 2: Empty contagem or Not Found ----- */
  if (!loadingContagem && !contagem) {
    return (
      <div className="flex flex-col items-center gap-4 py-16 px-4 text-center bg-card rounded-xl border border-border">
        <AlertCircle className="w-12 h-12 text-destructive" />
        <h3 className="text-lg font-semibold text-foreground">Contagem não encontrada</h3>
        <Button variant="outline" onClick={() => navigate('/contagens')} className="border-border">
          <ArrowLeft className="w-4 h-4 mr-2" /> Voltar para contagens
        </Button>
      </div>
    )
  }

  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  /* Audit Banner Data */
  const contadorDisplay =
    contagem?.expand?.contadorId?.name || contagem?.responsavel || 'Não definido'
  const dataContagemDisplay = contagem?.dataContagem
    ? formatBRDate(contagem.dataContagem)
    : 'Em andamento'
  const templateDisplay = contagem?.expand?.templateId?.nome || 'Todos os insumos'
  const validadoPorDisplay = contagem?.expand?.gestorValidadorId?.name || 'Não definido'
  const dataValidacaoDisplay = formatBRDate(contagem?.dataValidacao)

  const renderAuditBanner = () => {
    if (!contagem) return null

    const status = contagem.status

    return (
      <div className="bg-card rounded-xl border border-border p-4 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Audit Metrics Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 flex-1">
            {/* Contador */}
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                  Contador
                </span>
                <span className="font-semibold text-sm text-primary truncate block">
                  {contadorDisplay}
                </span>
              </div>
            </div>

            {/* Data da Contagem */}
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                <Calendar className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                  Data da Contagem
                </span>
                <span className="font-semibold text-sm text-primary truncate block">
                  {dataContagemDisplay}
                </span>
              </div>
            </div>

            {/* Template */}
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                <Layout className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                  Template
                </span>
                <span className="font-semibold text-sm text-primary truncate block">
                  {templateDisplay}
                </span>
              </div>
            </div>

            {/* Validado por (Only in status Conferida) */}
            {status === 'Conferida' && (
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                  <Shield className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                    Validado por
                  </span>
                  <span className="font-semibold text-sm text-primary truncate block">
                    {validadoPorDisplay}
                  </span>
                </div>
              </div>
            )}

            {/* Data de Validação (Only in status Conferida) */}
            {status === 'Conferida' && (
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md bg-muted/60 flex items-center justify-center shrink-0 text-muted-foreground">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold block">
                    Data de Validação
                  </span>
                  <span className="font-semibold text-sm text-primary truncate block">
                    {dataValidacaoDisplay}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Action button in Finalizada mode: Validar */}
          {status === 'Finalizada' && isManagerOrAdmin && (
            <div className="flex items-center justify-end shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-border">
              <Button
                type="button"
                onClick={() => setValidateOpen(true)}
                aria-label="Validar contagem"
                className="h-10 px-5 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 shadow-xs"
              >
                <Shield className="w-4 h-4" /> Validar
              </Button>
            </div>
          )}
        </div>
      </div>
    )
  }

  const renderActionToolbar = () => (
    <div className="bg-card border-b border-border sticky top-16 z-[5] flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="relative w-full md:w-[240px]">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Buscar insumo..."
          disabled={loading}
          aria-label="Buscar insumo"
          className={`h-10 rounded-lg border-border pl-10 pr-3 text-sm placeholder:text-muted-foreground ${focusCls}`}
        />
        {searchInput && (
          <button
            onClick={() => setSearchInput('')}
            aria-label="Limpar busca"
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground h-8 w-8 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <Select value={categoriaFilter} onValueChange={setCategoriaFilter} disabled={loading}>
        <SelectTrigger
          className={`h-10 w-[180px] rounded-lg border-border bg-card pr-8 text-sm ${focusCls}`}
          aria-label="Filtrar por categoria"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="Todas">Todas as categorias</SelectItem>
          {categorias.map((cat) => (
            <SelectItem key={cat} value={cat}>
              {cat}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <Select value={conferidoFilter} onValueChange={setConferidoFilter} disabled={loading}>
        <SelectTrigger
          className={`h-10 w-[160px] rounded-lg border-border bg-card pr-8 text-sm ${focusCls}`}
          aria-label="Filtrar por conferido"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {CONFERIDO_FILTERS.map((c) => (
            <SelectItem key={c} value={c}>
              {c}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="ml-auto flex items-center gap-2">
        {contagem?.status === 'Em andamento' && (
          <Button
            variant="outline"
            onClick={() => setDeleteOpen(true)}
            className="h-9 rounded-lg border-destructive/40 text-destructive hover:bg-destructive/10 gap-2"
            aria-label="Excluir contagem"
          >
            <Trash2 className="w-4 h-4" /> Excluir
          </Button>
        )}
      </div>
    </div>
  )

  const renderSkeletonState = () => (
    <div className="space-y-6">
      {/* Skeleton Banner */}
      <div className="bg-card rounded-xl border border-border p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="h-10 bg-muted/60 rounded-lg animate-pulse" />
          <div className="h-10 bg-muted/60 rounded-lg animate-pulse" />
          <div className="h-10 bg-muted/60 rounded-lg animate-pulse" />
        </div>
      </div>
      {/* Skeleton Groups & Rows (6 rows) */}
      <div className="space-y-4">
        <div className="bg-card rounded-xl border border-border overflow-hidden p-4 space-y-3">
          <div className="h-7 w-48 bg-muted/70 rounded-md animate-pulse" />
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 bg-muted/40 rounded-md animate-pulse" />
            ))}
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <div className="space-y-4 animate-in fade-in duration-300 pb-24">
      {/* Header */}
      <div className="border-b border-border pb-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="outline"
            onClick={() => navigate('/contagens')}
            className="h-9 px-2 text-muted-foreground hover:text-foreground border-border gap-2"
            aria-label="Voltar para lista"
          >
            <ArrowLeft className="w-4 h-4" /> Voltar
          </Button>

          <div className="flex items-center gap-2">
            {/* Botão Gerar Link (Visível apenas para Admin/Gestor) */}
            {isManagerOrAdmin && (
              <Button
                type="button"
                variant="outline"
                onClick={handleOpenShare}
                aria-label="Gerar link de contagem"
                className="h-11 px-4 rounded-lg border-border text-foreground font-semibold hover:bg-muted gap-2 shadow-xs"
              >
                <Share2 className="w-4 h-4 text-primary" /> Gerar link
              </Button>
            )}

            {/* Botão Finalizar Contagem no Header junto à navegação existente */}
            {contagem?.status === 'Em andamento' && (
              <TooltipProvider>
                {!canFinalize ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span tabIndex={0} className="inline-block">
                        <Button
                          type="button"
                          disabled
                          aria-label="Finalizar contagem"
                          className="h-11 px-5 rounded-lg bg-primary text-primary-foreground font-semibold gap-2 shadow-xs cursor-not-allowed opacity-60"
                        >
                          <Check className="w-4 h-4" /> Finalizar Contagem
                        </Button>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>{itensNaoConferidos} itens nao conferidos</p>
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  <Button
                    type="button"
                    onClick={() => setFinalizeOpen(true)}
                    disabled={finalizeLoading}
                    aria-label="Finalizar contagem"
                    className="h-11 px-5 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 gap-2 shadow-xs"
                  >
                    {finalizeLoading ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Finalizando...
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" /> Finalizar Contagem
                      </>
                    )}
                  </Button>
                )}
              </TooltipProvider>
            )}
          </div>
        </div>

        {contagem && (
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h1 className="text-[1.25rem] font-bold tracking-tight text-foreground">
                  {formatBRDate(contagem.data)}
                </h1>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <UnidadeBadge value={contagem.unidade} />
                  <StatusBadge value={contagem.status} />
                </div>
                {contagem.responsavel && (
                  <p className="text-sm text-muted-foreground">
                    Responsável: {contagem.responsavel}
                  </p>
                )}
              </div>
              <div className="w-full sm:w-[280px]">
                <ProgressBar
                  conferidos={progress.conferidos}
                  total={progress.total}
                  height={8}
                  label={
                    loading
                      ? 'Carregando...'
                      : `${progress.conferidos} de ${progress.total} itens conferidos (${progress.percentage}%)`
                  }
                />
              </div>
            </div>

            {/* Linha abaixo do header quando status for Finalizada ou Conferida e itens_conferidos == total_itens */}
            {(contagem.status === 'Finalizada' || contagem.status === 'Conferida') &&
              (contagem.itens_conferidos ?? 0) === (contagem.total_itens ?? 0) &&
              (contagem.total_itens ?? 0) > 0 && (
                <p className="text-sm text-muted-foreground">
                  {contagem.total_itens} itens contados e ajustados
                </p>
              )}
          </div>
        )}
      </div>

      {/* UX STATE 1: LOADING SKELETON */}
      {loading ? (
        renderSkeletonState()
      ) : (
        <>
          {/* AUDITORIA BANNER */}
          {renderAuditBanner()}

          {/* Action toolbar */}
          {renderActionToolbar()}

          {/* UX STATE 2: EMPTY ITEMS */}
          {itens.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-16 px-4 text-center bg-card rounded-xl border border-border">
              <ClipboardList className="w-12 h-12 text-muted-foreground" />
              <h3 className="text-lg font-semibold text-foreground">Nenhum item nesta contagem</h3>
              <p className="text-sm text-muted-foreground max-w-[360px]">
                Pode ter ocorrido um erro na inicialização. Tente recriar a contagem.
              </p>
              <Button
                variant="outline"
                onClick={() => navigate('/contagens')}
                className="border-border gap-2"
              >
                <ArrowLeft className="w-4 h-4" /> Voltar
              </Button>
            </div>
          ) : filteredItens.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-12 px-4 text-center bg-card rounded-xl border border-border">
              <Search className="w-12 h-12 text-muted-foreground" />
              <h3 className="text-lg font-semibold text-foreground">Nenhum item encontrado</h3>
              <p className="text-sm text-muted-foreground">Tente ajustar os filtros ou a busca.</p>
            </div>
          ) : (
            /* UX STATE 4: SUCCESS GROUPED BY AMBIENTE */
            <ErrorBoundary
              fallbackTitle="Erro ao exibir itens da contagem."
              fallbackDescription="Ocorreu um erro ao renderizar os itens desta contagem. Use o botão abaixo para recarregar ou copie os detalhes técnicos para suporte."
            >
              <div className="space-y-6">
                {groupedSections.map((group) => {
                  const isCollapsed = Boolean(collapsedGroups[group.key])

                  return (
                    <div
                      key={group.key}
                      className="bg-card rounded-xl border border-border overflow-hidden shadow-xs"
                    >
                      {/* Collapsible Group Header */}
                      <button
                        type="button"
                        onClick={() => toggleGroupCollapse(group.key)}
                        className="w-full flex items-center justify-between px-4 py-3.5 bg-muted/40 hover:bg-muted/70 transition-colors border-b border-border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                        aria-expanded={!isCollapsed}
                      >
                        <div className="flex items-center gap-2.5">
                          <span className="font-bold text-base text-foreground tracking-tight">
                            {group.nome}
                          </span>
                          <Badge
                            variant="secondary"
                            className="font-mono text-xs px-2.5 py-0.5 bg-muted text-foreground border border-border/80"
                          >
                            {group.items.length} {group.items.length === 1 ? 'item' : 'itens'}
                          </Badge>
                        </div>
                        <div className="text-muted-foreground">
                          {isCollapsed ? (
                            <ChevronDown className="w-5 h-5" />
                          ) : (
                            <ChevronUp className="w-5 h-5" />
                          )}
                        </div>
                      </button>

                      {/* Group Items List with Accumulators */}
                      {!isCollapsed && (
                        <div className="p-4 space-y-3">
                          {group.items.map((item, itemIdx) => {
                            const isFirstItem = item.id === firstVisibleItemId
                            const isItemDragging = draggingItemId === item.id
                            const isItemDragOver = dragOverTarget?.id === item.id
                            const canDrag = Boolean(contagem?.status === 'Em andamento')

                            return (
                              <ItemAccumulatorRow
                                key={item.id}
                                item={item}
                                status={contagem?.status || 'Em andamento'}
                                shouldAutoFocus={isFirstItem}
                                onSave={handleSaveItemAccumulator}
                                isDraggable={canDrag}
                                isDragging={isItemDragging}
                                showDropTop={isItemDragOver && dragOverTarget?.position === 'above'}
                                showDropBottom={
                                  isItemDragOver && dragOverTarget?.position === 'below'
                                }
                                onDragStart={(e) => handleItemDragStart(e, item.id, group.key)}
                                onDragOver={(e) => handleItemDragOver(e, item.id, group.key)}
                                onDragLeave={(e) => handleItemDragLeave(e, item.id)}
                                onDrop={(e) => handleItemDrop(e, item, group.key, group.items)}
                                onDragEnd={handleItemDragEnd}
                              />
                            )
                          })}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </ErrorBoundary>
          )}
        </>
      )}

      {/* Summary bar */}
      {contagem && !loading && (
        <div className="border-t border-border bg-card sticky bottom-0 z-[5] px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-4 shadow-md">
          <div className="flex flex-wrap items-center gap-6">
            <SummaryMetric label="Total de Itens" value={String(summary.totalItens)} />
            <SummaryMetric label="Itens Conferidos" value={String(summary.itensConferidos)} />
            <SummaryMetric
              label="Divergência Total"
              value={formatSigned(summary.divergenciaTotal)}
              color={
                summary.divergenciaTotal > 0
                  ? 'text-[hsl(152_62%_38%)]'
                  : summary.divergenciaTotal < 0
                    ? 'text-[hsl(0_84%_60%)]'
                    : undefined
              }
            />
            <SummaryMetric
              label="Itens com Divergência"
              value={String(summary.itensComDivergencia)}
            />
          </div>
          <Button
            variant="outline"
            onClick={handleExport}
            className="h-9 rounded-lg border-border font-semibold gap-2 bg-card hover:bg-[hsl(152_30%_95%)] text-[0.8rem]"
            disabled={itens.length === 0}
          >
            <Download className="w-4 h-4" /> Exportar
          </Button>
        </div>
      )}

      {/* Finalize confirmation dialog */}
      <Dialog open={finalizeOpen} onOpenChange={setFinalizeOpen}>
        <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
        <DialogContent className="sm:max-w-[420px] bg-card rounded-[0.75rem] shadow-[0_25px_50%_rgba(0,0,0,0.25)] p-6 border border-border text-center">
          <DialogHeader className="items-center text-center">
            <div className="flex justify-center mb-2">
              <AlertTriangle className="w-10 h-10" style={{ color: AMBER }} />
            </div>
            <DialogTitle className="text-[1.125rem] font-bold text-foreground">
              Finalizar Contagem
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground mt-2">
              Ao finalizar, o estoque atual de todos os insumos sera ajustado para o valor fisico
              contado. Esta acao nao pode ser desfeita. Deseja continuar?
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-3 mt-6">
            <Button
              type="button"
              variant="outline"
              onClick={() => setFinalizeOpen(false)}
              disabled={finalizeLoading}
              className="h-11 rounded-lg border-border flex-1"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleFinalize}
              disabled={finalizeLoading}
              className="h-11 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90 flex-1 gap-2"
            >
              {finalizeLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Finalizando...
                </>
              ) : (
                'Sim, finalizar'
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Validate Confirmation Dialog (Admin/Gestor) */}
      <AlertDialog open={validateOpen} onOpenChange={setValidateOpen}>
        <AlertDialogContent className="max-w-[420px] bg-card rounded-[0.75rem] shadow-xl p-6 border border-border text-center">
          <AlertDialogHeader className="items-center text-center">
            <div className="flex justify-center mb-2">
              <Shield className="w-10 h-10 text-[hsl(152_62%_38%)]" />
            </div>
            <AlertDialogTitle className="text-[1.125rem] font-bold text-foreground">
              Validar contagem?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground mt-2">
              Ao validar, a contagem será marcada como conferida e não poderá mais ser editada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 flex gap-3 sm:justify-center">
            <AlertDialogCancel
              disabled={validating}
              className="h-11 rounded-lg border-border flex-1"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleValidateConfirm}
              disabled={validating}
              className="h-11 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] flex-1 gap-2"
            >
              {validating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Validando...
                </>
              ) : (
                'Validar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete confirmation */}
      <DeleteContagemDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={handleDeleteDetail}
        loading={deletingDetail}
      />

      {/* Share link dialog */}
      <ShareContagemDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        loading={shareLoading}
        token={shareToken}
        copied={copied}
        revoking={revokingLink}
        contagem={contagem}
        onCopy={handleCopyLink}
        onRevoke={handleRevokeLink}
      />
    </div>
  )
}

/* ============================ share link dialog ============================ */

function ShareContagemDialog({
  open,
  onOpenChange,
  loading,
  token,
  copied,
  revoking,
  contagem,
  onCopy,
  onRevoke,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  loading: boolean
  token: string | null
  copied: boolean
  revoking: boolean
  contagem: Contagem | null
  onCopy: (url: string) => void
  onRevoke: () => void
}) {
  const [confirmRevokeOpen, setConfirmRevokeOpen] = useState(false)

  const shareUrl = useMemo(() => {
    if (!token) return ''
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return `${origin}/contagens/l/${token}`
  }, [token])

  const whatsappUrl = useMemo(() => {
    if (!shareUrl || !contagem) return ''
    const dataFmt = formatBRDate(contagem.data)
    const text = `Contagem de estoque ${contagem.unidade} (${dataFmt}): ${shareUrl}`
    return `https://wa.me/?text=${encodeURIComponent(text)}`
  }, [shareUrl, contagem])

  const handleShareNative = async () => {
    if (typeof navigator !== 'undefined' && navigator.share && contagem && shareUrl) {
      try {
        await navigator.share({
          title: `Contagem ${contagem.unidade}`,
          text: `Contagem de estoque ${contagem.unidade} (${formatBRDate(contagem.data)})`,
          url: shareUrl,
        })
      } catch {
        /* intentionally ignored */
      }
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
        <DialogContent className="sm:max-w-[480px] bg-card rounded-[0.75rem] p-6 border border-border">
          <DialogHeader className="text-left space-y-1.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                <LinkIcon className="w-4 h-4" />
              </div>
              <DialogTitle className="text-lg font-bold text-foreground">
                Link de Contagem
              </DialogTitle>
            </div>
            <DialogDescription className="text-sm text-muted-foreground">
              Compartilhe este link com o responsável pela contagem. Ele poderá acessar pelo celular
              e lançar os itens sem precisar de login.
            </DialogDescription>
          </DialogHeader>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-8 gap-3">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
              <span className="text-sm text-muted-foreground">Gerando link seguro...</span>
            </div>
          ) : shareUrl ? (
            <div className="space-y-4 mt-2">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground">
                  Link público da contagem
                </Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={shareUrl}
                    className="h-10 text-xs font-mono bg-muted/50 border-border select-all"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onCopy(shareUrl)}
                    className="h-10 px-3.5 gap-1.5 shrink-0 border-border font-medium"
                  >
                    {copied ? (
                      <>
                        <CheckIcon className="w-4 h-4 text-emerald-600" /> Copiado!
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" /> Copiar
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <Button
                  asChild
                  className="h-10 rounded-lg bg-[#25D366] text-white hover:bg-[#20ba5a] font-semibold gap-2 w-full shadow-2xs"
                >
                  <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                    <Share2 className="w-4 h-4" /> WhatsApp
                  </a>
                </Button>

                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleShareNative}
                    className="h-10 rounded-lg border-border font-semibold gap-2 w-full"
                  >
                    <Share2 className="w-4 h-4 text-muted-foreground" /> Compartilhar...
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onCopy(shareUrl)}
                    className="h-10 rounded-lg border-border font-semibold gap-2 w-full"
                  >
                    <Copy className="w-4 h-4 text-muted-foreground" /> Copiar link
                  </Button>
                )}
              </div>

              <div className="border-t border-border pt-4 flex items-center justify-between">
                <span className="text-xs text-muted-foreground">Deseja cancelar o acesso?</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setConfirmRevokeOpen(true)}
                  disabled={revoking}
                  className="h-8 text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                >
                  {revoking ? 'Revogando...' : 'Revogar link'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="py-4 text-center text-sm text-destructive">
              Não foi possível obter o link. Tente novamente.
            </div>
          )}

          <DialogFooter className="mt-4 sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-10 rounded-lg border-border"
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmação de revogação */}
      <AlertDialog open={confirmRevokeOpen} onOpenChange={setConfirmRevokeOpen}>
        <AlertDialogContent className="max-w-[420px] bg-card rounded-[0.75rem] p-6 border border-border text-center">
          <AlertDialogHeader className="items-center text-center">
            <div className="flex justify-center mb-2">
              <AlertTriangle className="w-10 h-10 text-destructive" />
            </div>
            <AlertDialogTitle className="text-lg font-bold text-foreground">
              Revogar link de contagem?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground mt-2">
              Ao revogar, qualquer pessoa com este link perderá imediatamente o acesso à contagem.
              Deseja continuar?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="mt-6 flex gap-3 sm:justify-center">
            <AlertDialogCancel className="h-10 rounded-lg border-border flex-1">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmRevokeOpen(false)
                onRevoke()
              }}
              className="h-10 rounded-lg bg-destructive font-semibold text-white hover:bg-destructive/90 flex-1"
            >
              Sim, revogar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function SummaryMetric({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-[0.7rem] uppercase tracking-[0.05em] text-muted-foreground">
        {label}
      </span>
      <span className={`text-base font-bold font-mono tabular-nums ${color ?? 'text-foreground'}`}>
        {value}
      </span>
    </div>
  )
}

/* ============================ delete confirmation dialog ============================ */

function DeleteContagemDialog({
  open,
  onOpenChange,
  onConfirm,
  loading,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  loading: boolean
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[400px] bg-card rounded-[0.75rem] shadow-[0_25px_50%_rgba(0,0,0,0.25)] p-6 border border-border text-center">
        <AlertDialogHeader className="items-center text-center">
          <div className="flex justify-center mb-2">
            <Trash2 className="w-10 h-10" style={{ color: DESTRUCTIVE }} />
          </div>
          <AlertDialogTitle className="text-[1.125rem] font-bold text-foreground">
            Excluir contagem?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm text-muted-foreground mt-2">
            Esta ação não pode ser desfeita. Todos os itens desta contagem serão removidos
            permanentemente.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex gap-3 mt-6">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            className="h-11 rounded-lg border-border flex-1"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className="h-11 rounded-lg bg-[hsl(0_84%_60%)] font-semibold text-white hover:bg-[hsl(0_84%_60%_/_0.9)] flex-1 gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Excluindo...
              </>
            ) : (
              'Excluir'
            )}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/* ============================ page wrapper ============================ */

export default function Contagens() {
  const { id } = useParams<{ id?: string }>()
  if (id) {
    return <ContagemDetail id={id} />
  }
  return <ContagensList />
}
