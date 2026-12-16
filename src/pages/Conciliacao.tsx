import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  ArrowLeftRight,
  Calendar,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Loader2,
  Sparkles,
  RotateCcw,
  Building2,
  FileText,
  BadgeCheck,
  Upload,
  Download,
  FileSpreadsheet,
  FileUp,
  X,
  ExternalLink,
  Trash2,
  PlusCircle,
  MoreVertical,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Pencil,
  Copy,
  Ban,
} from 'lucide-react'
import type { RecordModel } from 'pocketbase'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Link } from 'react-router-dom'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { SaldoContaCard } from '@/components/SaldoContaCard'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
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

import pb from '@/lib/pocketbase/client'
import { useToast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import useRealtime from '@/hooks/use-realtime'
import { LancamentoLote, SimpleCombobox, type ComboboxOption } from '@/components/LancamentoLote'
import { fetchContasCorrentes } from '@/services/contas-pagamento'
import {
  listLancamentosPaginated,
  getCachedPlanoContas,
  getEditIdForLancamento,
} from '@/services/lancamentos'
import { liquidarLancamentosBatch } from '@/services/liquidacao'
import { fetchFornecedores } from '@/services/fornecedores'
import { fetchFormasPgto } from '@/services/formas-pgto'
import { FILIAIS } from '@/types/lancamentos'
import type { PlanoContaItem } from '@/types/compromissos'
import type { Fornecedor } from '@/types/inventory'
import type { FormaPgto } from '@/types/cadastros'
import {
  listMovimentosExtrato,
  deleteMovimentoExtrato,
  type MovimentoExtrato,
  type MovimentoExtratoStatus,
} from '@/services/movimentos-extrato'
import {
  encontrarParesEGruposConciliacao,
  SEM_MOVIMENTO_SENTINELA,
  type GrupoConciliacaoNpara1,
} from '@/services/conciliacao-agregada'
import {
  parseExtratoFile,
  type ExtratoMovement,
  type ExtratoOrigem,
  type ExtratoLineError,
} from '@/services/extratoParser'
import { fetchFiliais } from '@/services/filiais'
import {
  sendImportExtrato,
  sendImportExtratoIfood,
  downloadExtratoCSVTemplate,
  type ExtratoImportBatchResponse,
} from '@/services/extratoImport'
import type { ContaPagamento } from '@/types/cadastros'
import type { Lancamento } from '@/types/lancamentos'
import { cn } from '@/lib/utils'
import { digitsToCurrencyString, parseCurrencyInput } from '@/lib/mascara-moeda'

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

function formatCurrency(val: number): string {
  return currencyFormatter.format(Math.abs(val || 0))
}

function formatDate(dateStr: unknown): string {
  if (typeof dateStr !== 'string' || !dateStr.trim()) return '-'
  const isoPart = dateStr.trim().slice(0, 10)
  const parts = isoPart.split('-')
  if (parts.length === 3 && parts[0].length === 4) {
    const [y, m, d] = parts
    return `${d}/${m}/${y}`
  }
  return dateStr.trim()
}

// Conciliação por DIA (padrão F360): default = hoje, nav com ±1 dia.
function getTodayStr(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function shiftDay(dateStr: string, delta: number): string {
  const d = new Date(`${dateStr}T12:00:00`)
  d.setDate(d.getDate() + delta)
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseDateOnly(val: string | null | undefined): Date | null {
  if (!val || typeof val !== 'string') return null
  const iso = (val ?? '').slice(0, 10)
  const parts = iso.split('-')
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10)
    const m = parseInt(parts[1], 10) - 1
    const d = parseInt(parts[2], 10)
    return new Date(y, m, d)
  }
  const parsed = new Date(val)
  return isNaN(parsed.getTime()) ? null : parsed
}

function getDaysDiff(d1Str: string | null | undefined, d2Str: string | null | undefined): number {
  const d1 = parseDateOnly(d1Str)
  const d2 = parseDateOnly(d2Str)
  if (!d1 || !d2) return 999
  const diffTime = Math.abs(d2.getTime() - d1.getTime())
  return Math.round(diffTime / (1000 * 60 * 60 * 24))
}

interface MatchPair {
  lancamentoId: string
  movimentoId: string
  exactMatch: boolean
  daysDiff: number
  isGroup?: boolean
  lancamentoIds?: string[]
  totalValor?: number
  memberCount?: number
}

export default function Conciliacao() {
  const { toast } = useToast()

  // Contas correntes
  const [contas, setContas] = useState<ContaPagamento[]>([])
  const [contasCartao, setContasCartao] = useState<ContaPagamento[]>([])
  // Grupos de faturas conciliadas internamente (marcador fatura:*) — visíveis
  // no painel direito quando a conta selecionada é CARTÃO (não tem extrato OFX)
  const [faturasConciliadas, setFaturasConciliadas] = useState<
    Array<{ marcador: string; itens: Lancamento[]; soma: number; data: string }>
  >([])
  const [selectedContaId, setSelectedContaId] = useState<string>('')
  const [loadingContas, setLoadingContas] = useState<boolean>(true)

  // Período
  const [dataDe, setDataDe] = useState<string>(getTodayStr())
  const [dataAte, setDataAte] = useState<string>(getTodayStr())

  // Sub-filtro extrato (Pendentes ou Conciliados)
  const [extratoStatus, setExtratoStatus] = useState<MovimentoExtratoStatus>('pendente')

  // Dados das listas
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([])
  const [movimentos, setMovimentos] = useState<MovimentoExtrato[]>([])
  // Lançamentos conciliados associados aos movimentos da aba Conciliados (para visualização agrupada)
  const [conciliadoLancamentosByMovId, setConciliadoLancamentosByMovId] = useState<
    Map<string, Lancamento[]>
  >(() => new Map())
  const [loadingData, setLoadingData] = useState<boolean>(false)
  const [loadError, setLoadError] = useState<boolean>(false)
  // P2: aviso de lista truncada (limite 300 do painel SISTEMA)
  const [lancTruncado, setLancTruncado] = useState<boolean>(false)
  const [filiaisMap, setFiliaisMap] = useState<Record<string, string>>({})

  useEffect(() => {
    fetchFiliais()
      .then((lista) => {
        const m: Record<string, string> = {}
        for (const f of lista) {
          m[f.id] = f.nome
        }
        setFiliaisMap(m)
      })
      .catch((err) => {
        console.warn('[Conciliacao] Erro ao carregar mapa de filiais:', err)
      })
  }, [])

  // Seleções para conciliação manual ou sugerida
  const [selectedLancamentoIds, setSelectedLancamentoIds] = useState<Set<string>>(new Set())
  const [selectedMovimentoIds, setSelectedMovimentoIds] = useState<Set<string>>(new Set())

  // Ações em andamento
  const [reconciling, setReconciling] = useState<boolean>(false)
  const [unreconcilingId, setUnreconcilingId] = useState<string | null>(null)
  const [creatingLancamentoId, setCreatingLancamentoId] = useState<string | null>(null)
  const [isDragOverSistema, setIsDragOverSistema] = useState<boolean>(false)

  // Desconciliação em lote
  const [batchUnreconciling, setBatchUnreconciling] = useState<boolean>(false)
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null,
  )
  const [confirmDesconciliarTodosOpen, setConfirmDesconciliarTodosOpen] = useState<boolean>(false)

  // Descarte / Remoção de movimentos do extrato
  const [removingMovimentos, setRemovingMovimentos] = useState<boolean>(false)
  const [confirmDiscardDialog, setConfirmDiscardDialog] = useState<{
    open: boolean
    mode: 'single' | 'selected' | 'all'
    targetId?: string
    count?: number
  }>({
    open: false,
    mode: 'single',
  })

  // Disparador de refetch manual / realtime
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0)
  const triggerRefresh = useCallback(() => {
    setRefreshTrigger((prev) => prev + 1)
  }, [])

  // Listas de apoio para o modal de Novo Lançamento
  const [planoContasItens, setPlanoContasItens] = useState<PlanoContaItem[]>([])
  const [fornecedoresList, setFornecedoresList] = useState<Fornecedor[]>([])
  const [formasPgtoList, setFormasPgtoList] = useState<FormaPgto[]>([])

  // Estado do Modal de Novo Lançamento a partir de Movimento do Extrato
  const [novoLancamentoModalOpen, setNovoLancamentoModalOpen] = useState<boolean>(false)
  const [novoLancamentoMovId, setNovoLancamentoMovId] = useState<string>('')
  const [novoLancamentoConta, setNovoLancamentoConta] = useState<string>('')
  const [novoLancamentoFavorecido, setNovoLancamentoFavorecido] = useState<string>('')
  const [novoLancamentoValor, setNovoLancamentoValor] = useState<string>('')
  const [novoLancamentoData, setNovoLancamentoData] = useState<string>('')
  const [novoLancamentoDataCompetencia, setNovoLancamentoDataCompetencia] = useState<string>('')
  const [novoLancamentoDescricao, setNovoLancamentoDescricao] = useState<string>('')
  const [novoLancamentoDocumento, setNovoLancamentoDocumento] = useState<string>('')
  const [novoLancamentoTipoPgto, setNovoLancamentoTipoPgto] = useState<string>('')
  const [novoLancamentoFilial, setNovoLancamentoFilial] = useState<string>('')
  const [novoLancamentoNatureza, setNovoLancamentoNatureza] = useState<string>('Debito')
  const [novoLancamentoContaBancariaNome, setNovoLancamentoContaBancariaNome] = useState<string>('')
  const [novoLancamentoSubmitting, setNovoLancamentoSubmitting] = useState<boolean>(false)
  const [novoLancamentoErrors, setNovoLancamentoErrors] = useState<{
    conta?: string
    valor?: string
    data?: string
    favorecido?: string
  }>({})

  // Reset de todos os campos do modal de novo lançamento
  const resetNovoLancamentoForm = useCallback(() => {
    setNovoLancamentoMovId('')
    setNovoLancamentoConta('')
    setNovoLancamentoFavorecido('')
    setSearchedFavorecidoOptions(null)
    setNovoLancamentoValor('')
    setNovoLancamentoData('')
    setNovoLancamentoDataCompetencia('')
    setNovoLancamentoDescricao('')
    setNovoLancamentoDocumento('')
    setNovoLancamentoTipoPgto('')
    setNovoLancamentoFilial('')
    setNovoLancamentoNatureza('Debito')
    setNovoLancamentoContaBancariaNome('')
    setNovoLancamentoErrors({})
  }, [])

  // Carrega opções de apoio do modal (plano de contas, fornecedores, formas de pgto)
  useEffect(() => {
    let cancelled = false
    async function loadAuxData() {
      try {
        const [pc, forn, fp] = await Promise.all([
          getCachedPlanoContas().catch(() => []),
          fetchFornecedores().catch(() => []),
          fetchFormasPgto().catch(() => []),
        ])
        if (!cancelled) {
          setPlanoContasItens(pc || [])
          setFornecedoresList(forn || [])
          setFormasPgtoList(fp || [])
        }
      } catch (err) {
        console.error('[Conciliacao] Erro ao carregar listas de apoio:', err)
      }
    }
    loadAuxData()
    return () => {
      cancelled = true
    }
  }, [])

  // Cache favorecidoId -> ids de planos_contas e plano_contas_padrao
  const [novoLancamentoFavorecidoCache, setNovoLancamentoFavorecidoCache] = useState<
    Map<
      string,
      {
        status: 'loading' | 'loaded' | 'error'
        ids: string[]
        padraoId: string | null
      }
    >
  >(new Map())

  // Busca planos_contas e plano_contas_padrao do favorecido selecionado
  const fetchNovoLancamentoFavorecidoPlanos = useCallback(
    async (favorecidoId: string) => {
      const id = (favorecidoId || '').trim()
      if (!id) return

      setNovoLancamentoFavorecidoCache((prev) => {
        const existing = prev.get(id)
        const next = new Map(prev)
        next.set(id, {
          status: 'loading',
          ids: existing?.ids ?? [],
          padraoId: existing?.padraoId ?? null,
        })
        return next
      })

      try {
        const rec = await pb.collection('fornecedores').getOne(id, {
          fields: 'id,planos_contas,plano_contas_padrao',
          requestKey: null,
        })

        const rawPlanos = rec?.planos_contas
        const planosContas: string[] = Array.isArray(rawPlanos)
          ? rawPlanos.map((p: unknown) => String(p).trim()).filter(Boolean)
          : []

        const rawPadrao = rec?.plano_contas_padrao
        const padraoId = rawPadrao ? String(rawPadrao).trim() : null

        setNovoLancamentoFavorecidoCache((prev) => {
          const next = new Map(prev)
          next.set(id, {
            status: 'loaded',
            ids: planosContas,
            padraoId: padraoId || null,
          })
          return next
        })

        // Pré-selecionar a rubrica contábil padrão se disponível
        if (padraoId) {
          setNovoLancamentoConta((currentConta) => {
            if (!currentConta) {
              return padraoId
            }
            return currentConta
          })
          setNovoLancamentoErrors((prev) => {
            if (prev.conta) {
              const next = { ...prev }
              delete next.conta
              return next
            }
            return prev
          })
        }
      } catch (err) {
        console.warn('[Conciliacao] Erro ao buscar planos_contas do favorecido:', id, err)
        setNovoLancamentoFavorecidoCache((prev) => {
          const existing = prev.get(id)
          const next = new Map(prev)
          next.set(id, {
            status: 'error',
            ids: existing?.ids ?? [],
            padraoId: existing?.padraoId ?? null,
          })
          return next
        })
        toast({
          variant: 'destructive',
          title: 'Não foi possível carregar as contas do favorecido',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                fetchNovoLancamentoFavorecidoPlanos(id)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      }
    },
    [toast],
  )

  // Dispara fetch ao alterar novoLancamentoFavorecido
  useEffect(() => {
    const favId = (novoLancamentoFavorecido || '').trim()
    if (!favId) return
    const cached = novoLancamentoFavorecidoCache.get(favId)
    if (!cached || cached.status === 'error') {
      fetchNovoLancamentoFavorecidoPlanos(favId)
    } else if (cached.status === 'loaded' && cached.padraoId) {
      setNovoLancamentoConta((currentConta) => {
        if (!currentConta) {
          return cached.padraoId!
        }
        return currentConta
      })
    }
  }, [novoLancamentoFavorecido, novoLancamentoFavorecidoCache, fetchNovoLancamentoFavorecidoPlanos])

  // Opções padrão de favorecidos formatadas para ComboboxOption (primeiros carregados em loadAuxData)
  const defaultFavorecidoComboboxOptions = useMemo<ComboboxOption[]>(() => {
    return fornecedoresList
      .filter((f) => f && f.id && f.ativo !== false)
      .map((f) => ({
        value: f.id,
        label: f.nome || 'Sem nome',
        sublabel: f.cnpj ? f.cnpj : undefined,
        searchText: `${f.nome || ''} ${f.cnpj || ''} ${f.razao_social || ''}`.trim(),
      }))
  }, [fornecedoresList])

  // Opções ativas no SimpleCombobox do Favorecido (suporta busca server-side)
  const [searchedFavorecidoOptions, setSearchedFavorecidoOptions] = useState<
    ComboboxOption[] | null
  >(null)
  const [loadingFavorecidos, setLoadingFavorecidos] = useState<boolean>(false)

  // Opções exibidas no Combobox: resultados da busca ativa se houver, senão as opções padrão
  const favorecidoComboboxOptions = useMemo<ComboboxOption[]>(() => {
    return searchedFavorecidoOptions !== null
      ? searchedFavorecidoOptions
      : defaultFavorecidoComboboxOptions
  }, [searchedFavorecidoOptions, defaultFavorecidoComboboxOptions])

  // Handler de busca server-side com debounce de 300ms no Combobox do Favorecido
  const handleFavorecidoSearch = useCallback(
    async (searchTerm: string) => {
      const term = searchTerm.trim()
      if (!term) {
        setSearchedFavorecidoOptions(null)
        return
      }

      setLoadingFavorecidos(true)
      try {
        const escaped = term.replace(/"/g, '\\"')
        const filter = `(isFornecedor = true || perfis ~ "iddoqntk0fg38ka" || perfis ~ "7szxmbfjk6pi1r9") && ativo = true && (nome ~ "${escaped}" || cnpj ~ "${escaped}")`

        const res = await pb.collection('fornecedores').getList(1, 50, {
          filter,
          sort: 'nome',
          fields: 'id,nome,cnpj,razao_social',
          requestKey: null,
        })

        const opts: ComboboxOption[] = (Array.isArray(res.items) ? res.items : [])
          .map((r) => {
            const nome = String(r?.nome || '').trim() || 'Sem nome'
            const cnpj = String(r?.cnpj || '').trim()
            const razao = String(r?.razao_social || '').trim()
            return {
              value: r.id,
              label: nome,
              sublabel: cnpj || undefined,
              searchText: `${nome} ${cnpj} ${razao}`.trim(),
            }
          })
          .filter((o) => Boolean(o.value && o.label))

        setSearchedFavorecidoOptions(opts)
      } catch (err) {
        console.warn('[Conciliacao] Erro ao buscar favorecidos:', err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível buscar os favorecidos',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                handleFavorecidoSearch(searchTerm)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLoadingFavorecidos(false)
      }
    },
    [toast],
  )

  // Handler de reset: restaura a lista padrão quando o dropdown é reaberto
  const handleFavorecidoResetSearch = useCallback(() => {
    setSearchedFavorecidoOptions(null)
  }, [])

  // Opções base de rubrica contábil (analíticas ativas)
  const basePlanoContasComboboxOptions = useMemo<ComboboxOption[]>(() => {
    return planoContasItens
      .filter(
        (item) => item && item.id && item.ativo && (item.tipo || '').toLowerCase() === 'analitica',
      )
      .map((item) => ({
        value: item.id,
        label: item.nome || 'Sem nome',
        sublabel: item.codigo ? String(item.codigo) : undefined,
        badge: item.codigo ? String(item.codigo) : undefined,
        searchText: `${item.codigo || ''} ${item.nome || ''}`.trim(),
      }))
  }, [planoContasItens])

  // Cálculo das 4 UX states para a rubrica contábil no modal de Novo Lançamento:
  // 1. LOADING: cache do favorecido está carregando -> options não filtradas, loading=true
  // 2. EMPTY: favorecido selecionado mas não possui contas vinculadas -> emptyMessage='Nenhuma conta vinculada a este favorecido'
  // 3. ERROR: fetch falhou -> exibe todas as opções (fallback)
  // 4. SUCCESS: exibe opções filtradas pelos ids autorizados do favorecido, mantendo o selecionado no topo se filtrado fora
  const { rubricaOptions, rubricaLoading, rubricaEmptyMessage } = useMemo(() => {
    const favId = (novoLancamentoFavorecido || '').trim()

    // Sem favorecido selecionado: todas as opções de plano de contas
    if (!favId) {
      return {
        rubricaOptions: basePlanoContasComboboxOptions,
        rubricaLoading: false,
        rubricaEmptyMessage: 'Nenhuma rubrica disponível',
      }
    }

    const cacheEntry = novoLancamentoFavorecidoCache.get(favId)

    // Estado 1: LOADING
    if (!cacheEntry || cacheEntry.status === 'loading') {
      return {
        rubricaOptions: basePlanoContasComboboxOptions,
        rubricaLoading: true,
        rubricaEmptyMessage: 'Carregando contas...',
      }
    }

    // Estado 3: ERROR (fallback para todas as opções)
    if (cacheEntry.status === 'error') {
      return {
        rubricaOptions: basePlanoContasComboboxOptions,
        rubricaLoading: false,
        rubricaEmptyMessage: 'Nenhuma rubrica disponível',
      }
    }

    // Estado 4: SUCCESS (loaded)
    const allowedIds = new Set(cacheEntry.ids)
    const filtered = basePlanoContasComboboxOptions.filter((opt) => allowedIds.has(opt.value))

    // Se o usuário já tinha uma conta selecionada que saiu da lista filtrada, mantém visível no topo
    let finalOptions = filtered
    if (novoLancamentoConta && !allowedIds.has(novoLancamentoConta)) {
      const existingInBase = basePlanoContasComboboxOptions.find(
        (o) => o.value === novoLancamentoConta,
      )
      const rawItem = planoContasItens.find((i) => i.id === novoLancamentoConta)
      const injectedOpt: ComboboxOption = existingInBase || {
        value: novoLancamentoConta,
        label: rawItem?.nome || 'Conta selecionada',
        sublabel: rawItem?.codigo ? String(rawItem.codigo) : undefined,
        badge: rawItem?.codigo ? String(rawItem.codigo) : undefined,
        searchText: `${rawItem?.codigo || ''} ${rawItem?.nome || ''}`.trim(),
      }
      finalOptions = [injectedOpt, ...filtered]
    }

    return {
      rubricaOptions: finalOptions,
      rubricaLoading: false,
      // Estado 2: EMPTY (quando não há contas vinculadas)
      rubricaEmptyMessage: 'Nenhuma conta vinculada a este favorecido',
    }
  }, [
    novoLancamentoFavorecido,
    novoLancamentoFavorecidoCache,
    basePlanoContasComboboxOptions,
    novoLancamentoConta,
    planoContasItens,
  ])

  // Estado e dados da seção Transferências
  interface TransferenciaPair {
    transferenciaId: string
    origemContaNome: string
    destinoContaNome: string
    valor: number
    data: string
    filial: string
    hasConciliado: boolean
  }

  const [transferenciasPairs, setTransferenciasPairs] = useState<TransferenciaPair[]>([])
  const [loadingTransferencias, setLoadingTransferencias] = useState<boolean>(false)

  // Filtra as transferências para exibir somente aquelas dentro do período selecionado (dataDe <= data <= dataAte)
  const filteredTransferenciasPairs = useMemo(() => {
    return transferenciasPairs.filter((pair) => {
      if (!pair.data) return false
      if (dataDe && pair.data < dataDe) return false
      if (dataAte && pair.data > dataAte) return false
      return true
    })
  }, [transferenciasPairs, dataDe, dataAte])

  // Estados do modal de estorno de transferência
  const [estornarModalOpen, setEstornarModalOpen] = useState<boolean>(false)
  const [estornarTransferId, setEstornarTransferId] = useState<string>('')
  const [estornarSubmitting, setEstornarSubmitting] = useState<boolean>(false)
  const [estornarPairData, setEstornarPairData] = useState<{
    origemNome: string
    destinoNome: string
    valor: number
    data: string
    filial: string
  }>({
    origemNome: '',
    destinoNome: '',
    valor: 0,
    data: '',
    filial: '',
  })

  // Estado para expand/collapse de cards agrupados na aba Conciliados
  const [expandedConciliadoGroupIds, setExpandedConciliadoGroupIds] = useState<Set<string>>(
    () => new Set(),
  )

  // Estado para expand/collapse de cards agrupados (por liquidacao_id) no painel do Sistema
  const [expandedSistemaGroupIds, setExpandedSistemaGroupIds] = useState<Set<string>>(
    () => new Set(),
  )

  const toggleSistemaGroupExpanded = useCallback((groupId: string) => {
    setExpandedSistemaGroupIds((prev) => {
      const next = new Set(prev)
      if (next.has(groupId)) {
        next.delete(groupId)
      } else {
        next.add(groupId)
      }
      return next
    })
  }, [])

  const toggleConciliadoGroupExpanded = useCallback((movId: string) => {
    setExpandedConciliadoGroupIds((prev) => {
      const next = new Set(prev)
      if (next.has(movId)) {
        next.delete(movId)
      } else {
        next.add(movId)
      }
      return next
    })
  }, [])

  // Carrega e agrupa lançamentos com transferencia_id em pares
  const loadTransferencias = useCallback(async () => {
    setLoadingTransferencias(true)
    try {
      const records = await pb.collection('lancamentos').getFullList({
        filter: "transferencia_id != ''",
        sort: '-data,-created',
        expand: 'conta_pagamento,conta_liquidacao',
      })

      // Mapa para agrupar por transferencia_id
      const map = new Map<string, typeof records>()
      for (const rec of records) {
        const tid = rec.transferencia_id
        if (!tid) continue
        const list = map.get(tid) || []
        list.push(rec)
        map.set(tid, list)
      }

      const pairs: TransferenciaPair[] = []
      for (const [tid, group] of map.entries()) {
        const debitoRec = group.find((r) => r.natureza === 'Debito')
        const creditoRec = group.find((r) => r.natureza === 'Credito')

        if (!debitoRec || !creditoRec) {
          // Se o par estiver incompleto ou inconsistente, ignora
          continue
        }

        const debitoExpand = (debitoRec.expand || {}) as Record<string, unknown>
        const creditoExpand = (creditoRec.expand || {}) as Record<string, unknown>

        const debitoContaObj =
          (debitoExpand.conta_pagamento as { nome?: string } | undefined) ||
          (debitoExpand.conta_liquidacao as { nome?: string } | undefined)
        const creditoContaObj =
          (creditoExpand.conta_pagamento as { nome?: string } | undefined) ||
          (creditoExpand.conta_liquidacao as { nome?: string } | undefined)

        const origemNome =
          (debitoContaObj && typeof debitoContaObj.nome === 'string' && debitoContaObj.nome) ||
          contas.find(
            (c) => c.id === debitoRec.conta_pagamento || c.id === debitoRec.conta_liquidacao,
          )?.nome ||
          'Conta Origem'

        const destinoNome =
          (creditoContaObj && typeof creditoContaObj.nome === 'string' && creditoContaObj.nome) ||
          contas.find(
            (c) => c.id === creditoRec.conta_pagamento || c.id === creditoRec.conta_liquidacao,
          )?.nome ||
          'Conta Destino'

        const valor = Number(debitoRec.valor || creditoRec.valor || 0)
        const rawDate = String(debitoRec.data || creditoRec.data || '').slice(0, 10)
        const filial = String(debitoRec.filial || creditoRec.filial || '')
        const hasConciliado = Boolean(debitoRec.conciliado || creditoRec.conciliado)

        pairs.push({
          transferenciaId: tid,
          origemContaNome: origemNome,
          destinoContaNome: destinoNome,
          valor,
          data: rawDate,
          filial,
          hasConciliado,
        })
      }

      setTransferenciasPairs(pairs)
    } catch (err) {
      console.error('[Conciliacao] Erro ao carregar transferências:', err)
    } finally {
      setLoadingTransferencias(false)
    }
  }, [contas])

  useEffect(() => {
    loadTransferencias()
  }, [loadTransferencias, refreshTrigger])

  const handleOpenEstornarModal = (pair: TransferenciaPair) => {
    setEstornarTransferId(pair.transferenciaId)
    setEstornarPairData({
      origemNome: pair.origemContaNome,
      destinoNome: pair.destinoContaNome,
      valor: pair.valor,
      data: pair.data,
      filial: pair.filial,
    })
    setEstornarSubmitting(false)
    setEstornarModalOpen(true)
  }

  const handleConfirmEstornar = async () => {
    if (!estornarTransferId) return
    setEstornarSubmitting(true)
    try {
      await pb.send('/backend/v1/estornar-transferencia', {
        method: 'POST',
        body: { transferenciaId: estornarTransferId },
      })

      toast({
        title: 'Transferência estornada com sucesso',
        description: 'Os lançamentos vinculados à transferência foram excluídos.',
      })

      setEstornarModalOpen(false)
      loadTransferencias()
      triggerRefresh()
    } catch (err: unknown) {
      let descMsg = 'Ocorreu um erro ao estornar a transferência.'
      const errObj = err as { data?: { message?: string }; message?: string } | undefined
      const backendMsg = errObj?.data?.message || errObj?.message || ''

      if (backendMsg.includes('Desconcilie a transferência antes de estornar')) {
        descMsg = 'Desconcilie a transferência antes de estornar.'
      }

      toast({
        title: 'Não foi possível estornar a transferência',
        description: descMsg,
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleConfirmEstornar}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setEstornarSubmitting(false)
    }
  }

  // Estado do Modal de Transferência entre Contas
  const [transferModalOpen, setTransferModalOpen] = useState<boolean>(false)
  const [transferOrigemId, setTransferOrigemId] = useState<string>('')
  const [transferDestinoId, setTransferDestinoId] = useState<string>('')
  const [transferValor, setTransferValor] = useState<string>('')
  const [transferData, setTransferData] = useState<string>(() => {
    const today = new Date()
    const y = today.getFullYear()
    const m = String(today.getMonth() + 1).padStart(2, '0')
    const d = String(today.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  })
  const [submittingTransfer, setSubmittingTransfer] = useState<boolean>(false)
  const [transferErrors, setTransferErrors] = useState<{
    contaDestino?: string
    valor?: string
    data?: string
    contaOrigem?: string
  }>({})

  const handleOpenTransferModal = () => {
    setTransferOrigemId(selectedContaId || (contas.length > 0 ? contas[0].id : ''))
    setTransferDestinoId('')
    setTransferValor('')
    const today = new Date()
    const y = today.getFullYear()
    const m = String(today.getMonth() + 1).padStart(2, '0')
    const d = String(today.getDate()).padStart(2, '0')
    setTransferData(`${y}-${m}-${d}`)
    setTransferErrors({})
    setTransferModalOpen(true)
  }

  const handleTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const errors: {
      contaOrigem?: string
      contaDestino?: string
      valor?: string
      data?: string
    } = {}

    if (!transferOrigemId) {
      errors.contaOrigem = 'Selecione a conta de origem.'
    }
    if (!transferDestinoId) {
      errors.contaDestino = 'Selecione a conta de destino.'
    } else if (transferOrigemId && transferOrigemId === transferDestinoId) {
      errors.contaDestino = 'A conta de destino deve ser diferente da conta de origem.'
    }

    const valorNum = parseCurrencyInput(transferValor)
    if (!valorNum || valorNum <= 0) {
      errors.valor = 'Informe um valor positivo para a transferência.'
    }

    if (!transferData) {
      errors.data = 'Informe a data da transferência.'
    }

    setTransferErrors(errors)
    if (Object.keys(errors).length > 0) {
      return
    }

    setSubmittingTransfer(true)
    try {
      await pb.send('/backend/v1/transferencia-conta', {
        method: 'POST',
        body: {
          contaOrigemId: transferOrigemId,
          contaDestinoId: transferDestinoId,
          valor: valorNum,
          data: transferData,
        },
      })

      toast({
        title: 'Transferência realizada com sucesso',
        description: 'Os lançamentos de débito e crédito foram criados e liquidados.',
      })

      setTransferModalOpen(false)
      triggerRefresh()
    } catch (_err: unknown) {
      toast({
        title: 'Não foi possível realizar a transferência',
        description: 'Ocorreu um erro ao processar a transferência.',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleTransferSubmit}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setSubmittingTransfer(false)
    }
  }

  // Estado do Modal de Importação de Extrato
  const [importModalOpen, setImportModalOpen] = useState<boolean>(false)
  const [extratoFile, setExtratoFile] = useState<{
    fileName: string
    origem: ExtratoOrigem
    movements: ExtratoMovement[]
    errors: ExtratoLineError[]
    ofxIdentificador?: { bankId: string; acctId: string }
    ifoodCsv?: boolean
    ifoodCsvBase64?: string
  } | null>(null)
  // CSV iFood: conta iFood Digital selecionada define a filial (o CSV não traz filial)
  const ifoodContaSelecionada = contas.find((c) => c.id === selectedContaId)
  const ifoodFilialSelecionada =
    ifoodContaSelecionada && ifoodContaSelecionada.nome.toLowerCase().includes('spazio')
      ? 'Spazio'
      : 'Santo Disco'
  const [ifoodUploading, setIfoodUploading] = useState<boolean>(false)
  const [isDraggingExtrato, setIsDraggingExtrato] = useState<boolean>(false)
  const [parsingExtrato, setParsingExtrato] = useState<boolean>(false)
  const [importingExtrato, setImportingExtrato] = useState<boolean>(false)
  const [extratoFormatError, setExtratoFormatError] = useState<string | null>(null)
  const [importSummaryErrors, setImportSummaryErrors] = useState<number | null>(null)
  const extratoFileInputRef = React.useRef<HTMLInputElement | null>(null)

  const resetModalState = useCallback(() => {
    setExtratoFile(null)
    setExtratoFormatError(null)
    setImportSummaryErrors(null)
    setIsDraggingExtrato(false)
    setParsingExtrato(false)
    setImportingExtrato(false)
    if (extratoFileInputRef.current) {
      extratoFileInputRef.current.value = ''
    }
  }, [])

  const handleOpenImportModal = () => {
    if (!selectedContaId) return
    resetModalState()
    setImportModalOpen(true)
  }

  const handleDownloadTemplate = () => {
    try {
      downloadExtratoCSVTemplate()
      toast({
        title: 'Modelo baixado',
        description: 'Modelo CSV de extrato bancário baixado com sucesso.',
      })
    } catch (err: unknown) {
      const errObj = err as Error | undefined
      toast({
        title: 'Erro ao baixar modelo',
        description: errObj?.message || 'Não foi possível baixar o modelo CSV.',
        variant: 'destructive',
      })
    }
  }

  const handleFileSelection = async (file: File) => {
    setExtratoFormatError(null)
    setImportSummaryErrors(null)

    const nameLower = file.name.toLowerCase()
    const validExts = ['.ofx', '.csv', '.xlsx', '.xls']
    const hasValidExt = validExts.some((ext) => nameLower.endsWith(ext))

    if (!hasValidExt) {
      const errMsg = 'Arquivo inválido ou formato não suportado'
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
        // CSV iFood: guarda o base64 do arquivo — a importação usa a rota dedicada
        // com o de-para por categoria (o parse genérico não trata valor sempre positivo)
        let ifoodCsvBase64: string | undefined
        if (result.ifoodCsv) {
          const buf = await file.arrayBuffer()
          let binary = ''
          const bytes = new Uint8Array(buf)
          const chunk = 0x8000
          for (let b = 0; b < bytes.length; b += chunk) {
            binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(b, b + chunk)))
          }
          ifoodCsvBase64 = btoa(binary)
        }
        setExtratoFile({
          fileName: file.name,
          origem: result.origem,
          movements: result.movements,
          errors: result.errors,
          ofxIdentificador: result.ofxIdentificador,
          ifoodCsv: result.ifoodCsv,
          ifoodCsvBase64,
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

  const runImport = async () => {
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

    try {
      // CSV do Portal iFood: rota DEDICADA (de-para por categoria; conta sai da
      // iFood Digital selecionada). O parse genérico não trata valor sempre positivo.
      if (extratoFile.ifoodCsv && extratoFile.ifoodCsvBase64) {
        setIfoodUploading(true)
        try {
          const resIfood = await sendImportExtratoIfood(
            extratoFile.ifoodCsvBase64,
            ifoodFilialSelecionada,
          )
          const cats = Object.entries(resIfood.por_categoria || {})
            .map(([k, v]) => `${k}: ${formatCurrency(v)}`)
            .join(' · ')
          toast({
            title: 'CSV iFood importado',
            description: `${resIfood.criados} criados, ${resIfood.duplicados} duplicados${
              cats ? ` — ${cats}` : ''
            }`,
          })
          setImportModalOpen(false)
          resetModalState()
          triggerRefresh()
        } finally {
          setIfoodUploading(false)
        }
        return
      }

      const res: ExtratoImportBatchResponse = await sendImportExtrato(
        selectedContaId,
        extratoFile.origem,
        extratoFile.movements,
        extratoFile.ofxIdentificador,
      )

      toast({
        title: 'Extrato importado com sucesso',
        description: `Extrato importado com sucesso: ${res.created} criados, ${res.ignored} ignorados (duplicados), ${res.errors.length} erros`,
      })

      // Se houver erros retornados, guarda para exibição do aviso de erros com link se necessário
      if (res.errors.length > 0) {
        setImportSummaryErrors(res.errors.length)
      }

      // Fecha modal, limpa estado e refaz a consulta do painel de extrato imediatamente
      setImportModalOpen(false)
      resetModalState()
      triggerRefresh()
    } catch (err: unknown) {
      // 422 = titularidade divergente (ACCTID do OFX × conta selecionada) — mensagem específica
      let divergenteMsg = ''
      try {
        const e0 = err as {
          response?: { error?: string; data?: { error?: string } }
          originalError?: { response?: { error?: string; data?: { error?: string } } }
        }
        divergenteMsg =
          e0?.response?.error ||
          e0?.response?.data?.error ||
          e0?.originalError?.response?.error ||
          e0?.originalError?.response?.data?.error ||
          ''
      } catch {
        divergenteMsg = ''
      }
      toast({
        title: divergenteMsg ? 'Conta divergente' : 'Não foi possível importar o extrato',
        description: divergenteMsg || 'Não foi possível importar o extrato. Tente novamente.',
        variant: 'destructive',
        action: divergenteMsg ? undefined : (
          <Button
            variant="outline"
            size="sm"
            onClick={runImport}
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
  // Carrega contas correntes iniciais
  useEffect(() => {
    let cancelled = false
    async function loadContas() {
      setLoadingContas(true)
      try {
        const result = await fetchContasCorrentes()
        if (!cancelled) {
          setContas(result || [])
          if (result && result.length === 1 && !selectedContaId) {
            setSelectedContaId(result[0].id)
          }
        }
        // Cartões de crédito ativos: aparecem como DESTINO de transferência
        // (pagamento de fatura) no modal "Transferir entre contas" — cenário 1
        // de faturas (v0.0.1523). Origem continua sendo só conta corrente.
        try {
          const cartoes = await pb.collection('contas_pagamento').getFullList({
            filter: "tipo = 'Cartao Credito' && ativo = true",
            sort: 'nome',
            requestKey: null,
          })
          if (!cancelled) {
            setContasCartao((cartoes as unknown as ContaPagamento[]) || [])
          }
        } catch (errCartoes) {
          console.warn('[Conciliacao] Erro ao carregar contas de cartão:', errCartoes)
        }
      } catch (err) {
        console.error('[Conciliacao] Erro ao carregar contas correntes:', err)
        if (!cancelled) {
          toast({
            title: 'Não foi possível carregar as contas bancárias.',
            variant: 'destructive',
          })
        }
      } finally {
        if (!cancelled) {
          setLoadingContas(false)
        }
      }
    }
    loadContas()
    return () => {
      cancelled = true
    }
  }, [toast, selectedContaId])

  // Executa higienização em background uma vez ao montar a página
  const higienizacaoIniciadaRef = React.useRef(false)
  const higienizacaoPromiseRef = React.useRef<Promise<unknown> | null>(null)

  useEffect(() => {
    if (higienizacaoIniciadaRef.current) return
    higienizacaoIniciadaRef.current = true

    // Higienização silenciosa em background (falhas ignoradas sem toast)
    higienizacaoPromiseRef.current = pb
      .send('/backend/v1/higienizar-conciliacao', {
        method: 'POST',
        requestKey: null,
      })
      .catch(() => {
        // Silencioso por especificação — no toast, no error log invasivo
        return null
      })
  }, [])

  // Carrega dados dos dois painéis
  useEffect(() => {
    if (!selectedContaId) {
      setLancamentos([])
      setMovimentos([])
      setLancTruncado(false)
      setLoadingData(false)
      setLoadError(false)
      return
    }

    let cancelled = false
    async function loadPanels() {
      setLoadingData(true)
      setLoadError(false)

      // Aguarda a higienização inicial em background (se ainda estiver em andamento)
      // para que os lançamentos órfãos desconciliados já apareçam no painel de pendentes
      if (higienizacaoPromiseRef.current) {
        try {
          await higienizacaoPromiseRef.current
        } catch {
          // Ignorado
        }
      }

      try {
        // Painel Esquerdo: lancamentos liquidados=true, conta_liquidacao=selectedContaId
        // Com filtro de período server-side baseado em data_liquidacao se preenchida, senão data
        // O sort prioriza data_liquidacao para que a janela visível seja a de liquidação
        const lancPromise = listLancamentosPaginated(
          {
            liquidado: true,
            conta_liquidacao: selectedContaId,
            data_liquidacao_de: dataDe || undefined,
            data_liquidacao_ate: dataAte || undefined,
            conciliado: false,
            incluir_transferencias: true,
            somente_ativos: true,
            incluir_todas_vendas: true,
            sort: '-data_liquidacao,-data,lote_id,parcela_atual',
          },
          1,
          300,
        )

        // Painel Direito: movimentos_extrato da conta no período De / Até com o status selecionado
        const movPromise = listMovimentosExtrato(selectedContaId, dataDe, dataAte, extratoStatus)

        const [lancResult, movResult] = await Promise.all([lancPromise, movPromise])

        if (cancelled) return

        // Filtro defensivo no cliente mantendo consistência (não conciliado e janela de data)
        const filteredLancamentos = (lancResult.items || []).filter((l) => {
          // Não conciliado (conciliado false ou null)
          if (l.conciliado) return false

          const effectiveDate = l.data_liquidacao
            ? (l.data_liquidacao ?? '').slice(0, 10)
            : l.data
              ? (l.data ?? '').slice(0, 10)
              : ''

          if (!effectiveDate) return false
          if (dataDe && effectiveDate < dataDe) return false
          if (dataAte && effectiveDate > dataAte) return false
          return true
        })

        // Badge de truncamento baseado no totalItems retornado pelo backend (meta/total da busca paginada)
        setLancTruncado((lancResult.totalItems || 0) > (lancResult.items || []).length)

        setLancamentos(filteredLancamentos)
        setMovimentos(movResult || [])

        // Na aba 'conciliado', busca os lançamentos do sistema vinculados para identificar agrupamentos N->1
        if (extratoStatus === 'conciliado' && movResult && movResult.length > 0) {
          const movIds = movResult.map((m) => m.id)
          // Busca lançamentos onde conciliado_mov_id está em movIds
          const mapByMov = new Map<string, Lancamento[]>()

          try {
            // Divide em chunks de 30 IDs para PocketBase filter
            const chunkSize = 30
            for (let i = 0; i < movIds.length; i += chunkSize) {
              const slice = movIds.slice(i, i + chunkSize)
              const filterParts = slice.map((id) => `conciliado_mov_id = "${id}"`).join(' || ')
              if (filterParts) {
                const recs = await pb.collection('lancamentos').getFullList<RecordModel>({
                  filter: `conciliado = true && (${filterParts})`,
                  requestKey: null,
                })
                for (const r of recs) {
                  const mId = String(r.conciliado_mov_id || '')
                  if (mId) {
                    const existing = mapByMov.get(mId) || []
                    existing.push(r as unknown as Lancamento)
                    mapByMov.set(mId, existing)
                  }
                }
              }
            }
          } catch (groupedErr) {
            console.error(
              '[Conciliacao] Erro ao carregar lançamentos de grupos conciliados:',
              groupedErr,
            )
          }

          if (!cancelled) {
            setConciliadoLancamentosByMovId(mapByMov)
          }
        } else if (!cancelled) {
          setConciliadoLancamentosByMovId(new Map())
        }

        // Faturas conciliadas internamente (conciliar-fatura): listar os grupos
        // fatura:* da conta — a conta de cartão não tem extrato OFX, então os
        // conciliados da fatura não apareciam em nenhum painel (Fábio 01/11).
        // A query roda SEMPRE que a aba é 'conciliado' (sem condição de tipo
        // aqui: `contas` pode estar vazio no closure do useEffect e a conta
        // ainda não ter chegado quando ele roda — o RENDER decide se mostra).
        try {
          if (extratoStatus === 'conciliado' && selectedContaId) {
            const recs = await pb.collection('lancamentos').getFullList<RecordModel>({
              filter:
                'conciliado = true && conciliado_mov_id ~ "fatura:" && (conta_liquidacao = "' +
                selectedContaId +
                '" || conta_pagamento = "' +
                selectedContaId +
                '")',
              sort: 'vencimento,data',
              requestKey: null,
            })
            const byMarcador = new Map<string, Lancamento[]>()
            for (const r of recs) {
              const mid = String(r.conciliado_mov_id || '')
              if (!mid) continue
              const list = byMarcador.get(mid) || []
              list.push(r as unknown as Lancamento)
              byMarcador.set(mid, list)
            }
            const grupos: Array<{
              marcador: string
              itens: Lancamento[]
              soma: number
              data: string
            }> = []
            // NOTA: variáveis do loop com nomes longos — o minificador renomeia
            // para letras curtas e um nome colidindo com `cancelled` sombreava o
            // guard, e setFaturasConciliadas nunca era chamado (bug v0.0.1539/1540).
            byMarcador.forEach((itensGrupo, marcadorGrupo) => {
              const somaGrupo = itensGrupo.reduce(
                (acc, lancItem) => acc + Math.abs(Number(lancItem.valor || 0)),
                0,
              )
              // JANELA De/Até (Fábio 14/12/2026): o bloco da fatura aparecia em
              // QUALQUER período porque nenhuma data era comparada. A janela da
              // tela é a do PAGAMENTO — é o que o cabeçalho de Movimentos
              // Conciliados mede. Usa a data do crédito de pagamento; sem ele,
              // a maior data de liquidação dos itens.
              const creditosGrupo = itensGrupo.filter((lancItem) => lancItem.natureza === 'Credito')
              const datasGrupo = (creditosGrupo.length > 0 ? creditosGrupo : itensGrupo)
                .map((lancItem) =>
                  String(lancItem.data_liquidacao || lancItem.data || '').slice(0, 10),
                )
                .filter(Boolean)
                .sort()
              const dataPagamento = datasGrupo[datasGrupo.length - 1] || ''
              if (dataPagamento && dataDe && dataPagamento < dataDe) return
              if (dataPagamento && dataAte && dataPagamento > dataAte) return
              grupos.push({
                marcador: marcadorGrupo,
                itens: itensGrupo,
                soma: Math.round(somaGrupo * 100) / 100,
                data: dataPagamento,
              })
            })
            grupos.sort((a, b) => (a.data < b.data ? 1 : -1))
            setFaturasConciliadas(grupos)
          } else {
            setFaturasConciliadas([])
          }
        } catch (faturasErr) {
          console.error('[Conciliacao] Erro ao carregar faturas conciliadas:', faturasErr)
          if (!cancelled) setFaturasConciliadas([])
        }
      } catch (err) {
        console.error('[Conciliacao] Erro ao carregar dados dos painéis:', err)
        if (!cancelled) {
          setLoadError(true)
          toast({
            title: 'Não foi possível carregar a conciliação.',
            variant: 'destructive',
          })
        }
      } finally {
        if (!cancelled) {
          setLoadingData(false)
        }
      }
    }

    loadPanels()

    return () => {
      cancelled = true
    }
  }, [selectedContaId, dataDe, dataAte, extratoStatus, refreshTrigger, toast])

  // Live updates com useRealtime
  useRealtime(
    'lancamentos',
    useCallback(() => {
      triggerRefresh()
    }, [triggerRefresh]),
  )

  useRealtime(
    'movimentos_extrato',
    useCallback(() => {
      triggerRefresh()
    }, [triggerRefresh]),
  )

  // Motor de sugestão de conciliação:
  // Um par é sugestão quando os valores absolutos são iguais ao centavo e as datas diferem em no máximo 3 dias.
  // Preferência por mesmo tipo (Debito com Debito, Credito com Credito).
  // Exato (mesmo valor e mesma data) ranqueado primeiro.
  const suggestions = useMemo<MatchPair[]>(() => {
    if (extratoStatus !== 'pendente') return []
    if (lancamentos.length === 0 || movimentos.length === 0) return []

    const pairs: MatchPair[] = []
    const usedMovimentoIds = new Set<string>()
    const usedLancamentoIds = new Set<string>()

    // Ordena movimentos para verificação estável
    const sortedLancamentos = [...lancamentos]
    const sortedMovimentos = [...movimentos]

    for (const lanc of sortedLancamentos) {
      if (usedLancamentoIds.has(lanc.id)) continue
      const lancDateStr = (lanc.data_liquidacao ?? lanc.data ?? '').slice(0, 10)
      const lancVal = Math.round(Math.abs(Number(lanc.valor || 0)) * 100)

      let bestMatch: {
        mov: MovimentoExtrato
        daysDiff: number
        exactMatch: boolean
        sameTipo: boolean
      } | null = null

      for (const mov of sortedMovimentos) {
        if (usedMovimentoIds.has(mov.id)) continue
        const movVal = Math.round(Math.abs(Number(mov.valor || 0)) * 100)

        // Valores devem ser iguais ao centavo
        if (lancVal !== movVal) continue

        const movDateStr = (mov.data ?? '').slice(0, 10)
        const daysDiff = getDaysDiff(lancDateStr, movDateStr)

        if (daysDiff <= 3) {
          const sameTipo = lanc.tipo === mov.tipo
          const exactMatch = daysDiff === 0 && sameTipo

          if (!bestMatch) {
            bestMatch = { mov, daysDiff, exactMatch, sameTipo }
          } else {
            // Critérios de desempate:
            // 1. exactMatch (0 dias + mesmo tipo)
            // 2. mesmo tipo com menor diferença de dias
            // 3. menor diferença de dias
            if (exactMatch && !bestMatch.exactMatch) {
              bestMatch = { mov, daysDiff, exactMatch, sameTipo }
            } else if (!bestMatch.exactMatch) {
              if (sameTipo && !bestMatch.sameTipo) {
                bestMatch = { mov, daysDiff, exactMatch, sameTipo }
              } else if (sameTipo === bestMatch.sameTipo && daysDiff < bestMatch.daysDiff) {
                bestMatch = { mov, daysDiff, exactMatch, sameTipo }
              }
            }
          }
        }
      }

      if (bestMatch) {
        usedLancamentoIds.add(lanc.id)
        usedMovimentoIds.add(bestMatch.mov.id)
        pairs.push({
          lancamentoId: lanc.id,
          movimentoId: bestMatch.mov.id,
          exactMatch: bestMatch.exactMatch,
          daysDiff: bestMatch.daysDiff,
        })
      }
    }

    // Sugestões para grupos multi-membro (por liquidacao_id)
    // Agrupa lançamentos por liquidacao_id não vazio
    const groupsByLiq = new Map<string, Lancamento[]>()
    for (const lanc of sortedLancamentos) {
      const liqId = typeof lanc.liquidacao_id === 'string' ? lanc.liquidacao_id.trim() : ''
      if (liqId) {
        const arr = groupsByLiq.get(liqId) || []
        arr.push(lanc)
        groupsByLiq.set(liqId, arr)
      }
    }

    for (const [, groupMembers] of groupsByLiq) {
      if (groupMembers.length < 2) continue
      // Verifica se algum membro já foi usado em outra sugestão
      if (groupMembers.some((m) => usedLancamentoIds.has(m.id))) continue

      const payingMembers = groupMembers.filter((m) => {
        const orig = typeof m.tipo_origem === 'string' ? m.tipo_origem.trim().toLowerCase() : ''
        return orig !== 'ajuste_liquidacao'
      })
      if (payingMembers.length === 0) continue

      const groupSignedSumCents = payingMembers.reduce((acc, m) => {
        const rawVal =
          m.valor_liquidacao !== undefined && m.valor_liquidacao !== null
            ? m.valor_liquidacao
            : m.valor
        const absCents = Math.round(Math.abs(Number(rawVal || 0)) * 100)
        return m.tipo === 'Credito' ? acc + absCents : acc - absCents
      }, 0)

      let anchorDateStr = ''
      for (const m of groupMembers) {
        const mDate = (m.data_liquidacao ?? m.data ?? '').slice(0, 10)
        if (mDate && (!anchorDateStr || mDate < anchorDateStr)) {
          anchorDateStr = mDate
        }
      }

      const allDebito = groupMembers.every((m) => m.tipo === 'Debito')
      const allCredito = groupMembers.every((m) => m.tipo === 'Credito')

      let bestGroupMatch: {
        mov: MovimentoExtrato
        daysDiff: number
        exactMatch: boolean
      } | null = null

      for (const mov of sortedMovimentos) {
        if (usedMovimentoIds.has(mov.id)) continue
        const absCents = Math.round(Math.abs(Number(mov.valor || 0)) * 100)
        const movSignedCents = mov.tipo === 'Credito' ? absCents : -absCents
        if (Math.abs(groupSignedSumCents - movSignedCents) > 1) continue

        const movDateStr = (mov.data ?? '').slice(0, 10)
        const daysDiff = getDaysDiff(anchorDateStr, movDateStr)
        if (daysDiff <= 3) {
          const sameTipo =
            (allDebito && mov.tipo === 'Debito') ||
            (allCredito && mov.tipo === 'Credito') ||
            (!allDebito &&
              !allCredito &&
              ((groupSignedSumCents >= 0 && mov.tipo === 'Credito') ||
                (groupSignedSumCents < 0 && mov.tipo === 'Debito')))
          const exactMatch = daysDiff === 0 && sameTipo
          if (
            !bestGroupMatch ||
            (exactMatch && !bestGroupMatch.exactMatch) ||
            daysDiff < bestGroupMatch.daysDiff
          ) {
            bestGroupMatch = { mov, daysDiff, exactMatch }
          }
        }
      }

      if (bestGroupMatch) {
        const sorted = [...groupMembers].sort((a, b) => {
          const valA =
            a.valor_liquidacao !== undefined && a.valor_liquidacao !== null
              ? a.valor_liquidacao
              : a.valor
          const valB =
            b.valor_liquidacao !== undefined && b.valor_liquidacao !== null
              ? b.valor_liquidacao
              : b.valor
          return Math.abs(Number(valB || 0)) - Math.abs(Number(valA || 0))
        })
        const principalLanc = sorted[0] || groupMembers[0]

        for (const m of groupMembers) {
          usedLancamentoIds.add(m.id)
        }
        usedMovimentoIds.add(bestGroupMatch.mov.id)

        pairs.push({
          lancamentoId: principalLanc.id,
          movimentoId: bestGroupMatch.mov.id,
          exactMatch: bestGroupMatch.exactMatch,
          daysDiff: bestGroupMatch.daysDiff,
          isGroup: true,
          lancamentoIds: groupMembers.map((m) => m.id),
          totalValor: Math.abs(groupSignedSumCents) / 100,
          memberCount: groupMembers.length,
        })
      }
    }

    // Ordena: exatos primeiro, depois menor dias de diferença
    pairs.sort((a, b) => {
      if (a.exactMatch && !b.exactMatch) return -1
      if (!a.exactMatch && b.exactMatch) return 1
      return a.daysDiff - b.daysDiff
    })

    return pairs
  }, [lancamentos, movimentos, extratoStatus])

  // Pré-seleciona as sugestões no carregamento quando a lista de sugestões é calculada
  useEffect(() => {
    if (extratoStatus !== 'pendente') {
      setSelectedLancamentoIds(new Set())
      setSelectedMovimentoIds(new Set())
      return
    }

    // P2: pré-seleciona SOMENTE sugestões exatas (mesmo valor + mesmo dia + mesmo tipo).
    // Sugestões aproximadas (±3 dias ou tipo divergente) continuam com destaque visual
    // (Sparkles) para concílio manual 1 clique, mas não vêm marcadas — evita
    // conciliar em massa um pareamento arriscado sem perceber.
    const exatas = suggestions.filter((p) => p.exactMatch)
    if (exatas.length > 0) {
      const lancSet = new Set<string>()
      const movSet = new Set<string>()
      for (const pair of exatas) {
        if (pair.isGroup && pair.lancamentoIds && pair.lancamentoIds.length > 0) {
          for (const lid of pair.lancamentoIds) {
            lancSet.add(lid)
          }
        } else {
          lancSet.add(pair.lancamentoId)
        }
        movSet.add(pair.movimentoId)
      }
      setSelectedLancamentoIds(lancSet)
      setSelectedMovimentoIds(movSet)
    } else {
      setSelectedLancamentoIds(new Set())
      setSelectedMovimentoIds(new Set())
    }
  }, [suggestions, extratoStatus])

  // Mapas para destaque visual das sugestões
  const suggestedPairsByLancamento = useMemo(() => {
    const map = new Map<string, MatchPair>()
    for (const pair of suggestions) {
      if (pair.isGroup && pair.lancamentoIds && pair.lancamentoIds.length > 0) {
        for (const lid of pair.lancamentoIds) {
          map.set(lid, pair)
        }
      } else {
        map.set(pair.lancamentoId, pair)
      }
    }
    return map
  }, [suggestions])

  const suggestedPairsByMovimento = useMemo(() => {
    const map = new Map<string, MatchPair>()
    for (const pair of suggestions) {
      map.set(pair.movimentoId, pair)
    }
    return map
  }, [suggestions])

  // Resumo de totais do Sistema
  // VALOR QUE CIRCULA NO BANCO (16/12/2026) — a MESMA regra do servidor
  // (conciliar_movimento.js) e do total do grupo: valor_liquidacao quando > 0, senão
  // |valor|; o "Ajuste de liquidação" (tipo_origem = ajuste_liquidacao) fica FORA — ele
  // só registra o desconto/encargo, o dinheiro já está no valor_liquidacao do título.
  // Antes o painel somava |valor| de tudo: mostrava "Valores conferem" (R$ 56.333,55)
  // e o servidor recusava (R$ 56.333,50) — caso Mútuo10112025SD de 22/10/2026.
  const valorQueCircula = (l: {
    valor?: number | null
    valor_liquidacao?: number | null
    tipo_origem?: string | null
  }): number => {
    const origem = typeof l.tipo_origem === 'string' ? l.tipo_origem.trim().toLowerCase() : ''
    if (origem === 'ajuste_liquidacao') return 0
    const vl = Number(l.valor_liquidacao || 0)
    return vl > 0 ? vl : Math.abs(Number(l.valor || 0))
  }

  const resumoSistema = useMemo(() => {
    let entradas = 0
    let saidas = 0
    for (const l of lancamentos) {
      const v = valorQueCircula(l)
      if (l.tipo === 'Credito') entradas += v
      else saidas += v
    }
    return {
      qtd: lancamentos.length,
      entradas,
      saidas,
    }
  }, [lancamentos])

  // Resumo de totais do Extrato
  const resumoExtrato = useMemo(() => {
    let entradas = 0
    let saidas = 0
    for (const m of movimentos) {
      const v = Math.abs(Number(m.valor || 0))
      if (m.tipo === 'Credito') entradas += v
      else saidas += v
    }
    return {
      qtd: movimentos.length,
      entradas,
      saidas,
    }
  }, [movimentos])

  // Resumo de conciliação para a visualização dedicada de Conciliados
  const resumoConciliados = useMemo(() => {
    let autoCount = 0
    let manualCount = 0
    let semOrigemCount = 0
    for (const m of movimentos) {
      if (m.conciliado_via === 'auto') autoCount++
      else if (m.conciliado_via === 'manual') manualCount++
      else semOrigemCount++
    }
    return {
      total: movimentos.length,
      autoCount,
      manualCount,
      semOrigemCount,
      entradas: resumoExtrato.entradas,
      saidas: resumoExtrato.saidas,
    }
  }, [movimentos, resumoExtrato])

  // Soma dos itens selecionados no Sistema (respeitando o sinal do tipo: Credito + / Debito -)
  const somaSelecionadosSistema = useMemo(() => {
    if (selectedLancamentoIds.size === 0) return 0
    let total = 0
    for (const l of lancamentos) {
      if (selectedLancamentoIds.has(l.id)) {
        const v = valorQueCircula(l)
        if (l.tipo === 'Credito') total += v
        else total -= v
      }
    }
    return Math.round(total * 100) / 100
  }, [selectedLancamentoIds, lancamentos])

  // Soma dos itens selecionados no Extrato (respeitando o sinal do tipo: Credito + / Debito -)
  const somaSelecionadosExtrato = useMemo(() => {
    if (selectedMovimentoIds.size === 0) return 0
    let total = 0
    for (const m of movimentos) {
      if (selectedMovimentoIds.has(m.id)) {
        const v = Math.abs(Number(m.valor || 0))
        if (m.tipo === 'Credito') total += v
        else total -= v
      }
    }
    return total
  }, [selectedMovimentoIds, movimentos])

  // Agrupamento de lançamentos do Sistema para exibição no painel
  // Regras:
  // 1. Agrupa por liquidacao_id não vazio.
  // 2. Grupos com 1 único membro renderizam como item individual padrão.
  // 3. Grupos com 2 ou mais membros viram um grupo multi-membro (isGroup=true).
  // 4. Membros sem liquidacao_id renderizam como itens individuais.
  const [groupingError, setGroupingError] = useState<boolean>(false)
  const [groupingRetryCount, setGroupingRetryCount] = useState<number>(0)

  // Ordenação de exibição por valor (magnitude crescente): facilita parear visualmente
  // valores iguais/próximos entre "Movimentos do Sistema" e "Extrato Bancário".
  // Débito também é gravado como magnitude positiva — o sinal é derivado pela natureza na exibição.
  const compareValorAbsCrescente = (a: { valor?: number | null }, b: { valor?: number | null }) => {
    const va = Math.abs(Number(a.valor ?? 0))
    const vb = Math.abs(Number(b.valor ?? 0))
    if (va !== vb) return va - vb
    // Desempate estável por data (mantém ordem cronológica entre valores iguais)
    const da = String((a as { data?: string }).data ?? '')
    const db = String((b as { data?: string }).data ?? '')
    if (da !== db) return da < db ? -1 : 1
    return 0
  }

  const handleRetryGrouping = useCallback(() => {
    setGroupingError(false)
    setGroupingRetryCount((c) => c + 1)
  }, [])

  const sistemaDisplayItems = useMemo(() => {
    if (lancamentos.length === 0) return []

    try {
      const map = new Map<string, Lancamento[]>()
      const singleItems: Lancamento[] = []

      for (const lanc of lancamentos) {
        const liqId = typeof lanc.liquidacao_id === 'string' ? lanc.liquidacao_id.trim() : ''
        if (liqId) {
          const arr = map.get(liqId) || []
          arr.push(lanc)
          map.set(liqId, arr)
        } else {
          singleItems.push(lanc)
        }
      }

      type DisplayItem =
        | { type: 'single'; lancamento: Lancamento }
        | {
            type: 'group'
            groupId: string
            members: Lancamento[]
            principal: Lancamento
            totalValor: number
            allDebito: boolean
            allCredito: boolean
            anchorDate: string
          }

      const result: DisplayItem[] = []
      const seenLancs = new Set<string>()

      for (const lanc of lancamentos) {
        if (seenLancs.has(lanc.id)) continue
        const liqId = typeof lanc.liquidacao_id === 'string' ? lanc.liquidacao_id.trim() : ''

        if (liqId) {
          const groupMembers = map.get(liqId) || []
          if (groupMembers.length > 1) {
            // Grupo multi-membro
            for (const m of groupMembers) {
              seenLancs.add(m.id)
            }

            // Total do grupo: soma líquida com sinal de valor_liquidacao (ou valor) excluindo registros com tipo_origem = 'ajuste_liquidacao'
            // Cada membro contribui +valor_liquidacao se tipo === 'Credito' e -valor_liquidacao se tipo === 'Debito'
            const payingMembers = groupMembers.filter((m) => {
              const orig =
                typeof m.tipo_origem === 'string' ? m.tipo_origem.trim().toLowerCase() : ''
              return orig !== 'ajuste_liquidacao'
            })

            const sumVal = (payingMembers.length > 0 ? payingMembers : groupMembers).reduce(
              (acc, m) => {
                const rawVal =
                  m.valor_liquidacao !== undefined && m.valor_liquidacao !== null
                    ? m.valor_liquidacao
                    : m.valor
                const absVal = Math.abs(Number(rawVal || 0))
                return m.tipo === 'Credito' ? acc + absVal : acc - absVal
              },
              0,
            )

            // Âncora de data = menor data_liquidacao (ou data)
            let anchorDate = ''
            for (const m of groupMembers) {
              const d = (m.data_liquidacao ?? m.data ?? '').slice(0, 10)
              if (d && (!anchorDate || d < anchorDate)) {
                anchorDate = d
              }
            }

            // Membro principal = maior valor absoluto
            const sorted = [...groupMembers].sort((a, b) => {
              const valA =
                a.valor_liquidacao !== undefined && a.valor_liquidacao !== null
                  ? a.valor_liquidacao
                  : a.valor
              const valB =
                b.valor_liquidacao !== undefined && b.valor_liquidacao !== null
                  ? b.valor_liquidacao
                  : b.valor
              return Math.abs(Number(valB || 0)) - Math.abs(Number(valA || 0))
            })

            const allDebito = groupMembers.every((m) => m.tipo === 'Debito')
            const allCredito = groupMembers.every((m) => m.tipo === 'Credito')

            result.push({
              type: 'group',
              groupId: liqId,
              members: groupMembers,
              principal: sorted[0] || lanc,
              totalValor: sumVal,
              allDebito,
              allCredito,
              anchorDate: anchorDate || (lanc.data_liquidacao ?? lanc.data ?? ''),
            })
          } else {
            // Grupo com apenas 1 membro: comporta-se como item individual
            seenLancs.add(lanc.id)
            result.push({ type: 'single', lancamento: lanc })
          }
        } else {
          seenLancs.add(lanc.id)
          result.push({ type: 'single', lancamento: lanc })
        }
      }

      return result.slice().sort((itemA, itemB) => {
        // Valor de exibição: grupo usa a soma líquida (totalValor), item individual usa o valor
        const valA =
          itemA.type === 'group'
            ? Math.abs(Number(itemA.totalValor || 0))
            : Math.abs(Number(itemA.lancamento.valor || 0))
        const valB =
          itemB.type === 'group'
            ? Math.abs(Number(itemB.totalValor || 0))
            : Math.abs(Number(itemB.lancamento.valor || 0))
        if (valA !== valB) return valA - valB
        // Desempate cronológico pela âncora de data
        const dateA =
          itemA.type === 'group'
            ? itemA.anchorDate
            : String(itemA.lancamento.data_liquidacao || itemA.lancamento.data || '')
        const dateB =
          itemB.type === 'group'
            ? itemB.anchorDate
            : String(itemB.lancamento.data_liquidacao || itemB.lancamento.data || '')
        if (dateA !== dateB) return dateA < dateB ? -1 : 1
        return 0
      })
    } catch (err) {
      console.error('[Conciliacao] Erro ao agrupar lançamentos:', err)
      setGroupingError(true)
      toast({
        title: 'Não foi possível agrupar os lançamentos',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleRetryGrouping}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
      // Fallback gracioso: renderiza como itens individuais
      return lancamentos.map((l) => ({ type: 'single' as const, lancamento: l }))
    }
  }, [lancamentos, groupingRetryCount, toast, handleRetryGrouping])

  // Pares e grupos selecionados prontos para conciliar:
  // Suporta 1:1 e agregado N→1 (múltiplos lançamentos do sistema conciliando um único movimento do extrato).
  // Usa o utilitário testado encontrarParesEGruposConciliacao.
  const selectedPairsToReconcile = useMemo<GrupoConciliacaoNpara1[]>(() => {
    if (extratoStatus !== 'pendente') return []
    return encontrarParesEGruposConciliacao(
      selectedLancamentoIds,
      selectedMovimentoIds,
      lancamentos,
      movimentos,
      suggestions,
    )
  }, [
    extratoStatus,
    suggestions,
    selectedLancamentoIds,
    selectedMovimentoIds,
    lancamentos,
    movimentos,
  ])

  // Conciliação SEM extrato (fatura de cartão, v0.0.2501): N lançamentos que se
  // anulam contra ZERO movimentos de extrato. O sentinela vem do utilitário;
  // o caso comum (1×1 com valores divergentes) continua bloqueado.
  const isSemExtratoSelection =
    selectedPairsToReconcile.length === 1 &&
    selectedPairsToReconcile[0].movimentoId === SEM_MOVIMENTO_SENTINELA
  const semExtratoPair = isSemExtratoSelection ? selectedPairsToReconcile[0] : null
  const semExtratoLancamentoIds = semExtratoPair?.lancamentoIds ?? []
  const semExtratoNetCents = useMemo(() => {
    if (!semExtratoPair) return 0
    let total = 0
    for (const l of lancamentos) {
      if (semExtratoLancamentoIds.includes(l.id)) {
        const rawVal =
          l.valor_liquidacao !== undefined && l.valor_liquidacao !== null
            ? l.valor_liquidacao
            : l.valor
        const absCents = Math.round(Math.abs(Number(rawVal || 0)) * 100)
        total += l.tipo === 'Credito' ? absCents : -absCents
      }
    }
    return total
  }, [semExtratoPair, lancamentos, semExtratoLancamentoIds])

  // Divergência entre selecionados: difere em mais de 0.01 OU apenas um dos lados possui seleção
  // Quando ambos têm seleção e a diferença é <= 0.01, divergenciaSelecionados é false (valores conferem)
  // EXCEÇÃO (fatura de cartão, v0.0.2501): N lançamentos que se anulam contra ZERO
  // movimentos do extrato — a soma líquida do lado do sistema fecha em zero, logo
  // NÃO é divergência (o extrato do cartão ainda não foi importado).
  const divergenciaSelecionados = useMemo(() => {
    if (selectedLancamentoIds.size === 0 && selectedMovimentoIds.size === 0) {
      return false
    }
    if (
      isSemExtratoSelection &&
      semExtratoLancamentoIds.length === selectedLancamentoIds.size &&
      Math.abs(semExtratoNetCents) <= 1
    ) {
      return false
    }
    if (selectedLancamentoIds.size === 0 || selectedMovimentoIds.size === 0) {
      return true
    }
    return Math.abs(somaSelecionadosSistema - somaSelecionadosExtrato) > 0.01
  }, [
    selectedLancamentoIds.size,
    selectedMovimentoIds.size,
    somaSelecionadosSistema,
    somaSelecionadosExtrato,
    isSemExtratoSelection,
    semExtratoLancamentoIds,
    semExtratoNetCents,
  ])

  const hasSelection = selectedLancamentoIds.size > 0 || selectedMovimentoIds.size > 0

  // Abertura do Modal "Novo Lançamento" a partir de um movimento do extrato
  const handleOpenNovoLancamento = (mov: MovimentoExtrato | undefined | null) => {
    if (!mov) return

    if (mov.conciliado_com) {
      toast({
        title: 'Movimento já conciliado',
        description: 'Este movimento já possui conciliação e não pode ser criado novamente.',
        variant: 'destructive',
      })
      return
    }

    const rawStatus = String(mov.status || '').toLowerCase()
    if (rawStatus === 'descartado' || rawStatus === 'descarte') {
      toast({
        title: 'Movimento descartado',
        description: 'Este movimento foi descartado e não pode ser transformado em lançamento.',
        variant: 'destructive',
      })
      return
    }

    setNovoLancamentoErrors({})
    setNovoLancamentoSubmitting(false)
    setNovoLancamentoMovId(mov.id)

    // Preenche com dados do movimento
    const rawData = mov.data ? (mov.data ?? '').slice(0, 10) : ''
    setNovoLancamentoData(rawData)
    setNovoLancamentoDataCompetencia(rawData)

    const absValor = Math.abs(Number(mov.valor) || 0)
    setNovoLancamentoValor(
      absValor > 0
        ? absValor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '',
    )

    const movTipoUpper = String(mov.tipo || '').toUpperCase()
    const isCredito = movTipoUpper === 'CREDITO'
    setNovoLancamentoNatureza(isCredito ? 'Credito' : 'Debito')

    setNovoLancamentoDescricao(mov.descricao || '')
    setNovoLancamentoDocumento(mov.num_documento || '')

    // Conta bancária de contexto (apenas exibição)
    const bankContaNome =
      mov.expand?.conta?.nome ||
      contas.find((c) => c.id === mov.conta)?.nome ||
      contas.find((c) => c.id === selectedContaId)?.nome ||
      ''
    setNovoLancamentoContaBancariaNome(bankContaNome)

    // Rubrica contábil inicial vazia (o endpoint resolve fallback de transferência se vazio,
    // ou o usuário escolhe uma analítica específica)
    setNovoLancamentoConta('')
    setNovoLancamentoFavorecido('')
    setSearchedFavorecidoOptions(null)
    setNovoLancamentoTipoPgto('')

    // Heurística filial padrão baseada no nome da conta bancária se coincidir, senão vazio
    let defaultFilial = ''
    const bankUpper = bankContaNome.toUpperCase()
    if (bankUpper.includes('SPAZIO')) defaultFilial = 'Spazio'
    else if (bankUpper.includes('BSIDE') || bankUpper.includes('B-SIDE')) defaultFilial = 'BSide'
    else if (bankUpper.includes('SANTO DISCO')) defaultFilial = 'Santo Disco'
    setNovoLancamentoFilial(defaultFilial)

    setNovoLancamentoModalOpen(true)
  }

  // Confirmação e submissão do Modal "Novo Lançamento"
  const handleConfirmarNovoLancamento = async () => {
    const errors: {
      conta?: string
      valor?: string
      data?: string
    } = {}

    const valorNum = parseCurrencyInput(novoLancamentoValor)
    if (!valorNum || valorNum <= 0) {
      errors.valor = 'Informe um valor positivo para o lançamento.'
    }

    if (!novoLancamentoData) {
      errors.data = 'Informe uma data válida para o lançamento.'
    } else {
      const match = novoLancamentoData.match(/^\d{4}-\d{2}-\d{2}$/)
      if (!match) {
        errors.data = 'Informe a data no formato AAAA-MM-DD.'
      }
    }

    setNovoLancamentoErrors(errors)
    if (Object.keys(errors).length > 0) {
      return
    }

    setNovoLancamentoSubmitting(true)
    setCreatingLancamentoId(novoLancamentoMovId)

    try {
      const payload: {
        movimentoId: string
        conta?: string
        favorecido?: string
        valor?: number
        data?: string
        data_competencia?: string
        descricao?: string
        documento?: string
        tipo_pgto?: string
        filial?: string
      } = {
        movimentoId: novoLancamentoMovId,
        valor: valorNum,
        data: novoLancamentoData,
      }

      if (novoLancamentoDataCompetencia) {
        payload.data_competencia = novoLancamentoDataCompetencia
      }

      if (novoLancamentoConta) {
        payload.conta = novoLancamentoConta
      }
      if (novoLancamentoFavorecido) {
        payload.favorecido = novoLancamentoFavorecido
      }
      if (novoLancamentoDescricao.trim()) {
        payload.descricao = novoLancamentoDescricao.trim()
      }
      if (novoLancamentoDocumento.trim()) {
        payload.documento = novoLancamentoDocumento.trim()
      }
      if (novoLancamentoTipoPgto) {
        payload.tipo_pgto = novoLancamentoTipoPgto
      }
      if (novoLancamentoFilial) {
        payload.filial = novoLancamentoFilial
      }

      await pb.send('/backend/v1/criar-lancamento-conciliado', {
        method: 'POST',
        body: payload,
        requestKey: null,
      })

      toast({
        title: 'Lançamento criado com sucesso',
        description: 'O lançamento foi criado e conciliado com o movimento do extrato.',
      })

      setSelectedMovimentoIds((prev) => {
        const next = new Set(prev)
        next.delete(novoLancamentoMovId)
        return next
      })

      setNovoLancamentoModalOpen(false)
      resetNovoLancamentoForm()
      triggerRefresh()
    } catch (_err) {
      toast({
        title: 'Não foi possível criar o lançamento',
        description: 'Ocorreu um erro ao processar a criação e conciliação.',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleConfirmarNovoLancamento}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setNovoLancamentoSubmitting(false)
      setCreatingLancamentoId(null)
    }
  }

  // Manipulação de seleção manual
  const toggleSelectLancamento = (id: string) => {
    setSelectedLancamentoIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Selecionar/desselecionar todos os membros de um grupo do sistema em bloco
  const toggleSelectSistemaGroup = useCallback(
    (memberIds: string[]) => {
      if (!memberIds || memberIds.length === 0) return
      let willSelectAll = false
      setSelectedLancamentoIds((prev) => {
        const next = new Set(prev)
        const allSelected = memberIds.every((id) => next.has(id))
        willSelectAll = !allSelected
        if (allSelected) {
          for (const id of memberIds) {
            next.delete(id)
          }
        } else {
          for (const id of memberIds) {
            next.add(id)
          }
        }
        return next
      })

      // Se o grupo possui uma sugestão vinculada a um movimento, seleciona/desseleciona o movimento correspondente
      const groupPair = memberIds
        .map((id) => suggestedPairsByLancamento.get(id))
        .find((p) => Boolean(p && p.movimentoId))
      if (groupPair && groupPair.movimentoId) {
        setSelectedMovimentoIds((prev) => {
          const next = new Set(prev)
          if (willSelectAll) {
            next.add(groupPair.movimentoId)
          } else {
            next.delete(groupPair.movimentoId)
          }
          return next
        })
      }
    },
    [suggestedPairsByLancamento],
  )

  const toggleSelectMovimento = (id: string) => {
    const isAdding = !selectedMovimentoIds.has(id)
    setSelectedMovimentoIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

    // Se o movimento faz parte de uma sugestão agrupada (isGroup), seleciona/desseleciona também os membros
    const suggested = suggestedPairsByMovimento.get(id)
    if (
      suggested &&
      suggested.isGroup &&
      suggested.lancamentoIds &&
      suggested.lancamentoIds.length > 0
    ) {
      setSelectedLancamentoIds((prev) => {
        const next = new Set(prev)
        for (const lid of suggested.lancamentoIds!) {
          if (isAdding) {
            next.add(lid)
          } else {
            next.delete(lid)
          }
        }
        return next
      })
    }
  }

  // Selecionar todos os movimentos visíveis na aba atual
  const handleToggleSelectAllMovimentos = () => {
    if (movimentos.length === 0) return
    const allSelected = movimentos.every((m) => selectedMovimentoIds.has(m.id))
    if (allSelected) {
      setSelectedMovimentoIds(new Set())
    } else {
      setSelectedMovimentoIds(new Set(movimentos.map((m) => m.id)))
    }
  }

  // Ação: Conciliar selecionados
  const handleConciliarSelecionados = async () => {
    if (selectedPairsToReconcile.length === 0) return

    // Conciliação SEM movimento de extrato (fatura de cartão): o servidor aplica
    // os mesmos guardas que conciliar_movimento.js, sem vínculo bancário.
    if (isSemExtratoSelection) {
      setReconciling(true)
      try {
        await pb.send('/backend/v1/conciliar-sem-extrato', {
          method: 'POST',
          body: {
            lancamentos_ids: semExtratoLancamentoIds,
            conciliado_via: 'manual',
            conciliado_por: 'manual',
          },
          requestKey: null,
        })
        toast({
          title: `${semExtratoLancamentoIds.length} lançamentos conciliados entre si (sem extrato).`,
          description: 'A conciliação é registrada como manual na conta selecionada.',
        })
        setSelectedLancamentoIds(new Set())
        setSelectedMovimentoIds(new Set())
        triggerRefresh()
      } catch (err: any) {
        console.error('[Conciliacao] Erro na conciliação sem extrato:', err)
        const errorDetail = err?.data?.message || err?.message || ''
        toast({
          title: 'Não foi possível conciliar os lançamentos selecionados.',
          description: errorDetail || undefined,
          variant: 'destructive',
        })
        triggerRefresh()
      } finally {
        setReconciling(false)
      }
      return
    }

    setReconciling(true)
    const backupLancIds = new Set(selectedLancamentoIds)
    const backupMovIds = new Set(selectedMovimentoIds)

    try {
      let successCount = 0
      let totalLancsCount = 0
      const groupSummaries: string[] = []
      const successfulMovIds: string[] = []
      let lastErrorMessage = ''

      for (const pair of selectedPairsToReconcile) {
        const payload: {
          action: string
          movimento_id: string
          lancamento_id: string
          lancamentos_ids?: string[]
          conciliado_via: string
          conciliado_por: string
          confirmar_divergencia?: boolean
        } = {
          action: 'conciliar',
          movimento_id: pair.movimentoId,
          lancamento_id: pair.lancamentoId,
          conciliado_via: pair.isSuggestion ? 'auto' : 'manual',
          conciliado_por: pair.isSuggestion ? 'automática' : 'manual',
        }

        if (pair.lancamentoIds && pair.lancamentoIds.length > 1) {
          payload.lancamentos_ids = pair.lancamentoIds
        }

        try {
          await pb.send('/backend/v1/conciliar-movimento', {
            method: 'POST',
            body: payload,
            requestKey: null,
          })

          successCount++
          successfulMovIds.push(pair.movimentoId)
          const countLancsInGroup = pair.lancamentoIds?.length || 1
          totalLancsCount += countLancsInGroup

          if (pair.isGroup && countLancsInGroup > 1) {
            const movItem = movimentos.find((m) => m.id === pair.movimentoId)
            const movValStr = movItem ? formatCurrency(Math.abs(Number(movItem.valor || 0))) : ''
            groupSummaries.push(
              `${countLancsInGroup} lançamentos → 1 movimento${movValStr ? ` (${movValStr})` : ''}`,
            )
          }
        } catch (callErr: any) {
          console.error('[Conciliacao] Erro no par:', pair, callErr)
          lastErrorMessage = callErr?.data?.message || callErr?.message || ''
          throw callErr
        }
      }

      let toastTitle = ''
      let toastDesc = ''

      if (groupSummaries.length > 0) {
        toastTitle =
          successCount === 1
            ? 'Conciliação agregada realizada com sucesso!'
            : `${successCount} conciliações realizadas com sucesso!`
        toastDesc = groupSummaries.join(', ')
      } else {
        toastTitle =
          successCount === 1
            ? '1 movimento conciliado com sucesso.'
            : `${successCount} movimentos conciliados com sucesso.`
        if (totalLancsCount > successCount) {
          toastDesc = `${totalLancsCount} lançamentos vinculados.`
        }
      }

      toast({
        title: toastTitle,
        description: toastDesc || undefined,
      })

      // Limpa seleções e recarrega
      setSelectedLancamentoIds(new Set())
      setSelectedMovimentoIds(new Set())
      triggerRefresh()
    } catch (err: any) {
      console.error('[Conciliacao] Erro ao conciliar movimentos:', err)
      const errorDetail = err?.data?.message || err?.message || ''
      // Rollback parcial da seleção: preserva o que falhou para permitir retry
      setSelectedLancamentoIds(backupLancIds)
      setSelectedMovimentoIds(backupMovIds)
      toast({
        title: 'Não foi possível conciliar os movimentos.',
        description: errorDetail || undefined,
        variant: 'destructive',
      })
      triggerRefresh()
    } finally {
      setReconciling(false)
    }
  }

  // Ação: Desconciliar movimento individual
  // OPÇÃO C: auto-conciliação recebível × extrato — o servidor faz o match 1:1
  // determinístico (conta do adquirente + valor exato + vencimento ±3 dias) e o
  // resultado aparece nos movimentos como "Recebível <adquirente>" (linkedLabel).
  const [autoConciliando, setAutoConciliando] = useState(false)
  const handleAutoConciliarRecebiveis = async () => {
    setAutoConciliando(true)
    try {
      const raw = await pb.send('/backend/v1/conciliar-recebivel', {
        method: 'POST',
        body: { action: 'auto' },
        requestKey: null,
      })
      const casados = Number(raw?.data?.casados) || 0
      const colisoes = Number(raw?.data?.pulados_colisao) || 0
      toast({
        title:
          casados > 0
            ? `${casados} recebível(is) conciliado(s) com o extrato.`
            : 'Nenhum casamento novo encontrado.',
        description:
          colisoes > 0 ? `${colisoes} grupo(s) com colisão ficaram p/ revisão.` : undefined,
      })
      triggerRefresh()
    } catch (err) {
      console.error('[Conciliacao] Erro na auto-conciliação de recebíveis:', err)
      toast({ title: 'Não foi possível conciliar automaticamente.', variant: 'destructive' })
    } finally {
      setAutoConciliando(false)
    }
  }

  const handleDesconciliar = async (movimentoId: string) => {
    if (!movimentoId) return

    setUnreconcilingId(movimentoId)
    try {
      await pb.send('/backend/v1/conciliar-movimento', {
        method: 'POST',
        body: {
          action: 'desconciliar',
          movimento_id: movimentoId,
        },
        requestKey: null,
      })

      toast({
        title: 'Movimento desconciliado com sucesso.',
      })
      setSelectedMovimentoIds((prev) => {
        const next = new Set(prev)
        next.delete(movimentoId)
        return next
      })
      triggerRefresh()
    } catch (err) {
      console.error('[Conciliacao] Erro ao desconciliar movimento:', err)
      toast({
        title: 'Não foi possível desconciliar o movimento.',
        variant: 'destructive',
      })
    } finally {
      setUnreconcilingId(null)
    }
  }

  // Execução sequencial de desconciliação em lote
  const runBatchDesconciliar = async (ids: string[]) => {
    if (ids.length === 0) return

    setBatchUnreconciling(true)
    setBatchProgress({ current: 0, total: ids.length })

    const successIds: string[] = []
    const failedIds: string[] = []

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      setBatchProgress({ current: i + 1, total: ids.length })
      try {
        await pb.send('/backend/v1/conciliar-movimento', {
          method: 'POST',
          body: {
            action: 'desconciliar',
            movimento_id: id,
          },
          requestKey: null,
        })
        successIds.push(id)
      } catch (err) {
        console.error('[Conciliacao] Erro ao desconciliar movimento id:', id, err)
        failedIds.push(id)
      }
    }

    setBatchUnreconciling(false)
    setBatchProgress(null)

    // Atualiza seleção: remove os que deram certo, preserva os que falharam para permitir tentar novamente
    setSelectedMovimentoIds(new Set(failedIds))

    if (failedIds.length === 0) {
      toast({
        title: `${successIds.length} movimentos desconciliados com sucesso.`,
      })
    } else {
      if (successIds.length > 0) {
        toast({
          title: `${successIds.length} de ${ids.length} movimentos desconciliados com sucesso.`,
        })
      }
      toast({
        title: `Não foi possível desconciliar ${failedIds.length} movimentos.`,
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={() => runBatchDesconciliar(failedIds)}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
    }

    triggerRefresh()
  }

  // Ação: Desconciliar selecionados
  const handleDesconciliarSelecionados = () => {
    const ids = Array.from(selectedMovimentoIds)
    if (ids.length === 0) return
    runBatchDesconciliar(ids)
  }

  // Ação: Confirmar e desconciliar todos
  const handleDesconciliarTodosConfirmado = () => {
    setConfirmDesconciliarTodosOpen(false)
    const allIds = movimentos.map((m) => m.id)
    if (allIds.length === 0) return
    runBatchDesconciliar(allIds)
  }

  // Abertura de confirmação de descarte
  const handleOpenDiscardSingle = (id: string) => {
    setConfirmDiscardDialog({
      open: true,
      mode: 'single',
      targetId: id,
      count: 1,
    })
  }

  const handleOpenDiscardSelected = () => {
    const count = selectedMovimentoIds.size
    if (count === 0) return
    setConfirmDiscardDialog({
      open: true,
      mode: 'selected',
      count,
    })
  }

  const handleOpenDiscardAll = () => {
    if (movimentos.length === 0) return
    setConfirmDiscardDialog({
      open: true,
      mode: 'all',
      count: movimentos.length,
    })
  }

  // Execução de descarte/remoção
  const runDiscardMovimentos = async (ids: string[]) => {
    if (ids.length === 0) return

    setRemovingMovimentos(true)
    const successIds: string[] = []
    const failedIds: string[] = []

    for (const id of ids) {
      try {
        await deleteMovimentoExtrato(id)
        successIds.push(id)
      } catch (err) {
        console.error('[Conciliacao] Erro ao excluir movimento extrato id:', id, err)
        failedIds.push(id)
      }
    }

    setRemovingMovimentos(false)

    // Preserva falhas na seleção para permitir nova tentativa
    setSelectedMovimentoIds(new Set(failedIds))

    if (failedIds.length === 0) {
      toast({
        title:
          successIds.length === 1
            ? 'Movimento removido do extrato'
            : `${successIds.length} movimentos removidos do extrato`,
      })
    } else {
      toast({
        title: 'Não foi possível remover o movimento',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={() => runDiscardMovimentos(failedIds)}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
    }

    triggerRefresh()
  }

  const handleConfirmDiscard = () => {
    const { mode, targetId } = confirmDiscardDialog
    setConfirmDiscardDialog((prev) => ({ ...prev, open: false }))

    if (mode === 'single' && targetId) {
      runDiscardMovimentos([targetId])
    } else if (mode === 'selected') {
      runDiscardMovimentos(Array.from(selectedMovimentoIds))
    } else if (mode === 'all') {
      runDiscardMovimentos(movimentos.map((m) => m.id))
    }
  }

  const isControlsDisabled =
    loadingContas ||
    loadingData ||
    reconciling ||
    unreconcilingId !== null ||
    batchUnreconciling ||
    removingMovimentos ||
    creatingLancamentoId !== null

  const allMovimentosSelected =
    movimentos.length > 0 && movimentos.every((m) => selectedMovimentoIds.has(m.id))
  const someMovimentosSelected =
    movimentos.length > 0 &&
    movimentos.some((m) => selectedMovimentoIds.has(m.id)) &&
    !allMovimentosSelected

  const clearSelection = useCallback(() => {
    setSelectedLancamentoIds(new Set())
    setSelectedMovimentoIds(new Set())
  }, [])

  // ================= Editar / Duplicar / Reabrir no painel Movimentos do Sistema (padrão F360) =================
  const [loteModalOpen, setLoteModalOpen] = useState<boolean>(false)
  const [editLoteId, setEditLoteId] = useState<string | null>(null)
  const [duplicateLoteId, setDuplicateLoteId] = useState<string | null>(null)
  const [confirmReabrirOpen, setConfirmReabrirOpen] = useState<boolean>(false)
  const [reabrindoBatch, setReabrindoBatch] = useState<boolean>(false)

  // Lançamentos selecionados no painel do sistema (dados efetivamente carregados)
  const selectedSistemaLancamentos = useMemo(() => {
    return lancamentos.filter((l) => selectedLancamentoIds.has(l.id))
  }, [lancamentos, selectedLancamentoIds])

  // Guard de conciliados: protege a integridade da conciliação para as três ações
  const guardConciliado = useCallback(
    (itens: Lancamento[]): boolean => {
      if (itens.some((l) => l.conciliado === true)) {
        toast({
          variant: 'destructive',
          title: 'Ação não permitida',
          description: 'Desconcilie o lançamento antes de editar.',
        })
        return true
      }
      return false
    },
    [toast],
  )

  // Lápis por linha: abre o LancamentoLote em modo edição (mesma regra de id da página Lançamentos)
  const handleOpenEditSistema = useCallback(
    (item: Lancamento) => {
      if (!item || !item.id) return
      if (guardConciliado([item])) return
      const idToEdit = getEditIdForLancamento(item)
      if (!idToEdit) return
      setDuplicateLoteId(null)
      setEditLoteId(idToEdit)
      setLoteModalOpen(true)
    },
    [guardConciliado],
  )

  // EDITAR (barra de ações): exige exatamente 1 linha selecionada
  const handleEditarSelecionado = useCallback(() => {
    if (selectedSistemaLancamentos.length !== 1) return
    handleOpenEditSistema(selectedSistemaLancamentos[0])
  }, [selectedSistemaLancamentos, handleOpenEditSistema])

  // DUPLICAR (barra de ações): exige exatamente 1 linha selecionada
  const handleDuplicarSelecionado = useCallback(() => {
    if (selectedSistemaLancamentos.length !== 1) return
    const item = selectedSistemaLancamentos[0]
    if (!item || !item.id) return
    if (guardConciliado([item])) return
    const rawLoteId = typeof item.lote_id === 'string' ? item.lote_id.trim() : ''
    setEditLoteId(null)
    setDuplicateLoteId(rawLoteId || String(item.id).trim())
    setLoteModalOpen(true)
  }, [selectedSistemaLancamentos, guardConciliado])

  // REABRIR (barra de ações): 1+ linhas selecionadas não conciliadas
  const reabrirElegiveis = useMemo(() => {
    return selectedSistemaLancamentos.filter((l) => l.conciliado !== true)
  }, [selectedSistemaLancamentos])

  const handleOpenConfirmReabrir = () => {
    if (reabrirElegiveis.length === 0) return
    if (guardConciliado(selectedSistemaLancamentos)) return
    setConfirmReabrirOpen(true)
  }

  // Desliquida em lote pelo endpoint existente /backend/v1/liquidar-lancamento (liquidado false)
  const runReabrirBatch = async (ids: string[]) => {
    if (ids.length === 0) return
    setReabrindoBatch(true)
    try {
      const res = await liquidarLancamentosBatch(ids, { liquidado: false })
      const failed = Array.isArray(res?.failed_ids)
        ? res.failed_ids.map((id) => String(id || '').trim()).filter(Boolean)
        : []
      const successCount = Math.max(0, ids.length - failed.length)

      if (successCount > 0) {
        toast({
          title:
            successCount === 1
              ? 'Lançamento reaberto com sucesso'
              : `${successCount} lançamentos reabertos com sucesso`,
          description: 'Os títulos saíram do painel de conciliação.',
        })
      }

      if (failed.length > 0) {
        // Preserva as falhas na seleção para permitir nova tentativa
        setSelectedLancamentoIds(new Set(failed))
        toast({
          title: `Não foi possível reabrir ${failed.length} lançamento(s).`,
          variant: 'destructive',
          action: (
            <Button
              variant="outline"
              size="sm"
              onClick={() => void runReabrirBatch(failed)}
              className="border-white text-white hover:bg-white/20 h-7 text-xs"
            >
              Tentar novamente
            </Button>
          ),
        })
      } else {
        setSelectedLancamentoIds(new Set())
      }

      setConfirmReabrirOpen(false)
      triggerRefresh()
    } catch {
      toast({
        title: 'Não foi possível reabrir os lançamentos.',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void runReabrirBatch(ids)}
            className="border-white text-white hover:bg-white/20 h-7 text-xs"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setReabrindoBatch(false)
    }
  }

  const handleConfirmReabrir = () => {
    const ids = reabrirElegiveis.map((l) => String(l.id || '').trim()).filter(Boolean)
    if (ids.length === 0) return
    setConfirmReabrirOpen(false)
    void runReabrirBatch(ids)
  }

  // Fechamento do LancamentoLote: recarrega os painéis Movimentos do Sistema e Extrato Bancário
  const handleCloseLoteModal = useCallback(() => {
    setLoteModalOpen(false)
    setEditLoteId(null)
    setDuplicateLoteId(null)
    triggerRefresh()
  }, [triggerRefresh])

  // Navegação por dia (F360): move o par De/Até em ±1 dia, ou volta para hoje
  const goPrevDay = useCallback(() => {
    setDataDe((prev) => shiftDay(prev, -1))
    setDataAte((prev) => shiftDay(prev, -1))
  }, [])
  const goNextDay = useCallback(() => {
    setDataDe((prev) => shiftDay(prev, 1))
    setDataAte((prev) => shiftDay(prev, 1))
  }, [])
  const goToday = useCallback(() => {
    const t = getTodayStr()
    setDataDe(t)
    setDataAte(t)
  }, [])

  return (
    <div className={cn('space-y-6', hasSelection && !loadingData && 'pb-28')}>
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <ArrowLeftRight className="w-6 h-6 text-primary" />
            Conciliação Bancária
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Reconcilie os movimentos liquidados no sistema com o extrato da conta corrente.
          </p>
        </div>

        {/* Botão de Ação Primária */}
        <div className="flex items-center gap-3 flex-wrap">
          <Button
            type="button"
            variant="outline"
            onClick={handleOpenTransferModal}
            disabled={loadingContas || isControlsDisabled}
            className="border-border bg-white hover:bg-muted text-foreground font-semibold h-11 min-h-[44px] px-4 gap-2 shadow-2xs transition-all focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeftRight className="w-4 h-4 text-primary" />
            Transferir entre contas
          </Button>

          <Button
            type="button"
            onClick={handleAutoConciliarRecebiveis}
            disabled={autoConciliando || isControlsDisabled}
            className="border-border bg-white hover:bg-muted text-foreground font-semibold h-11 min-h-[44px] px-4 gap-2 shadow-2xs transition-all focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            aria-label="Auto-conciliar recebíveis com o extrato"
          >
            <Sparkles className={cn('w-4 h-4 text-primary', autoConciliando && 'animate-pulse')} />
            {autoConciliando ? 'Conciliando...' : 'Auto-conciliar recebíveis'}
          </Button>

          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-block">
                  <Button
                    type="button"
                    onClick={handleOpenImportModal}
                    disabled={!selectedContaId || isControlsDisabled}
                    className="h-11 min-h-[44px] font-semibold bg-primary hover:bg-primary/90 text-muted gap-2 px-4 shadow-2xs focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed"
                    aria-label="Importar extrato bancário"
                  >
                    <Upload className="w-4 h-4" />
                    Importar extrato
                  </Button>
                </span>
              </TooltipTrigger>
              {!selectedContaId && (
                <TooltipContent side="top">
                  <p>Selecione a conta primeiro</p>
                </TooltipContent>
              )}
            </Tooltip>
          </TooltipProvider>

          {selectedContaId && extratoStatus === 'pendente' && (
            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2">
              {selectedLancamentoIds.size > 0 &&
                selectedMovimentoIds.size > 0 &&
                !divergenciaSelecionados &&
                selectedPairsToReconcile.length === 0 && (
                  <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 font-medium max-w-sm text-right sm:text-left">
                    Valores conferem, mas não foi possível formar pares de conciliação com esta
                    seleção. Ajuste a seleção e tente novamente.
                  </span>
                )}
              <Button
                type="button"
                onClick={handleConciliarSelecionados}
                disabled={selectedPairsToReconcile.length === 0 || isControlsDisabled}
                className="bg-primary hover:bg-primary text-white font-semibold h-11 min-h-[44px] px-5 gap-2 shadow-sm transition-all focus-visible:ring-2 focus-visible:ring-ring"
              >
                {reconciling ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Conciliando...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    Conciliar selecionados
                    {selectedPairsToReconcile.length > 0 && (
                      <Badge
                        variant="secondary"
                        className="ml-1 bg-white/20 text-white hover:bg-white/30 border-none"
                      >
                        {selectedPairsToReconcile.length}
                      </Badge>
                    )}
                  </>
                )}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <Card className="border-border bg-white shadow-2xs">
        <CardContent className="p-4 sm:p-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            {/* Seletor de Conta Bancária */}
            <div className="space-y-1.5 w-full lg:max-w-xs shrink-0">
              <Label
                htmlFor="conta-select"
                className="text-xs font-semibold text-foreground flex items-center gap-1.5"
              >
                <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                Conta bancária <span className="text-[#DC2626]">*</span>
              </Label>
              <Select
                value={selectedContaId}
                onValueChange={setSelectedContaId}
                disabled={loadingContas || isControlsDisabled}
              >
                <SelectTrigger
                  id="conta-select"
                  aria-label="Conta bancária"
                  className="h-11 min-h-[44px] w-full border-border bg-white focus-visible:ring-1 focus-visible:ring-ring focus-visible:border-primary"
                >
                  <SelectValue
                    placeholder={loadingContas ? 'Carregando contas...' : 'Selecione a conta'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {contas.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome} {c.banco ? `(${c.banco})` : ''}
                    </SelectItem>
                  ))}
                  {contasCartao.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome} (cartão)
                    </SelectItem>
                  ))}
                  {contas.length === 0 && contasCartao.length === 0 && !loadingContas && (
                    <div className="p-2 text-xs text-muted-foreground text-center">
                      Nenhuma conta corrente ativa cadastrada
                    </div>
                  )}
                </SelectContent>
              </Select>
            </div>

            {/* Saldo da conta no extrato (API Sicredi) — não ocupa espaço
                quando a conta ainda não tem saldo sincronizado */}
            <SaldoContaCard contaId={selectedContaId} />

            {/* Grupo de Datas e Navegação Ancorado à Direita */}
            <div className="flex flex-wrap sm:flex-nowrap items-end justify-start sm:justify-end gap-3 w-full lg:w-auto">
              {/* Data De */}
              <div className="space-y-1.5 w-full sm:w-[9.5rem] shrink-0">
                <Label
                  htmlFor="data-de"
                  className="text-xs font-semibold text-foreground flex items-center gap-1.5"
                >
                  <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                  De
                </Label>
                <Input
                  id="data-de"
                  type="date"
                  value={dataDe}
                  onChange={(e) => setDataDe(e.target.value)}
                  disabled={isControlsDisabled}
                  className="h-11 min-h-[44px] w-full sm:w-[9.5rem] border-border bg-white focus-visible:ring-1 focus-visible:ring-ring focus-visible:border-primary"
                />
              </div>

              {/* Data Até */}
              <div className="space-y-1.5 w-full sm:w-[9.5rem] shrink-0">
                <Label
                  htmlFor="data-ate"
                  className="text-xs font-semibold text-foreground flex items-center gap-1.5"
                >
                  <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                  Até
                </Label>
                <Input
                  id="data-ate"
                  type="date"
                  value={dataAte}
                  onChange={(e) => setDataAte(e.target.value)}
                  disabled={isControlsDisabled}
                  className="h-11 min-h-[44px] w-full sm:w-[9.5rem] border-border bg-white focus-visible:ring-1 focus-visible:ring-ring focus-visible:border-primary"
                />
              </div>

              {/* Navegação por dia (padrão F360): concilia-se um dia por vez inline */}
              <div className="flex items-center gap-1.5 h-11 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={goPrevDay}
                  disabled={isControlsDisabled}
                  title="Dia anterior"
                  aria-label="Dia anterior"
                  className="h-11 min-h-[44px] w-10 sm:w-11 text-xs font-medium border-border text-foreground hover:bg-muted px-0 justify-center shrink-0"
                >
                  <ChevronLeft className="w-4 h-4 text-foreground" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={goToday}
                  disabled={isControlsDisabled}
                  className="h-11 min-h-[44px] text-xs font-semibold border-border text-primary hover:bg-muted px-3 shrink-0"
                >
                  Hoje
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={goNextDay}
                  disabled={isControlsDisabled}
                  title="Dia seguinte"
                  aria-label="Dia seguinte"
                  className="h-11 min-h-[44px] w-10 sm:w-11 text-xs font-medium border-border text-foreground hover:bg-muted px-0 justify-center shrink-0"
                >
                  <ChevronRight className="w-4 h-4 text-foreground" />
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Estado Vazio: Nenhuma Conta Selecionada */}
      {!selectedContaId && !loadingContas && (
        <Card className="border-border bg-white shadow-2xs">
          <CardContent className="py-16 text-center">
            <Building2 className="w-12 h-12 text-[#A8A29E] mx-auto mb-3 stroke-[1.5]" />
            <h3 className="text-base font-semibold text-foreground">
              Selecione uma conta para iniciar a conciliação
            </h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto mt-1">
              Escolha uma conta corrente no seletor acima para comparar os lançamentos liquidados do
              sistema com o extrato importado.
            </p>
          </CardContent>
        </Card>
      )}

      {/* Feedback de erro no carregamento com retry */}
      {selectedContaId && loadError && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
            <span className="text-sm font-medium">Não foi possível carregar a conciliação.</span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={triggerRefresh}
            className="border-red-300 text-red-700 hover:bg-red-100 min-h-[44px] px-4"
          >
            <RefreshCw className="w-4 h-4 mr-1.5" />
            Tentar novamente
          </Button>
        </div>
      )}

      {/* Visualização da Conciliação */}
      {selectedContaId && !loadError && (
        <>
          {extratoStatus === 'conciliado' ? (
            /* ================= VISUALIZAÇÃO DEDICADA DE CONCILIADOS (Estilo F360) ================= */
            <div className="space-y-4 animate-in fade-in duration-300">
              <Card className="border-border bg-white shadow-2xs">
                <CardHeader className="p-3 sm:p-3.5 border-b border-border">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                        <BadgeCheck className="w-5 h-5 text-emerald-600" />
                        Movimentos Conciliados
                      </CardTitle>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Histórico de correspondências bancárias consolidadas para a conta
                        selecionada.
                      </p>
                    </div>

                    {/* Abas explícitas: Pendentes e Conciliados mantidas com role="tab" */}
                    <div
                      role="tablist"
                      aria-label="Status do extrato"
                      className="inline-flex rounded-lg border border-border bg-muted p-1 gap-1 self-start sm:self-auto"
                    >
                      <button
                        type="button"
                        role="tab"
                        id="tab-pendentes-conciliados-view"
                        aria-selected={false}
                        aria-controls="panel-extrato"
                        onClick={() => setExtratoStatus('pendente')}
                        disabled={isControlsDisabled}
                        className="px-4 py-2 min-h-[44px] text-xs font-semibold rounded-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 text-muted-foreground hover:text-foreground"
                      >
                        Pendentes
                      </button>
                      <button
                        type="button"
                        role="tab"
                        id="tab-conciliados-conciliados-view"
                        aria-selected={true}
                        aria-controls="panel-extrato"
                        onClick={() => setExtratoStatus('conciliado')}
                        disabled={isControlsDisabled}
                        className="px-4 py-2 min-h-[44px] text-xs font-semibold rounded-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 bg-white text-foreground shadow-xs"
                      >
                        Conciliados
                      </button>
                    </div>
                  </div>

                  {/* Linha de resumo: Quantidade, totais e indicadores de origem */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs pt-1 text-muted-foreground">
                    <span>
                      <strong>{resumoConciliados.total}</strong>{' '}
                      {resumoConciliados.total === 1
                        ? 'movimento conciliado'
                        : 'movimentos conciliados'}
                    </span>
                    <span className="text-muted-foreground">•</span>
                    <span className="text-emerald-700 font-medium">
                      Entradas: {formatCurrency(resumoConciliados.entradas)}
                    </span>
                    <span className="text-muted-foreground">•</span>
                    <span className="text-rose-700 font-medium">
                      Saídas: {formatCurrency(resumoConciliados.saidas)}
                    </span>
                    {resumoConciliados.autoCount > 0 && (
                      <>
                        <span className="text-muted-foreground">•</span>
                        <span className="inline-flex items-center gap-1 text-emerald-800 font-medium">
                          <span className="w-2 h-2 rounded-full bg-emerald-600 inline-block" />
                          {resumoConciliados.autoCount} automática
                          {resumoConciliados.autoCount > 1 ? 's' : ''}
                        </span>
                      </>
                    )}
                    {resumoConciliados.manualCount > 0 && (
                      <>
                        <span className="text-muted-foreground">•</span>
                        <span className="inline-flex items-center gap-1 text-blue-800 font-medium">
                          <span className="w-2 h-2 rounded-full bg-blue-600 inline-block" />
                          {resumoConciliados.manualCount} manual
                          {resumoConciliados.manualCount > 1 ? 'is' : ''}
                        </span>
                      </>
                    )}
                  </div>

                  {/* Barra de seleção e ações em lote */}
                  <div className="pt-2.5 border-t border-border mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="check-select-all-conciliados"
                        checked={
                          allMovimentosSelected
                            ? true
                            : someMovimentosSelected
                              ? 'indeterminate'
                              : false
                        }
                        onCheckedChange={handleToggleSelectAllMovimentos}
                        disabled={movimentos.length === 0 || isControlsDisabled}
                        aria-label="Selecionar todos os movimentos conciliados"
                        className="data-[state=checked]:bg-primary data-[state=checked]:border-primary h-4 w-4"
                      />
                      <Label
                        htmlFor="check-select-all-conciliados"
                        className="text-xs font-medium text-foreground cursor-pointer select-none"
                      >
                        Selecionar todos
                        {selectedMovimentoIds.size > 0 && (
                          <span className="text-muted-foreground font-normal ml-1">
                            ({selectedMovimentoIds.size} de {movimentos.length})
                          </span>
                        )}
                      </Label>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={handleDesconciliarSelecionados}
                        disabled={selectedMovimentoIds.size === 0 || isControlsDisabled}
                        className="h-9 min-h-[44px] text-xs font-semibold text-[#DC2626] hover:text-[#B91C1C] hover:bg-red-50 border-border gap-1.5 focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                      >
                        {batchUnreconciling ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            {batchProgress
                              ? `Desconciliando ${batchProgress.current} de ${batchProgress.total}`
                              : 'Desconciliando...'}
                          </>
                        ) : (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            Desconciliar selecionados ({selectedMovimentoIds.size})
                          </>
                        )}
                      </Button>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmDesconciliarTodosOpen(true)}
                        disabled={movimentos.length === 0 || isControlsDisabled}
                        className="h-9 min-h-[44px] text-xs font-semibold text-muted-foreground hover:text-[#DC2626] hover:bg-red-50 gap-1.5 focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Desconciliar todos
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent id="panel-extrato" className="p-4 sm:p-5">
                  {loadingData ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div
                          key={i}
                          className="flex items-center gap-2 p-1.5 sm:p-2 border border-border rounded-lg bg-white"
                        >
                          <Skeleton className="w-4 h-4 rounded shrink-0" />
                          <div className="flex-1 space-y-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <Skeleton className="h-3.5 w-1/2" />
                              <Skeleton className="h-3.5 w-16" />
                            </div>
                            <Skeleton className="h-3 w-3/4" />
                          </div>
                          <Skeleton className="h-6 w-16 shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : faturasConciliadas.length > 0 ? (
                    <div className="space-y-2.5">
                      {faturasConciliadas.map((g) => {
                        const creditos = g.itens.filter((l) => l.natureza === 'Credito')
                        const itensDespesa = g.itens.filter((l) => l.natureza !== 'Credito')
                        return (
                          <div
                            key={g.marcador}
                            className="border rounded-lg bg-white shadow-2xs p-2 sm:p-3"
                          >
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                <p className="text-xs font-semibold text-foreground truncate">
                                  Fatura conciliada · {itensDespesa.length} item(ns)
                                </p>
                              </div>
                              <p className="text-xs font-semibold text-foreground shrink-0">
                                {formatCurrency(
                                  itensDespesa.reduce(
                                    (acc, lancItem) => acc + Math.abs(Number(lancItem.valor || 0)),
                                    0,
                                  ),
                                )}
                              </p>
                            </div>
                            <p className="text-[10px] text-muted-foreground mb-2">
                              {creditos.length > 0
                                ? `Pagamento(s): ${creditos
                                    .map(
                                      (l) =>
                                        `${formatCurrency(Math.abs(Number(l.valor || 0)))} em ${formatDate(String(l.data || '').slice(0, 10))}`,
                                    )
                                    .join(' · ')}`
                                : 'Sem crédito de transferência'}
                            </p>
                            <div className="space-y-0.5 max-h-56 overflow-y-auto">
                              {itensDespesa.map((l) => (
                                <div
                                  key={l.id}
                                  className="flex items-center justify-between gap-2 text-xs px-1.5 py-1 rounded hover:bg-muted"
                                >
                                  <span className="truncate text-foreground">
                                    {formatDate(
                                      String(l.data_competencia || l.data || '').slice(0, 10),
                                    )}{' '}
                                    · {String(l.descricao || '—').slice(0, 60)}
                                  </span>
                                  <span className="shrink-0 font-medium text-foreground">
                                    {formatCurrency(Math.abs(Number(l.valor || 0)))}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  ) : movimentos.length === 0 ? (
                    <div className="p-12 text-center text-muted-foreground my-6">
                      <CheckCircle2 className="w-10 h-10 text-[#A8A29E] mx-auto mb-2 stroke-[1.5]" />
                      <p className="text-sm font-medium text-foreground">
                        Nenhum movimento conciliado
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Nenhum movimento conciliado encontrado para o período.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {[...movimentos].sort(compareValorAbsCrescente).map((mov) => {
                        const isSelected = selectedMovimentoIds.has(mov.id)
                        const isCredito = mov.tipo === 'Credito'
                        const isUnreconcilingThis = unreconcilingId === mov.id
                        const contaNome = mov.expand?.conta?.nome || 'Conta bancária'
                        const linked = mov.expand?.conciliado_com
                        const linkedDescricao = linked?.descricao || linked?.documento || ''
                        const linkedDocumento = linked?.documento
                        // OPÇÃO C: conciliação direta recebível × extrato — o vínculo
                        // novo vive em mov.conciliado_recebivel (relation própria, mig 0208)
                        const recLinked = mov.expand?.conciliado_recebivel
                        const isRecebivelLinked = Boolean(recLinked)
                        const linkedLabel = recLinked
                          ? `Recebível ${recLinked.adquirente || ''} ${recLinked.modalidade || ''} — liq R$${Number(recLinked.valor_liquido || 0).toFixed(2)}`
                          : linkedDescricao
                        const empresa =
                          (typeof linked?.favorecido_nome === 'string' &&
                            linked.favorecido_nome.trim()) ||
                          (mov.descricao && mov.descricao.trim()) ||
                          'Empresa não identificada'

                        // Detecta se é um bloco agrupado (múltiplos lançamentos contra 1 movimento)
                        const groupedLancs = conciliadoLancamentosByMovId.get(mov.id) || []
                        const isGrouped = groupedLancs.length > 1
                        const isExpanded = isGrouped && expandedConciliadoGroupIds.has(mov.id)

                        return (
                          <div
                            key={mov.id}
                            onClick={() => toggleSelectMovimento(mov.id)}
                            className={cn(
                              'p-1 sm:p-1.5 border rounded-lg transition-all cursor-pointer select-none bg-white shadow-2xs hover:shadow-xs hover:border-[#D6D3D1] flex flex-col justify-between gap-0.5 animate-in fade-in duration-200',
                              isSelected
                                ? 'border-primary/60 bg-muted-foreground/40 ring-1 ring-ring/30'
                                : 'border-border',
                            )}
                          >
                            {/* Linha principal: Checkbox + Badges + Título + Valor + Ação */}
                            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                              {/* Checkbox com área de toque mínima de 44px */}
                              <div className="shrink-0 -m-2.5 p-2.5 flex items-center justify-center min-w-[44px] min-h-[44px]">
                                <Checkbox
                                  id={`check-conciliado-${mov.id}`}
                                  checked={isSelected}
                                  onCheckedChange={() => toggleSelectMovimento(mov.id)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`Selecionar movimento conciliado ${mov.descricao || mov.id}`}
                                  className="data-[state=checked]:bg-primary data-[state=checked]:border-primary h-4 w-4"
                                />
                              </div>

                              {/* Badges de origem e tipo */}
                              <div className="flex items-center gap-1 shrink-0">
                                {mov.conciliado_via === 'auto' ? (
                                  <Badge
                                    variant="outline"
                                    aria-label="Origem da conciliação: automática"
                                    className="bg-emerald-50 text-emerald-800 border-emerald-300 font-semibold text-[10px] px-1 py-0 h-4 gap-0.5 shrink-0"
                                  >
                                    <Sparkles className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
                                    <span>Auto</span>
                                  </Badge>
                                ) : mov.conciliado_via === 'manual' ? (
                                  <Badge
                                    variant="outline"
                                    aria-label="Origem da conciliação: manual"
                                    className="bg-blue-50 text-blue-800 border-blue-300 font-semibold text-[10px] px-1 py-0 h-4 gap-0.5 shrink-0"
                                  >
                                    <CheckCircle2 className="w-2.5 h-2.5 text-blue-600 shrink-0" />
                                    <span>Manual</span>
                                  </Badge>
                                ) : null}

                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'text-[10px] px-1 py-0 h-4 border-none font-semibold shrink-0',
                                    isCredito
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-rose-100 text-rose-800',
                                  )}
                                >
                                  {mov.tipo === 'Credito' ? 'CR' : 'DB'}
                                </Badge>

                                {mov.origem === 'F360' ? (
                                  <Badge
                                    variant="outline"
                                    aria-label="Movimento importado automaticamente do F360"
                                    className="bg-violet-50 text-violet-800 border-violet-300 font-semibold text-[10px] px-1 py-0 h-4 gap-0.5 shrink-0"
                                  >
                                    <Building2 className="w-2.5 h-2.5 text-violet-600 shrink-0" />
                                    <span>F360</span>
                                  </Badge>
                                ) : mov.origem && mov.origem !== 'OFX' ? (
                                  <span className="text-[9px] text-[#A8A29E] font-mono uppercase shrink-0">
                                    {mov.origem}
                                  </span>
                                ) : null}

                                {mov.f360_status === 'Conciliado' && (
                                  <Badge
                                    variant="outline"
                                    aria-label="Espelhado como Conciliado no F360"
                                    className="bg-violet-50 text-violet-700 border-violet-200 font-medium text-[9px] px-1 py-0 h-4 shrink-0"
                                    title="Este movimento também está marcado como Conciliado no F360"
                                  >
                                    <span>✓F360</span>
                                  </Badge>
                                )}
                              </div>

                              {/* Título / Descrição principal com chevron para blocos agrupados */}
                              <div className="flex-1 min-w-0">
                                {isGrouped ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      toggleConciliadoGroupExpanded(mov.id)
                                    }}
                                    aria-expanded={isExpanded}
                                    aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} lançamentos agrupados (${groupedLancs.length})`}
                                    className="flex items-center gap-1.5 text-left w-full hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded"
                                  >
                                    <span
                                      className="font-semibold text-xs text-foreground truncate block"
                                      title={mov.descricao || 'Movimento de extrato'}
                                    >
                                      {mov.descricao || 'Movimento de extrato'}
                                    </span>
                                    <span className="text-[10px] font-semibold text-primary bg-muted-foreground px-1 py-0 rounded shrink-0">
                                      {groupedLancs.length} itens
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                    )}
                                  </button>
                                ) : (
                                  <span
                                    className="font-semibold text-xs text-foreground truncate block"
                                    title={mov.descricao || 'Movimento de extrato'}
                                  >
                                    {mov.descricao || 'Movimento de extrato'}
                                  </span>
                                )}
                                {/* OPÇÃO C: conciliado direto com RECEBÍVEL (sem lançamento) */}
                                {recLinked && (
                                  <span className="text-[10px] text-violet-700 font-medium truncate block">
                                    Recebível {recLinked.adquirente || ''}{' '}
                                    {recLinked.modalidade || ''} — liq R$
                                    {Number(recLinked.valor_liquido || 0).toFixed(2)}
                                  </span>
                                )}
                              </div>

                              {/* Valor */}
                              <span
                                className={cn(
                                  'text-xs font-bold tracking-tight shrink-0 tabular-nums',
                                  isCredito ? 'text-emerald-700' : 'text-rose-700',
                                )}
                              >
                                {isCredito ? '+' : '-'} {formatCurrency(mov.valor)}
                              </span>

                              {/* Botão Desconciliar com área de toque mínima de 44px */}
                              <div className="shrink-0 -my-2 -mr-1 flex items-center justify-center min-w-[44px] min-h-[44px]">
                                <TooltipProvider delayDuration={200}>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="icon"
                                        aria-label="Desconciliar"
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleDesconciliar(mov.id)
                                        }}
                                        disabled={isControlsDisabled}
                                        className="h-7 w-7 rounded-full border border-border hover:border-border bg-white hover:bg-muted text-muted-foreground hover:text-foreground p-0 shadow-none focus-visible:ring-2 focus-visible:ring-border"
                                      >
                                        {isUnreconcilingThis ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                                        ) : (
                                          <Ban className="h-3.5 w-3.5 shrink-0" />
                                        )}
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="top">
                                      <p>Desconciliar</p>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              </div>
                            </div>

                            {/* Linha secundária de metadados integrada no mesmo fluxo */}
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground pl-6 min-w-0 -mt-0.5">
                              <span className="font-medium text-foreground shrink-0">
                                {formatDate(mov.data)}
                              </span>

                              {mov.num_documento && (
                                <>
                                  <span className="text-[#D6D3D1]">•</span>
                                  <span className="font-mono text-[10px] text-muted-foreground shrink-0">
                                    Doc: {mov.num_documento}
                                  </span>
                                </>
                              )}

                              <span className="text-[#D6D3D1]">•</span>
                              <span
                                className="inline-flex items-center gap-0.5 font-medium text-muted-foreground truncate max-w-[140px]"
                                title={contaNome}
                              >
                                <Building2 className="w-2.5 h-2.5 shrink-0 text-[#A8A29E]" />
                                <span className="truncate">{contaNome}</span>
                              </span>

                              <span className="text-[#D6D3D1]">•</span>
                              <span
                                className="truncate max-w-[150px] text-muted-foreground"
                                title={empresa}
                              >
                                <strong className="font-medium text-foreground">{empresa}</strong>
                              </span>

                              {/* Resumo do lançamento vinculado (apenas para não-agrupados, pois os agrupados exibem na lista expandida) */}
                              {!isGrouped && linkedDescricao && (
                                <>
                                  <span className="text-[#D6D3D1]">•</span>
                                  <span
                                    className="inline-flex items-center gap-1 text-primary truncate max-w-[200px]"
                                    title={`Vinculado: ${linkedLabel || linkedDescricao}${linkedDocumento && !isRecebivelLinked ? ` (Doc: ${linkedDocumento})` : ''}`}
                                  >
                                    <FileText className="w-2.5 h-2.5 shrink-0" />
                                    <span className="truncate">
                                      {linkedLabel || linkedDescricao}
                                      {linkedDocumento && !isRecebivelLinked && (
                                        <span className="text-muted-foreground font-mono text-[10px] ml-0.5">
                                          ({linkedDocumento})
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                </>
                              )}
                            </div>

                            {/* Lançamentos do grupo expandidos */}
                            {isGrouped && isExpanded && (
                              <div className="mt-1.5 pt-1.5 border-t border-border pl-6 pr-1 space-y-1 animate-in fade-in slide-in-from-top-1 duration-150">
                                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                                  Lançamentos agrupados ({groupedLancs.length}):
                                </span>
                                <div className="space-y-1">
                                  {groupedLancs.map((gl) => {
                                    const glCredito = gl.tipo === 'Credito'
                                    const glDate = gl.data_liquidacao || gl.data
                                    return (
                                      <div
                                        key={gl.id}
                                        className="flex items-center justify-between gap-2 py-0.5 text-[11px] text-foreground hover:bg-muted px-1 rounded transition-colors"
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <FileText className="w-3 h-3 text-muted-foreground shrink-0" />
                                          <span
                                            className="truncate font-medium text-foreground"
                                            title={gl.descricao || gl.documento || 'Sem descrição'}
                                          >
                                            {gl.descricao || gl.documento || 'Sem descrição'}
                                          </span>
                                          {gl.documento && (
                                            <span className="text-muted-foreground font-mono text-[10px] shrink-0">
                                              Doc: {gl.documento}
                                            </span>
                                          )}
                                          {glDate && (
                                            <span className="text-muted-foreground text-[10px] shrink-0">
                                              ({formatDate(glDate)})
                                            </span>
                                          )}
                                        </div>
                                        <span
                                          className={cn(
                                            'font-semibold tabular-nums text-[11px] shrink-0',
                                            glCredito ? 'text-emerald-700' : 'text-rose-700',
                                          )}
                                        >
                                          {glCredito ? '+' : '-'} {formatCurrency(gl.valor)}
                                        </span>
                                      </div>
                                    )
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : (
            /* ================= PAINÉIS DE CONCILIAÇÃO (Grid 1 coluna mobile / 2 colunas desktop para Pendentes) ================= */
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 animate-in fade-in duration-300">
              {/* ================= PAINEL ESQUERDO: SISTEMA ================= */}
              <Card
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'copy'
                  if (!isDragOverSistema) {
                    setIsDragOverSistema(true)
                  }
                }}
                onDragEnter={(e) => {
                  e.preventDefault()
                  setIsDragOverSistema(true)
                }}
                onDragLeave={(e) => {
                  // Previne flickering ao passar por elementos filhos
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                    setIsDragOverSistema(false)
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDragOverSistema(false)
                  const movId =
                    e.dataTransfer.getData('application/x-movimento-id') ||
                    e.dataTransfer.getData('text/plain')
                  if (movId) {
                    const targetMov = movimentos.find((m) => m.id === movId)
                    if (targetMov) {
                      handleOpenNovoLancamento(targetMov)
                    }
                  }
                }}
                className={cn(
                  'border-border bg-white shadow-2xs flex flex-col transition-all',
                  isDragOverSistema &&
                    'ring-2 ring-ring ring-offset-2 border-primary bg-muted-foreground/30',
                )}
              >
                <CardHeader className="p-3 sm:p-3.5 border-b border-border">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary" />
                      Movimentos do Sistema
                    </CardTitle>
                    {lancTruncado && (
                      <Badge
                        variant="outline"
                        aria-label="Lista truncada em 300 lançamentos"
                        className="border-amber-400 bg-amber-50 text-amber-800 text-[10px] font-semibold px-1.5 py-0 h-4 shrink-0"
                        title="A lista mostra os primeiros 300 lançamentos liquidados da conta. Use o filtro de data para reduzir o período."
                      >
                        <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                        <span>lista truncada em 300 — reduza o período</span>
                      </Badge>
                    )}
                    <Badge
                      variant="outline"
                      className="border-border text-muted-foreground text-xs font-medium"
                    >
                      Liquidados e pendentes de conciliação
                    </Badge>
                  </div>

                  {/* Linha de resumo: Quantidade e totais de Entrada / Saída */}
                  <div
                    className={cn(
                      'flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1 transition-colors',
                      divergenciaSelecionados
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-muted-foreground',
                    )}
                  >
                    <span>
                      <strong>{resumoSistema.qtd}</strong>{' '}
                      {resumoSistema.qtd === 1 ? 'item' : 'itens'}
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-300 dark:text-amber-600'
                          : 'text-muted-foreground'
                      }
                    >
                      •
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : 'text-emerald-700 font-medium'
                      }
                    >
                      Entradas: {formatCurrency(resumoSistema.entradas)}
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-300 dark:text-amber-600'
                          : 'text-muted-foreground'
                      }
                    >
                      •
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : 'text-rose-700 font-medium'
                      }
                    >
                      Saídas: {formatCurrency(resumoSistema.saidas)}
                    </span>
                    {divergenciaSelecionados && (
                      <>
                        <span className="text-amber-300 dark:text-amber-600">•</span>
                        <Badge
                          variant="outline"
                          className="border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700 text-[11px] px-1.5 py-0 h-5 font-semibold gap-1"
                        >
                          <AlertCircle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>Valores divergentes</span>
                        </Badge>
                      </>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="p-0 flex-1 flex flex-col">
                  {loadingData ? (
                    <div className="p-2.5 sm:p-3 space-y-2">
                      {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div
                          key={i}
                          className="flex items-center gap-2.5 p-1.5 sm:p-2 border border-border rounded-lg"
                        >
                          <Skeleton className="w-4 h-4 rounded shrink-0" />
                          <div className="flex-1 space-y-1 min-w-0">
                            <Skeleton className="h-3.5 w-3/4" />
                            <Skeleton className="h-3 w-1/2" />
                          </div>
                          <Skeleton className="h-4 w-16 shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : lancamentos.length === 0 ? (
                    <div className="p-12 text-center text-muted-foreground my-auto">
                      <CheckCircle2 className="w-10 h-10 text-[#A8A29E] mx-auto mb-2 stroke-[1.5]" />
                      <p className="text-sm font-medium text-foreground">
                        Nenhum movimento pendente no sistema
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Não há lançamentos liquidados desta conta no período selecionado.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-border overflow-y-auto max-h-[75vh]">
                      {sistemaDisplayItems.map((item) => {
                        if (item.type === 'single') {
                          const lanc = item.lancamento
                          const isSelected = selectedLancamentoIds.has(lanc.id)
                          const pair = suggestedPairsByLancamento.get(lanc.id)
                          const isSuggested = Boolean(pair)
                          const displayDate = lanc.data_liquidacao || lanc.data
                          const isCredito = lanc.tipo === 'Credito'

                          return (
                            <div
                              key={lanc.id}
                              onClick={() => toggleSelectLancamento(lanc.id)}
                              className={cn(
                                'p-1.5 sm:p-2 flex items-start gap-2.5 transition-colors cursor-pointer select-none',
                                isSelected && 'bg-muted-foreground/70',
                                isSuggested && !isSelected && 'bg-amber-50/40',
                                'hover:bg-muted',
                              )}
                            >
                              <div className="pt-0.5 flex items-start gap-0.5">
                                <Checkbox
                                  id={`check-lanc-${lanc.id}`}
                                  checked={isSelected}
                                  onCheckedChange={() => toggleSelectLancamento(lanc.id)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`Selecionar lançamento ${lanc.descricao || lanc.documento || lanc.id}`}
                                  className="data-[state=checked]:bg-primary data-[state=checked]:border-primary h-4 w-4"
                                />
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenEditSistema(lanc)
                                  }}
                                  disabled={lanc.conciliado === true}
                                  title={
                                    lanc.conciliado === true
                                      ? 'Desconcilie o lançamento antes de editar.'
                                      : 'Editar lançamento'
                                  }
                                  aria-label={`Editar lançamento ${lanc.descricao || lanc.documento || lanc.id}`}
                                  className="h-7 w-7 p-0 shrink-0 text-muted-foreground hover:text-primary hover:bg-muted-foreground disabled:opacity-40 disabled:pointer-events-none"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </Button>
                              </div>

                              <div className="flex-1 min-w-0 space-y-0.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-xs sm:text-sm text-foreground truncate">
                                    {lanc.descricao || lanc.documento || 'Sem descrição'}
                                  </span>
                                  <span
                                    className={cn(
                                      'font-bold text-xs sm:text-sm shrink-0',
                                      isCredito ? 'text-emerald-700' : 'text-rose-700',
                                    )}
                                  >
                                    {isCredito ? '+' : '-'} {formatCurrency(lanc.valor)}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-muted-foreground">
                                  <span>{formatDate(displayDate)}</span>
                                  {lanc.favorecido_nome && (
                                    <>
                                      <span className="text-muted-foreground">•</span>
                                      <span
                                        className="truncate max-w-[180px] sm:max-w-[200px]"
                                        title={lanc.favorecido_nome}
                                      >
                                        {lanc.favorecido_nome}
                                      </span>
                                    </>
                                  )}
                                  {lanc.documento && (
                                    <>
                                      <span className="text-muted-foreground">•</span>
                                      <span className="font-mono text-[10px] sm:text-[11px]">
                                        Doc: {lanc.documento}
                                      </span>
                                    </>
                                  )}
                                  <span className="text-muted-foreground">•</span>
                                  <Badge
                                    variant="outline"
                                    className={cn(
                                      'text-[9px] sm:text-[10px] px-1 sm:px-1.5 py-0 h-4 border-none font-semibold',
                                      isCredito
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-rose-100 text-rose-800',
                                    )}
                                  >
                                    {lanc.tipo}
                                  </Badge>
                                </div>
                                {isSuggested && (
                                  <div className="pt-0.5 flex items-center gap-1.5 text-[10px] sm:text-[11px] text-primary font-medium">
                                    <Sparkles className="w-3 h-3 shrink-0" />
                                    <span>
                                      {pair?.isGroup
                                        ? `Sugestão de grupo (${pair.memberCount || pair.lancamentoIds?.length || 0} itens)`
                                        : pair?.exactMatch
                                          ? 'Sugestão: correspondência exata de valor e data'
                                          : `Sugestão aproximada (${pair?.daysDiff}d de diferença)`}
                                    </span>
                                  </div>
                                )}{' '}
                              </div>
                            </div>
                          )
                        }

                        // Grupo multi-membro (isGroup)
                        const memberIds = item.members.map((m) => m.id)
                        const allSelected = memberIds.every((id) => selectedLancamentoIds.has(id))
                        const someSelected =
                          memberIds.some((id) => selectedLancamentoIds.has(id)) && !allSelected
                        const isExpanded = expandedSistemaGroupIds.has(item.groupId)
                        const groupSuggestedPair = item.members
                          .map((m) => suggestedPairsByLancamento.get(m.id))
                          .find((p) => Boolean(p))
                        const isGroupSuggested = Boolean(groupSuggestedPair)
                        const isGroupCredito = item.allCredito
                        const groupDescricao =
                          item.principal.descricao || item.principal.documento || 'Lote liquidado'

                        return (
                          <div
                            key={`group-${item.groupId}`}
                            onClick={() => toggleSelectSistemaGroup(memberIds)}
                            className={cn(
                              'p-1.5 sm:p-2 border-b border-border transition-all cursor-pointer select-none bg-white hover:bg-muted',
                              allSelected && 'bg-muted-foreground/70',
                              someSelected && 'bg-muted-foreground/30',
                              isGroupSuggested && !allSelected && !someSelected && 'bg-amber-50/40',
                            )}
                          >
                            {/* Linha principal do Grupo */}
                            <div className="flex items-start gap-2.5">
                              {/* Checkbox com área de toque mínima de 44px */}
                              <div
                                className="shrink-0 -m-2 p-2 flex items-center justify-center min-w-[44px] min-h-[44px]"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <Checkbox
                                  id={`check-group-${item.groupId}`}
                                  checked={
                                    allSelected ? true : someSelected ? 'indeterminate' : false
                                  }
                                  onCheckedChange={() => toggleSelectSistemaGroup(memberIds)}
                                  aria-label={`Selecionar grupo com ${item.members.length} itens — ${groupDescricao}`}
                                  className="data-[state=checked]:bg-primary data-[state=checked]:border-primary h-4 w-4"
                                />
                              </div>

                              <div className="flex-1 min-w-0 space-y-0.5">
                                {/* Título com botão expansível */}
                                <div className="flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      toggleSistemaGroupExpanded(item.groupId)
                                    }}
                                    aria-expanded={isExpanded}
                                    aria-label={`${isExpanded ? 'Recolher' : 'Expandir'} grupo com ${item.members.length} itens`}
                                    className="flex items-center gap-1.5 text-left min-w-0 hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded min-h-[32px] -my-1 py-1"
                                  >
                                    <span
                                      className="font-semibold text-xs sm:text-sm text-foreground truncate block"
                                      title={groupDescricao}
                                    >
                                      {groupDescricao}
                                    </span>
                                    <span className="text-[10px] font-semibold text-primary bg-muted-foreground px-1 py-0 rounded shrink-0">
                                      {item.members.length} itens
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                                    )}
                                  </button>

                                  <span
                                    className={cn(
                                      'font-bold text-xs sm:text-sm shrink-0 tabular-nums',
                                      item.totalValor >= 0 ? 'text-emerald-700' : 'text-rose-700',
                                    )}
                                  >
                                    {item.totalValor >= 0 ? '+' : '-'}{' '}
                                    {formatCurrency(item.totalValor)}
                                  </span>
                                </div>

                                {/* Metadados do Grupo */}
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-muted-foreground">
                                  <span>{formatDate(item.anchorDate)}</span>
                                  {item.principal.favorecido_nome && (
                                    <>
                                      <span className="text-muted-foreground">•</span>
                                      <span
                                        className="truncate max-w-[180px] sm:max-w-[200px]"
                                        title={item.principal.favorecido_nome}
                                      >
                                        {item.principal.favorecido_nome}
                                      </span>
                                    </>
                                  )}
                                  <span className="text-muted-foreground">•</span>
                                  <Badge
                                    variant="outline"
                                    className="text-[9px] sm:text-[10px] px-1 sm:px-1.5 py-0 h-4 border-amber-300 bg-amber-50 text-amber-800 font-semibold"
                                  >
                                    Lote agrupado
                                  </Badge>
                                </div>

                                {isGroupSuggested && (
                                  <div className="pt-0.5 flex items-center gap-1.5 text-[10px] sm:text-[11px] text-primary font-medium">
                                    <Sparkles className="w-3 h-3 shrink-0" />
                                    <span>
                                      {groupSuggestedPair?.isGroup
                                        ? `Sugestão de grupo (${item.members.length} itens)`
                                        : groupSuggestedPair?.exactMatch
                                          ? `Sugestão de grupo (${item.members.length} itens): total ${formatCurrency(item.totalValor)}`
                                          : `Sugestão de grupo aproximada (${item.members.length} itens)`}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Membros expandidos */}
                            {isExpanded && (
                              <div className="mt-2 pt-2 border-t border-border pl-6 pr-1 space-y-1 animate-in fade-in slide-in-from-top-1 duration-150">
                                <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider block">
                                  Lançamentos do lote ({item.members.length}):
                                </span>
                                <div className="space-y-1">
                                  {item.members.map((member) => {
                                    const memberCredito = member.tipo === 'Credito'
                                    const memberDate = member.data_liquidacao || member.data
                                    const memberSelected = selectedLancamentoIds.has(member.id)
                                    const isAjuste =
                                      typeof member.tipo_origem === 'string' &&
                                      member.tipo_origem.trim().toLowerCase() ===
                                        'ajuste_liquidacao'

                                    return (
                                      <div
                                        key={member.id}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          toggleSelectLancamento(member.id)
                                        }}
                                        className={cn(
                                          'flex items-center justify-between gap-2 py-1 px-1.5 rounded text-[11px] text-foreground hover:bg-muted transition-colors cursor-pointer',
                                          memberSelected && 'bg-muted-foreground',
                                        )}
                                      >
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <Checkbox
                                            id={`check-member-${member.id}`}
                                            checked={memberSelected}
                                            onCheckedChange={() =>
                                              toggleSelectLancamento(member.id)
                                            }
                                            onClick={(e) => e.stopPropagation()}
                                            aria-label={`Selecionar membro ${member.descricao || member.id}`}
                                            className="data-[state=checked]:bg-primary data-[state=checked]:border-primary h-3.5 w-3.5 shrink-0"
                                          />
                                          <FileText className="w-3 h-3 text-muted-foreground shrink-0" />
                                          <span
                                            className="truncate font-medium text-foreground"
                                            title={
                                              member.descricao ||
                                              member.documento ||
                                              'Sem descrição'
                                            }
                                          >
                                            {member.descricao ||
                                              member.documento ||
                                              'Sem descrição'}
                                          </span>
                                          {member.documento && (
                                            <span className="text-muted-foreground font-mono text-[10px] shrink-0">
                                              Doc: {member.documento}
                                            </span>
                                          )}
                                          {memberDate && (
                                            <span className="text-muted-foreground text-[10px] shrink-0">
                                              ({formatDate(memberDate)})
                                            </span>
                                          )}
                                          {isAjuste && (
                                            <Badge
                                              variant="outline"
                                              className="text-[9px] px-1 py-0 h-3.5 border-border text-muted-foreground bg-muted"
                                            >
                                              Ajuste
                                            </Badge>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <span
                                            className={cn(
                                              'font-semibold tabular-nums text-[11px]',
                                              memberCredito ? 'text-emerald-700' : 'text-rose-700',
                                            )}
                                          >
                                            {memberCredito ? '+' : '-'}{' '}
                                            {formatCurrency(
                                              member.valor_liquidacao !== undefined &&
                                                member.valor_liquidacao !== null
                                                ? member.valor_liquidacao
                                                : member.valor,
                                            )}
                                          </span>

                                          <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={(e) => {
                                              e.stopPropagation()
                                              handleOpenEditSistema(member)
                                            }}
                                            disabled={member.conciliado === true}
                                            title={
                                              member.conciliado === true
                                                ? 'Desconcilie o lançamento antes de editar.'
                                                : 'Editar lançamento'
                                            }
                                            aria-label={`Editar lançamento ${member.descricao || member.id}`}
                                            className="h-6 w-6 p-0 text-muted-foreground hover:text-primary hover:bg-muted-foreground"
                                          >
                                            <Pencil className="w-3 h-3" />
                                          </Button>
                                        </div>
                                      </div>
                                    )
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* ================= PAINEL DIREITO: EXTRATO ================= */}
              <Card className="border-border bg-white shadow-2xs flex flex-col">
                <CardHeader className="p-3 sm:p-3.5 border-b border-border">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                      <Building2 className="w-4 h-4 text-primary" />
                      Extrato Bancário
                    </CardTitle>

                    {/* Abas explícitas: Pendentes e Conciliados */}
                    <div
                      role="tablist"
                      aria-label="Status do extrato"
                      className="inline-flex rounded-lg border border-border bg-muted p-1 gap-1"
                    >
                      <button
                        type="button"
                        role="tab"
                        id="tab-pendentes"
                        aria-selected={extratoStatus === 'pendente'}
                        aria-controls="panel-extrato"
                        onClick={() => setExtratoStatus('pendente')}
                        disabled={isControlsDisabled}
                        className={cn(
                          'px-4 py-2 min-h-[44px] text-xs font-semibold rounded-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                          extratoStatus === 'pendente'
                            ? 'bg-white text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        Pendentes
                      </button>
                      <button
                        type="button"
                        role="tab"
                        id="tab-conciliados"
                        aria-selected={false}
                        aria-controls="panel-extrato"
                        onClick={() => setExtratoStatus('conciliado')}
                        disabled={isControlsDisabled}
                        className="px-4 py-2 min-h-[44px] text-xs font-semibold rounded-md transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 text-muted-foreground hover:text-foreground"
                      >
                        Conciliados
                      </button>
                    </div>
                  </div>

                  {/* Linha de resumo: Quantidade e totais de Entrada / Saída */}
                  <div
                    className={cn(
                      'flex flex-wrap items-center gap-x-4 gap-y-1 text-xs pt-1 transition-colors',
                      divergenciaSelecionados
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-muted-foreground',
                    )}
                  >
                    <span>
                      <strong>{resumoExtrato.qtd}</strong>{' '}
                      {resumoExtrato.qtd === 1 ? 'item' : 'itens'}
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-300 dark:text-amber-600'
                          : 'text-muted-foreground'
                      }
                    >
                      •
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : 'text-emerald-700 font-medium'
                      }
                    >
                      Entradas: {formatCurrency(resumoExtrato.entradas)}
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-300 dark:text-amber-600'
                          : 'text-muted-foreground'
                      }
                    >
                      •
                    </span>
                    <span
                      className={
                        divergenciaSelecionados
                          ? 'text-amber-700 dark:text-amber-400 font-medium'
                          : 'text-rose-700 font-medium'
                      }
                    >
                      Saídas: {formatCurrency(resumoExtrato.saidas)}
                    </span>
                    {divergenciaSelecionados && (
                      <>
                        <span className="text-amber-300 dark:text-amber-600">•</span>
                        <Badge
                          variant="outline"
                          className="border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700 text-[11px] px-1.5 py-0 h-5 font-semibold gap-1"
                        >
                          <AlertCircle className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>Valores divergentes</span>
                        </Badge>
                      </>
                    )}
                  </div>

                  {/* Barra de ações e seleção do Extrato */}
                  <div className="pt-2.5 border-t border-border mt-2 flex flex-wrap items-center justify-between gap-2">
                    {/* Selecionar todos com label visível */}
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="check-select-all-movimentos"
                        checked={
                          allMovimentosSelected
                            ? true
                            : someMovimentosSelected
                              ? 'indeterminate'
                              : false
                        }
                        onCheckedChange={handleToggleSelectAllMovimentos}
                        disabled={movimentos.length === 0 || isControlsDisabled}
                        aria-label="Selecionar todos os movimentos"
                        className="data-[state=checked]:bg-primary data-[state=checked]:border-primary h-4 w-4"
                      />
                      <Label
                        htmlFor="check-select-all-movimentos"
                        className="text-xs font-medium text-foreground cursor-pointer select-none"
                      >
                        Selecionar todos
                        {selectedMovimentoIds.size > 0 && (
                          <span className="text-muted-foreground font-normal ml-1">
                            ({selectedMovimentoIds.size} de {movimentos.length})
                          </span>
                        )}
                      </Label>
                    </div>

                    {/* Ações contextuais por aba */}
                    <div className="flex flex-wrap items-center gap-2">
                      {extratoStatus === 'pendente' && (
                        <>
                          {/* Descartar selecionados */}
                          {selectedMovimentoIds.size > 0 && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={handleOpenDiscardSelected}
                              disabled={isControlsDisabled}
                              className="h-9 min-h-[44px] text-xs font-semibold text-[#DC2626] hover:text-[#B91C1C] hover:bg-red-50 border-border gap-1.5 focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                            >
                              {removingMovimentos ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  Removendo...
                                </>
                              ) : (
                                <>
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Remover selecionados ({selectedMovimentoIds.size})
                                </>
                              )}
                            </Button>
                          )}

                          {/* Descartar todos */}
                          {movimentos.length > 0 && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={handleOpenDiscardAll}
                              disabled={isControlsDisabled}
                              className="h-9 min-h-[44px] text-xs font-semibold text-muted-foreground hover:text-[#DC2626] hover:bg-red-50 gap-1.5 focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Remover todos
                            </Button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent id="panel-extrato" className="p-0 flex-1 flex flex-col">
                  {loadingData ? (
                    <div className="p-2.5 sm:p-3 space-y-2">
                      {[1, 2, 3, 4, 5, 6].map((i) => (
                        <div
                          key={i}
                          className="flex items-center gap-2.5 p-1.5 sm:p-2 border border-border rounded-lg"
                        >
                          <Skeleton className="w-4 h-4 rounded shrink-0" />
                          <div className="flex-1 space-y-1 min-w-0">
                            <Skeleton className="h-3.5 w-3/4" />
                            <Skeleton className="h-3 w-1/2" />
                          </div>
                          <Skeleton className="h-4 w-16 shrink-0" />
                        </div>
                      ))}
                    </div>
                  ) : movimentos.length === 0 ? (
                    <div className="p-12 text-center text-muted-foreground my-auto">
                      <CheckCircle2 className="w-10 h-10 text-[#A8A29E] mx-auto mb-2 stroke-[1.5]" />
                      <p className="text-sm font-medium text-foreground">
                        Nenhum movimento de extrato no período
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Não há movimentos pendentes de conciliação para esta conta no período.
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-border overflow-y-auto max-h-[75vh]">
                      {[...movimentos].sort(compareValorAbsCrescente).map((mov) => {
                        const isSelected = selectedMovimentoIds.has(mov.id)
                        const pair = suggestedPairsByMovimento.get(mov.id)
                        const isSuggested = Boolean(pair)
                        const isCredito = mov.tipo === 'Credito'
                        const isConciliado = Boolean(mov.conciliado_com || mov.conciliado_recebivel)
                        const isProcessingThis = creatingLancamentoId === mov.id
                        const isDiscarded =
                          String(mov.status || '').toLowerCase() === 'descartado' ||
                          String(mov.status || '').toLowerCase() === 'descarte'
                        const canCreateLancamento = !isConciliado && !isDiscarded

                        return (
                          <div
                            key={mov.id}
                            draggable={canCreateLancamento && !isProcessingThis}
                            onDragStart={(e) => {
                              e.dataTransfer.setData('application/x-movimento-id', mov.id)
                              e.dataTransfer.setData('text/plain', mov.id)
                              e.dataTransfer.effectAllowed = 'copy'
                            }}
                            onClick={() => toggleSelectMovimento(mov.id)}
                            className={cn(
                              'p-1.5 sm:p-2 flex items-start gap-2.5 transition-colors cursor-pointer select-none',
                              isSelected && 'bg-muted-foreground/70',
                              isSuggested && !isSelected && 'bg-amber-50/40',
                              isProcessingThis && 'opacity-60 pointer-events-none bg-muted',
                              'hover:bg-muted',
                            )}
                          >
                            {/* Checkbox de seleção ou spinner de processamento */}
                            <div className="pt-0.5">
                              {isProcessingThis ? (
                                <Loader2 className="h-4 w-4 text-primary animate-spin" />
                              ) : (
                                <Checkbox
                                  id={`check-mov-${mov.id}`}
                                  checked={isSelected}
                                  onCheckedChange={() => toggleSelectMovimento(mov.id)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={`Selecionar movimento ${mov.descricao || mov.id}`}
                                  className="data-[state=checked]:bg-primary data-[state=checked]:border-primary h-4 w-4"
                                />
                              )}
                            </div>

                            <div className="flex-1 min-w-0 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-xs sm:text-sm text-foreground truncate">
                                  {mov.descricao || 'Movimento bancário'}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={cn(
                                      'font-bold text-xs sm:text-sm',
                                      isCredito ? 'text-emerald-700' : 'text-rose-700',
                                    )}
                                  >
                                    {isCredito ? '+' : '-'} {formatCurrency(mov.valor)}
                                  </span>

                                  {/* Menu de ações do movimento (Criar lançamento / Descartar) */}
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        aria-label="Ações do movimento"
                                        disabled={isProcessingThis || isControlsDisabled}
                                        onClick={(e) => e.stopPropagation()}
                                        className="h-7 w-7 min-h-[28px] min-w-[28px] text-muted-foreground hover:text-foreground hover:bg-muted"
                                      >
                                        <MoreVertical className="w-3.5 h-3.5" />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent
                                      align="end"
                                      onClick={(e) => e.stopPropagation()}
                                      className="w-48 bg-white border border-border"
                                    >
                                      <DropdownMenuItem
                                        disabled={!canCreateLancamento || isControlsDisabled}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleOpenNovoLancamento(mov)
                                        }}
                                        className="text-xs font-medium cursor-pointer flex items-center gap-2 py-2 text-foreground hover:bg-muted"
                                      >
                                        <PlusCircle className="w-4 h-4 text-primary" />
                                        <span>Criar lançamento</span>
                                      </DropdownMenuItem>
                                      <DropdownMenuItem
                                        disabled={isConciliado || isControlsDisabled}
                                        onClick={(e) => {
                                          e.stopPropagation()
                                          handleOpenDiscardSingle(mov.id)
                                        }}
                                        className="text-xs font-medium cursor-pointer flex items-center gap-2 py-2 text-[#DC2626] hover:bg-red-50 focus:text-[#DC2626]"
                                      >
                                        <Trash2 className="w-4 h-4 text-[#DC2626]" />
                                        <span>Descartar</span>
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-muted-foreground">
                                <span>{formatDate(mov.data)}</span>
                                {mov.num_documento && (
                                  <>
                                    <span className="text-muted-foreground">•</span>
                                    <span className="font-mono text-[10px] sm:text-[11px]">
                                      Doc: {mov.num_documento}
                                    </span>
                                  </>
                                )}
                                <span className="text-muted-foreground">•</span>
                                <Badge
                                  variant="outline"
                                  className={cn(
                                    'text-[9px] sm:text-[10px] px-1 sm:px-1.5 py-0 h-4 border-none font-semibold',
                                    isCredito
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-rose-100 text-rose-800',
                                  )}
                                >
                                  {mov.tipo}
                                </Badge>
                                {mov.origem && (
                                  <>
                                    <span className="text-muted-foreground">•</span>
                                    <span className="text-[9px] sm:text-[10px] text-[#A8A29E] uppercase font-mono">
                                      {mov.origem}
                                    </span>
                                  </>
                                )}
                              </div>

                              {/* No modo pendentes: indicador de sugestão */}
                              {isSuggested && (
                                <div className="pt-0.5 flex items-center gap-1.5 text-[10px] sm:text-[11px] text-primary font-medium">
                                  <Sparkles className="w-3 h-3 shrink-0" />
                                  <span>
                                    {pair?.isGroup
                                      ? pair.exactMatch
                                        ? `Sugestão de grupo (${pair.memberCount || pair.lancamentoIds?.length || 0} itens): total ${formatCurrency(pair.totalValor || mov.valor)}`
                                        : `Sugestão de grupo aproximada (${pair.memberCount || pair.lancamentoIds?.length || 0} itens, ${pair.daysDiff}d de diferença)`
                                      : pair?.exactMatch
                                        ? 'Sugestão: correspondência exata de valor e data'
                                        : `Sugestão aproximada (${pair?.daysDiff}d de diferença)`}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </>
      )}

      {/* Modal de Confirmação: Desconciliar Todos */}
      <Dialog
        open={confirmDesconciliarTodosOpen}
        onOpenChange={(open) => {
          if (!batchUnreconciling) setConfirmDesconciliarTodosOpen(open)
        }}
      >
        <DialogContent className="max-w-md bg-white border border-border p-6">
          <DialogHeader className="pb-3 border-b border-border">
            <DialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-[#DC2626]" />
              Confirmar desconciliação
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              Deseja desconciliar todos os movimentos desta lista?
            </DialogDescription>
          </DialogHeader>

          <p className="text-xs text-muted-foreground py-2">
            Os {movimentos.length} movimentos voltarão para a aba de Pendentes e seus lançamentos
            vinculados reaparecerão nos Movimentos do Sistema.
          </p>

          <DialogFooter className="pt-3 border-t border-border flex flex-col sm:flex-row items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={batchUnreconciling}
              onClick={() => setConfirmDesconciliarTodosOpen(false)}
              className="w-full sm:w-auto h-11 min-h-[44px] text-xs font-semibold border-border text-muted-foreground hover:text-foreground"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleDesconciliarTodosConfirmado}
              disabled={batchUnreconciling}
              className="w-full sm:w-auto h-11 min-h-[44px] text-xs font-bold bg-[#DC2626] hover:bg-[#B91C1C] text-white gap-2 shadow-xs focus-visible:ring-2 focus-visible:ring-[#DC2626]"
            >
              {batchUnreconciling ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Desconciliando...
                </>
              ) : (
                'Desconciliar todos'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Confirmação: Descarte / Remoção de movimentos */}
      <Dialog
        open={confirmDiscardDialog.open}
        onOpenChange={(open) => {
          if (!removingMovimentos) {
            setConfirmDiscardDialog((prev) => ({ ...prev, open }))
          }
        }}
      >
        <DialogContent className="max-w-md bg-white border border-border p-6">
          <DialogHeader className="pb-3 border-b border-border">
            <DialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-[#DC2626]" />
              Confirmar remoção
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              {confirmDiscardDialog.mode === 'single' &&
                'Deseja remover este movimento do extrato?'}
              {confirmDiscardDialog.mode === 'selected' &&
                `Deseja remover ${confirmDiscardDialog.count || 0} movimentos do extrato?`}
              {confirmDiscardDialog.mode === 'all' &&
                'Deseja remover todos os movimentos desta lista?'}
            </DialogDescription>
          </DialogHeader>

          <p className="text-xs text-muted-foreground py-2">
            Esta ação excluirá os registros do extrato bancário importado. Lançamentos do sistema
            não serão afetados.
          </p>

          <DialogFooter className="pt-3 border-t border-border flex flex-col sm:flex-row items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={removingMovimentos}
              onClick={() => setConfirmDiscardDialog((prev) => ({ ...prev, open: false }))}
              className="w-full sm:w-auto h-11 min-h-[44px] text-xs font-semibold border-border text-muted-foreground hover:text-foreground"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleConfirmDiscard}
              disabled={removingMovimentos}
              className="w-full sm:w-auto h-11 min-h-[44px] text-xs font-bold bg-[#DC2626] hover:bg-[#B91C1C] text-white gap-2 shadow-xs focus-visible:ring-2 focus-visible:ring-[#DC2626]"
            >
              {removingMovimentos ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Removendo...
                </>
              ) : (
                'Remover'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de Importação de Extrato Bancário */}
      <Dialog
        open={importModalOpen}
        onOpenChange={(open) => {
          if (importingExtrato || parsingExtrato) return
          if (!open) {
            setImportModalOpen(false)
            resetModalState()
          } else {
            setImportModalOpen(true)
          }
        }}
      >
        <DialogContent className="max-w-2xl bg-white border border-border max-h-[90vh] flex flex-col p-6">
          <DialogHeader className="pb-3 border-b border-border">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
                  <Upload className="w-5 h-5 text-primary" />
                  Importar Extrato Bancário
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  Conta destino:{' '}
                  <strong className="text-foreground">
                    {contas.find((c) => c.id === selectedContaId)?.nome || 'Conta selecionada'}
                  </strong>
                </DialogDescription>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadTemplate}
                disabled={importingExtrato || parsingExtrato}
                className="h-9 min-h-[36px] text-xs font-medium border-border bg-white text-foreground hover:bg-muted gap-1.5 shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-primary" />
                Baixar modelo CSV
              </Button>
            </div>
          </DialogHeader>

          <div className="space-y-4 py-3 flex-1 overflow-y-auto">
            {/* Input de arquivo oculto */}
            <input
              type="file"
              ref={extratoFileInputRef}
              accept=".ofx, .csv, .xlsx, .xls"
              className="hidden"
              disabled={importingExtrato || parsingExtrato}
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) {
                  handleFileSelection(file)
                }
              }}
            />

            {/* Dropzone */}
            {!extratoFile ? (
              <div
                role="button"
                tabIndex={0}
                aria-label="Selecionar extrato bancário"
                onClick={() => {
                  if (!importingExtrato && !parsingExtrato) {
                    extratoFileInputRef.current?.click()
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    if (!importingExtrato && !parsingExtrato) {
                      extratoFileInputRef.current?.click()
                    }
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault()
                  if (!importingExtrato && !parsingExtrato) {
                    setIsDraggingExtrato(true)
                  }
                }}
                onDragLeave={() => setIsDraggingExtrato(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setIsDraggingExtrato(false)
                  if (importingExtrato || parsingExtrato) return
                  const file = e.dataTransfer.files?.[0]
                  if (file) {
                    handleFileSelection(file)
                  }
                }}
                className={cn(
                  'border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all flex flex-col items-center justify-center min-h-[160px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB]',
                  isDraggingExtrato
                    ? 'border-[#2563EB] bg-[#EFF6FF]'
                    : 'border-border bg-muted hover:bg-[#EFF6FF]/40 hover:border-[#2563EB]',
                  parsingExtrato && 'pointer-events-none opacity-80',
                )}
              >
                {parsingExtrato ? (
                  <>
                    <Loader2 className="w-10 h-10 text-[#2563EB] animate-spin mb-2" />
                    <p className="text-sm font-semibold text-foreground">Lendo extrato...</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Identificando colunas e linhas
                    </p>
                  </>
                ) : (
                  <>
                    <FileSpreadsheet className="w-10 h-10 text-[#A8A29E] mb-2" />
                    <p className="text-sm font-semibold text-foreground">
                      Arraste o extrato aqui ou clique para selecionar
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Formatos aceitos: OFX, CSV, XLSX
                    </p>
                  </>
                )}
              </div>
            ) : (
              /* Arquivo Selecionado e Preview */
              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-[#2563EB]/20 flex items-center justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <CheckCircle2 className="w-5 h-5 text-[#2563EB] shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-foreground block truncate">
                        {extratoFile.fileName}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        Formato: <strong className="font-semibold">{extratoFile.origem}</strong> •{' '}
                        {extratoFile.movements.length} movimentos identificados
                        {extratoFile.ofxIdentificador?.acctId
                          ? ` • conta no arquivo: ${extratoFile.ofxIdentificador.acctId}`
                          : ''}
                        {extratoFile.ifoodCsv ? ' • CSV iFood (conta virtual)' : ''}
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={importingExtrato}
                    onClick={() => {
                      setExtratoFile(null)
                      if (extratoFileInputRef.current) extratoFileInputRef.current.value = ''
                    }}
                    className="text-xs text-[#DC2626] hover:bg-white min-h-[36px]"
                  >
                    Trocar arquivo
                  </Button>
                </div>

                {/* Resumo e Totalizador de movimentos lidos */}
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-foreground uppercase tracking-wider">
                    Pré-visualização (primeiros 10)
                  </span>
                  <Badge
                    variant="outline"
                    className="bg-[#F0F7E8] text-[#15803D] border-[#15803D]/30 font-semibold text-xs"
                  >
                    {extratoFile.movements.length} movimentos lidos
                  </Badge>
                </div>

                {/* Tabela de Preview */}
                <div className="overflow-x-auto border border-border rounded-lg max-h-[260px] overflow-y-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-muted border-b border-border font-bold text-muted-foreground sticky top-0 z-10">
                      <tr>
                        <th className="p-2 w-10">#</th>
                        <th className="p-2 w-24">Data</th>
                        <th className="p-2 w-28">Valor</th>
                        <th className="p-2 w-20">Tipo</th>
                        <th className="p-2">Descrição</th>
                        <th className="p-2 w-28">Documento</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {extratoFile.movements.slice(0, 10).map((m, idx) => (
                        <tr key={idx} className="hover:bg-muted">
                          <td className="p-2 font-mono text-muted-foreground">{idx + 1}</td>
                          <td className="p-2 font-mono text-foreground">
                            {formatDate(m.data ?? '')}
                          </td>
                          <td
                            className={cn(
                              'p-2 font-mono font-semibold',
                              m.tipo === 'Credito' ? 'text-[#15803D]' : 'text-[#DC2626]',
                            )}
                          >
                            {m.valor.toLocaleString('pt-BR', {
                              style: 'currency',
                              currency: 'BRL',
                            })}
                          </td>
                          <td className="p-2">
                            {m.tipo === 'Credito' ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#F0F7E8] text-[#15803D]">
                                Crédito
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[#FEE2E2] text-[#DC2626]">
                                Débito
                              </span>
                            )}
                          </td>
                          <td
                            className="p-2 text-foreground max-w-[200px] truncate"
                            title={m.descricao}
                          >
                            {m.descricao || '—'}
                          </td>
                          <td className="p-2 font-mono text-muted-foreground truncate max-w-[120px]">
                            {m.num_documento || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Erros de parse coletados */}
                {extratoFile.errors.length > 0 && (
                  <div className="p-3 bg-muted-foreground rounded-lg border border-border text-xs text-primary space-y-1">
                    <span className="font-bold block">
                      Linhas com erro na leitura ({extratoFile.errors.length}):
                    </span>
                    <ul className="list-disc list-inside space-y-0.5 max-h-20 overflow-y-auto">
                      {extratoFile.errors.slice(0, 5).map((e, i) => (
                        <li key={i}>
                          Linha {e.rowIndex}: {e.reason}
                        </li>
                      ))}
                      {extratoFile.errors.length > 5 && (
                        <li className="font-semibold italic">
                          ... e mais {extratoFile.errors.length - 5} linha(s) ignoradas.
                        </li>
                      )}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Mensagem inline de formato inválido */}
            {extratoFormatError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>{extratoFormatError}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Limpar mensagem de erro"
                  onClick={() => setExtratoFormatError(null)}
                  className="h-6 w-6 text-red-600 hover:text-red-900"
                >
                  <X className="w-3.5 h-3.5" />
                </Button>
              </div>
            )}
          </div>

          <DialogFooter className="pt-3 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={importingExtrato}
              onClick={() => {
                setImportModalOpen(false)
                resetModalState()
              }}
              className="w-full sm:w-auto h-11 min-h-[44px] text-xs font-semibold border-border text-muted-foreground hover:text-foreground"
            >
              Cancelar
            </Button>

            <Button
              type="button"
              onClick={runImport}
              disabled={
                !extratoFile ||
                extratoFile.movements.length === 0 ||
                importingExtrato ||
                parsingExtrato
              }
              className="w-full sm:w-auto bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold h-11 px-6 shadow-sm text-xs min-h-[44px] focus-visible:ring-2 focus-visible:ring-[#2563EB] disabled:opacity-50"
            >
              {importingExtrato ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> Importando...
                </span>
              ) : (
                <span className="flex items-center gap-2">
                  <FileUp className="w-4 h-4" />
                  Importar {extratoFile ? extratoFile.movements.length : 0} movimentos
                </span>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Nota com link para /erros-importacao após importação que teve erros */}
      {importSummaryErrors !== null && importSummaryErrors > 0 && (
        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-in fade-in duration-200">
          <div className="flex items-center gap-2 text-xs">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              A importação teve <strong>{importSummaryErrors}</strong> movimento(s) com erro.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/importar?tab=nao-importados"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2563EB] hover:underline min-h-[36px] px-2 py-1"
            >
              Ver em Não Importados <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Dispensar aviso de erros"
              onClick={() => setImportSummaryErrors(null)}
              className="h-7 w-7 text-amber-700 hover:text-amber-900 min-h-[36px] min-w-[36px]"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Modal: Novo Lançamento Conciliado a partir do Extrato */}
      <Dialog
        open={novoLancamentoModalOpen}
        onOpenChange={(open) => {
          if (novoLancamentoSubmitting) return
          if (!open) {
            resetNovoLancamentoForm()
          }
          setNovoLancamentoModalOpen(open)
        }}
      >
        <DialogContent className="sm:max-w-xl bg-white p-6 rounded-xl shadow-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
              <PlusCircle className="w-5 h-5 text-primary" />
              Novo lançamento
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Revise e ajuste os dados do movimento do extrato antes de criar e conciliar o
              lançamento.
            </DialogDescription>
          </DialogHeader>

          {/* Contexto: Conta bancária de liquidação (somente leitura) */}
          <div className="rounded-lg bg-muted border border-border p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-muted-foreground block text-[11px]">
                Conta bancária do movimento:
              </span>
              <span className="font-semibold text-foreground">
                {novoLancamentoContaBancariaNome ||
                  contas.find((c) => c.id === selectedContaId)?.nome ||
                  'Conta bancária selecionada'}
              </span>
            </div>
            <Badge
              variant="outline"
              className={cn(
                'text-[11px] px-2 py-0.5 border-none font-semibold',
                novoLancamentoNatureza === 'Credito'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800',
              )}
            >
              {novoLancamentoNatureza === 'Credito' ? 'Entrada (Crédito)' : 'Saída (Débito)'}
            </Badge>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              handleConfirmarNovoLancamento()
            }}
            className="space-y-4 pt-2"
          >
            {/* Linha 1: Valor (R$) */}
            <div className="space-y-1.5">
              <Label htmlFor="novo-lanc-valor" className="text-xs font-semibold text-foreground">
                Valor (R$) <span className="text-[#DC2626]">*</span>
              </Label>
              <Input
                id="novo-lanc-valor"
                type="text"
                inputMode="numeric"
                placeholder="0,00"
                value={novoLancamentoValor}
                onChange={(e) => {
                  const masked = digitsToCurrencyString(e.target.value)
                  setNovoLancamentoValor(masked)
                  if (novoLancamentoErrors.valor) {
                    setNovoLancamentoErrors((prev) => {
                      const next = { ...prev }
                      delete next.valor
                      return next
                    })
                  }
                }}
                disabled={novoLancamentoSubmitting}
                className={cn(
                  'h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring',
                  novoLancamentoErrors.valor && 'border-red-500 focus-visible:ring-red-500',
                )}
              />
              {novoLancamentoErrors.valor && (
                <p className="text-[11px] text-red-600 font-medium">{novoLancamentoErrors.valor}</p>
              )}
            </div>

            {/* Linha 2: Data Pagamento e Data Competência lado a lado */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Data Pagamento */}
              <div className="space-y-1.5">
                <Label htmlFor="novo-lanc-data" className="text-xs font-semibold text-foreground">
                  Data Pagamento <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="novo-lanc-data"
                  type="date"
                  value={novoLancamentoData}
                  onChange={(e) => {
                    setNovoLancamentoData(e.target.value)
                    if (novoLancamentoErrors.data) {
                      setNovoLancamentoErrors((prev) => {
                        const next = { ...prev }
                        delete next.data
                        return next
                      })
                    }
                  }}
                  disabled={novoLancamentoSubmitting}
                  className={cn(
                    'h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring',
                    novoLancamentoErrors.data && 'border-red-500 focus-visible:ring-red-500',
                  )}
                />
                {novoLancamentoErrors.data && (
                  <p className="text-[11px] text-red-600 font-medium">
                    {novoLancamentoErrors.data}
                  </p>
                )}
              </div>

              {/* Data Competência */}
              <div className="space-y-1.5">
                <Label
                  htmlFor="novo-lanc-data-competencia"
                  className="text-xs font-semibold text-foreground"
                >
                  Data Competência
                </Label>
                <Input
                  id="novo-lanc-data-competencia"
                  type="date"
                  value={novoLancamentoDataCompetencia}
                  onChange={(e) => {
                    setNovoLancamentoDataCompetencia(e.target.value)
                  }}
                  disabled={novoLancamentoSubmitting}
                  className="h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>
            </div>

            {/* Favorecido / Fornecedor */}
            <div className="space-y-1.5">
              <Label
                htmlFor="novo-lanc-favorecido"
                className="text-xs font-semibold text-foreground"
              >
                Favorecido
              </Label>
              <SimpleCombobox
                id="novo-lanc-favorecido"
                value={novoLancamentoFavorecido}
                onChange={(val) => {
                  setNovoLancamentoFavorecido(val)
                }}
                options={favorecidoComboboxOptions}
                placeholder="Selecione o favorecido (opcional)"
                loading={loadingFavorecidos}
                loadingMessage="Buscando..."
                emptyStateMessage="Nenhum favorecido disponível"
                noResultsMessage="Nenhum favorecido encontrado"
                searchDebounceMs={300}
                onSearchChange={handleFavorecidoSearch}
                onResetSearch={handleFavorecidoResetSearch}
                clearable={true}
                disabled={novoLancamentoSubmitting}
                ariaLabel="Favorecido"
                triggerClassName="h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>

            {/* Rubrica Contábil (Plano de Contas) */}
            <div className="space-y-1.5">
              <Label htmlFor="novo-lanc-conta" className="text-xs font-semibold text-foreground">
                Rubrica contábil
              </Label>
              <SimpleCombobox
                id="novo-lanc-conta"
                value={novoLancamentoConta}
                onChange={(val) => {
                  setNovoLancamentoConta(val)
                  if (novoLancamentoErrors.conta) {
                    setNovoLancamentoErrors((prev) => {
                      const next = { ...prev }
                      delete next.conta
                      return next
                    })
                  }
                }}
                options={rubricaOptions}
                loading={rubricaLoading}
                loadingMessage="Carregando rubricas..."
                placeholder="Selecione a rubrica (ou padrão do sistema)"
                emptyStateMessage={rubricaEmptyMessage}
                noResultsMessage="Nenhuma rubrica encontrada"
                clearable={true}
                hasError={Boolean(novoLancamentoErrors.conta)}
                disabled={novoLancamentoSubmitting}
                ariaLabel="Rubrica contábil"
                triggerClassName={cn(
                  'h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring',
                  novoLancamentoErrors.conta && 'border-red-500 focus-visible:ring-red-500',
                )}
              />
              {novoLancamentoErrors.conta && (
                <p className="text-[11px] text-red-600 font-medium">{novoLancamentoErrors.conta}</p>
              )}
            </div>

            {/* Descrição */}
            <div className="space-y-1.5">
              <Label
                htmlFor="novo-lanc-descricao"
                className="text-xs font-semibold text-foreground"
              >
                Descrição
              </Label>
              <Input
                id="novo-lanc-descricao"
                type="text"
                placeholder="Ex: Pagamento de fornecedor"
                value={novoLancamentoDescricao}
                onChange={(e) => setNovoLancamentoDescricao(e.target.value)}
                disabled={novoLancamentoSubmitting}
                className="h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>

            {/* Linha: Documento, Forma de Pgto e Filial */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Documento */}
              <div className="space-y-1.5">
                <Label htmlFor="novo-lanc-doc" className="text-xs font-semibold text-foreground">
                  Documento
                </Label>
                <Input
                  id="novo-lanc-doc"
                  type="text"
                  placeholder="Nº doc"
                  value={novoLancamentoDocumento}
                  onChange={(e) => setNovoLancamentoDocumento(e.target.value)}
                  disabled={novoLancamentoSubmitting}
                  className="h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring"
                />
              </div>

              {/* Forma de Pagamento */}
              <div className="space-y-1.5">
                <Label
                  htmlFor="novo-lanc-tipo-pgto"
                  className="text-xs font-semibold text-foreground"
                >
                  Forma de pagamento
                </Label>
                <Select
                  value={novoLancamentoTipoPgto}
                  onValueChange={(val) => {
                    setNovoLancamentoTipoPgto(val === '__NONE__' ? '' : val)
                  }}
                  disabled={novoLancamentoSubmitting}
                >
                  <SelectTrigger
                    id="novo-lanc-tipo-pgto"
                    aria-label="Forma de pagamento"
                    className="h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <SelectValue placeholder="Selecione" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    <SelectItem value="__NONE__" className="text-xs text-muted-foreground">
                      Nenhuma
                    </SelectItem>
                    {formasPgtoList.map((fp) => (
                      <SelectItem key={fp.id} value={fp.nome} className="text-xs">
                        {fp.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Filial */}
              <div className="space-y-1.5">
                <Label htmlFor="novo-lanc-filial" className="text-xs font-semibold text-foreground">
                  Filial
                </Label>
                <Select
                  value={novoLancamentoFilial}
                  onValueChange={(val) => {
                    setNovoLancamentoFilial(val === '__NONE__' ? '' : val)
                  }}
                  disabled={novoLancamentoSubmitting}
                >
                  <SelectTrigger
                    id="novo-lanc-filial"
                    aria-label="Filial"
                    className="h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <SelectValue placeholder="Selecione a filial" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__NONE__" className="text-xs text-muted-foreground">
                      Padrão da conta
                    </SelectItem>
                    {FILIAIS.map((f) => (
                      <SelectItem key={f} value={f} className="text-xs">
                        {f}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <DialogFooter className="pt-3 sm:justify-end gap-2 border-t border-border mt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setNovoLancamentoModalOpen(false)
                  resetNovoLancamentoForm()
                }}
                disabled={novoLancamentoSubmitting}
                className="text-xs border-border text-muted-foreground hover:text-foreground"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={
                  novoLancamentoSubmitting ||
                  !novoLancamentoValor ||
                  !(
                    parseCurrencyInput(novoLancamentoValor) &&
                    (parseCurrencyInput(novoLancamentoValor) ?? 0) > 0
                  ) ||
                  !novoLancamentoData
                }
                className="text-xs font-semibold bg-[#2e6073] hover:bg-[#2e6073] text-white gap-1.5"
              >
                {novoLancamentoSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Conciliando e criando...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Conciliar e criar</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Transferir entre contas */}
      <Dialog open={transferModalOpen} onOpenChange={setTransferModalOpen}>
        <DialogContent className="sm:max-w-md bg-white p-6 rounded-xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold text-foreground flex items-center gap-2">
              <ArrowLeftRight className="w-5 h-5 text-primary" />
              Transferir entre contas
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Crie uma transferência bancária com débito e crédito liquidados na mesma data.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTransferSubmit} className="space-y-4 pt-2">
            {/* Conta de Origem */}
            <div className="space-y-1.5">
              <Label htmlFor="transfer-origem" className="text-xs font-semibold text-foreground">
                Conta de origem <span className="text-[#DC2626]">*</span>
              </Label>
              <Select
                value={transferOrigemId}
                onValueChange={(val) => {
                  setTransferOrigemId(val)
                  setTransferErrors((prev) => {
                    const next = { ...prev }
                    delete next.contaOrigem
                    if (val && transferDestinoId && val === transferDestinoId) {
                      next.contaDestino =
                        'A conta de destino deve ser diferente da conta de origem.'
                    } else if (
                      next.contaDestino ===
                      'A conta de destino deve ser diferente da conta de origem.'
                    ) {
                      delete next.contaDestino
                    }
                    return next
                  })
                }}
                disabled={submittingTransfer}
              >
                <SelectTrigger
                  id="transfer-origem"
                  aria-label="Conta de origem"
                  className={cn(
                    'h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring',
                    transferErrors.contaOrigem && 'border-red-500 focus-visible:ring-red-500',
                  )}
                >
                  <SelectValue placeholder="Selecione a conta de origem" />
                </SelectTrigger>
                <SelectContent>
                  {contas.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      {c.nome} {c.banco ? `(${c.banco})` : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {transferErrors.contaOrigem && (
                <p className="text-[11px] text-red-600 font-medium">{transferErrors.contaOrigem}</p>
              )}
            </div>

            {/* Conta de Destino */}
            <div className="space-y-1.5">
              <Label htmlFor="transfer-destino" className="text-xs font-semibold text-foreground">
                Conta de destino <span className="text-[#DC2626]">*</span>
              </Label>
              <Select
                value={transferDestinoId}
                onValueChange={(val) => {
                  setTransferDestinoId(val)
                  setTransferErrors((prev) => {
                    const next = { ...prev }
                    if (transferOrigemId && val === transferOrigemId) {
                      next.contaDestino =
                        'A conta de destino deve ser diferente da conta de origem.'
                    } else {
                      delete next.contaDestino
                    }
                    return next
                  })
                }}
                disabled={submittingTransfer}
              >
                <SelectTrigger
                  id="transfer-destino"
                  aria-label="Conta de destino"
                  className={cn(
                    'h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring',
                    transferErrors.contaDestino && 'border-red-500 focus-visible:ring-red-500',
                  )}
                >
                  <SelectValue placeholder="Selecione a conta de destino" />
                </SelectTrigger>
                <SelectContent>
                  {contas.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      {c.nome} {c.banco ? `(${c.banco})` : ''}
                    </SelectItem>
                  ))}
                  {contasCartao.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      {c.nome} (cartão)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {transferErrors.contaDestino && (
                <p className="text-[11px] text-red-600 font-medium">
                  {transferErrors.contaDestino}
                </p>
              )}
            </div>

            {/* Linha: Valor e Data */}
            <div className="grid grid-cols-2 gap-3">
              {/* Valor */}
              <div className="space-y-1.5">
                <Label htmlFor="transfer-valor" className="text-xs font-semibold text-foreground">
                  Valor (R$) <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="transfer-valor"
                  type="text"
                  inputMode="numeric"
                  placeholder="0,00"
                  value={transferValor}
                  onChange={(e) => {
                    const masked = digitsToCurrencyString(e.target.value)
                    setTransferValor(masked)
                    if (transferErrors.valor) {
                      setTransferErrors((prev) => {
                        const next = { ...prev }
                        delete next.valor
                        return next
                      })
                    }
                  }}
                  disabled={submittingTransfer}
                  className={cn(
                    'h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring',
                    transferErrors.valor && 'border-red-500 focus-visible:ring-red-500',
                  )}
                />
                {transferErrors.valor && (
                  <p className="text-[11px] text-red-600 font-medium">{transferErrors.valor}</p>
                )}
              </div>

              {/* Data */}
              <div className="space-y-1.5">
                <Label htmlFor="transfer-data" className="text-xs font-semibold text-foreground">
                  Data <span className="text-[#DC2626]">*</span>
                </Label>
                <Input
                  id="transfer-data"
                  type="date"
                  value={transferData}
                  onChange={(e) => {
                    setTransferData(e.target.value)
                    if (transferErrors.data) {
                      setTransferErrors((prev) => {
                        const next = { ...prev }
                        delete next.data
                        return next
                      })
                    }
                  }}
                  disabled={submittingTransfer}
                  className={cn(
                    'h-10 border-border bg-white text-xs focus-visible:ring-1 focus-visible:ring-ring',
                    transferErrors.data && 'border-red-500 focus-visible:ring-red-500',
                  )}
                />
                {transferErrors.data && (
                  <p className="text-[11px] text-red-600 font-medium">{transferErrors.data}</p>
                )}
              </div>
            </div>

            <DialogFooter className="pt-2 sm:justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setTransferModalOpen(false)}
                disabled={submittingTransfer}
                className="text-xs border-border text-muted-foreground hover:text-foreground"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={
                  submittingTransfer ||
                  !transferOrigemId ||
                  !transferDestinoId ||
                  transferOrigemId === transferDestinoId ||
                  !transferValor ||
                  !(
                    parseCurrencyInput(transferValor) &&
                    (parseCurrencyInput(transferValor) ?? 0) > 0
                  ) ||
                  !transferData
                }
                className="text-xs font-semibold bg-[#2e6073] hover:bg-[#2e6073] text-white gap-1.5"
              >
                {submittingTransfer ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Transferindo...</span>
                  </>
                ) : (
                  <>
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>Confirmar transferência</span>
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal de Confirmação de Estorno de Transferência */}
      <Dialog
        open={estornarModalOpen}
        onOpenChange={(open) => {
          if (!estornarSubmitting) setEstornarModalOpen(open)
        }}
      >
        <DialogContent className="max-w-md bg-white border border-border p-6">
          <DialogHeader className="pb-3 border-b border-border">
            <DialogTitle className="text-base font-bold text-foreground flex items-center gap-2">
              <RotateCcw className="w-5 h-5 text-[#DC2626]" />
              Estornar transferência
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              Confira os dados da transferência antes de confirmar o estorno.
            </DialogDescription>
          </DialogHeader>

          <div className="py-3 space-y-3">
            <div className="p-3.5 rounded-lg bg-muted border border-border space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Conta de origem:</span>
                <span className="font-semibold text-foreground text-right truncate">
                  {estornarPairData.origemNome || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Conta de destino:</span>
                <span className="font-semibold text-foreground text-right truncate">
                  {estornarPairData.destinoNome || '—'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Valor:</span>
                <span className="font-bold text-foreground">
                  {formatCurrency(estornarPairData.valor)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Data:</span>
                <span className="font-medium text-foreground">
                  {formatDate(estornarPairData.data)}
                </span>
              </div>
              {estornarPairData.filial && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Filial:</span>
                  <span className="font-medium text-foreground">
                    {filiaisMap[estornarPairData.filial] || estornarPairData.filial}
                  </span>
                </div>
              )}
            </div>

            <p className="text-xs text-muted-foreground leading-relaxed">
              Os lançamentos de débito na conta de origem e de crédito na conta de destino serão
              permanentemente excluídos. Esta ação não poderá ser desfeita.
            </p>
          </div>

          <DialogFooter className="pt-3 border-t border-border flex flex-col sm:flex-row items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={estornarSubmitting}
              onClick={() => setEstornarModalOpen(false)}
              className="w-full sm:w-auto h-11 min-h-[44px] text-xs font-semibold border-border text-muted-foreground hover:text-foreground"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleConfirmEstornar}
              disabled={estornarSubmitting}
              className="w-full sm:w-auto h-11 min-h-[44px] text-xs font-bold bg-[#DC2626] hover:bg-[#B91C1C] text-white gap-2 shadow-xs focus-visible:ring-2 focus-visible:ring-[#DC2626]"
            >
              {estornarSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Estornando...
                </>
              ) : (
                'Sim, estornar'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Footer bar estilo F360 com match cards baseados na seleção */}
      {hasSelection && !loadingData && (
        <aside
          role="region"
          aria-label="Totais dos itens selecionados para conciliação"
          className="fixed bottom-0 inset-x-0 z-40 pointer-events-none transition-all duration-300 animate-in slide-in-from-bottom-4"
        >
          <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pb-3">
            <div className="pointer-events-auto bg-white/95 backdrop-blur-md border border-border rounded-xl shadow-xl p-3 sm:p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {/* Cards de correspondência / Match Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 min-w-0">
                  {/* Card Esquerdo: Movimentos do Sistema */}
                  <div
                    className={cn(
                      'p-3 rounded-lg border transition-all duration-200 flex items-center justify-between gap-3',
                      divergenciaSelecionados
                        ? 'bg-muted/90 border-border text-foreground'
                        : 'bg-emerald-50/90 border-emerald-300 text-emerald-950',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <FileText
                          className={cn(
                            'w-3.5 h-3.5 shrink-0',
                            divergenciaSelecionados ? 'text-muted-foreground' : 'text-emerald-700',
                          )}
                        />
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Movimentos do Sistema
                        </span>
                        {selectedLancamentoIds.size > 0 && (
                          <span className="text-[11px] text-muted-foreground font-normal">
                            ({selectedLancamentoIds.size})
                          </span>
                        )}
                      </div>
                      <div
                        className={cn(
                          'text-lg sm:text-xl font-bold tracking-tight mt-0.5 truncate',
                          divergenciaSelecionados ? 'text-foreground' : 'text-emerald-900',
                        )}
                        title={formatCurrency(somaSelecionadosSistema)}
                      >
                        {formatCurrency(somaSelecionadosSistema)}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {divergenciaSelecionados ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-muted/80 text-foreground border border-border">
                          <AlertCircle className="w-3 h-3 text-muted-foreground shrink-0" />
                          <span>Valores divergentes</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                          <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                          <span>Valores conferem</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Card Direito: Extrato Bancário */}
                  <div
                    className={cn(
                      'p-3 rounded-lg border transition-all duration-200 flex items-center justify-between gap-3',
                      divergenciaSelecionados
                        ? 'bg-muted/90 border-border text-foreground'
                        : 'bg-emerald-50/90 border-emerald-300 text-emerald-950',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Building2
                          className={cn(
                            'w-3.5 h-3.5 shrink-0',
                            divergenciaSelecionados ? 'text-muted-foreground' : 'text-emerald-700',
                          )}
                        />
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Extrato Bancário
                        </span>
                        {selectedMovimentoIds.size > 0 && (
                          <span className="text-[11px] text-muted-foreground font-normal">
                            ({selectedMovimentoIds.size})
                          </span>
                        )}
                      </div>
                      <div
                        className={cn(
                          'text-lg sm:text-xl font-bold tracking-tight mt-0.5 truncate',
                          divergenciaSelecionados ? 'text-foreground' : 'text-emerald-900',
                        )}
                        title={formatCurrency(somaSelecionadosExtrato)}
                      >
                        {formatCurrency(somaSelecionadosExtrato)}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      {divergenciaSelecionados ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-muted/80 text-foreground border border-border">
                          <AlertCircle className="w-3 h-3 text-muted-foreground shrink-0" />
                          <span>Valores divergentes</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                          <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                          <span>Valores conferem</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Ações da seleção: Limpar seleção / Conciliar se pendente */}
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={clearSelection}
                    disabled={isControlsDisabled}
                    className="min-h-[44px] px-3 text-xs font-semibold text-foreground hover:text-foreground border-border hover:bg-muted"
                  >
                    Limpar seleção
                  </Button>

                  {/* EDITAR / DUPLICAR / REABRIR — painel Movimentos do Sistema (padrão F360) */}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleEditarSelecionado}
                    disabled={selectedSistemaLancamentos.length !== 1 || isControlsDisabled}
                    className="min-h-[44px] px-3 text-xs font-semibold text-foreground hover:text-[#1b0714] border-border hover:bg-muted gap-1.5"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Editar
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleDuplicarSelecionado}
                    disabled={selectedSistemaLancamentos.length !== 1 || isControlsDisabled}
                    className="min-h-[44px] px-3 text-xs font-semibold text-[#1b0714] hover:text-[#1b0714] border-border hover:bg-muted gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Duplicar
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleOpenConfirmReabrir}
                    disabled={reabrirElegiveis.length === 0 || reabrindoBatch || isControlsDisabled}
                    className="min-h-[44px] px-3 text-xs font-semibold text-primary hover:text-primary border-primary/40 hover:bg-[#2e6073]/10 gap-1.5"
                  >
                    {reabrindoBatch ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Reabrindo...
                      </>
                    ) : (
                      <>
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reabrir
                        {reabrirElegiveis.length > 0 && (
                          <span className="text-[10px] font-bold">({reabrirElegiveis.length})</span>
                        )}
                      </>
                    )}
                  </Button>

                  {extratoStatus === 'pendente' && (
                    <div className="flex flex-col sm:flex-row items-end sm:items-center gap-2">
                      {selectedLancamentoIds.size > 0 &&
                        selectedMovimentoIds.size > 0 &&
                        !divergenciaSelecionados &&
                        selectedPairsToReconcile.length === 0 && (
                          <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-1.5 font-medium max-w-sm text-right sm:text-left">
                            Valores conferem, mas não foi possível formar pares de conciliação com
                            esta seleção. Ajuste a seleção e tente novamente.
                          </span>
                        )}
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleConciliarSelecionados}
                        disabled={selectedPairsToReconcile.length === 0 || isControlsDisabled}
                        className={cn(
                          'min-h-[44px] px-4 text-xs font-bold text-white shadow-xs gap-1.5 focus-visible:ring-2 focus-visible:ring-offset-1',
                          divergenciaSelecionados
                            ? 'bg-[#2e6073] hover:bg-[#2e6073] focus-visible:ring-[#2e6073]'
                            : 'bg-emerald-700 hover:bg-emerald-800 focus-visible:ring-emerald-700',
                        )}
                      >
                        {reconciling ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Conciliando...</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Conciliar</span>
                            {selectedPairsToReconcile.length > 0 && (
                              <Badge
                                variant="secondary"
                                className="ml-1 bg-white/20 text-white hover:bg-white/30 border-none text-[10px] px-1.5 py-0 h-4"
                              >
                                {selectedPairsToReconcile.length}
                              </Badge>
                            )}
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* Confirmação PT-BR do REABRIR (desliquidar em lote) */}
      <AlertDialog
        open={confirmReabrirOpen}
        onOpenChange={(open) => {
          if (!reabrindoBatch) setConfirmReabrirOpen(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reabrir lançamento selecionado?</AlertDialogTitle>
            <AlertDialogDescription>
              {reabrirElegiveis.length === 1
                ? 'O lançamento sairá da conciliação e voltará para a lista de Lançamentos como pendente de liquidação.'
                : `${reabrirElegiveis.length} lançamentos sairão da conciliação e voltarão para a lista de Lançamentos como pendentes de liquidação.`}{' '}
              Depois é possível liquidá-los novamente, se desejar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reabrindoBatch}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={reabrindoBatch}
              onClick={(e) => {
                e.preventDefault()
                handleConfirmReabrir()
              }}
              className="bg-[#2e6073] text-white hover:bg-[#2e6073]"
            >
              {reabrindoBatch ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Reabrindo...
                </>
              ) : (
                'Sim, reabrir'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Modal de edição / duplicação de lançamento do sistema (mesmo padrão da página Lançamentos) */}
      <LancamentoLote
        open={loteModalOpen}
        onClose={handleCloseLoteModal}
        editLoteId={editLoteId}
        duplicateLoteId={duplicateLoteId}
      />
    </div>
  )
}
