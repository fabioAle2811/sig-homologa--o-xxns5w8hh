import { useState, useEffect, useCallback, useRef } from 'react'
import type { RecordModel, RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import {
  listLancamentosPaginated,
  createLancamento,
  updateLancamento,
  deleteLancamento,
} from '@/services/lancamentos'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import type {
  Lancamento,
  LancamentoCreate,
  LancamentoUpdate,
  LancamentoFilters,
} from '@/types/lancamentos'

export interface LancamentosSummary {
  totalCreditos: number
  totalDebitos: number
  saldo: number
  totalXmlEstoque: number
  totalValidados: number
  totalRegistros: number
  /** Total de registros que o filtro tem (pode exceder o teto somado). */
  totalRegistrosNoFiltro?: number
  /** true quando o resumo somou menos registros que o filtro tem. */
  truncado?: boolean
}

export interface UseLancamentosResult {
  lancamentos: Lancamento[]
  loading: boolean
  refreshing: boolean
  error: string | null
  refetch: () => Promise<void>
  page: number
  totalPages: number
  totalItems: number
  setPage: (page: number | ((prev: number) => number)) => void
  summary: LancamentosSummary
  updateLancamentoLocally: (id: string, partial: Partial<Lancamento>) => void
}

/**
 * useLancamentos:
 * Gerencia a lista de lançamentos financeiros paginada com tamanho configurável (padrão 75),
 * filtros server-side, cálculo de resumo global dos filtros e debounce de 500ms para realtime.
 */
export function useLancamentos(filters?: LancamentoFilters, perPage = 75): UseLancamentosResult {
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([])
  const [page, setPageState] = useState<number>(1)
  const [totalPages, setTotalPages] = useState<number>(1)
  const [totalItems, setTotalItems] = useState<number>(0)
  const [summary, setSummary] = useState<LancamentosSummary>({
    totalCreditos: 0,
    totalDebitos: 0,
    saldo: 0,
    totalXmlEstoque: 0,
    totalValidados: 0,
    totalRegistros: 0,
  })
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  // Serializa os filtros para evitar loops infinitos se um novo objeto for passado a cada render
  const filtersKey = JSON.stringify(filters ?? {})
  const filtersRef = useRef(filters)
  filtersRef.current = filters

  // Rastreia se os dados iniciais já foram carregados pelo menos uma vez
  const hasLoadedOnceRef = useRef<boolean>(false)
  // Rastreia a chave de filtros anterior para detectar mudança de filtros
  const prevFiltersKeyRef = useRef<string>(filtersKey)

  const setPage = useCallback((newPageOrFn: number | ((prev: number) => number)) => {
    setPageState(newPageOrFn)
  }, [])

  // Cache de sobrescritas otimistas ativas com timestamp para blindar contra race conditions com realtime/refetch
  const optimisticOverridesRef = useRef<
    Map<string, { partial: Partial<Lancamento>; timestamp: number }>
  >(new Map())

  const updateLancamentoLocally = useCallback((id: string, partial: Partial<Lancamento>) => {
    if (!id) return
    const safeId = String(id).trim()
    if (!safeId) return

    // Registra a sobrescrita otimista por até 4 segundos para sobreviver a refetches concorrentes
    optimisticOverridesRef.current.set(safeId, {
      partial,
      timestamp: Date.now(),
    })

    setLancamentos((prev) =>
      prev.map((item) => {
        if (!item || String(item.id) !== safeId) return item

        const partialExpand = partial?.expand
        const hasPartialExpand =
          partialExpand &&
          typeof partialExpand === 'object' &&
          !Array.isArray(partialExpand) &&
          Object.keys(partialExpand).length > 0

        const mergedExpand = hasPartialExpand
          ? { ...(item.expand || {}), ...partialExpand }
          : item.expand

        const mergedContaCaminho =
          typeof partial?.conta_caminho === 'string' && partial.conta_caminho.trim() !== ''
            ? partial.conta_caminho
            : item.conta_caminho
        const mergedContaNome =
          typeof partial?.conta_nome === 'string' && partial.conta_nome.trim() !== ''
            ? partial.conta_nome
            : item.conta_nome
        const mergedFavorecidoNome =
          typeof partial?.favorecido_nome === 'string' && partial.favorecido_nome.trim() !== ''
            ? partial.favorecido_nome
            : item.favorecido_nome
        const mergedContaPagamentoNome =
          typeof partial?.conta_pagamento_nome === 'string' &&
          partial.conta_pagamento_nome.trim() !== ''
            ? partial.conta_pagamento_nome
            : item.conta_pagamento_nome

        const mergedValidado =
          partial?.validado !== undefined ? partial.validado === true : item.validado === true
        const mergedConciliado =
          partial?.conciliado !== undefined ? Boolean(partial.conciliado) : Boolean(item.conciliado)

        return {
          ...item,
          ...partial,
          expand: mergedExpand ?? item.expand,
          conta_caminho: mergedContaCaminho ?? item.conta_caminho,
          conta_nome: mergedContaNome ?? item.conta_nome,
          favorecido_nome: mergedFavorecidoNome ?? item.favorecido_nome,
          conta_pagamento_nome: mergedContaPagamentoNome ?? item.conta_pagamento_nome,
          validado: mergedValidado,
          conciliado: mergedConciliado,
        }
      }),
    )
  }, [])

  // Timer para debounce/coalescing de refetches (realtime e buscas)
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fetchList = useCallback(
    async (targetPage: number, isSilent = false): Promise<void> => {
      const isInitial = !hasLoadedOnceRef.current
      if (isInitial) {
        setLoading(true)
      } else if (!isSilent) {
        setRefreshing(true)
      }

      setError(null)
      try {
        const res = await listLancamentosPaginated(filtersRef.current, targetPage, perPage)

        // Limpa overrides mais velhos que 4 segundos
        const now = Date.now()
        optimisticOverridesRef.current.forEach((val, key) => {
          if (now - val.timestamp > 4000) {
            optimisticOverridesRef.current.delete(key)
          }
        })

        // Normalização e fusão segura dos itens retornados aplicando eventuais overrides recentes
        const rawItems = Array.isArray(res?.items) ? res.items : []
        const sanitizedItems: Lancamento[] = rawItems
          .filter((item): item is Lancamento =>
            Boolean(item && typeof item === 'object' && item.id),
          )
          .map((item) => {
            const safeId = String(item.id).trim()
            const override = optimisticOverridesRef.current.get(safeId)
            if (!override) return item

            const partial = override.partial
            const partialExpand = partial?.expand
            const hasPartialExpand =
              partialExpand &&
              typeof partialExpand === 'object' &&
              !Array.isArray(partialExpand) &&
              Object.keys(partialExpand).length > 0

            const mergedExpand = hasPartialExpand
              ? { ...(item.expand || {}), ...partialExpand }
              : item.expand

            return {
              ...item,
              ...partial,
              expand: mergedExpand ?? item.expand,
              conta_caminho: item.conta_caminho,
              conta_nome: item.conta_nome,
              favorecido_nome: item.favorecido_nome,
              conta_pagamento_nome: item.conta_pagamento_nome,
              validado:
                partial?.validado !== undefined
                  ? partial.validado === true
                  : item.validado === true,
              conciliado:
                partial?.conciliado !== undefined
                  ? Boolean(partial.conciliado)
                  : Boolean(item.conciliado),
            }
          })

        setLancamentos(sanitizedItems)
        setTotalPages(
          typeof res?.totalPages === 'number' && !isNaN(res.totalPages) ? res.totalPages : 1,
        )
        setTotalItems(
          typeof res?.totalItems === 'number' && !isNaN(res.totalItems) ? res.totalItems : 0,
        )
        if (res?.summary) {
          setSummary({
            totalCreditos: Number(res.summary.totalCreditos) || 0,
            totalDebitos: Number(res.summary.totalDebitos) || 0,
            saldo: Number(res.summary.saldo) || 0,
            totalXmlEstoque: Number(res.summary.totalXmlEstoque) || 0,
            totalValidados: Number(res.summary.totalValidados) || 0,
            totalRegistros: Number(res.summary.totalRegistros) || 0,
            totalRegistrosNoFiltro:
              Number(res.summary.totalRegistrosNoFiltro) || Number(res.summary.totalRegistros) || 0,
            truncado: res.summary.truncado === true,
          })
        }
        hasLoadedOnceRef.current = true
      } catch (err: unknown) {
        if (
          err &&
          typeof err === 'object' &&
          ('isAbort' in err || (err as Record<string, unknown>).status === 0)
        ) {
          return
        }
        const msg =
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar os lançamentos. Tente novamente.'
        setError(msg)
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [perPage],
  )

  // Disparo único quando filtros ou página mudam
  // Se os filtros mudaram, reseta a página para 1 e busca diretamente a página 1 (sem request dupla)
  useEffect(() => {
    if (prevFiltersKeyRef.current !== filtersKey) {
      prevFiltersKeyRef.current = filtersKey
      setPageState(1)
      fetchList(1, false)
    } else {
      fetchList(page, false)
    }
  }, [filtersKey, page, fetchList])

  // Realtime com coalescing defensivo de 500ms pós-evento
  const pageRef = useRef<number>(page)
  pageRef.current = page

  const handleRealtime = useCallback(
    (e: RecordSubscription<RecordModel>): void => {
      if (e.action === 'create' || e.action === 'update' || e.action === 'delete') {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current)
        }
        debounceTimerRef.current = setTimeout(() => {
          fetchList(pageRef.current, true)
        }, 500)
      }
    },
    [fetchList],
  )

  useRealtime<RecordModel>('lancamentos', handleRealtime)

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current)
      }
    }
  }, [])

  return {
    lancamentos,
    loading,
    refreshing,
    error,
    refetch: () => fetchList(page, false),
    page,
    totalPages,
    totalItems,
    setPage,
    summary,
    updateLancamentoLocally,
  }
}

