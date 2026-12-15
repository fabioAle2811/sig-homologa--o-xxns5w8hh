import { useState, useEffect, useCallback, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import {
  fetchContagemItens,
  updateContagemItem as svcUpdate,
  createContagemItensBatch as svcCreateBatch,
  type ContagemItemCreateInput,
  type ContagemItemUpdateInput,
} from '@/services/contagem-itens'
import type { ContagemItem } from '@/types/contagens'
import { normalizeContagemItem } from '@/lib/contagem-normalizer'

export interface UseContagemItensResult {
  itens: ContagemItem[]
  total: number
  loading: boolean
  error: boolean
  refetch: () => Promise<void>
  updateItem: (id: string, data: ContagemItemUpdateInput) => Promise<ContagemItem>
  updateContagemItem: (
    id: string,
    estoque_fisico: number | null,
    contagem_parciais: number[] | null,
    conferido: boolean,
    divergencia: number | null,
  ) => Promise<ContagemItem>
  createBatch: (items: ContagemItemCreateInput[]) => Promise<ContagemItem[]>
}

/**
 * Manages the local cache of contagem_itens records for a single contagem:
 * fetches the items filtered by contagem id, keeps them fresh via realtime
 * INSERT/UPDATE events (no polling) and exposes update + batch create ops.
 */
export function useContagemItens(
  contagemId: string | undefined,
  enabled: boolean = true,
): UseContagemItensResult {
  const [itens, setItens] = useState<ContagemItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const refetch = useCallback(async () => {
    if (!contagemId) {
      setItens([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError(false)
    try {
      const data = await fetchContagemItens(contagemId)
      const normalizedList = Array.isArray(data)
        ? data.map((item) => {
            try {
              return normalizeContagemItem(item)
            } catch {
              return item
            }
          })
        : []
      setItens(normalizedList)
    } catch (e) {
      console.error('Error fetching contagem_itens', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [contagemId])

  useEffect(() => {
    if (!enabled) return
    refetch()
  }, [refetch, enabled])

  const handleRealtime = useCallback(
    (e: RecordSubscription<ContagemItem>) => {
      try {
        const record = e.record
        if (!record) return
        if (!contagemId) return
        // Only react to items belonging to this contagem.
        const belongs = Array.isArray(record.contagem)
          ? record.contagem.includes(contagemId)
          : record.contagem === contagemId
        if (!belongs) return
        if (e.action !== 'create' && e.action !== 'update') return

        setItens((prev) => {
          try {
            const idx = prev.findIndex((it) => it.id === record.id)
            if (idx === -1) {
              const normalized = normalizeContagemItem(record)
              const next = [...prev, normalized]
              next.sort((a, b) => {
                const oa = a.ordem ?? 0
                const ob = b.ordem ?? 0
                if (oa !== ob) return oa - ob
                return (a.item || '').localeCompare(b.item || '', 'pt-BR')
              })
              return next
            }
            const existing = prev[idx]
            const normalized = normalizeContagemItem(record, existing)
            const next = prev.slice()
            next[idx] = normalized
            return next
          } catch (innerErr) {
            console.error('[useContagemItens] Erro defensivo no merge realtime:', innerErr)
            return prev
          }
        })
      } catch (err) {
        console.error('[useContagemItens] Falha no handler realtime:', err)
      }
    },
    [contagemId],
  )

  useRealtime<ContagemItem>('contagem_itens', handleRealtime, enabled && !!contagemId)

  const updateItem = useCallback(
    (id: string, data: ContagemItemUpdateInput) => svcUpdate(id, data),
    [],
  )

  const updateContagemItem = useCallback(
    (
      id: string,
      estoque_fisico: number | null,
      contagem_parciais: number[] | null,
      conferido: boolean,
      divergencia: number | null,
    ) =>
      svcUpdate(id, {
        estoque_fisico,
        contagem_parciais,
        conferido,
        divergencia,
      }),
    [],
  )

  const createBatch = useCallback((items: ContagemItemCreateInput[]) => svcCreateBatch(items), [])

  const total = useMemo(() => itens.length, [itens])

  return {
    itens,
    total,
    loading,
    error,
    refetch,
    updateItem,
    updateContagemItem,
    createBatch,
  }
}

export default useContagemItens
