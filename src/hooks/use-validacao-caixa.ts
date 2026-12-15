import { useState, useEffect, useCallback, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import { useAuth } from '@/context/AuthContext'
import { useRealtime } from '@/hooks/use-realtime'
import { caixaValidacaoService } from '@/services/caixaValidacaoService'
import type { MovimentacaoCaixa, CaixaFilial, BranchOption } from '@/types/caixa'
import { fetchActiveBranches } from '@/services/branch'

export type ValidacaoCaixaStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface ValidacaoFiltros {
  filial: 'todas' | CaixaFilial
  dataDe?: string
  dataAte?: string
}

export interface UseValidacaoCaixaResult {
  status: ValidacaoCaixaStatus
  filiais: BranchOption[]
  movimentacoes: MovimentacaoCaixa[]
  filteredMovimentacoes: MovimentacaoCaixa[]
  totalPendentes: number
  hasAccess: boolean
  filtros: ValidacaoFiltros
  setFiltros: React.Dispatch<React.SetStateAction<ValidacaoFiltros>>
  refetch: () => Promise<void>
  aprovar: (mov: MovimentacaoCaixa) => Promise<string>
  rejeitar: (id: string, motivo: string) => Promise<void>
  actionLoadingId: string | null
}

const ALLOWED_ROLES = ['admin', 'financeiro', 'gerente_filial', 'Admin']

export function useValidacaoCaixa(): UseValidacaoCaixaResult {
  const { user, role } = useAuth()
  const [status, setStatus] = useState<ValidacaoCaixaStatus>('idle')
  const [filiais, setFiliais] = useState<BranchOption[]>([])
  const [movimentacoes, setMovimentacoes] = useState<MovimentacaoCaixa[]>([])
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null)
  const [filtros, setFiltros] = useState<ValidacaoFiltros>({
    filial: 'todas',
    dataDe: '',
    dataAte: '',
  })

  // Carrega filiais ativas do helper compartilhado
  useEffect(() => {
    let active = true
    fetchActiveBranches()
      .then((list) => {
        if (active) setFiliais(list)
      })
      .catch((err) => {
        console.error('[useValidacaoCaixa] Falha ao carregar filiais:', err)
      })
    return () => {
      active = false
    }
  }, [])

  // Role guard check
  const currentRole = role || (user as { role?: string } | null)?.role || ''
  const hasAccess = ALLOWED_ROLES.includes(currentRole)

  const carregarMovimentacoes = useCallback(async () => {
    if (!hasAccess) return

    setStatus('loading')
    try {
      const records = await caixaValidacaoService.listMovimentacoesPendentes()
      setMovimentacoes(records)
      setStatus('ready')
    } catch (err) {
      console.error('[useValidacaoCaixa] Falha ao carregar movimentações:', err)
      setStatus('error')
    }
  }, [hasAccess])

  // Carga inicial
  useEffect(() => {
    if (hasAccess) {
      carregarMovimentacoes()
    } else {
      setStatus('ready')
    }
  }, [hasAccess, carregarMovimentacoes])

  // Escuta realtime em movimentacoes_caixa (INSERT e UPDATE) sem polling
  const handleRealtime = useCallback(async (event: RecordSubscription<MovimentacaoCaixa>) => {
    const action = event.action
    const record = event.record

    if (action === 'delete') {
      setMovimentacoes((prev) => prev.filter((item) => item.id !== record.id))
      return
    }

    // Ao criar ou atualizar, precisamos ter os expands (plano_conta, caixa, fornecedor, etc.)
    try {
      const fullRecord = await pb
        .collection<MovimentacaoCaixa>('movimentacoes_caixa')
        .getOne(record.id, {
          expand: 'caixa.filial,plano_conta,fornecedor,conta_pagamento,criado_por',
          requestKey: null,
        })

      setMovimentacoes((prev) => {
        const index = prev.findIndex((m) => m.id === fullRecord.id)

        // Se a movimentação não está mais pendente
        if (fullRecord.status !== 'pendente') {
          // Se já existia na lista local, podemos atualizá-la ou mantê-la atualizada
          // para mostrar o badge de status antes de sumir no refetch
          if (index >= 0) {
            const updatedList = [...prev]
            updatedList[index] = fullRecord
            return updatedList
          }
          return prev
        }

        // Se é pendente e já existia, atualiza
        if (index >= 0) {
          const updatedList = [...prev]
          updatedList[index] = fullRecord
          return updatedList.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())
        }

        // Se é pendente e nova (INSERT), adiciona ordenado por data desc
        const newList = [fullRecord, ...prev]
        return newList.sort((a, b) => new Date(b.data).getTime() - new Date(a.data).getTime())
      })
    } catch (e) {
      console.warn('[useValidacaoCaixa] Falha ao obter detalhes realtime do registro:', e)
    }
  }, [])

  useRealtime<MovimentacaoCaixa>('movimentacoes_caixa', handleRealtime, hasAccess)

  // Filtros locais (filial e intervalo de datas)
  const filteredMovimentacoes = useMemo(() => {
    return movimentacoes.filter((item) => {
      // 1. Filtro por Filial (filtros.filial pode ser o id da filial ou o nome da filial)
      if (filtros.filial !== 'todas') {
        const caixaObj = item.expand?.caixa as
          | {
              filial?: string | { id: string; nome: string }
              expand?: { filial?: { id: string; nome: string } }
            }
          | undefined

        const filialId =
          caixaObj?.expand?.filial?.id ||
          (typeof caixaObj?.filial === 'object' && caixaObj.filial?.id) ||
          (typeof caixaObj?.filial === 'string' ? caixaObj.filial : '')

        const filialNome =
          caixaObj?.expand?.filial?.nome ||
          (typeof caixaObj?.filial === 'object' && caixaObj.filial?.nome) ||
          ''

        const target = filtros.filial
        const matchesId = filialId && filialId === target
        const matchesNome =
          filialNome && (filialNome === target || filialNome.toLowerCase() === target.toLowerCase())

        if (!matchesId && !matchesNome) {
          return false
        }
      }

      // 2. Filtro por data inicial
      if (filtros.dataDe?.trim()) {
        const movData = item.data.slice(0, 10)
        if (movData < filtros.dataDe.trim()) {
          return false
        }
      }

      // 3. Filtro por data final
      if (filtros.dataAte?.trim()) {
        const movData = item.data.slice(0, 10)
        if (movData > filtros.dataAte.trim()) {
          return false
        }
      }

      return true
    })
  }, [movimentacoes, filtros])

  // Contagem de movimentações que ainda estão no status pendente
  const totalPendentes = useMemo(() => {
    return movimentacoes.filter((m) => m.status === 'pendente').length
  }, [movimentacoes])

  // Aprovação
  const aprovar = useCallback(async (mov: MovimentacaoCaixa): Promise<string> => {
    setActionLoadingId(mov.id)
    try {
      const result = await caixaValidacaoService.aprovarMovimentacao(mov)
      // Atualiza estado local imediatamente
      setMovimentacoes((prev) =>
        prev.map((item) => (item.id === mov.id ? result.movimentacao : item)),
      )
      return result.lancamentoId
    } finally {
      setActionLoadingId(null)
    }
  }, [])

  // Rejeição
  const rejeitar = useCallback(async (id: string, motivo: string): Promise<void> => {
    setActionLoadingId(id)
    try {
      const updated = await caixaValidacaoService.rejeitarMovimentacao(id, motivo)
      // Atualiza estado local imediatamente
      setMovimentacoes((prev) => prev.map((item) => (item.id === id ? updated : item)))
    } finally {
      setActionLoadingId(null)
    }
  }, [])

  return {
    status,
    filiais,
    movimentacoes,
    filteredMovimentacoes,
    totalPendentes,
    hasAccess,
    filtros,
    setFiltros,
    refetch: carregarMovimentacoes,
    aprovar,
    rejeitar,
    actionLoadingId,
  }
}
