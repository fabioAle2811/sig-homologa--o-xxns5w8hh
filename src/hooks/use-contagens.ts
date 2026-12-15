import { useState, useEffect, useCallback, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import {
  fetchContagens,
  fetchContagemById,
  createContagem as svcCreate,
  updateContagem as svcUpdate,
  deleteContagem as svcDelete,
  finalizarContagem as svcFinalize,
  finalizeContagem as svcFinalizeAjuste,
  validateContagem as svcValidate,
  type ContagemCreateInput,
  type ContagemUpdateInput,
  type FinalizeContagemResponse,
} from '@/services/contagens'
import type { Contagem } from '@/types/contagens'
import { normalizeContagem } from '@/lib/contagem-normalizer'

export interface UseContagensResult {
  contagens: Contagem[]
  total: number
  loading: boolean
  error: boolean
  finalizeLoading: boolean
  finalizeError: string | null
  refetch: () => Promise<void>
  createContagem: (data: ContagemCreateInput) => Promise<Contagem>
  updateContagem: (id: string, data: ContagemUpdateInput) => Promise<Contagem>
  deleteContagem: (id: string) => Promise<void>
  finalizarContagem: (id: string) => Promise<Contagem>
  finalizeContagem: (contagemId: string) => Promise<FinalizeContagemResponse>
  validateContagem: (id: string, gestorValidadorId: string) => Promise<Contagem>
}

/**
 * Manages the local cache of contagens records: fetches the full list once,
 * keeps it fresh via realtime INSERT/UPDATE events (no polling) and exposes
 * create/update/finalizar/validate operations.
 */
export function useContagens(): UseContagensResult {
  const [contagens, setContagens] = useState<Contagem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await fetchContagens()
      const normalizedList = Array.isArray(data)
        ? data.map((c) => {
            try {
              return normalizeContagem(c)
            } catch {
              return c
            }
          })
        : []
      setContagens(normalizedList)
    } catch (e) {
      console.error('Error fetching contagens', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refetch()
  }, [refetch])

  const handleRealtime = useCallback(async (e: RecordSubscription<Contagem>) => {
    try {
      const record = e.record
      if (!record) return
      if (e.action !== 'create' && e.action !== 'update') return

      // Re-fetch record with expanded relations if needed
      let fullRecord = record
      try {
        fullRecord = await fetchContagemById(record.id)
      } catch {
        /* intentionally ignored */
      }

      setContagens((prev) => {
        try {
          const idx = prev.findIndex((it) => it.id === fullRecord.id)
          if (idx === -1) {
            const normalized = normalizeContagem(fullRecord)
            return [normalized, ...prev]
          }
          const existing = prev[idx]
          const normalized = normalizeContagem(fullRecord, existing)
          const next = prev.slice()
          next[idx] = normalized
          return next
        } catch (innerErr) {
          console.error('[useContagens] Erro defensivo no merge realtime:', innerErr)
          return prev
        }
      })
    } catch (err) {
      console.error('[useContagens] Falha no handler realtime:', err)
    }
  }, [])

  useRealtime<Contagem>('contagens', handleRealtime)

  const createContagem = useCallback((data: ContagemCreateInput) => svcCreate(data), [])
  const updateContagem = useCallback(
    (id: string, data: ContagemUpdateInput) => svcUpdate(id, data),
    [],
  )
  const [finalizeLoading, setFinalizeLoading] = useState(false)
  const [finalizeError, setFinalizeError] = useState<string | null>(null)

  const deleteContagem = useCallback(async (id: string) => {
    await svcDelete(id)
    setContagens((prev) => prev.filter((c) => c.id !== id))
  }, [])

  const finalizarContagem = useCallback((id: string) => svcFinalize(id), [])

  const finalizeContagem = useCallback(
    async (contagemId: string) => {
      setFinalizeLoading(true)
      setFinalizeError(null)
      try {
        const response = await svcFinalizeAjuste(contagemId)
        await refetch()
        return response
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : 'Nao foi possivel finalizar a contagem.'
        setFinalizeError(message)
        throw err
      } finally {
        setFinalizeLoading(false)
      }
    },
    [refetch],
  )

  const validateContagem = useCallback(
    (id: string, gestorValidadorId: string) => svcValidate(id, gestorValidadorId),
    [],
  )

  const total = useMemo(() => contagens.length, [contagens])

  return {
    contagens,
    total,
    loading,
    error,
    finalizeLoading,
    finalizeError,
    refetch,
    createContagem,
    updateContagem,
    deleteContagem,
    finalizarContagem,
    finalizeContagem,
    validateContagem,
  }
}

export default useContagens