export interface UseCreateLancamentoResult {
  mutate: (data: LancamentoCreate) => Promise<Lancamento>
  mutateAsync: (data: LancamentoCreate) => Promise<Lancamento>
  loading: boolean
  error: string | null
}

/**
 * useCreateLancamento:
 * Hook para criação de lançamento financeiro.
 */
export function useCreateLancamento(): UseCreateLancamentoResult {
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  const mutate = useCallback(async (data: LancamentoCreate): Promise<Lancamento> => {
    setLoading(true)
    setError(null)
    try {
      const created = await createLancamento(data)
      return created
    } catch (err: unknown) {
      const msg = obterMensagemErroUnificada(
        err,
        'Não foi possível registrar o lançamento financeiro. Verifique os dados e tente novamente.',
      )
      setError(msg)
      throw err
    } finally {
      setLoading(false)
    }
  }, [])

  return {
    mutate,
    mutateAsync: mutate,
    loading,
    error,
  }
}

export interface UseUpdateLancamentoResult {
  mutate: (id: string, data: LancamentoUpdate) => Promise<Lancamento>
  mutateAsync: (id: string, data: LancamentoUpdate) => Promise<Lancamento>
  loading: boolean
  error: string | null
}

/**
 * useUpdateLancamento:
 * Hook para atualização de lançamento financeiro.
 */
