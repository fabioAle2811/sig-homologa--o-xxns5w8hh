import { useState, useEffect, useMemo, useCallback } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import type {
  TipoFavorecido,
  TipoFavorecidoCreateInput,
  TipoFavorecidoUpdateInput,
} from '@/types/tiposFavorecido'
import * as tiposFavorecidoService from '@/services/tiposFavorecido'

/** Ordena por ordem ascendente (null => 0) e depois por nome ascendente. */
function sortTipos(items: TipoFavorecido[]): TipoFavorecido[] {
  return [...items].sort((a, b) => {
    const oa = a.ordem ?? 0
    const ob = b.ordem ?? 0
    if (oa !== ob) return oa - ob
    return (a.nome || '').localeCompare(b.nome || '')
  })
}

export function useTiposFavorecido(externalSearchQuery?: string) {
  const [allTipos, setAllTipos] = useState<TipoFavorecido[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [internalSearchQuery, setInternalSearchQuery] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  const activeSearch = externalSearchQuery !== undefined ? externalSearchQuery : internalSearchQuery

  // Debounce da busca (300ms)
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedSearch(activeSearch.trim()), 300)
    return () => clearTimeout(handler)
  }, [activeSearch])

  const refetch = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await tiposFavorecidoService.list()
      setAllTipos(data)
    } catch (e) {
      console.error('Error fetching tipos favorecido', e)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refetch()
  }, [refetch])

  // Realtime: escuta INSERT, UPDATE e DELETE na coleção tipos_favorecido.
  // Cancela a inscrição ao desmontar (useRealtime cuida do unsubscribe).
  useRealtime<TipoFavorecido>(
    'tipos_favorecido',
    useCallback((e: RecordSubscription<TipoFavorecido>) => {
      const record = e.record
      if (!record) return
      if (e.action === 'delete') {
        setAllTipos((prev) => prev.filter((it) => it.id !== record.id))
      } else {
        setAllTipos((prev) => {
          const idx = prev.findIndex((it) => it.id === record.id)
          if (idx === -1) return [record, ...prev]
          const next = prev.slice()
          next[idx] = record
          return next
        })
      }
    }, []),
  )

  // Lista filtrada (por nome, case-insensitive) e ordenada.
  const tipos = useMemo(() => {
    const term = debouncedSearch.toLowerCase()
    const filtered = term
      ? allTipos.filter((t) => (t.nome || '').toLowerCase().includes(term))
      : allTipos
    return sortTipos(filtered)
  }, [allTipos, debouncedSearch])

  // Total de tipos ativos — usado no badge da aba.
  const count = useMemo(() => allTipos.filter((t) => t.ativo).length, [allTipos])

  const createTipo = useCallback(async (data: TipoFavorecidoCreateInput) => {
    const res = await tiposFavorecidoService.create(data)
    setAllTipos((prev) => [res, ...prev.filter((i) => i.id !== res.id)])
    return res
  }, [])

  const updateTipo = useCallback(async (id: string, data: TipoFavorecidoUpdateInput) => {
    const res = await tiposFavorecidoService.update(id, data)
    setAllTipos((prev) => prev.map((i) => (i.id === id ? res : i)))
    return res
  }, [])

  const deleteTipo = useCallback(async (id: string) => {
    await tiposFavorecidoService.remove(id)
    setAllTipos((prev) => prev.filter((i) => i.id !== id))
  }, [])

  const toggleAtivo = useCallback(async (item: TipoFavorecido) => {
    await tiposFavorecidoService.update(item.id, { ativo: !item.ativo })
  }, [])

  return {
    tipos,
    loading,
    error,
    refetch,
    createTipo,
    updateTipo,
    deleteTipo,
    toggleAtivo,
    searchQuery: activeSearch,
    setSearchQuery: setInternalSearchQuery,
    count,
  }
}

export type UseTiposFavorecidoReturn = ReturnType<typeof useTiposFavorecido>
