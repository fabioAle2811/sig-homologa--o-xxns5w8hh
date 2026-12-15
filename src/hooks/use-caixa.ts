import { useState, useEffect, useCallback, useMemo } from 'react'
import type {
  Caixa,
  CaixaFilial,
  BranchOption,
  MovimentacaoCaixa,
  AberturaCaixaInput,
  FechamentoCaixaInput,
  NovaMovimentacaoInput,
  CaixaResumoValores,
  VendaDinheiroDia,
} from '@/types/caixa'
import { isEntradaType, isExpenseType } from '@/types/caixa'
import { caixaService, diaDeData } from '@/services/caixaService'
import { fetchActiveBranches } from '@/services/branch'
import { useAuth } from '@/context/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import { toast } from '@/hooks/use-toast'

export type CaixaHookState = 'idle' | 'loading' | 'ready'

export interface UseCaixaResult {
  state: CaixaHookState
  filiais: BranchOption[]
  filialSelecionada: CaixaFilial
  filialSelecionadaNome: string
  setFilialSelecionada: (filial: CaixaFilial) => void
  sessaoAberta: Caixa | null
  ultimaSessaoFechada: Caixa | null
  /** Sessão exibida na tela (aberta, ou a escolhida no seletor). */
  sessaoExibida: Caixa | null
  /** Histórico de sessões da filial, do mais recente ao mais antigo. */
  sessoes: Caixa[]
  /** true quando a sessão exibida está fechada: tela vira somente leitura. */
  somenteLeitura: boolean
  selecionarSessao: (id: string | null) => void
  movimentacoes: MovimentacaoCaixa[]
  resumo: CaixaResumoValores
  vendasDinheiro: VendaDinheiroDia | null
  isLoadingAction: boolean
  error: string | null
  carregarSessao: () => Promise<void>
  abrirCaixa: (dados: Omit<AberturaCaixaInput, 'filial'>) => Promise<boolean>
  lancarMovimentacao: (dados: Omit<NovaMovimentacaoInput, 'caixa'>) => Promise<boolean>
  editarMovimentacao: (id: string, dados: Omit<NovaMovimentacaoInput, 'caixa'>) => Promise<boolean>
  excluirMovimentacao: (id: string) => Promise<boolean>
  fecharCaixa: (dados: Omit<FechamentoCaixaInput, 'caixaId'>) => Promise<boolean>
}

