import { useState, useEffect, useCallback } from 'react'
import type { RecordSubscription } from 'pocketbase'
import pb from '@/lib/pocketbase/client'
import useRealtime from '@/hooks/use-realtime'
import type { F360Sync } from '@/types/f360'

export interface UseF360SyncDetailResult {
  sync: F360Sync | null
  loading: boolean
  error: boolean
  notFound: boolean
  refetch: () => Promise<void>
}

/**
 * Busca um único registro da coleção f360_syncs pelo id, tratando os estados
 * de loading, notFound e error. Mantém o registro atualizado via realtime
 * (UPDATE) sem necessidade de polling.
 */
export function useF360SyncDetail(id: string | undefined): UseF360SyncDetailResult {
  const [sync, setSync] = useState<F360Sync | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [notFound, setNotFound] = useState(false)

  const fetchOne = useCallback(async () => {
    if (!id) {
      setNotFound(true)
      setLoading(false)
      return
    }
    setLoading(true)
    setError(false)
    setNotFound(false)
    try {
      const rec = await pb.collection('f360_syncs').getOne<F360Sync>(id, {
        requestKey: null,
      })
      setSync(rec)
    } catch (e: any) {
      const status = e?.status ?? e?.response?.status ?? e?.originalError?.status
      if (status === 404) {
        setNotFound(true)
        setSync(null)
      } else {
        setError(true)
      }
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    fetchOne()
  }, [fetchOne])

  const handleRealtime = useCallback(
    (e: RecordSubscription<F360Sync>) => {
      if (!e.record) return
      if (e.record.id !== id) return
      if (e.action === 'update' || e.action === 'create') {
        setSync(e.record)
      } else if (e.action === 'delete') {
        setNotFound(true)
        setSync(null)
      }
    },
    [id],
  )

  useRealtime<F360Sync>('f360_syncs', handleRealtime)

  return {
    sync,
    loading,
    error,
    notFound,
    refetch: fetchOne,
  }
}

export default useF360SyncDetail
