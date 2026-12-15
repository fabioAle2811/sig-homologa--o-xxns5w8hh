import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Search,
  Plus,
  Users,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Trash2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Check,
  Minus,
  AlertTriangle,
  Download,
  ChevronsUpDown,
  ArrowLeftRight,
  MoreHorizontal,
  Pencil,
} from 'lucide-react'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ClientesAliasTabContent } from '@/components/ClientesAliasTabContent'
import { RevisarDuplicatasTabContent } from '@/components/RevisarDuplicatasTabContent'
import { PendenciasRHTabContent } from '@/components/PendenciasRHTabContent'
import { ApontamentosTabContent } from '@/components/ApontamentosTabContent'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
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
} from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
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
import { ToastAction } from '@/components/ui/toast'
import { useFavorecidos } from '@/hooks/use-favorecidos'
import { favorecidosService } from '@/services/favorecidos'
import { fetchFormasPgto } from '@/services/formas-pgto'
import { fetchDocumentosPadrao } from '@/services/documentos-padrao'
import { fetchCargos } from '@/services/cargos'
import { buscarCnpj } from '@/services/filiais'
import { validarCPF, validarCNPJ } from '@/lib/validacao-documento'
import { aplicarMascaraTelefone } from '@/lib/mascara-telefone'
import { CodBancoBancoInputs } from '@/components/CodBancoBancoInputs'
import type { FormaPgto, DocumentoPadrao, Cargo } from '@/types/cadastros'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import pb from '@/lib/pocketbase/client'
import type {
  Favorecido,
  FavorecidoCreateInput,
  FavorecidoStatusFilter,
  ProfileFilter,
} from '@/types/favorecidos'
import type { TipoFavorecido, CorFavorecido } from '@/types/tiposFavorecido'

/* ----------------------------- constants & mappings ----------------------------- */

const PER_PAGE_OPTIONS = [50, 100, 150] as const
const ATIVO_FILTERS: FavorecidoStatusFilter[] = ['Todos', 'Ativos', 'Inativos']

const TIPO_PESSOA_OPTIONS = ['PF', 'PJ'] as const
const DOCUMENTO_OPTIONS = ['Nota Fiscal', 'Recibo', 'RPA', 'Fatura', 'Holerite'] as const
const MEIO_PAGAMENTO_OPTIONS = [
  'PIX',
  'Boleto',
  'Cartao de Credito/Debito',
  'Transferencia',
  'Dinheiro',
] as const
const TIPO_CHAVE_PIX_OPTIONS = ['CPF', 'CNPJ', 'Email', 'Telefone', 'Aleatoria'] as const
const TIPO_VINCULO_OPTIONS = ['CLT', 'PJ', 'Freelancer'] as const

/** Mapeamento das cores de tipo_favorecido para estilos de badge, dot e pill */
export const COR_CLASSES: Record<
  string,
  {
    badge: string
    dot: string
    pillActive: string
  }
> = {
  Verde: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
  Azul: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
  Roxo: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
  Laranja: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
  Vermelho: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
  Cinza: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
  Amarelo: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
  Rosa: {
    badge: 'bg-[#b8aab4]/30 text-[#1b0714] border-[#b8aab4]',
    dot: 'bg-[#2e6073]',
    pillActive: 'bg-[#2e6073] text-[#f6f1ea] border-[#2e6073]',
  },
}

export function getCorConfig(cor?: string | null) {
  const fallback = COR_CLASSES.Cinza
  if (!cor || typeof cor !== 'string') return fallback
  const trimmed = cor.trim()
  if (!trimmed) return fallback
  try {
    const normalizedKey =
      Object.keys(COR_CLASSES).find(
        (k) => k.localeCompare(trimmed, undefined, { sensitivity: 'accent' }) === 0,
      ) || trimmed
    return COR_CLASSES[normalizedKey] || fallback
  } catch {
    return fallback
  }
}

const DEFAULT_COR_STYLE = COR_CLASSES.Cinza

const BADGE_BASE_CLASS =
  'inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-0.5 text-[0.68rem] font-medium border leading-normal'

/* ------------------------------ helpers ------------------------------ */

type ToastKind = 'success' | 'error'

function styledToast(
  toastFn: ReturnType<typeof useToast>['toast'],
  kind: ToastKind,
  title: string,
) {
  const isError = kind === 'error'
  const icon = isError ? (
    <AlertCircle className="w-4 h-4 shrink-0" />
  ) : (
    <CheckCircle2 className="w-4 h-4 shrink-0" />
  )
  toastFn({
    title: (
      <span className="flex items-center gap-2 text-white text-sm font-medium">
        {icon}
        {title}
      </span>
    ),
    className:
      'insumos-toast-in border-0 rounded-lg px-4 py-3 text-sm shadow-[0_4px_12px_rgba(0,0,0,0.15)] ' +
      (isError ? 'bg-[hsl(0_84%_60%)] text-white' : 'bg-[hsl(152_62%_38%)] text-white'),
    variant: isError ? 'destructive' : 'default',
  } as unknown as Parameters<typeof toastFn>[0])
}

interface BadgeDisplayItem {
  id: string
  nome: string
  cor: string
}

/**
 * FIX 4 & FIX 3 helper: Retorna lista de badges para renderização.
 * - Toda a função envolvida em try/catch retornando [] no catch.
 * - Verifica Array.isArray antes de iterar.
 * - Se item.nome ausente -> 'Perfil', se item.cor ausente -> 'Cinza'.
 * - Suporta resolveInitialPerfis e tiposExpanded/tipos/perfis/perfis_display.
 */
function getBadgeItems(
  input: unknown,
  tiposMap?: Map<string, TipoFavorecido> | null,
): BadgeDisplayItem[] {
  try {
    if (!input || typeof input !== 'object') return []

    // Se o input for uma lista (ex: lista direta de TipoFavorecido ou BadgeDisplayItem ou IDs)
    if (Array.isArray(input)) {
      const result: BadgeDisplayItem[] = []
      for (const it of input) {
        if (!it) continue
        if (typeof it === 'string') {
          const id = it.trim()
          if (!id) continue
          const mapped = tiposMap && tiposMap instanceof Map ? tiposMap.get(id) : null
          result.push({
            id,
            nome: (mapped && typeof mapped.nome === 'string' && mapped.nome.trim()) || 'Perfil',
            cor: (mapped && typeof mapped.cor === 'string' && mapped.cor.trim()) || 'Cinza',
          })
        } else if (typeof it === 'object' && it !== null) {
          const rec = it as Record<string, unknown>
          const nome =
            typeof rec.nome === 'string' && rec.nome.trim()
              ? rec.nome.trim()
              : typeof rec.name === 'string' && rec.name.trim()
                ? rec.name.trim()
                : 'Perfil'
          const cor = typeof rec.cor === 'string' && rec.cor.trim() ? rec.cor.trim() : 'Cinza'
          const id =
            typeof rec.id === 'string' && rec.id.trim()
              ? rec.id.trim()
              : typeof rec.id === 'number'
                ? String(rec.id)
                : nome.toLowerCase()
          result.push({ id, nome, cor })
        }
      }
      return result
    }

    // Se o input for um Favorecido record
    const fav = input as Favorecido

    // 1. PRIORIDADE: IDs do campo 'perfis' (relação direta, single source of truth)
    const rawPerfis = fav?.perfis
    const perfisIds: string[] = []
    if (Array.isArray(rawPerfis)) {
      for (const item of rawPerfis) {
        if (!item) continue
        if (typeof item === 'string' && item.trim()) {
          perfisIds.push(item.trim())
        } else if (typeof item === 'object' && item && 'id' in item) {
          const rec = item as Record<string, unknown>
          const idVal = rec.id
          if (typeof idVal === 'string' && idVal.trim()) {
            perfisIds.push(idVal.trim())
          }
        }
      }
    } else if (typeof rawPerfis === 'string' && rawPerfis.trim()) {
      perfisIds.push(rawPerfis.trim())
    }

    if (perfisIds.length > 0) {
      const matched: BadgeDisplayItem[] = []
      for (const id of perfisIds) {
        const tipo = tiposMap && tiposMap instanceof Map ? tiposMap.get(id) : null
        if (tipo && typeof tipo === 'object') {
          matched.push({
            id: String(tipo.id || id),
            nome: typeof tipo.nome === 'string' && tipo.nome.trim() ? tipo.nome.trim() : 'Perfil',
            cor: typeof tipo.cor === 'string' && tipo.cor.trim() ? tipo.cor.trim() : 'Cinza',
          })
        } else {
          // Tenta procurar em expand.perfis
          let foundInExpand = false
          const expandPerfis = Array.isArray(fav?.perfisExpanded)
            ? fav.perfisExpanded
            : Array.isArray(fav?.expand?.perfis)
              ? fav.expand.perfis
              : typeof fav?.expand?.perfis === 'object' && fav?.expand?.perfis !== null
                ? [fav.expand.perfis as TipoFavorecido]
                : []

          if (Array.isArray(expandPerfis)) {
            for (const ep of expandPerfis) {
              if (
                ep &&
                typeof ep === 'object' &&
                'id' in ep &&
                String((ep as Record<string, unknown>).id) === id
              ) {
                const epRec = ep as Record<string, unknown>
                matched.push({
                  id,
                  nome:
                    typeof epRec.nome === 'string' && epRec.nome.trim()
                      ? epRec.nome.trim()
                      : 'Perfil',
                  cor:
                    typeof epRec.cor === 'string' && epRec.cor.trim() ? epRec.cor.trim() : 'Cinza',
                })
                foundInExpand = true
                break
              }
            }
          }

          if (!foundInExpand) {
            matched.push({
              id,
              nome: 'Perfil',
              cor: 'Cinza',
            })
          }
        }
      }
      if (matched.length > 0) return matched
    }

    // 2. Fallback: expand.perfis / perfisExpanded
    const expandPerfis = Array.isArray(fav?.perfisExpanded)
      ? fav.perfisExpanded
      : Array.isArray(fav?.expand?.perfis)
        ? fav.expand.perfis
        : typeof fav?.expand?.perfis === 'object' && fav?.expand?.perfis !== null
          ? [fav.expand.perfis as TipoFavorecido]
          : []

    if (Array.isArray(expandPerfis) && expandPerfis.length > 0) {
      const validList: BadgeDisplayItem[] = []
      for (const item of expandPerfis) {
        if (!item) continue
        if (typeof item === 'string') {
          const mapped = tiposMap && tiposMap instanceof Map ? tiposMap.get(item) : null
          validList.push({
            id: String(item),
            nome: (mapped && typeof mapped.nome === 'string' && mapped.nome.trim()) || 'Perfil',
            cor: (mapped && typeof mapped.cor === 'string' && mapped.cor.trim()) || 'Cinza',
          })
        } else if (typeof item === 'object' && item !== null) {
          const rec = item as Record<string, unknown>
          validList.push({
            id: String(rec.id || 'perfil'),
            nome: typeof rec.nome === 'string' && rec.nome.trim() ? rec.nome.trim() : 'Perfil',
            cor: typeof rec.cor === 'string' && rec.cor.trim() ? rec.cor.trim() : 'Cinza',
          })
        }
      }
      if (validList.length > 0) return validList
    }

    // 3. Fallback: perfis_display string check se houver
    if (typeof fav?.perfis_display === 'string' && fav.perfis_display.trim() !== '') {
      const segments = (typeof fav.perfis_display === 'string' ? fav.perfis_display : '')
        .split(/[,;]/)
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.toLowerCase() !== 'sem perfil' && s !== '—' && s !== '-')

      if (segments.length > 0) {
        return segments.map((seg) => {
          let foundCor = 'Cinza'
          let foundId = seg.toLowerCase()
          if (tiposMap && tiposMap instanceof Map) {
            for (const t of tiposMap.values()) {
              if (
                t &&
                typeof t === 'object' &&
                typeof t.nome === 'string' &&
                t.nome.localeCompare(seg, undefined, { sensitivity: 'accent' }) === 0
              ) {
                foundCor = typeof t.cor === 'string' ? t.cor : 'Cinza'
                foundId = String(t.id || foundId)
                break
              }
            }
          }
          return {
            id: foundId,
            nome: seg || 'Perfil',
            cor: foundCor || 'Cinza',
          }
        })
      }
    }

    // 4. Se fav.isFornecedor, isCliente ou isFuncionario estiver true como fallback booleano
    const flags: BadgeDisplayItem[] = []
    if (fav?.isFornecedor) {
      const t = tiposMap && tiposMap instanceof Map ? tiposMap.get('iddoqntk0fg38ka') : null
      flags.push({
        id: 'iddoqntk0fg38ka',
        nome: (t && typeof t.nome === 'string' && t.nome.trim()) || 'Fornecedor',
        cor: (t && typeof t.cor === 'string' && t.cor.trim()) || 'Verde',
      })
    }
    if (fav?.isCliente) {
      const t = tiposMap && tiposMap instanceof Map ? tiposMap.get('86le6djs915soox') : null
      flags.push({
        id: '86le6djs915soox',
        nome: (t && typeof t.nome === 'string' && t.nome.trim()) || 'Cliente',
        cor: (t && typeof t.cor === 'string' && t.cor.trim()) || 'Azul',
      })
    }
    if (fav?.isFuncionario) {
      const t = tiposMap && tiposMap instanceof Map ? tiposMap.get('sb5ocl0aho8fzno') : null
      flags.push({
        id: 'sb5ocl0aho8fzno',
        nome: (t && typeof t.nome === 'string' && t.nome.trim()) || 'Funcionario',
        cor: (t && typeof t.cor === 'string' && t.cor.trim()) || 'Roxo',
      })
    }
    if (flags.length > 0) return flags

    return []
  } catch (err) {
    console.error('[getBadgeItems error]', err)
    return []
  }
}

/**
 * Renderiza badge de tipo_pessoa ("PF" ou "PJ").
 * PF: cinza neutro, PJ: azul suave.
 */
function renderTipoPessoaBadge(tipo: string | null | undefined) {
  try {
    const raw = typeof tipo === 'string' ? tipo.trim().toUpperCase() : ''
    if (raw === 'PF') {
      return (
        <span
          className="inline-flex items-center justify-center rounded-md px-2 py-0.5 text-xs font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700 select-none"
          title="Pessoa Física"
        >
          PF
        </span>
      )
    }
    if (raw === 'PJ') {
      return (
        <span
          className="inline-flex items-center justify-center rounded-md px-2 py-0.5 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800 select-none"
          title="Pessoa Jurídica"
        >
          PJ
        </span>
      )
    }
    if (!raw) {
      return <span className="text-muted-foreground text-sm font-normal">—</span>
    }
    return (
      <span className="inline-flex items-center justify-center rounded-md px-2 py-0.5 text-xs font-semibold bg-zinc-100 text-zinc-700 border border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700">
        {raw}
      </span>
    )
  } catch {
    return <span className="text-muted-foreground text-sm font-normal">—</span>
  }
}

/* ============================ main page ============================== */

type FavorecidosTab =
  | 'favorecidos'
  | 'depara-clientes'
  | 'revisar-duplicatas'
  | 'pendencias-rh'
  | 'apontamentos'

