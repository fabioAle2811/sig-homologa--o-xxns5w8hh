import { useState, useEffect, useCallback, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import {
  listNfeRecebimentos,
  type NfeRecebimento,
  type ListNfeRecebimentosParams,
  type NfeRecebimentoResultado,
} from '@/services/nfe-recebimentos'

export interface UseRecebimentosFilters {
  resultado?: NfeRecebimentoResultado | 'todos'
  search?: string
  dataDe?: string
  dataAte?: string
}

export interface UseRecebimentosResult {
  recebimentos: NfeRecebimento[]
  loading: boolean
  error: string | null
  page: number
  perPage: number
  totalItems: number
  totalPages: number
  setPage: (page: number) => void
  setPerPage: (perPage: number) => void
  refresh: () => Promise<void>
}

/**
 * Hook paginado para recebimentos automáticos de NF-e:
 * busca a lista paginada com base nos filtros, mantém estado sincronizado
 * via eventos realtime INSERT/UPDATE sem polling e cancela inscrições no unmount.
 */
export function useRecebimentos(
  filters: UseRecebimentosFilters = {},
  initialPage = 1,
  initialPerPage = 25,
): UseRecebimentosResult {
  const [recebimentos, setRecebimentos] = useState<NfeRecebimento[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState<number>(initialPage)
  const [perPage, setPerPage] = useState<number>(initialPerPage)
  const [totalItems, setTotalItems] = useState<number>(0)
  const [totalPages, setTotalPages] = useState<number>(1)

  const { resultado, search, dataDe, dataAte } = filters

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const params: ListNfeRecebimentosParams = {
        page,
        perPage,
        resultado,
        search,
        dataDe,
        dataAte,
      }
      const data = await listNfeRecebimentos(params)
      setRecebimentos(data.items)
      setTotalItems(data.totalItems)
      setTotalPages(data.totalPages)
    } catch (err) {
      console.error('[useRecebimentos] Erro ao carregar:', err)
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os recebimentos automáticos de NF-e. Tente novamente.',
      )
    } finally {
      setLoading(false)
    }
  }, [page, perPage, resultado, search, dataDe, dataAte])

  useEffect(() => {
    refresh()
  }, [refresh])

  const handleRealtime = useCallback((e: RecordSubscription<NfeRecebimento>) => {
    const record = e.record
    if (!record) return
    if (e.action !== 'create' && e.action !== 'update') return

    setRecebimentos((prev) => {
      const idx = prev.findIndex((it) => it.id === record.id)
      if (idx === -1) {
        // Novo registro entra no topo
        return [record, ...prev]
      }
      const next = prev.slice()
      next[idx] = { ...prev[idx], ...record }
      return next
    })

    if (e.action === 'create') {
      setTotalItems((prev) => prev + 1)
    }
  }, [])

  useRealtime<NfeRecebimento>('nfe_recebimentos_automaticos', handleRealtime)

  const sortedRecebimentos = useMemo(() => {
    return [...recebimentos].sort((a, b) => {
      const timeA = new Date(a.data_recebimento || a.created).getTime()
      const timeB = new Date(b.data_recebimento || b.created).getTime()
      return timeB - timeA
    })
  }, [recebimentos])

  return {
    recebimentos: sortedRecebimentos,
    loading,
    error,
    page,
    perPage,
    totalItems,
    totalPages,
    setPage,
    setPerPage,
    refresh,
  }
}

export default useRecebimentos