export function useUpdateLancamento(): UseUpdateLancamentoResult {
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  const mutate = useCallback(async (id: string, data: LancamentoUpdate): Promise<Lancamento> => {
    setLoading(true)
    setError(null)
    try {
      const updated = await updateLancamento(id, data)
      return updated
    } catch (err: unknown) {
      const msg = obterMensagemErroUnificada(
        err,
        'Não foi possível atualizar o lançamento financeiro. Verifique os dados e tente novamente.',
      )
      setError(msg)
      throw err
    } finally {
      setLoading(false)
    }
  }, [])

  return {
    mutate,
    mutateAsync: mutate,
    loading,
    error,
  }
}

export interface UseDeleteLancamentoResult {
  mutate: (id: string) => Promise<void>
  mutateAsync: (id: string) => Promise<void>
  loading: boolean
  error: string | null
}

/**
 * useDeleteLancamento:
 * Hook para exclusão de lançamento financeiro.
 */
export function useDeleteLancamento(): UseDeleteLancamentoResult {
  const [loading, setLoading] = useState<boolean>(false)
  const [error, setError] = useState<string | null>(null)

  const mutate = useCallback(async (id: string): Promise<void> => {
    setLoading(true)
    setError(null)
    try {
      await deleteLancamento(id)
    } catch (err: unknown) {
      const msg = obterMensagemErroUnificada(
        err,
        'Não foi possível excluir o lançamento financeiro. Tente novamente.',
      )
      setError(msg)
      throw err
    } finally {
      setLoading(false)
    }
  }, [])

  return {
    mutate,
    mutateAsync: mutate,
    loading,
    error,
  }
}
