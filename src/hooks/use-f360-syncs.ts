import { useState, useEffect, useCallback, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import {
  fetchSyncs,
  triggerSync as svcTriggerSync,
  checkPending as svcCheckPending,
} from '@/services/f360'
import type { F360Sync, F360SyncResponse, F360CheckPendingResponse } from '@/types/f360'

export interface UseF360SyncsResult {
  syncs: F360Sync[]
  loading: boolean
  error: string | null
  triggerSync: () => Promise<F360SyncResponse>
  checkPending: () => Promise<F360CheckPendingResponse>
  refresh: () => Promise<void>
}

/**
 * Gerencia o estado local dos registros de f360_syncs: busca a lista completa
 * uma vez, mantém atualizada via eventos realtime INSERT/UPDATE (sem polling)
 * e expõe as ações de disparar sync e verificar pendentes.
 */
export function useF360Syncs(): UseF360SyncsResult {
  const [syncs, setSyncs] = useState<F360Sync[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await fetchSyncs()
      setSyncs(data)
    } catch (e) {
      console.error('Erro ao buscar sincronizações F360', e)
      setError('Não foi possível carregar as sincronizações.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
  }, [refresh])

  const handleRealtime = useCallback((e: RecordSubscription<F360Sync>) => {
    const record = e.record
    if (!record) return
    if (e.action !== 'create' && e.action !== 'update') return
    setSyncs((prev) => {
      const idx = prev.findIndex((it) => it.id === record.id)
      if (idx === -1) {
        return [record, ...prev]
      }
      const next = prev.slice()
      next[idx] = record
      return next
    })
  }, [])

  useRealtime<F360Sync>('f360_syncs', handleRealtime)

  const triggerSync = useCallback(async () => {
    try {
      return await svcTriggerSync()
    } catch (e) {
      console.error('Erro ao disparar sincronização F360', e)
      throw new Error('Não foi possível iniciar a sincronização.')
    }
  }, [])

  const checkPending = useCallback(async () => {
    try {
      return await svcCheckPending()
    } catch (e) {
      console.error('Erro ao verificar sincronizações pendentes', e)
      throw new Error('Não foi possível verificar as sincronizações pendentes.')
    }
  }, [])

  const sortedSyncs = useMemo(
    () => [...syncs].sort((a, b) => new Date(b.created).getTime() - new Date(a.created).getTime()),
    [syncs],
  )

  return {
    syncs: sortedSyncs,
    loading,
    error,
    triggerSync,
    checkPending,
    refresh,
  }
}

export default useF360Syncs
