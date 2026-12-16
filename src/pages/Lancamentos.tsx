import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { Plus, AlertCircle, RefreshCw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Table, TableBody } from '@/components/ui/table'
import pb from '@/lib/pocketbase/client'
import { LancamentoLote } from '@/components/LancamentoLote'
import type { ComboboxOption } from '@/components/LancamentoLote'
import {
  opcaoContaPlano,
  opcoesContasLancaveis,
  type ContaPlanoRegistro,
} from '@/components/lancamento-lote/utilitarios'
import { LancamentosFiltros } from '@/components/lancamentos/LancamentosFiltros'
import { LancamentosBarraSelecao } from '@/components/lancamentos/LancamentosBarraSelecao'
import { LancamentosModalLiquidacao } from '@/components/lancamentos/LancamentosModalLiquidacao'
import { LancamentosCabecalho } from '@/components/lancamentos/LancamentosCabecalho'
import { LancamentosResumo } from '@/components/lancamentos/LancamentosResumo'
import { LancamentosEstados } from '@/components/lancamentos/LancamentosEstados'
import { LancamentosTabelaCabecalho } from '@/components/lancamentos/LancamentosTabelaCabecalho'
import { LancamentosTabelaRodape } from '@/components/lancamentos/LancamentosTabelaRodape'
import { LancamentosLinha } from '@/components/lancamentos/LancamentosLinha'
import type { LancamentosLinhaContexto } from '@/components/lancamentos/LancamentosLinha'
import {
  formatCurrency,
  formatDate,
  safeNormalizeDateString,
} from '@/components/lancamentos/formatacao'
import {
  LancamentosAlertaDivergenciaConta,
  LancamentosConfirmacaoDesconciliacao,
  LancamentosConfirmacaoExclusaoEmMassa,
  LancamentosConfirmacaoPararRecorrencia,
  LancamentosConfirmacaoRejeicao,
  LancamentosConfirmacaoRetomarSerie,
} from '@/components/lancamentos/LancamentosConfirmacoes'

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
import { formatCurrencyValue, parseCurrencyInput } from '@/lib/mascara-moeda'
import { rejeitarLancamento } from '@/services/nfe-import-auto'
import { NfeCorrecaoModal } from '@/components/NfeCorrecaoModal'
import { extrairMensagemErro } from '@/lib/mensagem-erro'
import { distribuicaoTaxasLote } from '@/lib/liquidacao-lote'
import { avaliarDataAtipica } from '@/lib/data-atipica'
import { FILTRO_PENDENTE_CONFERENCIA } from '@/lib/regras-fila'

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
  // CABEÇALHO FIXO DA GRADE (16/12/2026): a barra de filtros já é sticky; o cabeçalho
  // das colunas gruda logo abaixo dela. A altura da barra muda (filtros em 1 ou 2
  // linhas, aviso "Atualizando..."), então é medida e publicada em --lanc-filtros-h.
  // Ref por callback (estado): a barra pode montar depois da página (carregamento).
  const [barraFiltrosEl, setBarraFiltrosEl] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = barraFiltrosEl
    if (!el || typeof ResizeObserver === 'undefined') return
    const raiz = document.documentElement
    const publicar = () => raiz.style.setProperty('--lanc-filtros-h', `${el.offsetHeight}px`)
    publicar()
    const obs = new ResizeObserver(publicar)
    obs.observe(el)
    return () => {
      obs.disconnect()
      raiz.style.removeProperty('--lanc-filtros-h')
    }
  }, [barraFiltrosEl])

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
  const [itemPlanoContasForaDaLista, setItemPlanoContasForaDaLista] = useState<
    Map<string, ComboboxOption>
  >(() => new Map())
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
  // Item já selecionado que não aceita mais lançamento continua visível no filtro.
  const itemPlanoContasOptionsVisiveis = useMemo(() => {
    if (!itemFilter || itemPlanoContasOptions.some((o) => o.value === itemFilter)) {
      return itemPlanoContasOptions
    }
    const extra = itemPlanoContasForaDaLista.get(itemFilter)
    return extra ? [extra, ...itemPlanoContasOptions] : itemPlanoContasOptions
  }, [itemFilter, itemPlanoContasOptions, itemPlanoContasForaDaLista])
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
          // 2A (12/11/2026): projeção enxuta. 16/12/2026: + ativo e habilita_lancamentos,
          // exigidos pelo critério único de conta lançável (o mesmo do modal de lote).
          pb
            .collection('plano_contas_itens')
            .getFullList({
              filter: 'ativo = true',
              sort: 'codigo',
              fields: 'id,nome,codigo,nivel,conta_pai,ativo,habilita_lancamentos',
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

        // 16/12/2026: o filtro de Item oferece exatamente as contas que o modal de lote
        // oferece (opcoesContasLancaveis: ativa, sem filhos ativos, habilita_lancamentos
        // diferente de false). As demais ficam guardadas só para continuar exibindo um
        // item que já esteja selecionado.
        const allPlano: ContaPlanoRegistro[] = Array.isArray(planoRecords) ? planoRecords : []
        const itemOpts = opcoesContasLancaveis(allPlano)
        const idsLancaveis = new Set(itemOpts.map((o) => o.value))
        const planoPorId = new Map(allPlano.map((r) => [r.id, r]))
        const foraDaLista = new Map<string, ComboboxOption>()
        for (const r of allPlano) {
          if (idsLancaveis.has(r.id)) continue
          const opcao = opcaoContaPlano(planoPorId, r)
          if (opcao.value && opcao.label) foraDaLista.set(r.id, opcao)
        }
        setItemPlanoContasForaDaLista(foraDaLista)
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

  // Contexto das linhas da grade (LancamentosLinha — Onda 2d, 16/12/2026)
  const ctxLinha: LancamentosLinhaContexto = {
    approvingIds,
    contasComportamentoMap,
    contasControlaEstoqueMap,
    desconciliandoId,
    editingVctoId,
    editingVctoValue,
    filiaisMap,
    getLastLevelAccount,
    handleCancelEditVcto,
    handleOpenEdit,
    handleOpenEditOcorrencia,
    handleOpenEditSerie,
    handleOpenLiquidarModal,
    handleReabrirLancamento,
    handleReativarLancamento,
    handleSaveVcto,
    handleStartEditVcto,
    handleToggleSelectOne,
    handleToggleValidado,
    listingStatus,
    rawContasPagamento,
    reabrindoId,
    reativandoIds,
    recurrencePopoverId,
    refetch,
    refreshPendingCount,
    savingVctoId,
    selectedIds,
    setApprovingIds,
    setDesconciliarConfirmOpen,
    setDesconciliarTarget,
    setEditingVctoValue,
    setRecurrencePopoverId,
    setRejectConfirmOpen,
    setRejectTarget,
    setRetomarRecorrenciaTarget,
    setStopRecorrenciaTarget,
    toast,
    truncateText,
    updateLancamentoLocally,
    updateLancamentoMutate,
    user,
  }

  // Rejeição de NF rascunho (ação do diálogo LancamentosConfirmacaoRejeicao — Onda 2c)
  const handleConfirmRejeitar = async () => {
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
  }

  return (
    <div className={cn('space-y-4', selectedIds.size > 0 ? 'pb-24' : '')}>
      {/* A. HEADER + ABAS + BOTÕES — componente próprio (Onda 2c, 16/12/2026) */}
      <LancamentosCabecalho
        listingStatus={listingStatus}
        setListingStatus={setListingStatus}
        setCurrentPage={setCurrentPage}
        pendingCount={pendingCount}
        quantidadeSelecionada={selectedIds.size}
        handleOpenImportXml={handleOpenImportXml}
        handleOpenImportPdf={handleOpenImportPdf}
        handleDuplicateSelected={handleDuplicateSelected}
        handleOpenCreate={handleOpenCreate}
      />

      {/* B. TOOLBAR DE FILTROS — componente próprio (Onda 2b, 16/12/2026) */}
      <LancamentosFiltros
        buscaInput={buscaInput}
        conciliadoFilter={conciliadoFilter}
        contaPagamentoComboboxOptions={contaPagamentoComboboxOptions}
        contaPagamentoFilter={contaPagamentoFilter}
        dataAte={dataAte}
        dataDe={dataDe}
        dataPgtoAte={dataPgtoAte}
        dataPgtoDe={dataPgtoDe}
        favorecidoFilter={favorecidoFilter}
        favorecidoOptions={favorecidoOptions}
        filiaisList={filiaisList}
        filiaisMap={filiaisMap}
        filialFilter={filialFilter}
        handleClearFilters={handleClearFilters}
        handleFavorecidoChange={handleFavorecidoChange}
        handleFavorecidoResetSearch={handleFavorecidoResetSearch}
        handleFavorecidoSearch={handleFavorecidoSearch}
        hasActiveFilters={hasActiveFilters}
        itemFilter={itemFilter}
        itemPlanoContasOptions={itemPlanoContasOptionsVisiveis}
        liquidadoFilter={liquidadoFilter}
        loadingFavorecidos={loadingFavorecidos}
        loadingFiliais={loadingFiliais}
        loadingFiltros={loadingFiltros}
        loadingItensPlanoContas={loadingItensPlanoContas}
        mostrarInativos={mostrarInativos}
        parceladoFilter={parceladoFilter}
        rateioFilter={rateioFilter}
        recorrenteFilter={recorrenteFilter}
        refreshing={refreshing}
        setBarraFiltrosEl={setBarraFiltrosEl}
        setBuscaInput={setBuscaInput}
        setConciliadoFilter={setConciliadoFilter}
        setContaPagamentoFilter={setContaPagamentoFilter}
        setDataAte={setDataAte}
        setDataDe={setDataDe}
        setDataPgtoAte={setDataPgtoAte}
        setDataPgtoDe={setDataPgtoDe}
        setFilialFilter={setFilialFilter}
        setItemFilter={setItemFilter}
        setLiquidadoFilter={setLiquidadoFilter}
        setMostrarInativos={setMostrarInativos}
        setParceladoFilter={setParceladoFilter}
        setRateioFilter={setRateioFilter}
        setRecorrenteFilter={setRecorrenteFilter}
        setTipoFilter={setTipoFilter}
        setTipoMovFilter={setTipoMovFilter}
        setTransfMogoFilter={setTransfMogoFilter}
        setValidadoFilter={setValidadoFilter}
        setVencimentoAte={setVencimentoAte}
        setVencimentoDe={setVencimentoDe}
        tipoFilter={tipoFilter}
        tipoMovFilter={tipoMovFilter}
        transfMogoFilter={transfMogoFilter}
        validadoFilter={validadoFilter}
        vencimentoAte={vencimentoAte}
        vencimentoDe={vencimentoDe}
      />

      {/* C. BARRA DE RESUMO — componente próprio (Onda 2c, 16/12/2026) */}
      <LancamentosResumo
        loading={loading}
        totalCreditos={totalCreditos}
        totalDebitos={totalDebitos}
        saldo={saldo}
        totalXmlEstoque={totalXmlEstoque}
        percentualValidadosDisplay={percentualValidadosDisplay}
        percentualValidadosSubtitle={percentualValidadosSubtitle}
        formatCurrency={formatCurrency}
      />

      {/* F. ESTADOS UX (carregando / erro / vazio) — componente próprio (Onda 2c, 16/12/2026) */}
      <LancamentosEstados
        loading={loading}
        error={error}
        vazio={lancamentos.length === 0}
        listingStatus={listingStatus}
        hasActiveFilters={hasActiveFilters}
        handleClearFilters={handleClearFilters}
        handleOpenCreate={handleOpenCreate}
        refetch={refetch}
      />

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
              // overflow-clip (não hidden): recorta igual, mas não vira contêiner de
              // rolagem — senão o cabeçalho sticky grudaria nesta caixa, não na tela.
              'grafite-lanc bg-card rounded-sm border border-[#eceef1] overflow-clip',
              listingStatus === 'pendentes' && 'grafite-lanc--rascunhos',
            )}
          >
            <Table className="table-fixed w-full">
              <LancamentosTabelaCabecalho
                handleSort={handleSort}
                handleToggleSelectAll={handleToggleSelectAll}
                isAllSelected={isAllSelected}
                isSomeSelected={isSomeSelected}
                listingStatus={listingStatus}
                sortDir={sortDir}
                sortField={sortField}
              />
              <TableBody>
                {/* Linhas — componente próprio LancamentosLinha (Onda 2d, 16/12/2026) */}
                {paginatedLancamentos.map((item, idx) => (
                  <LancamentosLinha
                    key={item && item.id ? String(item.id) : `sem-id-${idx}`}
                    item={item}
                    ctx={ctxLinha}
                  />
                ))}
              </TableBody>
            </Table>

            {/* Footer da tabela — componente próprio (Onda 2d, 16/12/2026) */}
            <LancamentosTabelaRodape
              currentPage={currentPage}
              handlePageSizeChange={handlePageSizeChange}
              loading={loading}
              pageSize={pageSize}
              setCurrentPage={setCurrentPage}
              totalItems={totalItems}
              totalPages={totalPages}
            />
          </div>
        </div>
      )}

      {/* Barra de Ações Contextual em Lote — componente próprio (Onda 2b, 16/12/2026) */}
      {selectedIds.size > 0 && (
        <LancamentosBarraSelecao
          approvingBatch={approvingBatch}
          bulkDeleting={bulkDeleting}
          bulkLiquidarTooltipText={bulkLiquidarTooltipText}
          bulkMogoProcessing={bulkMogoProcessing}
          bulkValidating={bulkValidating}
          eligibleExcluirItems={eligibleExcluirItems}
          eligibleLiquidarItems={eligibleLiquidarItems}
          exportandoMogo={exportandoMogo}
          formatCurrency={formatCurrency}
          handleBarExcluirClick={handleBarExcluirClick}
          handleBarLiquidarClick={handleBarLiquidarClick}
          handleBulkMarcarMogo={handleBulkMarcarMogo}
          handleBulkReverterPendente={handleBulkReverterPendente}
          handleBulkValidar={handleBulkValidar}
          handleClearSelection={handleClearSelection}
          handleDuplicateSelected={handleDuplicateSelected}
          handleExportarMogo={handleExportarMogo}
          hasEligibleExcluir={hasEligibleExcluir}
          hasEligibleExportarMogo={hasEligibleExportarMogo}
          hasEligibleMarcarMogo={hasEligibleMarcarMogo}
          hasEligibleReverterPendente={hasEligibleReverterPendente}
          hasEligibleValidar={hasEligibleValidar}
          ineligibleExcluirCount={ineligibleExcluirCount}
          isBulkLiquidarDisabled={isBulkLiquidarDisabled}
          lancamentos={lancamentos}
          liquidandoLancamento={liquidandoLancamento}
          listingStatus={listingStatus}
          selectedIds={selectedIds}
          selectedItemsData={selectedItemsData}
          setRejectConfirmOpen={setRejectConfirmOpen}
          setRejectTarget={setRejectTarget}
        />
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
      <LancamentosConfirmacaoExclusaoEmMassa
        bulkDeleteConfirmOpen={bulkDeleteConfirmOpen}
        setBulkDeleteConfirmOpen={setBulkDeleteConfirmOpen}
        bulkDeleting={bulkDeleting}
        eligibleExcluirItems={eligibleExcluirItems}
        eligibleExcluirTotalValor={eligibleExcluirTotalValor}
        handleExecuteBulkDelete={handleExecuteBulkDelete}
        formatCurrency={formatCurrency}
      />

      {/* Diálogo de confirmação para Parar recorrência */}
      <LancamentosConfirmacaoPararRecorrencia
        stopRecorrenciaTarget={stopRecorrenciaTarget}
        setStopRecorrenciaTarget={setStopRecorrenciaTarget}
        stoppingRecorrencia={stoppingRecorrencia}
        handleConfirmPararRecorrencia={handleConfirmPararRecorrencia}
      />

      {/* Diálogo de confirmação para Retomar série (Fábio 08/11) */}
      <LancamentosConfirmacaoRetomarSerie
        retomarRecorrenciaTarget={retomarRecorrenciaTarget}
        setRetomarRecorrenciaTarget={setRetomarRecorrenciaTarget}
        retomandoRecorrencia={retomandoRecorrencia}
        handleConfirmRetomarRecorrencia={handleConfirmRetomarRecorrencia}
      />

      {/* Modal de Liquidação de Parcela (F360 style) — componente próprio (Onda 2b, 16/12/2026) */}
      <LancamentosModalLiquidacao
        filiaisMap={filiaisMap}
        formatCurrency={formatCurrency}
        formatDate={formatDate}
        safeNormalizeDateString={safeNormalizeDateString}
        handleConfirmLiquidar={handleConfirmLiquidar}
        liquidandoLancamento={liquidandoLancamento}
        liquidarBulkTargets={liquidarBulkTargets}
        liquidarContaId={liquidarContaId}
        liquidarDataQuitacao={liquidarDataQuitacao}
        liquidarDesconto={liquidarDesconto}
        liquidarJuros={liquidarJuros}
        liquidarModalOpen={liquidarModalOpen}
        liquidarModo={liquidarModo}
        liquidarMulta={liquidarMulta}
        liquidarObs={liquidarObs}
        liquidarOutrasTaxas={liquidarOutrasTaxas}
        liquidarTarget={liquidarTarget}
        liquidarValorTotal={liquidarValorTotal}
        rawContasPagamento={rawContasPagamento}
        setLiquidarBulkTargets={setLiquidarBulkTargets}
        setLiquidarContaId={setLiquidarContaId}
        setLiquidarDataQuitacao={setLiquidarDataQuitacao}
        setLiquidarDesconto={setLiquidarDesconto}
        setLiquidarJuros={setLiquidarJuros}
        setLiquidarModalOpen={setLiquidarModalOpen}
        setLiquidarModo={setLiquidarModo}
        setLiquidarMulta={setLiquidarMulta}
        setLiquidarObs={setLiquidarObs}
        setLiquidarOutrasTaxas={setLiquidarOutrasTaxas}
        setLiquidarTarget={setLiquidarTarget}
        setLiquidarValorTotal={setLiquidarValorTotal}
      />

      {/* Alerta de Divergência de Conta */}
      <LancamentosAlertaDivergenciaConta
        divergenceAlertOpen={divergenceAlertOpen}
        setDivergenceAlertOpen={setDivergenceAlertOpen}
        liquidandoLancamento={liquidandoLancamento}
        executeLiquidar={executeLiquidar}
      />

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
      <LancamentosConfirmacaoDesconciliacao
        desconciliarConfirmOpen={desconciliarConfirmOpen}
        setDesconciliarConfirmOpen={setDesconciliarConfirmOpen}
        desconciliarTarget={desconciliarTarget}
        setDesconciliarTarget={setDesconciliarTarget}
        desconciliandoId={desconciliandoId}
        handleDesconciliarLancamento={handleDesconciliarLancamento}
      />

      {/* CONFIRMAÇÃO DE REJEIÇÃO DE NOTA FISCAL RASCUNHO */}
      <LancamentosConfirmacaoRejeicao
        rejectConfirmOpen={rejectConfirmOpen}
        setRejectConfirmOpen={setRejectConfirmOpen}
        rejectTarget={rejectTarget}
        setRejectTarget={setRejectTarget}
        rejecting={rejecting}
        handleConfirmRejeitar={handleConfirmRejeitar}
      />
    </div>
  )
}