export function useCaixa(): UseCaixaResult {
  const { user } = useAuth()
  const [state, setState] = useState<CaixaHookState>('idle')
  const [error, setError] = useState<string | null>(null)
  const [isLoadingAction, setIsLoadingAction] = useState<boolean>(false)
  const [filiais, setFiliais] = useState<BranchOption[]>([])
  const [filialSelecionada, setFilialSelecionada] = useState<CaixaFilial>('')
  const [sessaoAberta, setSessaoAberta] = useState<Caixa | null>(null)
  const [ultimaSessaoFechada, setUltimaSessaoFechada] = useState<Caixa | null>(null)
  const [sessoes, setSessoes] = useState<Caixa[]>([])
  /** null = a tela mostra automaticamente (aberta, senão a última fechada). */
  const [sessaoEscolhidaId, setSessaoEscolhidaId] = useState<string | null>(null)
  const [movimentacoes, setMovimentacoes] = useState<MovimentacaoCaixa[]>([])
  const [vendasDinheiro, setVendasDinheiro] = useState<VendaDinheiroDia | null>(null)

  // 1. Filiais ativas + filial inicial do usuario
  useEffect(() => {
    let active = true
    async function loadBranches() {
      try {
        const branchList = await fetchActiveBranches()
        if (!active) return
        setFiliais(branchList)

        const rawFilial = (user as { filial?: string | string[] | null } | null)?.filial
        let matchedBranch: BranchOption | undefined

        if (Array.isArray(rawFilial) && rawFilial.length > 0) {
          matchedBranch = branchList.find((b) =>
            rawFilial.some(
              (rf) =>
                rf &&
                (b.nome === rf ||
                  b.nome.toLowerCase().includes(rf.toLowerCase()) ||
                  rf.toLowerCase().includes(b.nome.toLowerCase())),
            ),
          )
        } else if (typeof rawFilial === 'string' && rawFilial.trim()) {
          const rf = rawFilial.trim()
          matchedBranch = branchList.find(
            (b) =>
              b.nome === rf ||
              b.nome.toLowerCase().includes(rf.toLowerCase()) ||
              rf.toLowerCase().includes(b.nome.toLowerCase()),
          )
        }

        setFilialSelecionada((prev) => {
          if (prev && branchList.some((b) => b.id === prev)) return prev
          return matchedBranch?.id || branchList[0]?.id || ''
        })
      } catch (err) {
        console.error('[useCaixa.loadBranches]', err)
        if (!active) return
        toast({
          title: 'Erro ao carregar filiais',
          description: 'Não foi possível carregar as filiais ativas.',
          variant: 'destructive',
        })
      }
    }
    loadBranches()
    return () => {
      active = false
    }
  }, [user])

  const filialSelecionadaNome = useMemo(() => {
    const found = filiais.find((b) => b.id === filialSelecionada)
    if (found) return found.nome
    if (sessaoAberta?.filialNome) return sessaoAberta.filialNome
    if (ultimaSessaoFechada?.filialNome) return ultimaSessaoFechada.filialNome
    return filialSelecionada
  }, [filiais, filialSelecionada, sessaoAberta, ultimaSessaoFechada])

  // Sessao escolhida no seletor (ou a automática)
  const sessaoExibida = useMemo<Caixa | null>(() => {
    if (sessaoEscolhidaId) {
      const achada = sessoes.find((s) => s.id === sessaoEscolhidaId)
      if (achada) return achada
    }
    return sessaoAberta || ultimaSessaoFechada
  }, [sessaoEscolhidaId, sessoes, sessaoAberta, ultimaSessaoFechada])

  const somenteLeitura = Boolean(sessaoExibida && sessaoExibida.status !== 'aberto')

  const selecionarSessao = useCallback((id: string | null) => {
    setSessaoEscolhidaId(id)
  }, [])

  // Carrega movimentações da sessão exibida
  const carregarMovimentacoesDaSessao = useCallback(async (sessao: Caixa | null) => {
    if (!sessao) {
      setMovimentacoes([])
      setVendasDinheiro(null)
      return
    }
    try {
      const movs = await caixaService.listMovimentacoes(sessao.id)
      setMovimentacoes(movs)
    } catch (err) {
      console.error('[useCaixa.carregarMovimentacoesDaSessao]', err)
      setMovimentacoes([])
    }
    const dataCaixa = diaDeData(sessao.data)
    if (dataCaixa) {
      const vendas = await caixaService.vendasDinheiroDoDia(dataCaixa, sessao.filial)
      setVendasDinheiro(vendas)
    } else {
      setVendasDinheiro(null)
    }
  }, [])

  // Carrega sessão + histórico
  const carregarSessao = useCallback(async () => {
    if (!filialSelecionada) return
    setState('loading')
    setError(null)
    try {
      const [aberta, historico] = await Promise.all([
        caixaService.getOpenSession(filialSelecionada),
        caixaService.listSessoes(filialSelecionada),
      ])
      setSessaoAberta(aberta)
      setSessoes(historico)

      // Sem aberta, a "última fechada" é a primeira do histórico fechado.
      const primeiraFechada = historico.find((s) => s.status === 'fechado') || null
      setUltimaSessaoFechada(aberta ? null : primeiraFechada)

      setState('ready')
    } catch (err: unknown) {
      console.error('[useCaixa.carregarSessao]', err)
      const msg = err instanceof Error ? err.message : 'Falha ao carregar sessão de caixa.'
      setError(msg)
      setState('ready')
      toast({
        title: 'Erro ao carregar caixa',
        description: 'Não foi possível carregar as informações do caixa da filial selecionada.',
        variant: 'destructive',
      })
    }
  }, [filialSelecionada])

  useEffect(() => {
    if (filialSelecionada) carregarSessao()
  }, [filialSelecionada, carregarSessao])

  // Ao trocar de filial, volta para a sessão automática
  useEffect(() => {
    setSessaoEscolhidaId(null)
  }, [filialSelecionada])

  // Recarrega movimentações quando a sessão exibida muda
  useEffect(() => {
    carregarMovimentacoesDaSessao(sessaoExibida)
  }, [sessaoExibida, carregarMovimentacoesDaSessao])

  // Realtime movimentacoes (só faz sentido em sessão aberta)
  useRealtime<MovimentacaoCaixa>(
    'movimentacoes_caixa',
    useCallback(
      (data) => {
        const targetCaixaId = sessaoExibida?.id
        if (!targetCaixaId) return
        if (data.record.caixa === targetCaixaId) {
          if (data.action === 'create') {
            setMovimentacoes((prev) => {
              if (prev.some((m) => m.id === data.record.id)) return prev
              return [...prev, data.record].sort((a, b) => a.data.localeCompare(b.data))
            })
          } else if (data.action === 'update') {
            setMovimentacoes((prev) => prev.map((m) => (m.id === data.record.id ? data.record : m)))
          } else if (data.action === 'delete') {
            setMovimentacoes((prev) => prev.filter((m) => m.id !== data.record.id))
          }
        }
      },
      [sessaoExibida?.id],
    ),
    Boolean(sessaoExibida?.id) && !somenteLeitura,
  )

  // Realtime caixas
  useRealtime<Caixa>(
    'caixas',
    useCallback(
      (data) => {
        if (data.record.filial === filialSelecionada) {
          if (data.action === 'create' || data.action === 'update' || data.action === 'delete') {
            carregarSessao()
          }
        }
      },
      [filialSelecionada, carregarSessao],
    ),
    true,
  )

  // Resumo
  const resumo = useMemo<CaixaResumoValores>(() => {
    const sessaoAtiva = sessaoExibida
    const saldoInicial = sessaoAtiva ? Number(sessaoAtiva.saldo_inicial || 0) : 0

    let totalEntradas = 0
    let totalSaidas = 0
    for (const mov of movimentacoes) {
      const val = Number(mov.valor || 0)
      if (isEntradaType(mov.tipo)) totalEntradas += val
      else if (isExpenseType(mov.tipo)) totalSaidas += val
    }

    // Vendas em dinheiro de D-1 sao INFORMATIVAS: o valor em especie ja
    // esta contemplado na contagem de abertura. Somar aqui distorceria o saldo.
    const vendas = vendasDinheiro?.total || 0
    const saldoEsperado = saldoInicial + totalEntradas - totalSaidas
    const saldoContado =
      sessaoAtiva && typeof sessaoAtiva.saldo_contado === 'number' && sessaoAtiva.saldo_contado > 0
        ? Number(sessaoAtiva.saldo_contado)
        : undefined
    const divergencia = saldoContado !== undefined ? saldoContado - saldoEsperado : undefined

    return {
      saldoInicial,
      entradas: totalEntradas,
      vendasDinheiro: vendas,
      vendasQuantidade: vendasDinheiro?.quantidade || 0,
      vendasData: vendasDinheiro?.data || null,
      saidas: totalSaidas,
      saldoEsperado,
      saldoContado,
      divergencia,
      divergenciaTipo:
        divergencia === undefined
          ? undefined
          : divergencia === 0
            ? 'exato'
            : divergencia > 0
              ? 'sobra'
              : 'falta',
    }
  }, [sessaoExibida, movimentacoes, vendasDinheiro])

  const abrirCaixaHandler = useCallback(
    async (dados: Omit<AberturaCaixaInput, 'filial'>): Promise<boolean> => {
      setIsLoadingAction(true)
      try {
        await caixaService.abrirCaixa({
          ...dados,
          filial: filialSelecionada,
          filialNome: filialSelecionadaNome,
        })
        toast({
          title: 'Caixa aberto com sucesso',
          description: `Sessão de caixa aberta para ${filialSelecionadaNome || filialSelecionada}.`,
        })
        setSessaoEscolhidaId(null)
        await carregarSessao()
        return true
      } catch (err: unknown) {
        const rawMsg = err instanceof Error ? err.message : String(err)
        const isDuplicate = rawMsg.includes('Já existe um caixa aberto')
        toast({
          title: 'Erro ao abrir caixa',
          description: isDuplicate
            ? 'Já existe um caixa aberto para esta filial.'
            : rawMsg || 'Não foi possível abrir o caixa.',
          variant: 'destructive',
        })
        return false
      } finally {
        setIsLoadingAction(false)
      }
    },
    [filialSelecionada, filialSelecionadaNome, carregarSessao],
  )

  const lancarMovimentacaoHandler = useCallback(
    async (dados: Omit<NovaMovimentacaoInput, 'caixa'>): Promise<boolean> => {
      if (!sessaoAberta) {
        toast({
          title: 'Caixa fechado',
          description: 'O caixa está fechado. Abra o caixa para lançar movimentações.',
          variant: 'destructive',
        })
        return false
      }
      setIsLoadingAction(true)
      try {
        const nova = await caixaService.criarMovimentacao({
          ...dados,
          caixa: sessaoAberta.id,
        })
        setMovimentacoes((prev) => {
          if (prev.some((m) => m.id === nova.id)) return prev
          return [...prev, nova].sort((a, b) => a.data.localeCompare(b.data))
        })
        toast({
          title: 'Saída lançada',
          description: `Saída de R$ ${dados.valor.toFixed(2)} registrada no caixa.`,
        })
        return true
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Não foi possível lançar a movimentação.'
        toast({
          title: 'Erro ao lançar saída',
          description: msg,
          variant: 'destructive',
        })
        return false
      } finally {
        setIsLoadingAction(false)
      }
    },
    [sessaoAberta],
  )

  const editarMovimentacaoHandler = useCallback(
    async (id: string, dados: Omit<NovaMovimentacaoInput, 'caixa'>): Promise<boolean> => {
      if (!sessaoAberta) return false
      setIsLoadingAction(true)
      try {
        const atualizada = await caixaService.atualizarMovimentacao(id, dados)
        setMovimentacoes((prev) => prev.map((m) => (m.id === id ? atualizada : m)))
        toast({ title: 'Saída atualizada', description: 'O lançamento foi alterado.' })
        return true
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Não foi possível editar a movimentação.'
        toast({ title: 'Erro ao editar', description: msg, variant: 'destructive' })
        return false
      } finally {
        setIsLoadingAction(false)
      }
    },
    [sessaoAberta],
  )

  const excluirMovimentacaoHandler = useCallback(
    async (id: string): Promise<boolean> => {
      if (!sessaoAberta) return false
      setIsLoadingAction(true)
      try {
        await caixaService.excluirMovimentacao(id)
        setMovimentacoes((prev) => prev.filter((m) => m.id !== id))
        toast({ title: 'Saída excluída', description: 'O lançamento foi removido do caixa.' })
        return true
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Não foi possível excluir a movimentação.'
        toast({ title: 'Erro ao excluir', description: msg, variant: 'destructive' })
        return false
      } finally {
        setIsLoadingAction(false)
      }
    },
    [sessaoAberta],
  )

  const fecharCaixaHandler = useCallback(
    async (dados: Omit<FechamentoCaixaInput, 'caixaId'>): Promise<boolean> => {
      if (!sessaoAberta) {
        toast({
          title: 'Nenhum caixa aberto',
          description: 'Não há caixa aberto para fechar.',
          variant: 'destructive',
        })
        return false
      }
      setIsLoadingAction(true)
      try {
        await caixaService.fecharCaixa({ ...dados, caixaId: sessaoAberta.id })
        toast({
          title: 'Caixa fechado com sucesso',
          description: `O caixa da filial ${filialSelecionadaNome || filialSelecionada} foi fechado.`,
        })
        await carregarSessao()
        return true
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Não foi possível fechar o caixa.'
        toast({
          title: 'Erro ao fechar caixa',
          description: msg,
          variant: 'destructive',
        })
        return false
      } finally {
        setIsLoadingAction(false)
      }
    },
    [sessaoAberta, filialSelecionada, filialSelecionadaNome, carregarSessao],
  )

  return {
    state,
    filiais,
    filialSelecionada,
    filialSelecionadaNome,
    setFilialSelecionada,
    sessaoAberta,
    ultimaSessaoFechada,
    sessaoExibida,
    sessoes,
    somenteLeitura,
    selecionarSessao,
    movimentacoes,
    resumo,
    vendasDinheiro,
    isLoadingAction,
    error,
    carregarSessao,
    abrirCaixa: abrirCaixaHandler,
    lancarMovimentacao: lancarMovimentacaoHandler,
    editarMovimentacao: editarMovimentacaoHandler,
    excluirMovimentacao: excluirMovimentacaoHandler,
    fecharCaixa: fecharCaixaHandler,
  }
}
