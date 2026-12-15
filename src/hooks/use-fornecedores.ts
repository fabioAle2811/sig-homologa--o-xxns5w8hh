import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import {
  fetchFornecedores,
  createFavorecido as svcCreate,
  updateFavorecido as svcUpdate,
  fetchLinkedSkusMap,
  type FornecedorCreateInput,
  type FornecedorUpdateInput,
  type LinkedSKU,
} from '@/services/fornecedores'
import type { Fornecedor } from '@/types/inventory'

export interface UseFornecedoresResult {
  favorecidos: Fornecedor[]
  /** map of favorecido id -> linked SKUs (codigo + item) */
  linkedSkusMap: Map<string, LinkedSKU[]>
  total: number
  loading: boolean
  error: boolean
  refetch: () => Promise<void>
  refreshLinked: () => Promise<void>
  createFavorecido: (data: FornecedorCreateInput) => Promise<Fornecedor>
  updateFavorecido: (id: string, data: FornecedorUpdateInput) => Promise<Fornecedor>
}

/**
 * Manages the local cache of fornecedores (favorecidos) records for the
 * Gestão de Favorecidos page: fetches the full list once, keeps it fresh via
 * realtime INSERT/UPDATE events (no polling), resolves the linked-SKU counts
 * and exposes create/update operations.
 */
export function useFornecedores(): UseFornecedoresResult {
  const [favorecidos, setFavorecidos] = useState<Fornecedor[]>([])
  const [linkedSkusMap, setLinkedSkusMap] = useState<Map<string, LinkedSKU[]>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const ref = useRef<Fornecedor[]>([])
  ref.current = favorecidos

  const loadLinked = useCallback(async (list: Fornecedor[]) => {
    const ids = list.map((f) => f.id)
    if (ids.length === 0) {
      setLinkedSkusMap(new Map())
      return
    }
    try {
      const map = await fetchLinkedSkusMap(ids)
      setLinkedSkusMap(map)
    } catch (e) {
      console.error('Error fetching linked skus', e)
    }
  }, [])

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await fetchFornecedores()
      setFavorecidos(data)
      await loadLinked(data)
    } catch (e: unknown) {
      if (
        e &&
        typeof e === 'object' &&
        ('isAbort' in e || (e as Record<string, unknown>).status === 0)
      ) {
        return
      }
      console.error('Error fetching fornecedores', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [loadLinked])

  useEffect(() => {
    refetch()
  }, [refetch])

  const refreshLinked = useCallback(async () => {
    await loadLinked(ref.current)
  }, [loadLinked])

  // Realtime: react to INSERT and UPDATE only. No polling.
  const handleRealtime = useCallback(
    (e: RecordSubscription<Fornecedor>) => {
      const record = e.record
      if (!record) return
      if (e.action !== 'create' && e.action !== 'update') return
      setFavorecidos((prev) => {
        const idx = prev.findIndex((it) => it.id === record.id)
        if (idx === -1) {
          const next = [...prev, record]
          next.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
          return next
        }
        const next = prev.slice()
        next[idx] = record
        return next
      })
      // linked SKUs may have changed when this record updates; refresh lazily.
      refreshLinked()
    },
    [refreshLinked],
  )

  useRealtime<Fornecedor>('fornecedores', handleRealtime)

  // Also keep linked counts fresh when skus change.
  const handleSkuRealtime = useCallback(() => {
    refreshLinked()
  }, [refreshLinked])
  useRealtime('skus', handleSkuRealtime)

  const createFavorecido = useCallback(async (data: FornecedorCreateInput) => {
    const created = await svcCreate(data)
    return created
  }, [])

  const updateFavorecido = useCallback(async (id: string, data: FornecedorUpdateInput) => {
    const updated = await svcUpdate(id, data)
    return updated
  }, [])

  const total = useMemo(() => favorecidos.length, [favorecidos])

  return {
    favorecidos,
    linkedSkusMap,
    total,
    loading,
    error,
    refetch,
    refreshLinked,
    createFavorecido,
    updateFavorecido,
  }
}

export default useFornecedores
