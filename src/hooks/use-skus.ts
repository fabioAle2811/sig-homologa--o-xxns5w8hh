import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import { fetchAllSKUs, createSKU as svcCreateSKU, updateSKU as svcUpdateSKU } from '@/services/skus'
import type { SKU } from '@/types/inventory'

export type SkuMutationData = Omit<
  SKU,
  'id' | 'created' | 'updated' | 'collectionId' | 'collectionName'
> & {
  origem_plano?: boolean
}

export interface UseSkusResult {
  items: SKU[]
  /** lookup of SKU id -> its parent's item name (resolved from the items list) */
  parentMap: Map<string, string>
  /** SKUs eligible to be a parent (natureza Produção or Venda) */
  parentOptions: SKU[]
  total: number
  loading: boolean
  error: boolean
  refetch: () => Promise<void>
  createItem: (data: SkuMutationData) => Promise<SKU>
  updateItem: (id: string, data: Partial<SkuMutationData>) => Promise<SKU>
}

/**
 * Manages the local cache of SKU records for the Gestão de Itens page:
 * fetches the full list once, keeps it fresh via realtime INSERT/UPDATE
 * events (no polling), and exposes create/update operations.
 *
 * It also derives a `parentMap` (id -> parent item name) and `parentOptions`
 * (SKUs whose natureza is Produção or Venda) so the Insumos page can resolve
 * and edit the `item_pai` relation without extra requests.
 */
export function useSkus(): UseSkusResult {
  const [items, setItems] = useState<SKU[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const itemsRef = useRef<SKU[]>([])
  itemsRef.current = items

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await fetchAllSKUs()
      console.log(
        '[useSkus.refetch] fetchAllSKUs returned',
        data.length,
        'items; sample:',
        data.slice(0, 2),
      )
      setItems(data)
    } catch (e) {
      console.error('[useSkus.refetch] Error fetching SKUs', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refetch()
  }, [refetch])

  // Realtime: react to INSERT and UPDATE only. No polling.
  const handleRealtime = useCallback((e: RecordSubscription<SKU>) => {
    try {
      const rawRecord = e.record
      if (!rawRecord) return
      if (e.action === 'delete') {
        setItems((prev) => {
          const idx = prev.findIndex((it) => it.id === rawRecord.id)
          if (idx === -1) return prev
          const next = prev.slice()
          next.splice(idx, 1)
          return next
        })
        return
      }

      const record: SKU = { ...rawRecord }
      if (record.codigo === undefined || record.codigo === null) {
        console.warn(
          '[useSkus.handleRealtime] Ignorando evento realtime com codigo undefined/null:',
          record,
        )
        return
      }

      setItems((prev) => {
        const idx = prev.findIndex((it) => it.id === record.id)
        // insert
        if (idx === -1) {
          return [...prev, record]
        }
        // update: preserve expand from previous item if available
        const next = prev.slice()
        next[idx] = {
          ...record,
          expand: prev[idx]?.expand,
        }
        return next
      })
    } catch (err) {
      console.warn('[useSkus.handleRealtime] Erro ao processar evento realtime:', err)
    }
  }, [])

  useRealtime<SKU>('skus', handleRealtime)

  const createItem = useCallback(async (data: SkuMutationData) => {
    const created = await svcCreateSKU(data)
    return created
  }, [])

  const updateItem = useCallback(async (id: string, data: Partial<SkuMutationData>) => {
    const updated = await svcUpdateSKU(id, data)
    return updated
  }, [])

  // Resolve parent SKU names and eligible parents from the loaded items.
  const parentMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const it of items) {
      map.set(it.id, it.item)
    }
    return map
  }, [items])

  const parentOptions = useMemo(
    () =>
      items.filter((it) => {
        try {
          // natureza is now a relation ID. Without `expand`, the record may
          // still carry a legacy string value ("Produção" / "Venda") or a
          // relation id — only match the legacy string case here. Relation-id
          // resolution is handled by the Insumos page via its natureza cache.
          const nat = (it as any)?.natureza
          if (typeof nat !== 'string') return false
          return nat === 'Produção' || nat === 'Venda'
        } catch {
          return false
        }
      }),
    [items],
  )

  return {
    items,
    parentMap,
    parentOptions,
    total: items.length,
    loading,
    error,
    refetch,
    createItem,
    updateItem,
  }
}

export default useSkus
