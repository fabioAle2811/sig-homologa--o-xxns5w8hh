import { useMemo, useCallback } from 'react'
import { useContagens } from '@/hooks/use-contagens'
import { useContagemItens } from '@/hooks/use-contagem-itens'
import { updateContagemItem as svcUpdateItem } from '@/services/contagem-itens'
import {
  updateContagem as svcUpdateContagem,
  finalizarContagem as svcFinalizeContagem,
  validateContagem as svcValidateContagem,
} from '@/services/contagens'
import type {
  Contagem,
  ContagemItem,
  ContagemItemUpdateInput,
  ContagemProgress,
  ContagemSummary,
  ContagemUpdateInput,
} from '@/types/contagens'

export interface GroupedAmbienteItems {
  ambienteId: string | null
  ambienteNome: string
  itens: ContagemItem[]
}

export interface UseContagemDetailResult {
  contagem: Contagem | null
  itens: ContagemItem[]
  groupedItens: GroupedAmbienteItems[]
  progress: ContagemProgress
  summary: ContagemSummary
  loadingContagem: boolean
  loadingItens: boolean
  errorContagem: boolean
  errorItens: boolean
  refetchContagem: () => Promise<void>
  refetchItens: () => Promise<void>
  updateItem: (id: string, data: ContagemItemUpdateInput) => Promise<ContagemItem>
  updateContagemItem: (
    id: string,
    estoque_fisico: number | null,
    contagem_parciais: number[] | null,
    conferido: boolean,
    divergencia: number | null,
  ) => Promise<ContagemItem>
  updateContagem: (id: string, data: ContagemUpdateInput) => Promise<Contagem>
  deleteContagem: () => Promise<void>
  finalizeContagem: () => Promise<void>
  finalizarContagem: () => Promise<void>
  conferirContagem: () => Promise<void>
  validateContagem: (gestorValidadorId: string) => Promise<Contagem>
}

/**
 * Combines useContagens and useContagemItens for a single contagem, computing
 * progress and summary metrics and exposing the finalization/conferir/validate logic.
 */
export function useContagemDetail(contagemId: string | undefined): UseContagemDetailResult {
  const {
    contagens,
    loading: loadingContagem,
    error: errorContagem,
    refetch: refetchContagens,
    updateContagem: svcUpdateC,
    deleteContagem: svcDeleteC,
    finalizarContagem: svcFinalizeC,
    validateContagem: svcValidateC,
  } = useContagens()

  const contagem = useMemo(
    () => (contagemId ? (contagens.find((c) => c.id === contagemId) ?? null) : null),
    [contagens, contagemId],
  )

  const {
    itens,
    loading: loadingItens,
    error: errorItens,
    refetch: refetchItens,
    updateItem: svcUpdateIt,
    updateContagemItem: svcUpdateContagemIt,
  } = useContagemItens(contagemId, !!contagemId)

  // Group items by ambienteId
  const groupedItens: GroupedAmbienteItems[] = useMemo(() => {
    const map = new Map<string, { nome: string; items: ContagemItem[] }>()
    const semAmbienteKey = '__SEM_AMBIENTE__'

    for (const item of itens) {
      const ambId = item.ambienteId || null
      const ambNome = item.expand?.ambienteId?.nome || (ambId ? 'Ambiente' : 'Sem ambiente')

      const key = ambId || semAmbienteKey
      if (!map.has(key)) {
        map.set(key, {
          nome: ambId ? ambNome : 'Sem ambiente',
          items: [],
        })
      }
      map.get(key)!.items.push(item)
    }

    const result: GroupedAmbienteItems[] = []
    for (const [key, val] of map.entries()) {
      result.push({
        ambienteId: key === semAmbienteKey ? null : key,
        ambienteNome: val.nome,
        itens: val.items,
      })
    }

    return result
  }, [itens])

  const progress: ContagemProgress = useMemo(() => {
    const total = contagem?.total_itens ?? itens.length
    const conferidos = contagem?.itens_conferidos ?? itens.filter((i) => i.conferido).length
    const percentage = total > 0 ? Math.round((conferidos / total) * 100) : 0
    return { conferidos, total, percentage }
  }, [contagem, itens])

  const summary: ContagemSummary = useMemo(() => {
    const totalItens = itens.length
    const itensConferidos = itens.filter((i) => i.conferido).length
    const divergenciaTotal = itens.reduce((sum, i) => sum + (i.divergencia ?? 0), 0)
    const itensComDivergencia = itens.filter(
      (i) => i.divergencia !== null && i.divergencia !== 0,
    ).length
    return { totalItens, itensConferidos, divergenciaTotal, itensComDivergencia }
  }, [itens])

  const refetchContagem = useCallback(() => refetchContagens(), [refetchContagens])

  const updateItem = useCallback(
    (id: string, data: ContagemItemUpdateInput) => svcUpdateItem(id, data),
    [],
  )

  const updateContagemItem = useCallback(
    (
      id: string,
      estoque_fisico: number | null,
      contagem_parciais: number[] | null,
      conferido: boolean,
      divergencia: number | null,
    ) => svcUpdateContagemIt(id, estoque_fisico, contagem_parciais, conferido, divergencia),
    [svcUpdateContagemIt],
  )

  const updateContagem = useCallback(
    (id: string, data: ContagemUpdateInput) => svcUpdateC(id, data),
    [svcUpdateC],
  )

  const finalizeContagem = useCallback(async () => {
    if (!contagemId) return
    await svcFinalizeC(contagemId)
  }, [contagemId, svcFinalizeC])

  const conferirContagem = useCallback(async () => {
    if (!contagemId) return
    await svcUpdateContagem(contagemId, { status: 'Conferida' })
  }, [contagemId, svcUpdateC])

  const validateContagem = useCallback(
    async (gestorValidadorId: string) => {
      if (!contagemId) throw new Error('Contagem não identificada.')
      return await svcValidateC(contagemId, gestorValidadorId)
    },
    [contagemId, svcValidateC],
  )

  const deleteContagem = useCallback(async () => {
    if (!contagemId) return
    await svcDeleteC(contagemId)
  }, [contagemId, svcDeleteC])

  return {
    contagem,
    itens,
    groupedItens,
    progress,
    summary,
    loadingContagem,
    loadingItens,
    errorContagem,
    errorItens,
    refetchContagem,
    refetchItens,
    updateItem,
    updateContagemItem,
    updateContagem,
    deleteContagem,
    finalizeContagem,
    finalizarContagem: finalizeContagem,
    conferirContagem,
    validateContagem,
  }
}

export default useContagemDetail