export default function Favorecidos() {
  const { toast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const [activeTab, setActiveTab] = useState<FavorecidosTab>(
    tabParam === 'depara-clientes'
      ? 'depara-clientes'
      : tabParam === 'revisar-duplicatas'
        ? 'revisar-duplicatas'
        : tabParam === 'pendencias-rh'
          ? 'pendencias-rh'
          : tabParam === 'apontamentos'
            ? 'apontamentos'
            : 'favorecidos',
  )

  useEffect(() => {
    if (
      tabParam === 'depara-clientes' ||
      tabParam === 'revisar-duplicatas' ||
      tabParam === 'pendencias-rh' ||
      tabParam === 'apontamentos' ||
      tabParam === 'favorecidos'
    ) {
      setActiveTab(tabParam)
    }
  }, [tabParam])

  const handleTabChange = useCallback(
    (val: string) => {
      const nextTab =
        val === 'depara-clientes'
          ? 'depara-clientes'
          : val === 'revisar-duplicatas'
            ? 'revisar-duplicatas'
            : val === 'pendencias-rh'
              ? 'pendencias-rh'
              : val === 'apontamentos'
                ? 'apontamentos'
                : 'favorecidos'
      setActiveTab(nextTab)
      setSearchParams(nextTab === 'favorecidos' ? {} : { tab: nextTab })
    },
    [setSearchParams],
  )

  const {
    favorecidos,
    tiposFavorecido,
    loadingTipos,
    loading,
    error,
    createFavorecido,
    updateFavorecido,
    deleteFavorecido,
    toggleAtivo,
    fetchFavorecidos,
    fetchTipos,
    profileFilter,
    setProfileFilter,
    selectedProfileIds,
    toggleProfileFilter,
    clearProfileFilter,
    statusFilter,
    setStatusFilter,
    searchQuery,
    setSearchQuery,
    page,
    perPage,
    setPerPage,
    totalItems,
    totalPages,
    goToFirstPage,
    goToPreviousPage,
    goToNextPage,
    goToLastPage,
  } = useFavorecidos()

  // Map de tipos_favorecido por ID para lookup O(1) rápido
  const tiposMap = useMemo(() => {
    if (!Array.isArray(tiposFavorecido)) {
      return new Map<string, TipoFavorecido>()
    }
    try {
      const map = new Map<string, TipoFavorecido>()
      for (const t of tiposFavorecido) {
        if (t && typeof t === 'object' && t.id) {
          map.set(String(t.id), t)
        }
      }
      return map
    } catch (err) {
      console.warn('[Favorecidos.tiposMap error]', err)
      return new Map<string, TipoFavorecido>()
    }
  }, [tiposFavorecido])

  // Formas de pagamento para edição em massa e seletores
  const [formasPgto, setFormasPgto] = useState<FormaPgto[]>([])

  useEffect(() => {
    let mounted = true
    fetchFormasPgto()
      .then((data) => {
        if (mounted && Array.isArray(data)) {
          setFormasPgto(data.filter((f) => f.ativo).sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0)))
        }
      })
      .catch((e) => {
        console.warn('[Favorecidos] Erro ao carregar formas de pagamento:', e)
      })
    return () => {
      mounted = false
    }
  }, [])

  // Tipos ativos ordenados por ordem
  const activeTipos = useMemo(() => {
    const safeTipos = Array.isArray(tiposFavorecido) ? tiposFavorecido : []
    try {
      return safeTipos
        .filter((t) => t && typeof t === 'object' && t?.ativo)
        .sort((a, b) => (Number(a?.ordem) || 999) - (Number(b?.ordem) || 999))
    } catch (err) {
      console.warn('[Favorecidos.activeTipos error]', err)
      return []
    }
  }, [tiposFavorecido])

  // Safety net: se favorecidos for undefined após qualquer render/fetch, inicializa com array vazio
  useEffect(() => {
    if (!Array.isArray(favorecidos)) {
      console.warn('[Favorecidos] Safety net triggered: favorecidos não é array')
    }
  }, [favorecidos])

  // Retorna UI de fallback se o componente encontrar qualquer erro crítico de renderização
  const [hasRenderError, setHasRenderError] = useState(false)
  useEffect(() => {
    setHasRenderError(false)
  }, [page, perPage, searchQuery, profileFilter, statusFilter])

  /* ----- debounced search input (300ms) ----- */
  const [searchInput, setSearchInput] = useState('')
  useEffect(() => {
    const handler = setTimeout(() => {
      try {
        setSearchQuery(typeof searchInput === 'string' ? searchInput.trim() : '')
      } catch (err) {
        console.warn('[Favorecidos.searchQuery error]', err)
      }
    }, 300)
    return () => clearTimeout(handler)
  }, [searchInput, setSearchQuery])

  /* ----- derived: intervalo de resultados exibidos ----- */
  const safeTotalItems =
    typeof totalItems === 'number' && !isNaN(totalItems) ? Math.max(0, totalItems) : 0
  const safePage = typeof page === 'number' && !isNaN(page) ? Math.max(1, page) : 1
  const safePerPage = typeof perPage === 'number' && !isNaN(perPage) ? Math.max(1, perPage) : 50
  const safeFavorecidos = Array.isArray(favorecidos) ? favorecidos : []

  const rangeStart = safeTotalItems === 0 ? 0 : (safePage - 1) * safePerPage + 1
  const rangeEnd = Math.min(safePage * safePerPage, safeTotalItems)
  const hasProfileSelected = Array.isArray(selectedProfileIds) && selectedProfileIds.length > 0
  const hasFilterOrSearch =
    (typeof searchQuery === 'string' && searchQuery.trim() !== '') ||
    hasProfileSelected ||
    (typeof profileFilter === 'string' &&
      profileFilter !== 'todos' &&
      profileFilter.trim() !== '') ||
    statusFilter !== 'Ativos'
  const isInitialLoad = loading && safeFavorecidos.length === 0

  /* ----- create/edit dialog ----- */
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingFav, setEditingFav] = useState<Favorecido | null>(null)
  const [loadingEdit, setLoadingEdit] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  /* ----- delete confirmation & vinculos check ----- */
  const [deleteTarget, setDeleteTarget] = useState<Favorecido | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [checkingVinculoId, setCheckingVinculoId] = useState<string | null>(null)

  const handleDelete = useCallback(
    async (fav: Favorecido) => {
      if (!fav || !fav.id || checkingVinculoId) return
      const targetId = fav.id
      setCheckingVinculoId(targetId)
      try {
        const hasVinculos = await favorecidosService.checkFavorecidoVinculos(targetId)
        if (hasVinculos) {
          styledToast(
            toast,
            'error',
            'Não é possível excluir — há lançamentos vinculados a este favorecido. Desative o registro.',
          )
          // Se o registro não puder ser deletado mas estava selecionado, mantém ou desativa
          return
        }
        setDeleteTarget(fav)
      } catch (err) {
        console.error('[handleDelete] Erro ao verificar vínculos:', err)
        styledToast(toast, 'error', 'Não foi possível verificar vínculos. Tente novamente.')
      } finally {
        setCheckingVinculoId(null)
      }
    },
    [checkingVinculoId, toast],
  )

  /* ----- bulk edit (seleção em massa) ----- */
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkField, setBulkField] = useState<string>('')
  const [bulkValue, setBulkValue] = useState<string>('')
  const [bulkApplying, setBulkApplying] = useState(false)

  const pageIds = useMemo(() => {
    const safeFavs = Array.isArray(favorecidos) ? favorecidos : []
    try {
      return safeFavs.map((f) => f?.id).filter((id): id is string => Boolean(id))
    } catch {
      return []
    }
  }, [favorecidos])
  const selectedCount = selectedIds.size
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id))
  const somePageSelected = pageIds.some((id) => selectedIds.has(id)) && !allPageSelected

  // Smart Selection Summary: unique perfil names among currently selected items
  const selectedPerfisSummary = useMemo(() => {
    try {
      if (
        !selectedIds ||
        !(selectedIds instanceof Set) ||
        selectedIds.size === 0 ||
        !tiposMap ||
        !(tiposMap instanceof Map) ||
        tiposMap.size === 0
      ) {
        return []
      }
      const safeFavs = Array.isArray(favorecidos) ? favorecidos : []
      const favsMap = new Map<string, Favorecido>()
      for (const fav of safeFavs) {
        if (fav && typeof fav === 'object' && fav.id) {
          favsMap.set(String(fav.id), fav)
        }
      }
      const perfilSet = new Set<string>()
      selectedIds.forEach((id) => {
        if (!id) return
        const fav = favsMap.get(String(id))
        // IDs selecionados de páginas anteriores ou desativados não estão no favsMap atual. Ignora com segurança.
        if (!fav || typeof fav !== 'object') return
        try {
          const badges = getBadgeItems(fav, tiposMap)
          if (Array.isArray(badges)) {
            for (const b of badges) {
              if (b && typeof b === 'object' && typeof b.nome === 'string' && b.nome.trim()) {
                perfilSet.add(b.nome.trim())
              }
            }
          }
        } catch (err) {
          console.warn('[selectedPerfisSummary error on item]', id, err)
        }
      })
      return Array.from(perfilSet).sort((a, b) => a.localeCompare(b, 'pt-BR'))
    } catch (err) {
      console.warn('[selectedPerfisSummary error]', err)
      return []
    }
  }, [selectedIds, favorecidos, tiposMap])

  const deselectPerfil = useCallback(
    (perfilName: string) => {
      if (!perfilName) return
      setSelectedIds((prev) => {
        const next = new Set(prev)
        const favsMap = new Map<string, Favorecido>()
        if (Array.isArray(favorecidos)) {
          for (const fav of favorecidos) {
            if (fav && fav.id) {
              favsMap.set(String(fav.id), fav)
            }
          }
        }
        prev.forEach((id) => {
          if (!id) return
          const fav = favsMap.get(String(id))
          if (!fav || typeof fav !== 'object') return
          try {
            const badges = getBadgeItems(fav, tiposMap)
            if (Array.isArray(badges)) {
              const hasThisPerfil = badges.some(
                (b) =>
                  b &&
                  typeof b === 'object' &&
                  typeof b.nome === 'string' &&
                  b.nome.toLowerCase() === perfilName.toLowerCase(),
              )
              if (hasThisPerfil) {
                next.delete(id)
              }
            }
          } catch (err) {
            console.warn('[deselectPerfil error on item]', id, err)
          }
        })
        return next
      })
    },
    [favorecidos, tiposMap],
  )

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (pageIds.length > 0 && pageIds.every((id) => next.has(id))) {
        pageIds.forEach((id) => next.delete(id))
      } else {
        pageIds.forEach((id) => next.add(id))
      }
      return next
    })
  }, [pageIds])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
    setBulkField('')
    setBulkValue('')
  }, [])

  const handleBulkFieldChange = useCallback((v: string) => {
    setBulkField(v)
    setBulkValue('')
  }, [])

  const bulkValueReady = Boolean(bulkField && bulkValue !== '')
  const canApply = selectedCount >= 2 && bulkValueReady && !bulkApplying

  const handleBulkApply = useCallback(async () => {
    if (!canApply) return
    let value: unknown
    if (bulkField === 'ativo') {
      value = bulkValue === 'Ativo'
    } else if (bulkField === 'perfis') {
      value = bulkValue ? [bulkValue] : []
    } else {
      value = bulkValue
    }

    setBulkApplying(true)
    try {
      const res = await favorecidosService.bulkUpdateFavorecidos(
        Array.from(selectedIds),
        bulkField,
        value,
      )

      if (res.updated === 0 && res.failed.length === 0) {
        styledToast(toast, 'success', 'Nenhum favorecido foi alterado.')
      } else if (res.failed.length === 0) {
        styledToast(toast, 'success', `${res.updated} favorecidos atualizados com sucesso.`)
        clearSelection()
        fetchFavorecidos()
      } else if (res.updated > 0 && res.failed.length > 0) {
        styledToast(
          toast,
          'error',
          `Erro ao atualizar ${res.failed.length} de ${selectedIds.size} favorecidos.`,
        )
        clearSelection()
        fetchFavorecidos()
      } else {
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(null, 'Não foi possível atualizar. Tente novamente.'),
        )
      }
    } catch (err) {
      console.error('[handleBulkApply error]', err)
      styledToast(
        toast,
        'error',
        obterMensagemErroUnificada(err, 'Não foi possível atualizar. Tente novamente.'),
      )
    } finally {
      setBulkApplying(false)
    }
  }, [canApply, bulkField, bulkValue, selectedIds, toast, clearSelection, fetchFavorecidos])

  // Escape cancela a seleção e fecha a barra de edição em massa
  useEffect(() => {
    if (selectedCount < 2) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearSelection()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [selectedCount, clearSelection])

  /* ----- ativo toggle optimistic state (id -> override) ----- */
  const [ativoOverride, setAtivoOverride] = useState<Record<string, boolean>>({})

  /* ----- error toast on load failure ----- */
  const [errorBannerShown, setErrorBannerShown] = useState(false)
  useEffect(() => {
    if (error && !errorBannerShown) {
      styledToast(toast, 'error', 'Erro ao carregar favorecidos. Tente novamente.')
      setErrorBannerShown(true)
    }
    if (!error) {
      setErrorBannerShown(false)
    }
  }, [error, errorBannerShown, toast])

  /* ----- handlers ----- */
  const handleCreateOpen = useCallback(() => {
    setEditingFav(null)
    setDialogOpen(true)
  }, [])

  const handleEditOpen = useCallback(async (fav: Favorecido) => {
    setLoadingEdit(true)
    setEditingFav(fav)
    setDialogOpen(true)
    try {
      // Busca registro completo com expand: 'perfis'
      const fullRecord = await favorecidosService.getById(fav.id)
      setEditingFav(fullRecord)
    } catch (e) {
      console.warn(
        '[handleEditOpen] Não foi possível carregar registro completo, usando item da lista',
        e,
      )
    } finally {
      setLoadingEdit(false)
    }
  }, [])

  const handleFormSubmit = useCallback(
    async (data: FavorecidoCreateInput) => {
      setSubmitting(true)
      try {
        if (editingFav) {
          await updateFavorecido(editingFav.id, data)
          styledToast(toast, 'success', 'Favorecido atualizado com sucesso.')
        } else {
          await createFavorecido(data)
          styledToast(toast, 'success', 'Favorecido criado com sucesso.')
        }
        setDialogOpen(false)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar o favorecido. Tente novamente.'),
        )
      } finally {
        setSubmitting(false)
      }
    },
    [editingFav, updateFavorecido, createFavorecido, toast],
  )

  const handleAtivoToggle = useCallback(
    async (fav: Favorecido, next: boolean) => {
      if (!fav || !fav.id) return
      const favId = fav.id
      const prev = fav.ativo

      // Se o filtro ativo for "Ativos" e estamos desativando (next = false),
      // ou se o filtro for "Inativos" e estamos ativando (next = true),
      // removemos o ID de selectedIds imediatamente para evitar inconsistência de seleção
      if ((statusFilter === 'Ativos' && !next) || (statusFilter === 'Inativos' && next)) {
        setSelectedIds((s) => {
          if (!s.has(favId)) return s
          const copy = new Set(s)
          copy.delete(favId)
          return copy
        })
      }

      // Otimista: reflete imediatamente.
      setAtivoOverride((m) => ({ ...m, [favId]: next }))
      try {
        await toggleAtivo(favId, next)
        setAtivoOverride((m) => {
          const { [favId]: _omit, ...rest } = m
          return rest
        })
      } catch (err) {
        console.error(err)
        setAtivoOverride((m) => ({ ...m, [favId]: prev }))
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível atualizar. Tente novamente.'),
        )
      }
    },
    [toggleAtivo, toast, statusFilter],
  )

  const handleDeleteConfirm = useCallback(async () => {
    if (!deleteTarget || !deleteTarget.id) return
    const targetId = deleteTarget.id
    setDeleting(true)
    try {
      // Remove do selectedIds se estiver selecionado
      setSelectedIds((s) => {
        if (!s.has(targetId)) return s
        const copy = new Set(s)
        copy.delete(targetId)
        return copy
      })
      await deleteFavorecido(targetId)
      setDeleteTarget(null)
      styledToast(toast, 'success', 'Favorecido excluído com sucesso.')
    } catch (err) {
      console.error(err)
      styledToast(
        toast,
        'error',
        obterMensagemErroUnificada(err, 'Não foi possível excluir. Tente novamente.'),
      )
    } finally {
      setDeleting(false)
    }
  }, [deleteTarget, deleteFavorecido, toast])

  const handleClearFilters = useCallback(() => {
    setSearchInput('')
    setSearchQuery('')
    clearProfileFilter()
    setStatusFilter('Ativos')
  }, [setSearchQuery, clearProfileFilter, setStatusFilter])

  const handlePerPageChange = useCallback(
    (value: string) => {
      setPerPage(Number(value))
    },
    [setPerPage],
  )

  const isAtivo = (fav: Favorecido) =>
    fav && fav.id && fav.id in ativoOverride ? ativoOverride[fav.id] : Boolean(fav?.ativo)

  /* ----- render helpers ----- */
  const renderProfilePills = () => {
    try {
      const isTodosActive = !hasProfileSelected
      const safeActiveTipos = Array.isArray(activeTipos) ? activeTipos : []

      return (
        <div className="flex flex-nowrap items-center gap-1 overflow-hidden">
          {/* Pill "Todos" - Reseta todas as seleções */}
          <button
            type="button"
            onClick={clearProfileFilter}
            aria-pressed={isTodosActive}
            className={`h-7 px-1.5 rounded-sm text-[10px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground border shrink-0 ${
              isTodosActive
                ? 'bg-foreground text-background border-foreground'
                : 'bg-card text-foreground border-border hover:bg-muted/60'
            }`}
          >
            Todos
          </button>
          {/* Dynamic Pills from active tipos_favorecido (Multi-seleção com toggle) */}
          {safeActiveTipos.map((tipo) => {
            if (!tipo || typeof tipo !== 'object' || !tipo.id) return null
            const tipoIdStr = String(tipo.id)
            const tipoNome =
              typeof tipo.nome === 'string' && tipo.nome.trim() ? tipo.nome.trim() : 'Perfil'
            const active = (selectedProfileIds || []).includes(tipoIdStr)
            const corConfig = getCorConfig(tipo.cor) || DEFAULT_COR_STYLE

            return (
              <button
                key={tipoIdStr}
                type="button"
                onClick={() => toggleProfileFilter(tipoIdStr)}
                aria-pressed={active}
                className={`h-7 px-1.5 rounded-sm text-[10px] font-medium transition-colors inline-flex items-center focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-foreground border cursor-pointer shrink-0 ${
                  active
                    ? 'bg-foreground text-background border-foreground'
                    : 'bg-card text-foreground border-border hover:bg-muted/60'
                }`}
              >
                {tipoNome}
              </button>
            )
          })}
        </div>
      )
    } catch (err) {
      console.error('[renderProfilePills error]', err)
      return null
    }
  }

  const renderGuia = () => (
    <TabsList className="bg-muted/60 p-0.5 rounded-sm flex flex-nowrap h-auto gap-0.5 border border-border shrink-0">
      <TabsTrigger
        value="favorecidos"
        className="rounded-sm text-[10px] font-medium px-1.5 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs whitespace-nowrap"
      >
        Favorecidos {safeTotalItems > 0 ? `(${safeTotalItems})` : ''}
      </TabsTrigger>
      <TabsTrigger
        value="depara-clientes"
        className="rounded-sm text-[10px] font-medium px-1.5 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs whitespace-nowrap"
      >
        De-Para Clientes
      </TabsTrigger>
      <TabsTrigger
        value="revisar-duplicatas"
        className="rounded-sm text-[10px] font-medium px-1.5 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs whitespace-nowrap"
      >
        Revisar Duplicatas
      </TabsTrigger>
      <TabsTrigger
        value="pendencias-rh"
        className="rounded-sm text-[10px] font-medium px-1.5 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground"
      >
        Pendências RH
      </TabsTrigger>
      <TabsTrigger
        value="apontamentos"
        className="rounded-sm text-[10px] font-medium px-1.5 py-1 data-[state=active]:bg-card data-[state=active]:text-foreground"
      >
        Apontamentos
      </TabsTrigger>
    </TabsList>
  )

  const renderToolbar = () => {
    try {
      return (
        <div className="flex flex-nowrap items-center gap-2 shrink-0">
          {/* Input de Busca */}
          <div className="relative w-[200px] shrink-0">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar por nome, CNPJ ou email..."
              disabled={loading}
              aria-label="Buscar por nome, CNPJ ou email"
              className="h-8 rounded-sm border-border pl-9 pr-9 text-xs placeholder:text-muted-foreground focus-visible:border-foreground focus-visible:ring-[hsl(152_62%_38%_/_0.15)]"
            />
            {searchInput && (
              <button
                onClick={() => setSearchInput('')}
                aria-label="Limpar busca"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground h-8 w-8 flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Filtro de Status (Ativos / Inativos / Todos) + Botão Limpar Filtros */}
          <div className="flex items-center gap-2">
            <Select
              value={statusFilter}
              onValueChange={(val) => setStatusFilter(val as FavorecidoStatusFilter)}
              disabled={loading}
            >
              <SelectTrigger
                className="h-8 w-[96px] rounded-sm border-border bg-card pr-6 text-xs focus-visible:border-foreground focus-visible:ring-foreground/20"
                aria-label="Filtrar por status"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ATIVO_FILTERS.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {hasFilterOrSearch && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="h-8 text-[11px] text-muted-foreground hover:text-foreground hover:underline bg-transparent px-2 whitespace-nowrap flex items-center cursor-pointer transition-colors"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </div>
      )
    } catch (err) {
      console.error('[renderToolbar error]', err)
      return null
    }
  }

  const renderEmptyStateNoRecords = () => (
    <div className="flex flex-col items-center gap-4 py-16 px-4 text-center">
      <Users className="w-12 h-12 text-muted-foreground" />
      <h3 className="text-lg font-semibold text-foreground">Nenhum favorecido encontrado</h3>
      <p className="text-sm text-muted-foreground max-w-[320px]">
        Crie o primeiro favorecido para comecar.
      </p>
      <Button
        onClick={handleCreateOpen}
        className="h-11 min-h-[44px] rounded-lg bg-[#2e6073] font-semibold text-[#f6f1ea] gap-2 hover:bg-[#2e6073]/90"
      >
        <Plus className="w-4 h-4" /> Novo Favorecido
      </Button>
    </div>
  )

  const renderEmptyStateFiltered = () => (
    <div className="flex flex-col items-center gap-4 py-16 px-4 text-center">
      <Search className="w-12 h-12 text-muted-foreground" />
      <h3 className="text-lg font-semibold text-foreground">Nenhum resultado</h3>
      <p className="text-sm text-muted-foreground max-w-[320px]">
        Tente ajustar a busca ou o filtro de perfil.
      </p>
      <Button
        onClick={handleClearFilters}
        variant="outline"
        className="h-11 min-h-[44px] rounded-lg border-border"
      >
        Limpar
      </Button>
    </div>
  )

  const renderSkeletonRows = () =>
    Array.from({ length: 6 }).map((_, i) => (
      <tr key={i} className="h-[38px] border-b border-border">
        <td className="w-[40px] px-2 py-1.5 text-center">
          <div className="insumos-skeleton h-4 w-4 rounded mx-auto" />
        </td>
        <td className="px-2 py-2 w-[30%]">
          <div className="insumos-skeleton h-4 rounded w-32" />
        </td>
        <td className="px-2 py-2 w-[7%]">
          <div className="insumos-skeleton h-5 rounded w-8" />
        </td>
        <td className="px-2 py-2 w-[13%]">
          <div className="insumos-skeleton h-4 rounded w-24" />
        </td>
        <td className="px-2 py-2 w-[14%]">
          <div className="insumos-skeleton h-4 rounded w-28" />
        </td>
        <td className="px-2 py-2 w-[15%]">
          <div className="insumos-skeleton h-5 rounded w-24" />
        </td>
        <td className="px-2 py-2 w-[10%]">
          <div className="insumos-skeleton h-5 rounded w-10 mx-auto" />
        </td>
        <td className="px-2 py-2 w-[8%]">
          <div className="insumos-skeleton h-7 rounded w-7 mx-auto" />
        </td>
      </tr>
    ))

  const renderPagination = () => {
    try {
      if (safeTotalItems === 0 && !loading) return null
      const atFirst = safePage <= 1
      const atLast = safePage >= totalPages || totalPages === 0
      return (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 px-4 py-3 border-t border-border bg-card">
          {/* Left: range text */}
          <span className="text-xs text-muted-foreground font-medium">
            {loading && safeFavorecidos.length === 0
              ? 'Carregando...'
              : `Mostrando ${rangeStart}-${rangeEnd} de ${safeTotalItems} resultados`}
          </span>

          {/* Right: per-page + nav buttons */}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground hidden sm:inline">
                Itens por página
              </span>
              <Select value={String(safePerPage)} onValueChange={handlePerPageChange}>
                <SelectTrigger
                  aria-label="Itens por página"
                  className="h-9 min-h-[36px] w-[80px] text-sm border-border bg-background"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PER_PAGE_OPTIONS.map((n) => (
                    <SelectItem key={n} value={String(n)}>
                      {n}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="h-5 w-px bg-border hidden sm:block" />

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon"
                onClick={goToFirstPage}
                disabled={atFirst || loading}
                aria-label="Primeira página"
                className="h-9 w-9 min-h-[44px] min-w-[44px] border-border"
              >
                <ChevronsLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={goToPreviousPage}
                disabled={atFirst || loading}
                aria-label="Página anterior"
                className="h-9 w-9 min-h-[44px] min-w-[44px] border-border"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <span className="text-xs font-mono text-muted-foreground px-2 tabular-nums">
                Página {safePage} de {totalPages || 1}
              </span>
              <Button
                variant="outline"
                size="icon"
                onClick={goToNextPage}
                disabled={atLast || loading}
                aria-label="Próxima página"
                className="h-9 w-9 min-h-[44px] min-w-[44px] border-border"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="icon"
                onClick={goToLastPage}
                disabled={atLast || loading}
                aria-label="Última página"
                className="h-9 w-9 min-h-[44px] min-w-[44px] border-border"
              >
                <ChevronsRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      )
    } catch (err) {
      console.error('[renderPagination error]', err)
      return null
    }
  }

  const renderBadges = (fav: Favorecido) => {
    try {
      if (!fav || typeof fav !== 'object') {
        return <span className="text-muted-foreground text-sm font-normal">—</span>
      }
      const badges = getBadgeItems(fav, tiposMap)
      if (!Array.isArray(badges) || badges.length === 0) {
        return <span className="text-muted-foreground text-sm font-normal">—</span>
      }

      const validBadges = badges.filter((b) => b && typeof b === 'object')
      if (validBadges.length === 0) {
        return <span className="text-muted-foreground text-sm font-normal">—</span>
      }

      return (
        <div className="flex flex-nowrap gap-1 items-center overflow-hidden">
          {validBadges.map((b, idx) => {
            const nome = b && typeof b.nome === 'string' && b.nome.trim() ? b.nome.trim() : 'Perfil'
            const cor = b && typeof b.cor === 'string' && b.cor.trim() ? b.cor.trim() : 'Cinza'
            const corConfig = getCorConfig(cor) || DEFAULT_COR_STYLE
            const badgeId = (b && b.id) || `badge-${idx}`

            return (
              <span
                key={`${badgeId}-${idx}`}
                className={`${BADGE_BASE_CLASS} ${corConfig.badge || DEFAULT_COR_STYLE.badge} max-w-full truncate`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${corConfig.dot || DEFAULT_COR_STYLE.dot}`}
                  aria-hidden="true"
                />
                {nome}
              </span>
            )
          })}
        </div>
      )
    } catch (err) {
      console.error('[renderBadges error]', err)
      return <span className="text-muted-foreground text-sm font-normal">—</span>
    }
  }

  const renderRow = (fav: Favorecido) => {
    try {
      if (!fav || typeof fav !== 'object') return null
      const favId = fav?.id ? String(fav.id) : `row-${Math.random()}`
      const favNome = typeof fav?.nome === 'string' && fav.nome.trim() ? fav.nome.trim() : '—'
      const favContato =
        typeof fav?.contato === 'string' && fav.contato.trim() ? fav.contato.trim() : null
      const isSelected = fav?.id ? selectedIds.has(favId) : false

      return (
        <tr
          key={favId}
          className={`min-h-[32px] border-b border-[#eceef1] bg-card text-xs text-foreground transition-colors hover:bg-[#eef3ff] cursor-pointer ${
            isSelected ? 'bg-[#eef3ff]' : ''
          }`}
        >
          {/* Seleção Checkbox */}
          <td
            className="w-[40px] px-2 py-1.5 align-middle text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <Checkbox
              checked={isSelected}
              onCheckedChange={() => fav?.id && toggleSelect(favId)}
              disabled={!fav?.id}
              aria-label={`Selecionar favorecido ${favNome}`}
              className="data-[state=checked]:bg-[hsl(152_62%_38%)] data-[state=checked]:text-white"
            />
          </td>
          {/* Nome (abre diálogo de edição ao clicar) */}
          <td className="px-2 py-1.5 align-middle w-[30%]">
            {fav?.id ? (
              <button
                type="button"
                onClick={() => handleEditOpen(fav)}
                className="block w-full truncate text-left text-xs font-semibold text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground rounded-sm"
                title={favNome}
              >
                {favNome}
              </button>
            ) : (
              <span
                className="block truncate text-xs font-semibold text-foreground"
                title={favNome}
              >
                {favNome}
              </span>
            )}
          </td>{' '}
          {/* Tipo (PF / PJ) */}
          <td className="px-2 py-1.5 align-middle w-[7%]">
            {renderTipoPessoaBadge(fav?.tipo_pessoa)}
          </td>
          {/* Contato */}
          <td className="px-2 py-1.5 align-middle w-[13%] text-xs text-foreground">
            {favContato ? (
              <span className="truncate block" title={favContato}>
                {favContato}
              </span>
            ) : (
              <span className="text-muted-foreground">—</span>
            )}
          </td>
          {/* CNPJ/CPF */}
          <td className="px-2 py-1.5 align-middle w-[14%] font-mono text-xs text-muted-foreground">
            <span className="truncate block" title={typeof fav?.cnpj === 'string' ? fav.cnpj : ''}>
              {typeof fav?.cnpj === 'string' && fav.cnpj.trim() ? fav.cnpj.trim() : '—'}
            </span>
          </td>
          {/* Perfis */}
          <td className="px-2 py-1.5 align-middle w-[15%]">{renderBadges(fav)}</td>
          {/* Ativo */}
          <td className="px-2 py-1.5 align-middle w-[10%]" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-center">
              <Switch
                checked={isAtivo(fav)}
                onCheckedChange={(next) => fav?.id && handleAtivoToggle(fav, next)}
                disabled={!fav?.id}
                aria-label={`Ativar favorecido ${favNome}`}
                className="data-[state=checked]:bg-foreground"
              />
            </div>
          </td>
          {/* Ações: destrutivo escondido (lei Grafite). Antes era um botão
              "Excluir" nu em cada linha — qualquer perfil, um clique de distância.
              Agora: menu ⋯, o item NOMEIA o registro, e o diálogo confirma. */}
          <td className="px-2 py-1.5 align-middle w-[8%]">
            <div className="flex items-center justify-center">
              {fav?.id ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={checkingVinculoId === favId}
                      aria-label={`Ações de ${favNome}`}
                      className="h-7 w-7 inline-flex items-center justify-center rounded-sm text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      {checkingVinculoId === favId ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <MoreHorizontal className="w-4 h-4" />
                      )}
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem
                      className="text-xs gap-2 cursor-pointer"
                      onSelect={() => handleEditOpen(fav)}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      Editar
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      className="text-xs gap-2 text-destructive focus:text-destructive cursor-pointer"
                      onSelect={() => handleDelete(fav)}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Excluir {favNome}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </div>
          </td>
        </tr>
      )
    } catch (err) {
      console.error('[renderRow error]', fav?.id, err)
      const fallbackKey = fav?.id ? String(fav.id) : `fallback-${Math.random()}`
      return (
        <tr
          key={fallbackKey}
          className="border-b border-border bg-card text-sm text-muted-foreground"
        >
          <td colSpan={8} className="px-4 py-1.5 text-center text-xs">
            Registro com dados divergentes
          </td>
        </tr>
      )
    }
  }

  const renderMobileCard = (fav: Favorecido) => {
    try {
      if (!fav || typeof fav !== 'object') return null
      const favId = fav?.id ? String(fav.id) : `card-${Math.random()}`
      const favNome = typeof fav?.nome === 'string' && fav.nome.trim() ? fav.nome.trim() : '—'
      const favContato =
        typeof fav?.contato === 'string' && fav.contato.trim() ? fav.contato.trim() : null
      const isSelected = fav?.id ? selectedIds.has(favId) : false

      return (
        <div
          key={favId}
          className={`rounded-[0.625rem] border border-border bg-card p-4 mb-3 shadow-sm transition-colors ${
            isSelected
              ? 'ring-2 ring-[hsl(152_62%_38%)] bg-[hsl(152_30%_98%)] dark:bg-muted/60'
              : ''
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-3 min-w-0">
              <Checkbox
                checked={isSelected}
                onCheckedChange={() => fav?.id && toggleSelect(favId)}
                disabled={!fav?.id}
                aria-label={`Selecionar favorecido ${favNome}`}
                className="mt-1 data-[state=checked]:bg-[hsl(152_62%_38%)] data-[state=checked]:text-white shrink-0"
              />
              {fav?.id ? (
                <button
                  type="button"
                  onClick={() => handleEditOpen(fav)}
                  className="text-left min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded"
                >
                  <p className="font-semibold text-[0.9375rem] text-foreground line-clamp-2">
                    {favNome}
                  </p>
                </button>
              ) : (
                <p className="font-semibold text-[0.9375rem] text-foreground line-clamp-2">
                  {favNome}
                </p>
              )}
            </div>
            <Switch
              checked={isAtivo(fav)}
              onCheckedChange={(next) => fav?.id && handleAtivoToggle(fav, next)}
              disabled={!fav?.id}
              aria-label={`Ativar favorecido ${favNome}`}
              className="data-[state=checked]:bg-foreground shrink-0"
            />
          </div>

          {/* Tipo + Contato */}
          <div className="flex flex-wrap items-center gap-2 mt-2">
            {renderTipoPessoaBadge(fav?.tipo_pessoa)}
            <span className="text-xs text-muted-foreground">
              {favContato ? <span className="text-foreground">{favContato}</span> : <span>—</span>}
            </span>
          </div>

          {/* Perfis */}
          <div className="mt-2.5">{renderBadges(fav)}</div>

          {/* CNPJ/CPF + Email */}
          <div className="grid grid-cols-2 gap-3 mt-3 pt-2 border-t border-border/50">
            <div className="space-y-0.5">
              <span className="text-[0.7rem] uppercase text-muted-foreground font-semibold">
                CNPJ/CPF
              </span>
              <div className="text-sm text-foreground font-mono">
                {typeof fav?.cnpj === 'string' && fav.cnpj.trim() ? fav.cnpj.trim() : '—'}
              </div>
            </div>
            <div className="space-y-0.5">
              <span className="text-[0.7rem] uppercase text-muted-foreground font-semibold">
                Email
              </span>
              <div className="text-sm text-foreground truncate">
                {typeof fav?.email === 'string' && fav.email.trim() ? fav.email.trim() : '—'}
              </div>
            </div>
          </div>

          {/* Ações: destrutivo no menu, como na tabela */}
          <div className="flex items-center justify-end gap-1 mt-3 pt-3 border-t border-border">
            {fav?.id ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={checkingVinculoId === favId}
                    aria-label={`Ações de ${favNome}`}
                    className="h-8 gap-1 border-border text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    {checkingVinculoId === favId ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <MoreHorizontal className="w-4 h-4" />
                    )}
                    Ações
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem
                    className="text-xs gap-2 cursor-pointer"
                    onSelect={() => handleEditOpen(fav)}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Editar
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    className="text-xs gap-2 text-destructive focus:text-destructive cursor-pointer"
                    onSelect={() => handleDelete(fav)}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir {favNome}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>
      )
    } catch (err) {
      console.error('[renderMobileCard error]', fav?.id, err)
      return null
    }
  }

  /* ----- export state & mounted ref ----- */
  const [exporting, setExporting] = useState(false)
  const isMountedRef = useRef(true)
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  function downloadFavorecidosCSV(
    favorecidosData: Favorecido[],
    tiposMapParam: Map<string, string>,
  ): boolean {
    try {
      if (!Array.isArray(favorecidosData) || favorecidosData.length === 0) {
        styledToast(toast, 'error', 'Nenhum favorecido encontrado para exportar.')
        return false
      }

      const csvEscape = (value: unknown): string => {
        if (value === null || value === undefined) return ''
        const str = String(value)
        if (/[",;\n]/.test(str)) {
          return `"${str.replace(/"/g, '""')}"`
        }
        return str
      }

      const columns: { label: string; getValue: (f: Favorecido) => unknown }[] = [
        { label: 'Nome', getValue: (f) => (f && f.nome) || '' },
        { label: 'Tipo (PF/PJ)', getValue: (f) => (f && f.tipo_pessoa) || '' },
        { label: 'CNPJ/CPF', getValue: (f) => (f && f.cnpj) || '' },
        { label: 'Razão Social', getValue: (f) => (f && f.razao_social) || '' },
        { label: 'Email', getValue: (f) => (f && f.email) || '' },
        { label: 'Contato', getValue: (f) => (f && f.contato) || '' },
        {
          label: 'Perfis',
          getValue: (f) => {
            if (!f) return ''
            const perfisList: string[] = Array.isArray(f.perfis)
              ? (f.perfis as unknown[])
                  .map((item) => {
                    if (typeof item === 'string') return item.trim()
                    if (item && typeof item === 'object' && 'id' in item) {
                      return String((item as Record<string, unknown>).id ?? '').trim()
                    }
                    return ''
                  })
                  .filter(Boolean)
              : typeof f.perfis === 'string' && f.perfis.trim()
                ? [f.perfis.trim()]
                : []

            if (perfisList.length > 0) {
              const nomes = perfisList.map((id) => tiposMapParam.get(id) || id)
              return nomes.join(';')
            }

            if (typeof f.perfis_display === 'string' && f.perfis_display.trim()) {
              // Verifica se os itens no perfis_display são IDs que existem no mapa ou nomes
              const segments = (typeof f.perfis_display === 'string' ? f.perfis_display : '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
              const resolved = segments.map((seg) => tiposMapParam.get(seg) || seg)
              return resolved.join(';')
            }

            return ''
          },
        },
        {
          label: 'Categoria Principal',
          getValue: (f) => {
            if (!f || !f.categoria_principal) return ''
            const val = String(f.categoria_principal).trim()
            return tiposMapParam.get(val) || val
          },
        },
        { label: 'Ativo', getValue: (f) => (f && isAtivo(f) ? 'Ativo' : 'Inativo') },
      ]

      const header = columns.map((c) => c.label).join(',')
      const body = favorecidosData
        .map((row) => columns.map((c) => csvEscape(c.getValue(row))).join(','))
        .join('\n')
      const csv = `${header}\n${body}`
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'favorecidos_export.csv'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      return true
    } catch (err) {
      console.error('[downloadFavorecidosCSV error]', err)
      return false
    }
  }

  const handleExport = useCallback(async () => {
    if (exporting) return
    setExporting(true)
    try {
      const exportProfileFilter =
        Array.isArray(selectedProfileIds) && selectedProfileIds.length > 0
          ? selectedProfileIds
          : profileFilter

      const records = await favorecidosService.getAllForExport({
        search: searchQuery,
        profileFilter: exportProfileFilter,
        statusFilter,
      })

      if (!isMountedRef.current) return

      const safeTipos = tiposFavorecido || []
      const exportTiposMap = new Map<string, string>(
        Array.isArray(safeTipos)
          ? safeTipos
              .filter((t) => t && typeof t === 'object' && t.id)
              .map((t) => [String(t.id), String(t.nome || '')])
          : [],
      )

      const downloaded = downloadFavorecidosCSV(records, exportTiposMap)
      if (downloaded) {
        styledToast(toast, 'success', 'Exportação concluída com sucesso.')
      }
    } catch (err) {
      console.error('[handleExport error]', err)
      if (isMountedRef.current) {
        styledToast(toast, 'error', 'Erro ao exportar favorecidos. Tente novamente.')
      }
    } finally {
      if (isMountedRef.current) {
        setExporting(false)
      }
    }
  }, [
    searchQuery,
    selectedProfileIds,
    profileFilter,
    statusFilter,
    exporting,
    tiposFavorecido,
    toast,
  ])

  /* =========================== render =========================== */
  if (hasRenderError) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300 p-4 sm:p-6">
        <div className="flex flex-col items-center gap-4 py-16 px-4 text-center bg-card rounded-xl border border-border shadow-sm max-w-lg mx-auto">
          <AlertCircle className="w-12 h-12 text-destructive" />
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-foreground">
              Não foi possível carregar a lista de favorecidos.
            </h2>
            <p className="text-sm text-muted-foreground">Tente recarregar os dados.</p>
          </div>
          <Button
            type="button"
            onClick={() => {
              setHasRenderError(false)
              fetchFavorecidos()
              fetchTipos()
            }}
            className="mt-2 gap-2 bg-[hsl(152_62%_38%)] text-white hover:bg-[hsl(152_62%_38%_/_0.9)] h-11 min-h-[44px] px-5 font-semibold"
          >
            <RefreshCw className="w-4 h-4" /> Recarregar
          </Button>
        </div>
      </div>
    )
  }

  try {
    return (
      <div className="grafite-flat fav-grafite space-y-4 animate-in fade-in duration-300">
        <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-3">
          {activeTab === 'favorecidos' && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <div>
                <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
                  Favorecidos
                </h1>
                <p className="text-sm text-muted-foreground mt-1">
                  Cadastre fornecedores, clientes e funcionários em uma base única
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {renderGuia()}
                <Button
                  variant="outline"
                  onClick={handleExport}
                  disabled={exporting}
                  className="h-8 w-8 p-0 rounded-sm border-border bg-card text-foreground hover:bg-muted/60"
                  aria-label={exporting ? 'Exportando...' : 'Exportar'}
                  title={exporting ? 'Exportando...' : 'Exportar'}
                >
                  {exporting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                </Button>
                <Button
                  onClick={handleCreateOpen}
                  disabled={loading}
                  className="h-8 w-8 p-0 rounded-sm bg-foreground hover:bg-foreground/90 text-background"
                  aria-label="Novo Favorecido"
                  title="Novo Favorecido"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" strokeWidth={2.5} />
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* LINHA ÚNICA: perfis à esquerda | guias no centro do VÃO LIVRE | filtros à direita.
              Dois espaçadores flex-1 (iguais) empurram as guias para o meio exato
              do espaço que sobra entre perfis e filtros — que é o "centro" que o olho lê.
              Perfis e filtros não mudam de lugar: continuam colados nas bordas. */}
          <div className="flex flex-nowrap items-center gap-2">
            {/* BUSCA + STATUS A ESQUERDA (pedido do Fabio, 21/11): os dois campos
                estavam empurrados para a DIREITA, depois das guias — o olho
                comeca a ler pela esquerda e o comeco da barra era o rotulo do
                perfil, nao o controle. Ordem nova: busca · status · perfis ·
                (vao) · guias · (vao). Um espacador a menos, porque agora o unico
                vao que sobra e o que separa as guias dos perfis. */}
            {activeTab === 'favorecidos' && <div className="shrink-0">{renderToolbar()}</div>}
            <div className="min-w-0 shrink-0">
              {activeTab === 'favorecidos' && renderProfilePills()}
            </div>
          </div>

          <TabsContent value="favorecidos" className="m-0 space-y-4">
            {/* PROTEÇÃO 2 — Estado visual de erro na página: banner de erro dentro da área de conteúdo, ANTES da tabela */}
            {error && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-destructive shadow-sm animate-in fade-in duration-200">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <AlertTriangle className="w-5 h-5 shrink-0 text-destructive" />
                  <span>Erro ao carregar favorecidos. Tente novamente.</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    fetchFavorecidos()
                    fetchTipos()
                  }}
                  disabled={loading}
                  className="h-9 min-h-[44px] gap-2 border-destructive/30 bg-card hover:bg-destructive/10 text-destructive font-medium shadow-sm"
                >
                  <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Recarregar
                </Button>
              </div>
            )}

            {/* Bulk edit floating bar */}
            {selectedCount >= 2 && (
              <div
                role="toolbar"
                aria-label="Edição em massa"
                className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-3 border border-border bg-card/95 backdrop-blur-sm px-5 py-2.5 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.12)] max-w-[92vw] sm:max-w-[90vw] transition-all ${
                  bulkApplying ? 'pointer-events-none opacity-60' : ''
                }`}
              >
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                  {selectedPerfisSummary.length > 1 && (
                    <AlertTriangle
                      className="w-4 h-4 text-amber-500 shrink-0 animate-pulse"
                      aria-label="Atenção: favorecidos de mais de um perfil estão selecionados"
                    />
                  )}
                  <span className="text-sm font-semibold text-foreground">
                    {selectedCount} favorecidos selecionados
                  </span>
                </div>

                {/* Smart Selection Summary: Category Badges */}
                {selectedPerfisSummary.length > 0 && (
                  <div className="flex items-center gap-1.5 max-w-[360px] overflow-x-auto py-0.5 scrollbar-none flex-wrap sm:flex-nowrap">
                    {selectedPerfisSummary.map((perfil) => (
                      <Badge
                        key={perfil}
                        variant="outline"
                        className="h-6 gap-1 border-primary/30 bg-primary/10 text-primary text-[0.7rem] font-medium pl-2 pr-1 rounded-full whitespace-nowrap shrink-0 transition-colors hover:bg-primary/20"
                      >
                        <span className="max-w-[120px] truncate" title={perfil}>
                          {perfil}
                        </span>
                        <button
                          type="button"
                          onClick={() => deselectPerfil(perfil)}
                          aria-label={`Remover perfil ${perfil} da seleção`}
                          className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-primary/30 text-primary transition-colors focus-visible:outline-none"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </Badge>
                    ))}
                  </div>
                )}

                {/* Seletor de Campo */}
                <Select value={bulkField} onValueChange={handleBulkFieldChange}>
                  <SelectTrigger
                    className="h-10 w-[180px] rounded-lg border-border bg-card text-sm"
                    aria-label="Selecionar campo"
                  >
                    <SelectValue placeholder="Selecionar campo..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="perfis">Perfis</SelectItem>
                    <SelectItem value="ativo">Ativo</SelectItem>
                    <SelectItem value="tipo_pessoa">Tipo (PF/PJ)</SelectItem>
                    <SelectItem value="documento_padrao">Documento Padrão</SelectItem>
                    <SelectItem value="meio_pagamento_padrao">Meio de Pagamento</SelectItem>
                  </SelectContent>
                </Select>

                {/* Valor — Perfis */}
                {bulkField === 'perfis' && (
                  <Select value={bulkValue} onValueChange={setBulkValue}>
                    <SelectTrigger
                      className="h-10 w-[180px] rounded-lg border-border bg-card text-sm"
                      aria-label="Valor do perfil"
                    >
                      <SelectValue placeholder="Selecionar perfil..." />
                    </SelectTrigger>
                    <SelectContent>
                      {activeTipos.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {/* Valor — Ativo */}
                {bulkField === 'ativo' && (
                  <Select value={bulkValue} onValueChange={setBulkValue}>
                    <SelectTrigger
                      className="h-10 w-[150px] rounded-lg border-border bg-card text-sm"
                      aria-label="Valor do status ativo"
                    >
                      <SelectValue placeholder="Selecionar valor..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Ativo">Ativo</SelectItem>
                      <SelectItem value="Inativo">Inativo</SelectItem>
                    </SelectContent>
                  </Select>
                )}

                {/* Valor — Tipo Pessoa */}
                {bulkField === 'tipo_pessoa' && (
                  <Select value={bulkValue} onValueChange={setBulkValue}>
                    <SelectTrigger
                      className="h-10 w-[150px] rounded-lg border-border bg-card text-sm"
                      aria-label="Tipo de pessoa"
                    >
                      <SelectValue placeholder="Selecionar tipo..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PJ">PJ (Pessoa Jurídica)</SelectItem>
                      <SelectItem value="PF">PF (Pessoa Física)</SelectItem>
                    </SelectContent>
                  </Select>
                )}

                {/* Valor — Documento Padrão */}
                {bulkField === 'documento_padrao' && (
                  <Select value={bulkValue} onValueChange={setBulkValue}>
                    <SelectTrigger
                      className="h-10 w-[180px] rounded-lg border-border bg-card text-sm"
                      aria-label="Documento padrão"
                    >
                      <SelectValue placeholder="Selecionar documento..." />
                    </SelectTrigger>
                    <SelectContent>
                      {DOCUMENTO_OPTIONS.map((doc) => (
                        <SelectItem key={doc} value={doc}>
                          {doc}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {/* Valor — Meio de Pagamento */}
                {bulkField === 'meio_pagamento_padrao' && (
                  <Select value={bulkValue} onValueChange={setBulkValue}>
                    <SelectTrigger
                      className="h-10 w-[200px] rounded-lg border-border bg-card text-sm"
                      aria-label="Meio de pagamento padrão"
                    >
                      <SelectValue placeholder="Selecionar meio..." />
                    </SelectTrigger>
                    <SelectContent>
                      {formasPgto.map((forma) => (
                        <SelectItem key={forma.id} value={forma.id}>
                          {forma.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}

                {/* Botão Aplicar */}
                <Button
                  type="button"
                  onClick={handleBulkApply}
                  disabled={!canApply}
                  className="h-10 rounded-lg bg-primary font-semibold text-white hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {bulkApplying ? (
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Aplicando…
                    </span>
                  ) : (
                    'Aplicar'
                  )}
                </Button>

                {/* Botão Cancelar */}
                <Button
                  type="button"
                  variant="outline"
                  onClick={clearSelection}
                  className="h-10 rounded-lg border-border"
                >
                  Cancelar
                </Button>

                {/* Botão Fechar X */}
                <button
                  type="button"
                  onClick={clearSelection}
                  aria-label="Fechar edição em massa"
                  className="ml-auto inline-flex h-8 w-8 items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Table / states */}
            <div className="bg-card rounded-xl border border-border overflow-hidden flex flex-col relative shadow-sm">
              {/* Overlay sutil durante refetch (com itens já na tela) */}
              {loading && !isInitialLoad && safeFavorecidos.length > 0 && (
                <div className="absolute inset-0 z-20 flex items-start justify-center bg-card/60 backdrop-blur-[1px] pointer-events-none">
                  <div className="mt-3 flex items-center gap-2 rounded-lg bg-card border border-border px-3 py-2 shadow-sm">
                    <Loader2 className="w-4 h-4 animate-spin text-[hsl(152_62%_38%)]" />
                    <span className="text-xs text-muted-foreground">Atualizando...</span>
                  </div>
                </div>
              )}

              {/* ERROR (initial, sem itens) */}
              {error && isInitialLoad ? (
                <div className="flex flex-col items-center gap-4 py-16 px-4 text-center">
                  <AlertCircle className="w-12 h-12 text-destructive" />
                  <h3 className="text-lg font-semibold text-foreground">
                    Erro ao carregar favorecidos. Tente novamente.
                  </h3>
                  <Button
                    variant="outline"
                    onClick={() => {
                      fetchFavorecidos()
                      fetchTipos()
                    }}
                    disabled={loading}
                    className="mt-2 border-border gap-2"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Tentar
                    novamente
                  </Button>
                </div>
              ) : isInitialLoad ? (
                /* LOADING inicial: skeleton */
                <>
                  <div className="hidden md:block">
                    <table className="grafite-table w-full table-fixed text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-foreground">
                        <tr className="select-none">
                          <th className="w-[36px] px-2 py-1.5 text-center">
                            <div className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border border-background/60 bg-transparent pointer-events-none" />
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[30%]">
                            Nome
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[7%]">
                            Tipo
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[13%]">
                            Contato
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[14%]">
                            CNPJ/CPF
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[15%]">
                            Perfis
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[10%] text-center">
                            Ativo
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[8%] text-center">
                            Ações
                          </th>
                        </tr>
                      </thead>
                      <tbody>{renderSkeletonRows()}</tbody>
                    </table>
                  </div>
                  <div className="md:hidden p-4 space-y-2">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div
                        key={i}
                        className="insumos-skeleton h-24 rounded-[0.625rem] border border-border"
                      />
                    ))}
                  </div>
                  {renderPagination()}
                </>
              ) : safeTotalItems === 0 && !hasFilterOrSearch ? (
                /* EMPTY: sem registros (nenhum filtro/busca) */
                renderEmptyStateNoRecords()
              ) : safeTotalItems === 0 && hasFilterOrSearch ? (
                /* EMPTY: sem resultados para filtro/busca */
                renderEmptyStateFiltered()
              ) : safeFavorecidos.length === 0 ? (
                /* Página atual vazia (ex.: navegou além do total) — mostra filtro vazio */
                renderEmptyStateFiltered()
              ) : (
                <>
                  {/* Desktop table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="grafite-table w-full table-fixed text-left border-collapse">
                      <thead className="sticky top-0 z-10 bg-foreground">
                        <tr className="select-none">
                          <th className="w-[36px] px-2 py-1.5 text-center">
                            <button
                              type="button"
                              role="checkbox"
                              aria-checked={somePageSelected ? 'mixed' : allPageSelected}
                              aria-label="Selecionar todos os itens da página"
                              onClick={toggleSelectAll}
                              className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border border-input cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                                allPageSelected || somePageSelected
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-transparent'
                              }`}
                            >
                              {allPageSelected ? (
                                <Check className="h-3.5 w-3.5" />
                              ) : somePageSelected ? (
                                <Minus className="h-3.5 w-3.5" />
                              ) : null}
                            </button>
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[30%]">
                            Nome
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[7%]">
                            Tipo
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[13%]">
                            Contato
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[14%]">
                            CNPJ/CPF
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[15%]">
                            Perfis
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[10%] text-center">
                            Ativo
                          </th>
                          <th className="px-2 py-1.5 text-[0.7rem] font-medium uppercase tracking-[0.05em] text-background w-[8%] text-center">
                            Ações
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {safeFavorecidos.map((fav) => {
                          try {
                            return renderRow(fav)
                          } catch (e) {
                            console.warn('Erro ao renderizar linha da tabela:', fav?.id, e)
                            return null
                          }
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile cards */}
                  <div className="md:hidden p-4 space-y-1">
                    {safeFavorecidos.map((fav) => {
                      try {
                        return renderMobileCard(fav)
                      } catch (e) {
                        console.warn('Erro ao renderizar card mobile:', fav?.id, e)
                        return null
                      }
                    })}
                  </div>

                  {renderPagination()}
                </>
              )}
            </div>
          </TabsContent>

          <TabsContent value="depara-clientes" className="m-0 space-y-6">
            <ClientesAliasTabContent guia={renderGuia()} />
          </TabsContent>

          <TabsContent value="revisar-duplicatas" className="m-0 space-y-6">
            <RevisarDuplicatasTabContent guia={renderGuia()} />
          </TabsContent>

          <TabsContent value="pendencias-rh" className="m-0 space-y-6">
            {renderGuia()}
            <PendenciasRHTabContent guia={renderGuia()} />
          </TabsContent>

          <TabsContent value="apontamentos" className="m-0 space-y-6">
            <ApontamentosTabContent guia={renderGuia()} />
          </TabsContent>
        </Tabs>

        {/* Create/Edit dialog */}
        <FavorecidoDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          favorecido={editingFav}
          activeTipos={activeTipos}
          tiposMap={tiposMap}
          onSubmit={handleFormSubmit}
          submitting={submitting}
        />

        {/* Delete confirmation */}
        <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Excluir {deleteTarget?.nome?.trim() || 'favorecido'}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Esta ação não pode ser desfeita. O registro será permanentemente removido.
                {deleteTarget?.nome?.trim()
                  ? ' Se a intenção é manter o histórico de lançamentos, desative em vez de excluir.'
                  : ''}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deleting} className="h-8 border-border">
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteConfirm}
                disabled={deleting}
                className="h-8 min-h-[32px] bg-destructive text-white hover:bg-destructive/90 gap-2"
              >
                {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Excluir
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    )
  } catch (renderCatchErr) {
    console.error('[Favorecidos render catch]', renderCatchErr)
    return (
      <div className="space-y-6 animate-in fade-in duration-300 p-4 sm:p-6">
        <div className="flex flex-col items-center gap-4 py-16 px-4 text-center bg-card rounded-xl border border-border shadow-sm max-w-lg mx-auto">
          <AlertCircle className="w-12 h-12 text-destructive" />
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-foreground">
              Não foi possível carregar a lista de favorecidos.
            </h2>
            <p className="text-sm text-muted-foreground">Tente recarregar os dados.</p>
          </div>
          <Button
            type="button"
            onClick={() => {
              fetchFavorecidos()
              fetchTipos()
            }}
            className="mt-2 gap-2 bg-[hsl(152_62%_38%)] text-white hover:bg-[hsl(152_62%_38%_/_0.9)] h-11 min-h-[44px] px-5 font-semibold"
          >
            <RefreshCw className="w-4 h-4" /> Recarregar
          </Button>
        </div>
      </div>
    )
  }
}

/* ====================== Create/Edit Dialog ====================== */

export interface FavorecidoDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  favorecido: Favorecido | null
  activeTipos: TipoFavorecido[]
  tiposMap: Map<string, TipoFavorecido>
  onSubmit: (data: FavorecidoCreateInput) => Promise<void>
  submitting: boolean
}

interface FormState {
  nome: string
  tipo_pessoa: string
  cnpj: string
  razao_social: string
  email: string
  contato: string
  contato2: string
  perfis: string[] // IDs de tipos_favorecido
  categoria_principal: string
  prazo_pagamento: string
  tempo_entrega_medio: string
  codigo_externo: string
  limite_credito: string
  cargo: string
  data_admissao: string
  salario_base: string
  tipo_vinculo: string
  logradouro: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  estado: string
  cep: string
  tipo_chave_pix: string
  chave_pix: string
  cod_banco: string
  banco: string
  agencia: string
  digito_agencia: string
  conta: string
  digito: string
  documento_padrao: string
  meio_pagamento_padrao: string
  plano_contas_padrao: string
  planos_contas: string[]
  observacao: string
  caixa_diario: boolean
}

/**
 * FIX 3: resolveInitialPerfis
 * - Envolvida em try/catch retornando [] no catch.
 * - Antes de acessar qualquer propriedade do campo tipos, verifica se tipos existe e é array com length > 0.
 * - Se tipos não for array ou estiver vazio, verifica perfis_display:
 *   se for string não-vazia, divide por vírgula, trim nos segmentos, e para cada cria badge com nome = segmento e cor = "Cinza".
 *   Se perfis_display for nulo ou vazio, retorna array vazio.
 * - Quando iterar sobre tiposExpanded (ou tipos), verifica se cada item é um objeto válido com id antes de acessar nome ou cor.
 * - Se item for nulo, undefined ou não for objeto, pula. Se item for string (ID sem expansão), cria badge com nome="Perfil" e cor="Cinza".
 * Retorna lista de IDs (string[]) para os toggle pills do formulário.
 */
function resolveInitialPerfis(
  fav: Favorecido | null | undefined,
  activeTipos: TipoFavorecido[] | null | undefined,
): string[] {
  try {
    if (!fav || typeof fav !== 'object') {
      return []
    }

    const tiposList = Array.isArray(activeTipos) ? activeTipos : []
    const resultIds = new Set<string>()

    // 1. Extrair IDs do campo 'perfis' do record (exclusivamente a relação como source of truth)
    // Handle both cases: when 'perfis' is an array of strings (IDs) and when it's an array of objects (from expand), or a single string/object
    const rawPerfis = fav?.perfis
    if (Array.isArray(rawPerfis)) {
      for (const item of rawPerfis) {
        if (!item) continue
        if (typeof item === 'string' && item.trim()) {
          resultIds.add(item.trim())
        } else if (typeof item === 'object' && item && 'id' in item) {
          const idVal = (item as Record<string, unknown>).id
          if (typeof idVal === 'string' && idVal.trim()) {
            resultIds.add(idVal.trim())
          }
        }
      }
    } else if (typeof rawPerfis === 'string' && rawPerfis.trim()) {
      resultIds.add(rawPerfis.trim())
    } else if (typeof rawPerfis === 'object' && rawPerfis && 'id' in rawPerfis) {
      const idVal = (rawPerfis as Record<string, unknown>).id
      if (typeof idVal === 'string' && idVal.trim()) {
        resultIds.add(idVal.trim())
      }
    }

    // 2. Extrair IDs de expand.perfis / perfisExpanded caso 'perfis' não tenha vindo normalizado
    const rawExpanded: unknown[] =
      Array.isArray(fav?.perfisExpanded) && fav.perfisExpanded.length > 0
        ? (fav.perfisExpanded as unknown[])
        : Array.isArray(fav?.expand?.perfis) && fav.expand.perfis.length > 0
          ? (fav.expand.perfis as unknown[])
          : typeof fav?.expand?.perfis === 'object' && fav?.expand?.perfis
            ? [fav.expand.perfis]
            : []

    if (Array.isArray(rawExpanded) && rawExpanded.length > 0) {
      for (const item of rawExpanded) {
        if (!item) continue
        if (typeof item === 'string' && item.trim()) {
          resultIds.add(item.trim())
        } else if (typeof item === 'object' && item && 'id' in item) {
          const idVal = (item as Record<string, unknown>).id
          if (typeof idVal === 'string' && idVal.trim()) {
            resultIds.add(idVal.trim())
          }
        }
      }
    }

    // 3. Fallback de migração para perfis_display SOMENTE se perfis estiver 100% vazio e houver match com tipos cadastrados
    if (
      resultIds.size === 0 &&
      typeof fav?.perfis_display === 'string' &&
      fav.perfis_display.trim() !== ''
    ) {
      const segments = (typeof fav.perfis_display === 'string' ? fav.perfis_display : '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && s.toLowerCase() !== 'sem perfil')

      for (const seg of segments) {
        const match = tiposList.find(
          (t) =>
            t &&
            typeof t === 'object' &&
            typeof t.nome === 'string' &&
            (t.nome.localeCompare(seg, undefined, { sensitivity: 'accent' }) === 0 ||
              t.nome.toLowerCase() === seg.toLowerCase()),
        )
        if (match && match.id) {
          resultIds.add(String(match.id))
        }
      }
    }

    return Array.from(resultIds)
  } catch (err) {
    console.error('[resolveInitialPerfis error]', err)
    return []
  }
}

function buildInitialState(fav: Favorecido | null, activeTipos: TipoFavorecido[]): FormState {
  if (!fav) {
    return {
      nome: '',
      tipo_pessoa: 'PJ',
      cnpj: '',
      razao_social: '',
      email: '',
      contato: '',
      contato2: '',
      perfis: [],
      categoria_principal: '',
      prazo_pagamento: '',
      tempo_entrega_medio: '',
      codigo_externo: '',
      limite_credito: '',
      cargo: '',
      data_admissao: '',
      salario_base: '',
      tipo_vinculo: '',
      logradouro: '',
      numero: '',
      complemento: '',
      bairro: '',
      cidade: '',
      estado: '',
      cep: '',
      tipo_chave_pix: '',
      chave_pix: '',
      cod_banco: '',
      banco: '',
      agencia: '',
      digito_agencia: '',
      conta: '',
      digito: '',
      documento_padrao: '',
      meio_pagamento_padrao: '',
      plano_contas_padrao: '',
      planos_contas: [],
      observacao: '',
      caixa_diario: true,
    }
  }

  return {
    nome: fav?.nome || '',
    tipo_pessoa: fav?.tipo_pessoa || 'PJ',
    cnpj: fav?.cnpj || '',
    razao_social: fav?.razao_social || '',
    email: fav?.email || '',
    contato: fav?.contato ? aplicarMascaraTelefone(fav.contato) : '',
    contato2: fav?.contato2 ? aplicarMascaraTelefone(fav.contato2) : '',
    perfis: resolveInitialPerfis(fav, activeTipos),
    categoria_principal: fav?.categoria_principal || '',
    prazo_pagamento: fav?.prazo_pagamento != null ? String(fav.prazo_pagamento) : '',
    tempo_entrega_medio: fav?.tempo_entrega_medio != null ? String(fav.tempo_entrega_medio) : '',
    codigo_externo: fav?.codigo_externo || '',
    limite_credito: fav?.limite_credito != null ? String(fav.limite_credito) : '',
    cargo: fav?.cargo || '',
    data_admissao: fav?.data_admissao || '',
    salario_base: fav?.salario_base != null ? String(fav.salario_base) : '',
    tipo_vinculo: fav?.tipo_vinculo || '',
    logradouro: fav?.logradouro || '',
    numero: fav?.numero || '',
    complemento: fav?.complemento || '',
    bairro: fav?.bairro || '',
    cidade: fav?.cidade || '',
    estado: fav?.estado || '',
    cep: fav?.cep || '',
    tipo_chave_pix: fav?.tipo_chave_pix || '',
    chave_pix: fav?.chave_pix || '',
    cod_banco: fav?.cod_banco || '',
    banco: fav?.banco || '',
    agencia: fav?.agencia || '',
    digito_agencia: fav?.digito_agencia || '',
    conta: fav?.conta || '',
    digito: fav?.digito || '',
    documento_padrao: fav?.documento_padrao || '',
    meio_pagamento_padrao: fav?.meio_pagamento_padrao || '',
    plano_contas_padrao: fav?.plano_contas_padrao || '',
    planos_contas: Array.isArray(fav?.planos_contas) ? fav.planos_contas : [],
    observacao: fav?.observacao || '',
    // Cadastro antigo sem a flag cai em true (aparece), para nao sumir da tela
    caixa_diario: fav?.caixa_diario !== false,
  }
}

function parseNumber(value: string): number | null {
  if (value.trim() === '') return null
  const n = Number(value.replace(',', '.'))
  return isNaN(n) ? null : n
}

// Cache em memória externo ao componente para folhas e mapa do Plano de Contas
let cachedFolhasOptions: Array<{ id: string; codigo: number; nome: string }> | null = null
let cachedAllContasMap: Map<
  string,
  { id: string; codigo: number; nome: string; isFolha: boolean }
> | null = null
let cachedPlanoTimestamp = 0
const PLANO_CONTAS_CACHE_TTL = 60 * 1000 // 60s TTL

export function invalidateFavorecidoPlanoContasCache(): void {
  cachedFolhasOptions = null
  cachedAllContasMap = null
  cachedPlanoTimestamp = 0
}

// Re-export aponta para o módulo folha (quebra o ciclo LancamentoLote ↔ Favorecidos)
export { invalidateFavorecidoFormaCache } from '@/lib/favorecido-cache'

export function FavorecidoDialog({
  open,
  onOpenChange,
  favorecido,
  activeTipos,
  tiposMap,
  onSubmit,
  submitting,
}: FavorecidoDialogProps) {
  const [form, setForm] = useState<FormState>(() => buildInitialState(favorecido, activeTipos))
  const [enderecoOpen, setEnderecoOpen] = useState(false)
  const [bancariosOpen, setBancariosOpen] = useState(false)
  const [financeirosOpen, setFinanceirosOpen] = useState(false)
  const [perfilError, setPerfilError] = useState<string | null>(null)
  const [allContasMap, setAllContasMap] = useState<
    Map<string, { id: string; codigo: number; nome: string; isFolha: boolean }>
  >(() => cachedAllContasMap || new Map())
  const [folhasOptions, setFolhasOptions] = useState<
    Array<{ id: string; codigo: number; nome: string }>
  >(() => cachedFolhasOptions || [])
  const [padraoSearch, setPadraoSearch] = useState('')
  const [padraoSelectOpen, setPadraoSelectOpen] = useState(false)
  const [possiveisSearch, setPossiveisSearch] = useState('')
  const possiveisInputRef = useRef<HTMLInputElement>(null)
  const [loadingPlanoContas, setLoadingPlanoContas] = useState(false)
  const [planoContasError, setPlanoContasError] = useState(false)
  const [formasPgtoOptions, setFormasPgtoOptions] = useState<FormaPgto[]>([])
  const [loadingFormasPgto, setLoadingFormasPgto] = useState(false)
  const [documentosPadraoOptions, setDocumentosPadraoOptions] = useState<DocumentoPadrao[]>([])
  const [loadingDocumentosPadrao, setLoadingDocumentosPadrao] = useState(false)
  const [cargosOptions, setCargosOptions] = useState<Cargo[]>([])
  const [loadingCargos, setLoadingCargos] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    if (!open) return
    let mounted = true
    setLoadingFormasPgto(true)
    fetchFormasPgto()
      .then((data) => {
        if (mounted && Array.isArray(data)) {
          const ativas = data.filter((f) => f.ativo).sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0))
          setFormasPgtoOptions(ativas)
        }
      })
      .catch((err) => {
        console.warn('[FavorecidoDialog] Erro ao carregar formas_pgto:', err)
      })
      .finally(() => {
        if (mounted) setLoadingFormasPgto(false)
      })

    setLoadingDocumentosPadrao(true)
    fetchDocumentosPadrao()
      .then((data) => {
        if (mounted && Array.isArray(data)) {
          const ativas = data
            .filter((d) => d.ativo !== false)
            .sort((a, b) => {
              const diffOrdem = (a.ordem ?? 0) - (b.ordem ?? 0)
              if (diffOrdem !== 0) return diffOrdem
              return (a.nome || '').localeCompare(b.nome || '')
            })
          setDocumentosPadraoOptions(ativas)
        }
      })
      .catch((err) => {
        console.warn('[FavorecidoDialog] Erro ao carregar documentos_padrao:', err)
        if (mounted) setDocumentosPadraoOptions([])
      })
      .finally(() => {
        if (mounted) setLoadingDocumentosPadrao(false)
      })

    setLoadingCargos(true)
    fetchCargos()
      .then((data) => {
        if (mounted && Array.isArray(data)) {
          const ativas = data
            .filter((c) => c.ativo !== false)
            .sort((a, b) => {
              const diffOrdem = (a.ordem ?? 0) - (b.ordem ?? 0)
              if (diffOrdem !== 0) return diffOrdem
              return (a.nome || '').localeCompare(b.nome || '')
            })
          setCargosOptions(ativas)
        }
      })
      .catch((err) => {
        console.warn('[FavorecidoDialog] Erro ao carregar cargos:', err)
        if (mounted) setCargosOptions([])
        toast({
          variant: 'destructive',
          title: 'Não foi possível carregar os cargos',
          description: 'Verifique a conexão e tente novamente.',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                fetchCargos().then((data) => {
                  if (Array.isArray(data)) {
                    setCargosOptions(
                      data
                        .filter((c) => c.ativo !== false)
                        .sort(
                          (a, b) =>
                            (a.ordem ?? 0) - (b.ordem ?? 0) ||
                            (a.nome || '').localeCompare(b.nome || ''),
                        ),
                    )
                  }
                })
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      })
      .finally(() => {
        if (mounted) setLoadingCargos(false)
      })

    return () => {
      mounted = false
    }
  }, [open, toast])

  // Invalida cache quando houver mudanças via realtime na coleção plano_contas_itens
  useEffect(() => {
    let unsub: (() => void) | undefined
    pb.collection('plano_contas_itens')
      .subscribe('*', () => {
        invalidateFavorecidoPlanoContasCache()
      })
      .then((fn) => {
        unsub = fn
      })
      .catch(() => {})

    return () => {
      if (unsub) unsub()
    }
  }, [])

  // Função para carregar plano de contas com identificação estrita de folhas e cache
  const fetchPlanoContas = useCallback(
    async (forceRefresh = false) => {
      const now = Date.now()
      if (
        !forceRefresh &&
        cachedFolhasOptions &&
        cachedAllContasMap &&
        now - cachedPlanoTimestamp < PLANO_CONTAS_CACHE_TTL
      ) {
        setFolhasOptions(cachedFolhasOptions)
        setAllContasMap(cachedAllContasMap)
        return
      }

      setLoadingPlanoContas(true)
      setPlanoContasError(false)
      try {
        const records = await pb.collection('plano_contas_itens').getFullList({
          filter: 'ativo = true',
          sort: 'ordem,codigo',
          requestKey: null,
        })

        const recs = Array.isArray(records) ? records : []

        // Critério de FOLHA: ativo = true E o id não aparece como conta_pai de nenhum item ativo
        const parentIdsComFilhosAtivos = new Set<string>()
        for (const item of recs) {
          if (item.ativo) {
            const rawP = item.conta_pai
            let pId = ''
            if (typeof rawP === 'string') {
              pId = rawP.trim()
            } else if (rawP && typeof rawP === 'object' && 'id' in rawP) {
              pId = String((rawP as { id: unknown }).id || '').trim()
            }
            if (pId) {
              parentIdsComFilhosAtivos.add(pId)
            }
          }
        }

        const map = new Map<
          string,
          { id: string; codigo: number; nome: string; isFolha: boolean }
        >()
        const folhas: Array<{ id: string; codigo: number; nome: string }> = []

        for (const r of recs) {
          const id = String(r.id)
          const codigo = typeof r.codigo === 'number' ? r.codigo : Number(r.codigo || 0)
          const nome = String(r.nome || '').trim()
          const isFolha = !parentIdsComFilhosAtivos.has(id)

          const entry = { id, codigo, nome, isFolha }
          map.set(id, entry)

          if (isFolha) {
            folhas.push({ id, codigo, nome })
          }
        }

        // Ordenar folhas por código numérico crescente
        folhas.sort((a, b) => a.codigo - b.codigo)

        cachedAllContasMap = map
        cachedFolhasOptions = folhas
        cachedPlanoTimestamp = Date.now()

        setAllContasMap(map)
        setFolhasOptions(folhas)
      } catch (err) {
        console.warn('[FavorecidoDialog] Erro ao carregar plano_contas_itens:', err)
        setPlanoContasError(true)
        toast({
          variant: 'destructive',
          title: 'Não foi possível carregar o plano de contas',
          description: 'Verifique a conexão e tente novamente.',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => fetchPlanoContas(true)}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLoadingPlanoContas(false)
      }
    },
    [toast],
  )

  // Carregar opções de plano de contas quando o diálogo abrir (usa cache quando disponível)
  useEffect(() => {
    if (!open) return
    if (
      cachedFolhasOptions &&
      cachedAllContasMap &&
      Date.now() - cachedPlanoTimestamp < PLANO_CONTAS_CACHE_TTL
    ) {
      setFolhasOptions(cachedFolhasOptions)
      setAllContasMap(cachedAllContasMap)
    } else {
      fetchPlanoContas()
    }
  }, [open, fetchPlanoContas])

  useEffect(() => {
    if (open) {
      const initial = buildInitialState(favorecido, activeTipos)
      // Se houver documento inicial, aplicar máscara
      if (initial.cnpj) {
        initial.cnpj = formatDocumento(initial.cnpj, initial.tipo_pessoa)
      }
      setForm(initial)
      setEnderecoOpen(false)
      setBancariosOpen(false)
      setFinanceirosOpen(false)
      setPerfilError(null)
      setPadraoSearch('')
      setPadraoSelectOpen(false)
      setPossiveisSearch('')
      userEditedFieldsRef.current = new Set()
      const cleanInit = (initial.cnpj || '').replace(/\D/g, '')
      lastAutofilledCnpjRef.current = cleanInit.length === 14 ? cleanInit : null
      setLoadingCnpjLookup(false)
      setDocumentoError(null)
    }
  }, [open, favorecido, activeTipos])

  // Resolução automática de plano_contas_padrao por Nome ou ID quando as contas folha carregarem
  useEffect(() => {
    if (!open || loadingPlanoContas || folhasOptions.length === 0) return
    const currentVal = (form.plano_contas_padrao || '').trim()
    if (!currentVal) return

    // Se já é o ID de uma conta folha (ou de qualquer conta conhecida), nada a fazer
    if (folhasOptions.some((f) => f.id === currentVal) || allContasMap.has(currentVal)) {
      return
    }

    // Se casa com o NOME de uma folha (ex: "Bebidas" ou "1.01 - Bebidas")
    const matchByNome =
      folhasOptions.find(
        (f) =>
          f.nome.toLowerCase() === currentVal.toLowerCase() ||
          `${f.codigo} - ${f.nome}`.toLowerCase() === currentVal.toLowerCase(),
      ) ||
      // Ou em allContasMap caso seja nível 3/outra
      Array.from(allContasMap.values()).find(
        (c) =>
          c.nome.toLowerCase() === currentVal.toLowerCase() ||
          `${c.codigo} - ${c.nome}`.toLowerCase() === currentVal.toLowerCase(),
      )

    if (matchByNome) {
      setForm((prev) => ({ ...prev, plano_contas_padrao: matchByNome.id }))
    }
  }, [open, loadingPlanoContas, folhasOptions, allContasMap, form.plano_contas_padrao])
  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    userEditedFieldsRef.current.add(key)
    setForm((f) => ({ ...f, [key]: value }))
  }

  // Executa busca e autofill de CNPJ
  const executeBuscarCnpj = useCallback(
    async (cnpjDigits: string) => {
      if (cnpjDigits.length !== 14 || !validarCNPJ(cnpjDigits)) return
      setLoadingCnpjLookup(true)
      try {
        const data = await buscarCnpj(cnpjDigits)
        lastAutofilledCnpjRef.current = cnpjDigits

        setForm((prev) => {
          const edited = userEditedFieldsRef.current
          const next = { ...prev }

          if (!edited.has('razao_social') && data.razao_social) {
            next.razao_social = data.razao_social
          }
          if (!edited.has('nome')) {
            const chosenNome = data.nome_fantasia || data.razao_social
            if (chosenNome) {
              next.nome = chosenNome
            }
          }
          if (!edited.has('email') && data.email) {
            next.email = data.email
          }
          if (!edited.has('contato') && data.telefone) {
            next.contato = aplicarMascaraTelefone(data.telefone)
          }
          if (!edited.has('logradouro') && data.logradouro) {
            next.logradouro = data.logradouro
          }
          if (!edited.has('numero') && data.numero) {
            next.numero = data.numero
          }
          if (!edited.has('complemento') && data.complemento) {
            next.complemento = data.complemento
          }
          if (!edited.has('bairro') && data.bairro) {
            next.bairro = data.bairro
          }
          if (!edited.has('cidade') && data.municipio) {
            next.cidade = data.municipio
          }
          if (!edited.has('estado') && data.uf) {
            next.estado = data.uf
          }
          if (!edited.has('cep') && data.cep) {
            const cepDigits = data.cep.replace(/\D/g, '')
            next.cep =
              cepDigits.length > 5 ? `${cepDigits.slice(0, 5)}-${cepDigits.slice(5, 8)}` : cepDigits
          }

          return next
        })
      } catch (err) {
        console.warn('[buscarCnpj error]', err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível buscar os dados da empresa',
          description: 'Verifique a conexão ou os dados informados.',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                executeBuscarCnpj(cnpjDigits)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLoadingCnpjLookup(false)
      }
    },
    [toast],
  )

  // Autofill debounced (400ms) quando o f-cnpj atinge 14 dígitos válidos
  useEffect(() => {
    if (!open) return
    const digits = (form.cnpj || '').replace(/\D/g, '')
    if (digits.length !== 14) return
    if (lastAutofilledCnpjRef.current === digits) return
    if (!validarCNPJ(digits)) return

    const timer = setTimeout(() => {
      executeBuscarCnpj(digits)
    }, 400)

    return () => {
      clearTimeout(timer)
    }
  }, [form.cnpj, open, executeBuscarCnpj])

  const handleTogglePerfil = (tipoId: string) => {
    setForm((prev) => {
      const exists = prev.perfis.includes(tipoId)
      const nextPerfis = exists
        ? prev.perfis.filter((id) => id !== tipoId)
        : [...prev.perfis, tipoId]
      if (nextPerfis.length > 0) {
        setPerfilError(null)
      }
      return { ...prev, perfis: nextPerfis }
    })
  }

  // Verifica se as seções condicionais devem ser exibidas
  const selectedTypeNames = useMemo(() => {
    try {
      if (!form || typeof form !== 'object') return []
      const formPerfis = Array.isArray(form?.perfis) ? form.perfis : []
      if (formPerfis.length === 0 || !tiposMap || !(tiposMap instanceof Map)) {
        return []
      }
      const names = new Set<string>()
      for (const id of formPerfis) {
        if (!id) continue
        const tipo = tiposMap.get(id)
        if (tipo && typeof tipo === 'object' && typeof tipo.nome === 'string' && tipo.nome.trim()) {
          names.add(tipo.nome.trim())
        }
      }
      return Array.from(names)
    } catch (err) {
      console.warn('[selectedTypeNames error]', err)
      return []
    }
  }, [form?.perfis, tiposMap])

  const showFornecedorSection = useMemo(() => {
    try {
      if (
        !selectedTypeNames ||
        !Array.isArray(selectedTypeNames) ||
        selectedTypeNames.length === 0
      ) {
        return false
      }
      return selectedTypeNames.some(
        (name) =>
          typeof name === 'string' &&
          Boolean(name.trim()) &&
          (name.localeCompare('Fornecedor', undefined, { sensitivity: 'accent' }) === 0 ||
            name.toLowerCase() === 'fornecedor'),
      )
    } catch (err) {
      console.warn('[showFornecedorSection error]', err)
      return false
    }
  }, [selectedTypeNames])

  const showClienteSection = useMemo(() => {
    try {
      if (
        !selectedTypeNames ||
        !Array.isArray(selectedTypeNames) ||
        selectedTypeNames.length === 0
      ) {
        return false
      }
      return selectedTypeNames.some(
        (name) =>
          typeof name === 'string' &&
          Boolean(name.trim()) &&
          (name.localeCompare('Cliente', undefined, { sensitivity: 'accent' }) === 0 ||
            name.toLowerCase() === 'cliente'),
      )
    } catch (err) {
      console.warn('[showClienteSection error]', err)
      return false
    }
  }, [selectedTypeNames])

  const showFuncionarioSection = useMemo(() => {
    try {
      if (
        !selectedTypeNames ||
        !Array.isArray(selectedTypeNames) ||
        selectedTypeNames.length === 0
      ) {
        return false
      }
      return selectedTypeNames.some(
        (name) =>
          typeof name === 'string' &&
          Boolean(name.trim()) &&
          (name.localeCompare('Funcionario', undefined, { sensitivity: 'accent' }) === 0 ||
            name.localeCompare('Funcionário', undefined, { sensitivity: 'accent' }) === 0 ||
            name.toLowerCase() === 'funcionario' ||
            name.toLowerCase() === 'funcionário'),
      )
    } catch (err) {
      console.warn('[showFuncionarioSection error]', err)
      return false
    }
  }, [selectedTypeNames])

  const padraoId = (form.plano_contas_padrao || '').trim()
  const folhaPadrao = padraoId ? folhasOptions.find((f) => f.id === padraoId) : null
  const itemFromMap = padraoId ? allContasMap.get(padraoId) : null
  const isPadraoFora =
    padraoId !== '' &&
    !loadingPlanoContas &&
    (!folhaPadrao || (itemFromMap && !itemFromMap.isFolha))

  const padraoDisplayLabel = folhaPadrao
    ? `${folhaPadrao.codigo} - ${folhaPadrao.nome}`
    : itemFromMap
      ? `${itemFromMap.codigo} - ${itemFromMap.nome}`
      : padraoId

  const allFilteredFolhasPadrao = useMemo(() => {
    const q = padraoSearch.trim().toLowerCase()
    if (!q) return folhasOptions
    return folhasOptions.filter(
      (opt) => String(opt.codigo).includes(q) || opt.nome.toLowerCase().includes(q),
    )
  }, [folhasOptions, padraoSearch])

  const filteredFolhasPadrao = useMemo(() => {
    return allFilteredFolhasPadrao.slice(0, 25)
  }, [allFilteredFolhasPadrao])

  const allFilteredFolhasPossiveis = useMemo(() => {
    const q = possiveisSearch.trim().toLowerCase()
    const unselected = folhasOptions.filter((opt) => !form.planos_contas.includes(opt.id))
    if (!q) return unselected
    return unselected.filter(
      (opt) => String(opt.codigo).includes(q) || opt.nome.toLowerCase().includes(q),
    )
  }, [folhasOptions, form.planos_contas, possiveisSearch])

  const filteredFolhasPossiveis = useMemo(() => {
    return allFilteredFolhasPossiveis.slice(0, 25)
  }, [allFilteredFolhasPossiveis])

  // Helpers para máscara dinâmica de CPF / CNPJ
  function formatDocumento(raw: string, tipo: string): string {
    const digits = (raw || '').replace(/\D/g, '')
    if (tipo === 'PJ') {
      const d = digits.slice(0, 14)
      return d
        .replace(/^(\d{2})(\d)/, '$1.$2')
        .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
        .replace(/\.(\d{3})(\d)/, '.$1/$2')
        .replace(/(\d{4})(\d)/, '$1-$2')
    }
    if (tipo === 'PF') {
      const d = digits.slice(0, 11)
      return d
        .replace(/^(\d{3})(\d)/, '$1.$2')
        .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
        .replace(/\.(\d{3})(\d)/, '.$1-$2')
    }
    // Sem tipo selecionado: inferir por quantidade de dígitos
    if (digits.length <= 11) {
      return digits
        .replace(/^(\d{3})(\d)/, '$1.$2')
        .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
        .replace(/\.(\d{3})(\d)/, '.$1-$2')
    }
    const d = digits.slice(0, 14)
    return d
      .replace(/^(\d{2})(\d)/, '$1.$2')
      .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2')
      .replace(/(\d{4})(\d)/, '$1-$2')
  }

  function getDocumentoValidation(
    doc: string,
    tipo: string,
  ): { isValid: boolean; error: string | null } {
    const digits = (doc || '').replace(/\D/g, '')
    if (!digits) return { isValid: true, error: null }

    if (tipo === 'PJ') {
      if (digits.length < 14) return { isValid: true, error: null }
      const valid = validarCNPJ(digits)
      return { isValid: valid, error: valid ? null : 'CNPJ inválido' }
    }
    if (tipo === 'PF') {
      if (digits.length < 11) return { isValid: true, error: null }
      const valid = validarCPF(digits)
      return { isValid: valid, error: valid ? null : 'CPF inválido' }
    }
    // Sem tipo selecionado
    if (digits.length <= 11) {
      if (digits.length < 11) return { isValid: true, error: null }
      const valid = validarCPF(digits)
      return { isValid: valid, error: valid ? null : 'CPF inválido' }
    }
    if (digits.length < 14) return { isValid: true, error: null }
    const valid = validarCNPJ(digits)
    return { isValid: valid, error: valid ? null : 'CNPJ inválido' }
  }

  const [documentoError, setDocumentoError] = useState<string | null>(null)
  const userEditedFieldsRef = useRef<Set<keyof FormState>>(new Set())
  const lastAutofilledCnpjRef = useRef<string | null>(null)
  const [loadingCnpjLookup, setLoadingCnpjLookup] = useState(false)

  // Atualizar validação sempre que cnpj ou tipo_pessoa mudarem
  useEffect(() => {
    const res = getDocumentoValidation(form.cnpj, form.tipo_pessoa)
    setDocumentoError(res.error)
  }, [form.cnpj, form.tipo_pessoa])

  // REGRA FÁBIO 16/11: cadastro manual NÃO salva sem ao menos 1 Perfil.
  // O submit já validava, mas o botão ficava habilitado e o usuário só descobria
  // depois de clicar. Agora o Perfil entra na condição do próprio botão.
  const semPerfil = !Array.isArray(form?.perfis) || form.perfis.length === 0

  const podeSalvar =
    (form?.nome?.trim?.() ?? '') !== '' &&
    (form?.tipo_pessoa?.trim?.() ?? '') !== '' &&
    !documentoError &&
    !semPerfil &&
    !submitting

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || !podeSalvar) return

    // Validação de documento no submit
    const docVal = getDocumentoValidation(form.cnpj, form.tipo_pessoa)
    if (!docVal.isValid && docVal.error) {
      setDocumentoError(docVal.error)
      return
    }

    // Validação de perfil obrigatório: pelo menos 1 perfil selecionado
    if (!Array.isArray(form?.perfis) || form.perfis.length === 0) {
      setPerfilError('Selecione pelo menos um perfil')
      return
    }
    setPerfilError(null)

    // Always send perfis as an array
    const selectedPerfis = Array.isArray(form?.perfis) ? form.perfis : []

    // Resolver plano_contas_padrao estritamente para ID de registro
    let resolvedPadrao = (form?.plano_contas_padrao ?? '').trim()
    if (resolvedPadrao) {
      const isKnownId =
        allContasMap.has(resolvedPadrao) ||
        folhasOptions.some((f) => f.id === resolvedPadrao) ||
        /^[a-z0-9]{15}$/.test(resolvedPadrao)

      if (!isKnownId) {
        // Tentar resolver por nome/código
        const match =
          folhasOptions.find(
            (f) =>
              f.nome.toLowerCase() === resolvedPadrao.toLowerCase() ||
              `${f.codigo} - ${f.nome}`.toLowerCase() === resolvedPadrao.toLowerCase(),
          ) ||
          Array.from(allContasMap.values()).find(
            (c) =>
              c.nome.toLowerCase() === resolvedPadrao.toLowerCase() ||
              `${c.codigo} - ${c.nome}`.toLowerCase() === resolvedPadrao.toLowerCase(),
          )
        if (match) {
          resolvedPadrao = match.id
        } else {
          // Se não conseguir resolver, não enviar texto livre
          resolvedPadrao = ''
        }
      }
    }

    // Resolver planos_contas estritamente para IDs válidos
    const rawPlanos = Array.isArray(form?.planos_contas) ? form.planos_contas : []
    const resolvedPlanos: string[] = []
    for (const item of rawPlanos) {
      const s = String(item || '').trim()
      if (!s) continue
      const isKnownId =
        allContasMap.has(s) || folhasOptions.some((f) => f.id === s) || /^[a-z0-9]{15}$/.test(s)
      if (isKnownId) {
        resolvedPlanos.push(s)
      } else {
        const match =
          folhasOptions.find(
            (f) =>
              f.nome.toLowerCase() === s.toLowerCase() ||
              `${f.codigo} - ${f.nome}`.toLowerCase() === s.toLowerCase(),
          ) ||
          Array.from(allContasMap.values()).find(
            (c) =>
              c.nome.toLowerCase() === s.toLowerCase() ||
              `${c.codigo} - ${c.nome}`.toLowerCase() === s.toLowerCase(),
          )
        if (match) {
          resolvedPlanos.push(match.id)
        }
      }
    }

    const digitsOnlyCnpj = (form?.cnpj ?? '').replace(/\D/g, '')

    const payload: FavorecidoCreateInput = {
      nome: (form?.nome ?? '').trim(),
      tipo_pessoa: form?.tipo_pessoa ?? 'PJ',
      cnpj: digitsOnlyCnpj,
      razao_social: (form?.razao_social ?? '').trim(),
      email: (form?.email ?? '').trim(),
      contato: (form?.contato ?? '').trim(),
      contato2: (form?.contato2 ?? '').trim() || null,
      perfis: selectedPerfis,
      categoria_principal: (form?.categoria_principal ?? '').trim(),
      prazo_pagamento: parseNumber(form?.prazo_pagamento ?? ''),
      tempo_entrega_medio: parseNumber(form?.tempo_entrega_medio ?? ''),
      codigo_externo: (form?.codigo_externo ?? '').trim(),
      limite_credito: parseNumber(form?.limite_credito ?? ''),
      cargo: (form?.cargo ?? '').trim(),
      data_admissao: form?.data_admissao || undefined,
      salario_base: parseNumber(form?.salario_base ?? ''),
      tipo_vinculo: form?.tipo_vinculo || undefined,
      logradouro: (form?.logradouro ?? '').trim(),
      numero: (form?.numero ?? '').trim(),
      complemento: (form?.complemento ?? '').trim(),
      bairro: (form?.bairro ?? '').trim(),
      cidade: (form?.cidade ?? '').trim(),
      estado: (form?.estado ?? '').trim(),
      cep: (form?.cep ?? '').trim(),
      chave_pix: (form?.chave_pix ?? '').trim(),
      tipo_chave_pix: form?.tipo_chave_pix || undefined,
      cod_banco: (form?.cod_banco ?? '').trim(),
      banco: (form?.banco ?? '').trim(),
      agencia: (form?.agencia ?? '').trim(),
      digito_agencia: (form?.digito_agencia ?? '').trim(),
      conta: (form?.conta ?? '').trim(),
      digito: (form?.digito ?? '').trim(),
      documento_padrao: form?.documento_padrao || undefined,
      meio_pagamento_padrao: form?.meio_pagamento_padrao || undefined,
      plano_contas_padrao: resolvedPadrao,
      planos_contas: Array.from(new Set(resolvedPlanos)),
      observacao: (form?.observacao ?? '').trim(),
      caixa_diario: form?.caixa_diario !== false,
    }
    // Criação: favorecido nasce ATIVO por padrão (update parcial na edição
    // nunca inclui `ativo`, preservando o valor já gravado no registro).
    if (!favorecido) {
      payload.ativo = true
    }
    await onSubmit(payload)
  }

  const labelCls = 'text-[11px] font-semibold text-muted-foreground mb-0.5 block'
  const inputCls =
    'h-8 text-xs rounded-md border-border placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)] bg-background'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[95vw] md:max-w-[1050px] lg:max-w-[1180px] xl:max-w-[1240px] bg-card rounded-lg shadow-2xl p-4 sm:p-5 max-h-[92vh] flex flex-col overflow-hidden border border-border backdrop-blur">
        <DialogHeader className="pb-2 border-b border-border pr-8">
          <div className="space-y-1">
            <DialogTitle className="text-base sm:text-lg font-bold text-foreground">
              {favorecido ? 'Editar Favorecido' : 'Novo Favorecido'}
            </DialogTitle>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <DialogDescription className="text-xs text-muted-foreground">
                {favorecido
                  ? 'Edite os dados do favorecido'
                  : 'Preencha as informacoes para cadastrar um novo favorecido'}
              </DialogDescription>
              {favorecido && favorecido.created && (
                <span className="text-[11px] text-muted-foreground whitespace-nowrap select-none ml-auto">
                  {(() => {
                    const d = new Date(favorecido.created)
                    if (isNaN(d.getTime())) return null
                    const pad = (n: number) => String(n).padStart(2, '0')
                    const formatted = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`
                    const origem = favorecido.origem_cadastro
                    const suffix =
                      origem === 'sistema' ? ' · Sistema' : origem === 'manual' ? ' · Manual' : ''
                    return `Criado em ${formatted}${suffix}`
                  })()}
                </span>
              )}
            </div>
          </div>
        </DialogHeader>

        <form
          id="favorecido-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto pr-1 space-y-3.5 pt-3"
        >
          {/* BLOCO 1 — PERFIS DINÂMICOS (NO TOPO EM LINHA ÚNICA) */}
          <section className="space-y-1.5 rounded-lg border border-border/60 bg-muted/30 p-2.5 sm:p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">Perfis</h3>
            </div>
            {activeTipos.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nenhum tipo de favorecido cadastrado.</p>
            ) : (
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                {activeTipos.map((tipo) => {
                  if (!tipo || typeof tipo !== 'object' || !tipo.id) return null
                  const tipoIdStr = String(tipo.id)
                  const tipoNome =
                    typeof tipo.nome === 'string' && tipo.nome.trim() ? tipo.nome.trim() : 'Perfil'
                  const isChecked = (form.perfis || []).includes(tipoIdStr)
                  const corConfig = getCorConfig(tipo.cor) || DEFAULT_COR_STYLE
                  return (
                    <div key={tipoIdStr} className="flex items-center gap-1.5">
                      <Switch
                        id={`sw-perfil-${tipoIdStr}`}
                        checked={isChecked}
                        onCheckedChange={() => handleTogglePerfil(tipoIdStr)}
                        disabled={submitting}
                        aria-label={tipoNome}
                        className="scale-90 data-[state=checked]:bg-[#2e6073]"
                      />
                      <Label
                        htmlFor={`sw-perfil-${tipoIdStr}`}
                        className="text-xs font-medium cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${corConfig.dot || DEFAULT_COR_STYLE.dot}`}
                          aria-hidden="true"
                        />
                        {tipoNome}
                      </Label>
                    </div>
                  )
                })}
              </div>
            )}
            <p className="text-[0.7rem] text-muted-foreground">
              Marque todos os perfis aplicáveis. Um mesmo favorecido pode ter qualquer combinação.
            </p>
            {(perfilError || semPerfil) && (
              <p className="text-xs text-destructive font-medium flex items-center gap-1 mt-0.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {perfilError || 'Selecione pelo menos um perfil para salvar'}
              </p>
            )}

            {/* Toggle do Caixa Diario (Fabio, 09/12/2026).
                A pessoa que NAO PRESTA MAIS SERVICO continua com o cadastro
                ATIVO (precisa de lancamento e edicao de dados), mas nao deve
                poluir o Caixa Diario. Mesmo recurso do Plano Gerencial. */}
            <div className="pt-2 mt-1 border-t border-border/60">
              <div className="p-2.5 rounded-lg border border-border/60 bg-muted/10 flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Label
                      htmlFor="f-caixa-diario"
                      className="text-xs font-semibold cursor-pointer"
                    >
                      Exibir no Caixa Diário
                    </Label>
                    <span
                      className={`text-[0.65rem] font-medium px-1.5 py-0.5 rounded ${
                        form.caixa_diario
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-200 text-stone-600'
                      }`}
                    >
                      {form.caixa_diario ? 'No caixa' : 'Fora do caixa'}
                    </span>
                  </div>
                  <p className="text-[0.68rem] text-muted-foreground leading-tight">
                    Desligue para quem saiu da empresa — o cadastro segue ativo para lançamentos.
                  </p>
                </div>
                <Switch
                  id="f-caixa-diario"
                  checked={form.caixa_diario}
                  onCheckedChange={(v) => update('caixa_diario', v)}
                  disabled={submitting}
                  aria-label="Exibir no Caixa Diário"
                  className="shrink-0 mt-1"
                />
              </div>
            </div>
          </section>

          {/* BLOCO 2 — DADOS BASICOS */}
          <section className="space-y-2">
            <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
              Dados Basicos
            </h3>

            {/* Linha 1: Nome (7 cols) + Tipo Pessoa (2 cols) + Documento (3 cols) */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
              <div className="space-y-0.5 md:col-span-7">
                <Label htmlFor="f-nome" className={labelCls}>
                  Nome *
                </Label>
                <Input
                  id="f-nome"
                  required
                  value={form.nome}
                  onChange={(e) => update('nome', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: Distribuidora Alimentos SP"
                />
              </div>
              <div className="space-y-0.5 md:col-span-2">
                <Label className={labelCls}>Tipo Pessoa *</Label>
                <Select
                  value={form.tipo_pessoa}
                  onValueChange={(v) => {
                    update('tipo_pessoa', v)
                    if (form.cnpj) {
                      const reformatted = formatDocumento(form.cnpj, v)
                      setForm((prev) => ({ ...prev, tipo_pessoa: v, cnpj: reformatted }))
                    }
                  }}
                  disabled={submitting}
                >
                  <SelectTrigger className={inputCls}>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPO_PESSOA_OPTIONS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-0.5 md:col-span-3">
                <div className="flex items-center justify-between">
                  <Label htmlFor="f-cnpj" className={labelCls}>
                    CPF / CNPJ
                  </Label>
                  {loadingCnpjLookup && (
                    <span className="text-[10px] text-muted-foreground flex items-center gap-1 font-sans">
                      <Loader2 className="w-2.5 h-2.5 animate-spin" /> Buscando dados...
                    </span>
                  )}
                </div>
                <Input
                  id="f-cnpj"
                  value={form.cnpj}
                  onChange={(e) => {
                    const masked = formatDocumento(e.target.value, form.tipo_pessoa)
                    update('cnpj', masked)
                  }}
                  disabled={submitting}
                  className={`${inputCls} font-mono ${
                    documentoError ? 'border-destructive focus-visible:ring-destructive/20' : ''
                  }`}
                  placeholder="Ex: 12.345.678/0001-90"
                />
                {documentoError && (
                  <p className="text-[11px] text-destructive font-medium flex items-center gap-1 mt-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    {documentoError}
                  </p>
                )}
              </div>
            </div>

            {/* Linha 2: Razão Social (4 cols) + Email (3 cols) + Contato (2.5 cols) + Telefone 2 (2.5 cols) */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
              <div className="space-y-0.5 md:col-span-4">
                <Label htmlFor="f-razao" className={labelCls}>
                  Razao Social
                </Label>
                <Input
                  id="f-razao"
                  value={form.razao_social}
                  onChange={(e) => update('razao_social', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: Distribuidora Alimentos SP Ltda"
                />
              </div>
              <div className="space-y-0.5 md:col-span-3">
                <Label htmlFor="f-email" className={labelCls}>
                  Email
                </Label>
                <Input
                  id="f-email"
                  type="email"
                  value={form.email}
                  onChange={(e) => update('email', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: contato@empresa.com"
                />
              </div>
              <div className="space-y-0.5 md:col-span-2 sm:col-span-6 col-span-12">
                <Label htmlFor="f-contato" className={labelCls}>
                  Contato
                </Label>
                <Input
                  id="f-contato"
                  value={form.contato}
                  onChange={(e) => update('contato', aplicarMascaraTelefone(e.target.value))}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: (11) 98888-8888"
                />
              </div>
              <div className="space-y-0.5 md:col-span-3 sm:col-span-6 col-span-12">
                <Label htmlFor="f-contato2" className={labelCls}>
                  Telefone 2
                </Label>
                <Input
                  id="f-contato2"
                  value={form.contato2}
                  onChange={(e) => update('contato2', aplicarMascaraTelefone(e.target.value))}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: (11) 98888-8888"
                />
              </div>
            </div>
          </section>

          {/* BLOCO DEDICADO PLANO DE CONTAS — SEMPRE VISÍVEL FORA DE ACCORDION (AGORA ACIMA DE DADOS DO FORNECEDOR) */}
          <section className="space-y-2.5 rounded-lg border border-border/80 bg-muted/20 p-3">
            <div className="flex items-center justify-between border-b border-border/60 pb-1.5">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wide flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[hsl(152_62%_38%)]" />
                Plano de Contas
              </h3>
              {loadingPlanoContas && (
                <span className="text-xs text-muted-foreground flex items-center gap-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Carregando contas...
                </span>
              )}
              {planoContasError && !loadingPlanoContas && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => fetchPlanoContas()}
                  className="h-6 text-xs text-destructive hover:bg-destructive/10 px-2"
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Tentar novamente
                </Button>
              )}
            </div>

            <div className="space-y-3">
              {/* PLANO DE CONTAS PADRÃO (LARGURA TOTAL) */}
              <div className="space-y-1 flex flex-col justify-start">
                <Label htmlFor="btn-plano-padrao" className={labelCls}>
                  Plano de Contas Padrão
                </Label>

                <Popover open={padraoSelectOpen} onOpenChange={setPadraoSelectOpen}>
                  <PopoverTrigger asChild>
                    <Button
                      id="btn-plano-padrao"
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={padraoSelectOpen}
                      disabled={submitting || loadingPlanoContas}
                      className={`w-full justify-between h-8 px-2.5 font-normal text-left ${inputCls} ${
                        !padraoId ? 'text-muted-foreground' : 'text-foreground font-mono text-xs'
                      }`}
                    >
                      {loadingPlanoContas ? (
                        <span className="flex items-center gap-2 font-sans text-xs">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          Carregando...
                        </span>
                      ) : padraoId ? (
                        <span className="truncate font-sans">{padraoDisplayLabel}</span>
                      ) : (
                        <span className="font-sans text-xs text-muted-foreground">
                          Selecione a conta folha padrão...
                        </span>
                      )}
                      <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50 font-sans" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[380px] p-2" align="start">
                    <div className="space-y-2">
                      <Input
                        type="text"
                        placeholder="Buscar por código ou nome..."
                        value={padraoSearch}
                        onChange={(e) => setPadraoSearch(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="h-8 text-xs"
                        aria-label="Buscar plano de contas padrão por código ou nome"
                        autoFocus
                      />
                      <div
                        className="max-h-56 overflow-y-auto space-y-0.5"
                        role="listbox"
                        aria-label="Opções de contas padrão"
                      >
                        {filteredFolhasPadrao.length === 0 ? (
                          <p className="text-xs text-muted-foreground p-2 text-center">
                            Nenhuma conta encontrada
                          </p>
                        ) : (
                          <>
                            {filteredFolhasPadrao.map((folha) => {
                              const isSelected = folha.id === padraoId
                              return (
                                <button
                                  key={folha.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    update('plano_contas_padrao', folha.id)
                                    setPadraoSelectOpen(false)
                                  }}
                                  className={`w-full text-left px-2.5 py-1.5 rounded text-xs flex items-center justify-between transition-colors ${
                                    isSelected
                                      ? 'bg-[hsl(152_62%_38%_/_0.15)] text-[hsl(152_62%_30%)] dark:text-[hsl(152_62%_50%)] font-semibold'
                                      : 'hover:bg-muted text-foreground'
                                  }`}
                                >
                                  <span className="truncate mr-2 font-sans">
                                    <span className="font-mono mr-1.5 font-bold">
                                      {folha.codigo}
                                    </span>
                                    - {folha.nome}
                                  </span>
                                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                </button>
                              )
                            })}
                            {allFilteredFolhasPadrao.length > 25 && (
                              <p className="text-[0.7rem] text-muted-foreground px-2 py-1.5 text-center italic border-t border-border/50 mt-1">
                                Continue digitando para refinar a busca
                              </p>
                            )}
                          </>
                        )}
                      </div>
                      {padraoId && (
                        <div className="pt-1 border-t border-border">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              update('plano_contas_padrao', '')
                              setPadraoSelectOpen(false)
                            }}
                            className="w-full h-7 text-xs text-muted-foreground hover:text-destructive"
                          >
                            Limpar seleção
                          </Button>
                        </div>
                      )}
                    </div>
                  </PopoverContent>
                </Popover>

                {/* Aviso de conta fora das folhas ativas */}
                {isPadraoFora && (
                  <div className="mt-1 flex items-start gap-1.5 p-1.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                    <div className="flex-1">
                      <p className="font-medium leading-tight text-[11px]">
                        Conta fora da lista de contas folha ativas
                      </p>
                      <p className="text-[0.68rem] text-muted-foreground mt-0.5">
                        Valor atual: <strong className="font-mono">{padraoDisplayLabel}</strong>
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => update('plano_contas_padrao', '')}
                      className="h-5 px-1.5 text-[11px] text-amber-800 dark:text-amber-200 hover:bg-amber-500/20"
                      title="Limpar conta fora do padrão"
                    >
                      Limpar
                    </Button>
                  </div>
                )}

                <p className="text-[0.68rem] text-muted-foreground">
                  Conta sugerida automaticamente ao lançar para este favorecido.
                </p>
              </div>

              {/* PLANOS DE CONTAS POSSÍVEIS (LARGURA TOTAL LOGO ABAIXO) */}
              <div className="space-y-1 flex flex-col justify-start">
                <Label htmlFor="select-planos-possiveis" className={labelCls}>
                  Planos de Contas Possíveis
                </Label>

                {/* Chips dos planos já selecionados */}
                {form.planos_contas.length > 0 ? (
                  <div
                    className="flex flex-wrap gap-1 p-1.5 bg-muted/40 rounded-md border border-border/60 max-h-36 overflow-y-auto"
                    aria-label="Contas vinculadas selecionadas"
                  >
                    {form.planos_contas.map((contaId) => {
                      const folhaOpt = folhasOptions.find((o) => o.id === contaId)
                      const anyOpt = allContasMap.get(contaId)
                      const isLegacyNonLeaf = !loadingPlanoContas && !folhaOpt

                      const labelText = folhaOpt
                        ? `${folhaOpt.codigo} - ${folhaOpt.nome}`
                        : anyOpt
                          ? `${anyOpt.codigo} - ${anyOpt.nome}`
                          : contaId

                      return (
                        <span
                          key={contaId}
                          className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded shadow-2xs font-mono transition-colors ${
                            isLegacyNonLeaf
                              ? 'bg-amber-500/10 text-amber-900 dark:text-amber-200 border border-amber-500/50'
                              : 'bg-background text-foreground border border-border'
                          }`}
                          title={
                            isLegacyNonLeaf ? 'Conta legada: não é mais folha ativa' : undefined
                          }
                        >
                          {isLegacyNonLeaf && (
                            <AlertTriangle className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          )}
                          <span className="truncate max-w-[320px] font-sans">{labelText}</span>
                          <button
                            type="button"
                            onClick={() => {
                              update(
                                'planos_contas',
                                form.planos_contas.filter((id) => id !== contaId),
                              )
                            }}
                            disabled={submitting}
                            aria-label={`Remover ${labelText}`}
                            className="hover:text-destructive hover:bg-destructive/10 rounded p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring shrink-0"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      )
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground italic px-1 py-0.5">
                    Nenhuma conta vinculada
                  </p>
                )}

                {/* Seletor dropdown para adicionar contas folha */}
                <Select
                  value=""
                  onValueChange={(val) => {
                    if (!val) return
                    if (!form.planos_contas.includes(val)) {
                      update('planos_contas', [...form.planos_contas, val])
                    }
                    setPossiveisSearch('')
                    requestAnimationFrame(() => {
                      possiveisInputRef.current?.focus()
                    })
                  }}
                  disabled={submitting || loadingPlanoContas}
                >
                  <SelectTrigger
                    id="select-planos-possiveis"
                    className={inputCls}
                    aria-label="Adicionar plano de contas possível"
                  >
                    <SelectValue
                      placeholder={
                        loadingPlanoContas
                          ? 'Carregando contas...'
                          : 'Adicionar conta folha ao favorecido...'
                      }
                    />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    <div className="p-1 pb-1.5">
                      <Input
                        ref={possiveisInputRef}
                        type="text"
                        placeholder="Filtrar contas folha..."
                        value={possiveisSearch}
                        onChange={(e) => setPossiveisSearch(e.target.value)}
                        onKeyDown={(e) => e.stopPropagation()}
                        className="h-8 text-xs mb-1"
                        aria-label="Filtrar contas folha possíveis"
                        autoFocus
                      />
                    </div>
                    {filteredFolhasPossiveis.map((opt) => (
                      <SelectItem key={opt.id} value={opt.id} className="text-xs font-mono">
                        <span className="font-sans font-semibold mr-1.5">{opt.codigo}</span>
                        <span className="font-sans text-muted-foreground">- {opt.nome}</span>
                      </SelectItem>
                    ))}
                    {filteredFolhasPossiveis.length === 0 && (
                      <p className="text-xs text-muted-foreground p-2 text-center font-sans">
                        Nenhuma conta encontrada
                      </p>
                    )}
                    {allFilteredFolhasPossiveis.length > 25 && (
                      <p className="text-[0.7rem] text-muted-foreground px-2 py-1.5 text-center italic border-t border-border/50 mt-1 font-sans">
                        Continue digitando para refinar a busca
                      </p>
                    )}
                  </SelectContent>
                </Select>
                <p className="text-[0.68rem] text-muted-foreground">
                  No lançamento, apenas estas contas folha serão autorizadas para este favorecido.
                </p>
              </div>
            </div>
          </section>

          {/* DADOS DE FORNECEDOR (Condicional — AGORA ABAIXO DO PLANO DE CONTAS) */}
          {showFornecedorSection && (
            <section className="space-y-2 animate-in fade-in duration-200 rounded-lg border border-emerald-500/30 bg-emerald-50/20 dark:bg-emerald-950/10 p-3">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wide flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Dados de Fornecedor
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                <div className="space-y-0.5 md:col-span-4">
                  <Label htmlFor="f-cat" className={labelCls}>
                    Categoria Principal
                  </Label>
                  <Input
                    id="f-cat"
                    value={form.categoria_principal}
                    onChange={(e) => update('categoria_principal', e.target.value)}
                    disabled={submitting}
                    className={inputCls}
                    placeholder="Ex: Bebidas, Carnes"
                  />
                </div>
                <div className="space-y-0.5 md:col-span-3">
                  <Label htmlFor="f-prazo" className={labelCls}>
                    Prazo Pagamento (dias)
                  </Label>
                  <Input
                    id="f-prazo"
                    type="number"
                    value={form.prazo_pagamento}
                    onChange={(e) => update('prazo_pagamento', e.target.value)}
                    disabled={submitting}
                    className={inputCls}
                    placeholder="Ex: 30"
                  />
                </div>
                <div className="space-y-0.5 md:col-span-3">
                  <Label htmlFor="f-entrega" className={labelCls}>
                    Tempo Entrega (dias)
                  </Label>
                  <Input
                    id="f-entrega"
                    type="number"
                    value={form.tempo_entrega_medio}
                    onChange={(e) => update('tempo_entrega_medio', e.target.value)}
                    disabled={submitting}
                    className={inputCls}
                    placeholder="Ex: 2"
                  />
                </div>
                <div className="space-y-0.5 md:col-span-2">
                  <Label htmlFor="f-codext" className={labelCls}>
                    Cod. Externo
                  </Label>
                  <Input
                    id="f-codext"
                    value={form.codigo_externo}
                    onChange={(e) => update('codigo_externo', e.target.value)}
                    disabled={submitting}
                    className={inputCls}
                    placeholder="Ex: FORN-001"
                  />
                </div>
              </div>
            </section>
          )}

          {/* SECTION 4 — DADOS DE CLIENTE (Condicional) */}
          {showClienteSection && (
            <section className="space-y-2 animate-in fade-in duration-200 rounded-lg border border-blue-500/30 bg-blue-50/20 dark:bg-blue-950/10 p-3">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wide flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                Dados de Cliente
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <div className="space-y-0.5">
                  <Label htmlFor="f-limite" className={labelCls}>
                    Limite de Credito (R$)
                  </Label>
                  <Input
                    id="f-limite"
                    type="number"
                    value={form.limite_credito}
                    onChange={(e) => update('limite_credito', e.target.value)}
                    disabled={submitting}
                    className={inputCls}
                    placeholder="Ex: 5000.00"
                  />
                </div>
              </div>
            </section>
          )}

          {/* SECTION 5 — DADOS DE FUNCIONARIO (Condicional) */}
          {showFuncionarioSection && (
            <section className="space-y-2 animate-in fade-in duration-200 rounded-lg border border-purple-500/30 bg-purple-50/20 dark:bg-purple-950/10 p-3">
              <h3 className="text-xs font-bold text-foreground uppercase tracking-wide flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-purple-500" />
                Dados de Funcionario
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="space-y-0.5">
                  <Label htmlFor="f-cargo" className={labelCls}>
                    Cargo
                  </Label>
                  <Select
                    value={
                      cargosOptions.some((cg) => cg.nome === form.cargo) ? form.cargo : '__none__'
                    }
                    onValueChange={(v) => update('cargo', v === '__none__' ? '' : v)}
                    disabled={submitting || loadingCargos}
                  >
                    <SelectTrigger id="f-cargo" className={inputCls}>
                      <SelectValue
                        placeholder={
                          loadingCargos
                            ? 'Carregando cargos...'
                            : cargosOptions.length === 0
                              ? 'Nenhum cargo disponível'
                              : 'Selecione um cargo'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        {cargosOptions.length === 0 ? 'Nenhum cargo disponível' : 'Sem seleção'}
                      </SelectItem>
                      {cargosOptions.map((cg) => (
                        <SelectItem key={cg.id || cg.nome} value={cg.nome}>
                          {cg.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-0.5">
                  <Label htmlFor="f-admissao" className={labelCls}>
                    Data de Admissao
                  </Label>
                  <Input
                    id="f-admissao"
                    type="date"
                    value={form.data_admissao}
                    onChange={(e) => update('data_admissao', e.target.value)}
                    disabled={submitting}
                    className={inputCls}
                  />
                </div>
                <div className="space-y-0.5">
                  <Label htmlFor="f-salario" className={labelCls}>
                    Salario Base
                  </Label>
                  <Input
                    id="f-salario"
                    type="number"
                    value={form.salario_base}
                    onChange={(e) => update('salario_base', e.target.value)}
                    disabled={submitting}
                    className={inputCls}
                    placeholder="Ex: 2500.00"
                  />
                </div>
                <div className="space-y-0.5">
                  <Label className={labelCls}>Tipo de Vinculo</Label>
                  <Select
                    value={form.tipo_vinculo}
                    onValueChange={(v) => update('tipo_vinculo', v)}
                    disabled={submitting}
                  >
                    <SelectTrigger className={inputCls}>
                      <SelectValue placeholder="Selecione" />
                    </SelectTrigger>
                    <SelectContent>
                      {TIPO_VINCULO_OPTIONS.map((t) => (
                        <SelectItem key={t} value={t}>
                          {t}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </section>
          )}

          {/* SECTION 6 — ENDERECO (collapsible) */}
          <CollapsibleSection
            title="Endereco"
            open={enderecoOpen}
            onToggle={() => setEnderecoOpen((v) => !v)}
          >
            {/* Linha 1: Logradouro (6 cols) + Numero (2 cols) + Complemento (4 cols) */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <div className="space-y-0.5 md:col-span-6">
                <Label htmlFor="e-logradouro" className={labelCls}>
                  Logradouro
                </Label>
                <Input
                  id="e-logradouro"
                  value={form.logradouro}
                  onChange={(e) => update('logradouro', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: Rua das Flores"
                />
              </div>
              <div className="space-y-0.5 md:col-span-2">
                <Label htmlFor="e-numero" className={labelCls}>
                  Numero
                </Label>
                <Input
                  id="e-numero"
                  value={form.numero}
                  onChange={(e) => update('numero', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: 123"
                />
              </div>
              <div className="space-y-0.5 md:col-span-4">
                <Label htmlFor="e-complemento" className={labelCls}>
                  Complemento
                </Label>
                <Input
                  id="e-complemento"
                  value={form.complemento}
                  onChange={(e) => update('complemento', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: Sala 2"
                />
              </div>
            </div>

            {/* Linha 2: Bairro (4 cols) + Cidade (4 cols) + Estado (2 cols) + CEP (2 cols) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-12 gap-2.5">
              <div className="space-y-0.5 sm:col-span-1 md:col-span-4">
                <Label htmlFor="e-bairro" className={labelCls}>
                  Bairro
                </Label>
                <Input
                  id="e-bairro"
                  value={form.bairro}
                  onChange={(e) => update('bairro', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: Centro"
                />
              </div>
              <div className="space-y-0.5 sm:col-span-1 md:col-span-4">
                <Label htmlFor="e-cidade" className={labelCls}>
                  Cidade
                </Label>
                <Input
                  id="e-cidade"
                  value={form.cidade}
                  onChange={(e) => update('cidade', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: Sao Paulo"
                />
              </div>
              <div className="space-y-0.5 sm:col-span-1 md:col-span-2">
                <Label htmlFor="e-estado" className={labelCls}>
                  Estado
                </Label>
                <Input
                  id="e-estado"
                  value={form.estado}
                  onChange={(e) => update('estado', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: SP"
                />
              </div>
              <div className="space-y-0.5 sm:col-span-1 md:col-span-2">
                <Label htmlFor="e-cep" className={labelCls}>
                  CEP
                </Label>
                <Input
                  id="e-cep"
                  value={form.cep}
                  onChange={(e) => update('cep', e.target.value)}
                  disabled={submitting}
                  className={`${inputCls} font-mono`}
                  placeholder="Ex: 12345-678"
                />
              </div>
            </div>
          </CollapsibleSection>

          {/* SECTION 7 — DADOS BANCARIOS (collapsible) */}
          <CollapsibleSection
            title="Dados Bancarios"
            open={bancariosOpen}
            onToggle={() => setBancariosOpen((v) => !v)}
          >
            {/* PIX: Tipo de Chave (4 cols) + Chave (8 cols) */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
              <div className="space-y-0.5 md:col-span-4">
                <Label className={labelCls}>Tipo de Chave PIX</Label>
                <Select
                  value={form.tipo_chave_pix}
                  onValueChange={(v) => update('tipo_chave_pix', v)}
                  disabled={submitting}
                >
                  <SelectTrigger className={inputCls}>
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPO_CHAVE_PIX_OPTIONS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-0.5 md:col-span-8">
                <Label htmlFor="b-chavepix" className={labelCls}>
                  Chave PIX
                </Label>
                <Input
                  id="b-chavepix"
                  value={form.chave_pix}
                  onChange={(e) => update('chave_pix', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                  placeholder="Ex: contato@empresa.com"
                />
              </div>
            </div>

            {/* Conta Bancária: Cod Banco (2 cols) + Banco (4 cols) + Agência (2 cols) + Dig Ag (1 col) + Conta (2 cols) + Dig Conta (1 col) */}
            {/* Cod. Banco + Banco com autocomplete BACEN (busca por código e por nome) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-12 gap-2.5">
              <CodBancoBancoInputs
                codBanco={form.cod_banco}
                banco={form.banco}
                onCodBancoChange={(v) => update('cod_banco', v)}
                onBancoChange={(v) => update('banco', v)}
                disabled={submitting}
                inputCls={inputCls}
                labelCls={labelCls}
              />
              <div className="space-y-0.5 col-span-1 sm:col-span-1 md:col-span-2">
                <Label htmlFor="b-agencia" className={labelCls}>
                  Agencia
                </Label>
                <Input
                  id="b-agencia"
                  value={form.agencia}
                  onChange={(e) => update('agencia', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                />
              </div>
              <div className="space-y-0.5 col-span-1 sm:col-span-1 md:col-span-1">
                <Label htmlFor="b-digagencia" className={labelCls}>
                  Dig. Ag
                </Label>
                <Input
                  id="b-digagencia"
                  value={form.digito_agencia}
                  onChange={(e) => update('digito_agencia', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                />
              </div>
              <div className="space-y-0.5 col-span-1 sm:col-span-1 md:col-span-2">
                <Label htmlFor="b-conta" className={labelCls}>
                  Conta
                </Label>
                <Input
                  id="b-conta"
                  value={form.conta}
                  onChange={(e) => update('conta', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                />
              </div>
              <div className="space-y-0.5 col-span-1 sm:col-span-1 md:col-span-1">
                <Label htmlFor="b-digito" className={labelCls}>
                  Digito
                </Label>
                <Input
                  id="b-digito"
                  value={form.digito}
                  onChange={(e) => update('digito', e.target.value)}
                  disabled={submitting}
                  className={inputCls}
                />
              </div>
            </div>
          </CollapsibleSection>

          {/* SECTION 8 — DADOS FINANCEIROS (collapsible) */}
          <CollapsibleSection
            title="Dados Financeiros"
            open={financeirosOpen}
            onToggle={() => setFinanceirosOpen((v) => !v)}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="space-y-0.5">
                <Label className={labelCls}>Tipo de Documento</Label>
                <Select
                  value={form.documento_padrao}
                  onValueChange={(v) => update('documento_padrao', v)}
                  disabled={submitting || loadingDocumentosPadrao}
                >
                  <SelectTrigger className={inputCls}>
                    <SelectValue
                      placeholder={loadingDocumentosPadrao ? 'Carregando...' : 'Selecione'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {documentosPadraoOptions.map((doc) => (
                      <SelectItem key={doc.id || doc.nome} value={doc.nome}>
                        {doc.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-0.5">
                <Label className={labelCls}>Meio de Pagamento Padrao</Label>
                <Select
                  value={form.meio_pagamento_padrao || '__none__'}
                  onValueChange={(v) => update('meio_pagamento_padrao', v === '__none__' ? '' : v)}
                  disabled={submitting || loadingFormasPgto}
                >
                  <SelectTrigger className={inputCls} aria-label="Meio de Pagamento Padrao">
                    <SelectValue placeholder={loadingFormasPgto ? 'Carregando...' : 'Selecione'} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Nenhum</SelectItem>
                    {formasPgtoOptions.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </CollapsibleSection>

          {/* SECTION 9 — OBSERVACOES */}
          <section className="space-y-1.5">
            <h3 className="text-xs font-bold text-foreground uppercase tracking-wide">
              Observacoes
            </h3>
            <div className="space-y-0.5">
              <Textarea
                id="f-obs"
                rows={2}
                value={form.observacao}
                onChange={(e) => update('observacao', e.target.value)}
                disabled={submitting}
                className="rounded-md border-border text-xs bg-background placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)] py-1.5 min-h-[52px]"
                placeholder="Informacoes adicionais sobre o favorecido"
              />
            </div>
          </section>
        </form>

        <DialogFooter className="pt-2.5 border-t border-border gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="h-8 rounded-md w-full sm:w-auto border-border text-xs"
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form="favorecido-form"
            disabled={!podeSalvar}
            className="h-8 rounded-md bg-[hsl(152_62%_38%)] text-white font-semibold hover:bg-[hsl(152_62%_38%_/_0.9)] w-full sm:w-auto text-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <span className="flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Salvando...
              </span>
            ) : (
              'Salvar'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ====================== Collapsible Section ====================== */

interface CollapsibleSectionProps {
  title: string
  open: boolean
  onToggle: () => void
  children: React.ReactNode
}

function CollapsibleSection({ title, open, onToggle, children }: CollapsibleSectionProps) {
  return (
    <section className="space-y-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between text-sm font-bold text-foreground uppercase tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded px-0.5 py-1"
      >
        {title}
        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="space-y-3 animate-in fade-in duration-200">{children}</div>}
    </section>
  )
}
