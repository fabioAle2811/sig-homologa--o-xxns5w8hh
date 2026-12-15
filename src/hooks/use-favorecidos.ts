import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import type { RecordSubscription } from 'pocketbase'
import useRealtime from '@/hooks/use-realtime'
import { favorecidosService } from '@/services/favorecidos'
import { list as listTiposFavorecido } from '@/services/tiposFavorecido'
import type {
  Favorecido,
  FavorecidoCreateInput,
  FavorecidoUpdateInput,
  FavorecidoStatusFilter,
  ProfileFilter,
} from '@/types/favorecidos'
import type { TipoFavorecido } from '@/types/tiposFavorecido'

export interface UseFavorecidosResult {
  favorecidos: Favorecido[]
  tiposFavorecido: TipoFavorecido[]
  loadingTipos: boolean
  loading: boolean
  error: boolean
  createFavorecido: (data: FavorecidoCreateInput) => Promise<Favorecido>
  updateFavorecido: (id: string, data: FavorecidoUpdateInput) => Promise<Favorecido>
  deleteFavorecido: (id: string) => Promise<void>
  toggleAtivo: (id: string, ativo: boolean) => Promise<Favorecido>
  fetchFavorecidos: () => Promise<void>
  fetchTipos: () => Promise<TipoFavorecido[]>
  profileFilter: ProfileFilter
  setProfileFilter: (filter: ProfileFilter) => void
  selectedProfileIds: string[]
  toggleProfileFilter: (tipoId: string) => void
  clearProfileFilter: () => void
  statusFilter: FavorecidoStatusFilter
  setStatusFilter: (filter: FavorecidoStatusFilter) => void
  searchQuery: string
  setSearchQuery: (query: string) => void
  page: number
  setPage: (page: number) => void
  perPage: number
  setPerPage: (perPage: number) => void
  totalItems: number
  totalPages: number
  goToFirstPage: () => void
  goToPreviousPage: () => void
  goToNextPage: () => void
  goToLastPage: () => void
}

/**
 * Gerencia o estado da lista de favorecidos para a página /fornecedores com
 * paginação, busca, filtro de perfil e filtro de status (Ativos/Inativos/Todos) no servidor (getList).
 * Mantém a lista atualizada via realtime (INSERT, UPDATE, DELETE) sem polling e expõe
 * operações de CRUD que recarregam a página atual em caso de sucesso.
 */
export function useFavorecidos(): UseFavorecidosResult {
  const [favorecidos, setFavorecidos] = useState<Favorecido[]>([])
  const [tiposFavorecido, setTiposFavorecido] = useState<TipoFavorecido[]>([])
  const [loadingTipos, setLoadingTipos] = useState(true)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [profileFilter, setProfileFilterState] = useState<ProfileFilter>('todos')
  const [statusFilter, setStatusFilterState] = useState<FavorecidoStatusFilter>('Ativos')
  const [searchQuery, setSearchQueryState] = useState('')
  const [page, setPageState] = useState(1)
  const [perPage, setPerPageState] = useState(50)
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(0)

  // Helper para obter lista de IDs de perfil selecionados como array limpo
  const selectedProfileIds = useMemo(() => {
    if (!profileFilter || profileFilter === 'todos') return []
    if (Array.isArray(profileFilter)) {
      return profileFilter.filter(
        (id): id is string => typeof id === 'string' && id.trim() !== '' && id !== 'todos',
      )
    }
    if (
      typeof profileFilter === 'string' &&
      profileFilter.trim() !== '' &&
      profileFilter !== 'todos'
    ) {
      return [profileFilter.trim()]
    }
    return []
  }, [profileFilter])

  // Refs para acesso aos valores atuais dentro de callbacks/realtime.
  const profileFilterRef = useRef<ProfileFilter>('todos')
  profileFilterRef.current = profileFilter
  const statusFilterRef = useRef<FavorecidoStatusFilter>('Ativos')
  statusFilterRef.current = statusFilter
  const searchQueryRef = useRef('')
  searchQueryRef.current = searchQuery
  const pageRef = useRef(1)
  pageRef.current = page
  const perPageRef = useRef(50)
  perPageRef.current = perPage
  const totalPagesRef = useRef(0)
  totalPagesRef.current = totalPages

  // Trava de 500ms para IDs salvos recentemente para bloquear totalmente eventos de realtime UPDATE
  const lockedIdsRef = useRef<Set<string>>(new Set())

  const markAsRecentlySaved = useCallback((id: string) => {
    if (!id) return
    lockedIdsRef.current.add(id)
    setTimeout(() => {
      lockedIdsRef.current.delete(id)
    }, 500)
  }, [])

  const fetchTipos = useCallback(async (): Promise<TipoFavorecido[]> => {
    setLoadingTipos(true)
    try {
      const data = await listTiposFavorecido()
      const safeData = Array.isArray(data) ? data : []
      if (isMountedRef.current) {
        setTiposFavorecido(safeData)
      }
      return safeData
    } catch (e) {
      console.error('[useFavorecidos] Erro ao carregar tipos de favorecido:', e)
      if (isMountedRef.current) {
        setTiposFavorecido([])
      }
      return []
    } finally {
      if (isMountedRef.current) {
        setLoadingTipos(false)
      }
    }
  }, [])

  useEffect(() => {
    fetchTipos()
  }, [fetchTipos])

  // Ref para rastrear se o componente ainda está montado (isMounted)
  const isMountedRef = useRef(true)
  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

  // Ref para rastrear se já existe um fetch em andamento (isFetchingRef)
  const isFetchingRef = useRef(false)

  // Realtime para tipos_favorecido com proteção isMounted e isFetching
  const handleTiposRealtime = useCallback(() => {
    if (!isMountedRef.current) return
    fetchTipos()
  }, [fetchTipos])

  useRealtime<TipoFavorecido>('tipos_favorecido', handleTiposRealtime)

  const fetchFavorecidos = useCallback(async () => {
    if (isFetchingRef.current) {
      return
    }
    isFetchingRef.current = true

    if (isMountedRef.current) {
      setLoading(true)
      setError(false)
    }

    try {
      const data = await favorecidosService.list({
        page: pageRef.current,
        perPage: perPageRef.current,
        search: searchQueryRef.current,
        profileFilter: profileFilterRef.current,
        statusFilter: statusFilterRef.current,
      })

      if (!isMountedRef.current) return

      const rawItems = Array.isArray(data?.items) ? data.items : []
      const normalizedItems: Favorecido[] = rawItems
        .map((record) => normalizeFavorecido(record))
        .filter((item): item is Favorecido => item !== null && typeof item === 'object')

      setFavorecidos(normalizedItems)
      setTotalItems(typeof data?.totalItems === 'number' ? data.totalItems : 0)
      setTotalPages(typeof data?.totalPages === 'number' ? data.totalPages : 0)
    } catch (e) {
      console.error('[useFavorecidos] Erro ao carregar favorecidos:', e)
      if (isMountedRef.current) {
        setError(true)
        setFavorecidos((prev) => (Array.isArray(prev) ? prev : []))
      }
    } finally {
      isFetchingRef.current = false
      if (isMountedRef.current) {
        setLoading(false)
      }
    }
  }, [])

  // Recarrega a lista quando paginação, busca, filtro de perfil ou filtro de status mudam.
  useEffect(() => {
    fetchFavorecidos()
  }, [page, perPage, searchQuery, profileFilter, statusFilter, fetchFavorecidos])

  /* ----- setters que resetam a página para 1 ----- */

  const setSearchQuery = useCallback((query: string) => {
    setSearchQueryState(query)
    setPageState(1)
  }, [])

  const setProfileFilter = useCallback((filter: ProfileFilter) => {
    setProfileFilterState(filter)
    setPageState(1)
  }, [])

  const toggleProfileFilter = useCallback((tipoId: string) => {
    if (!tipoId || typeof tipoId !== 'string') return
    const id = tipoId.trim()
    if (!id) return

    setProfileFilterState((prev) => {
      let currentIds: string[] = []
      if (Array.isArray(prev)) {
        currentIds = prev.filter(
          (it): it is string => typeof it === 'string' && it.trim() !== '' && it !== 'todos',
        )
      } else if (typeof prev === 'string' && prev !== 'todos' && prev.trim() !== '') {
        currentIds = [prev.trim()]
      }

      const exists = currentIds.includes(id)
      let nextIds: string[]
      if (exists) {
        nextIds = currentIds.filter((it) => it !== id)
      } else {
        nextIds = [...currentIds, id]
      }

      return nextIds.length === 0 ? 'todos' : nextIds
    })
    setPageState(1)
  }, [])

  const clearProfileFilter = useCallback(() => {
    setProfileFilterState('todos')
    setPageState(1)
  }, [])

  const setStatusFilter = useCallback((filter: FavorecidoStatusFilter) => {
    setStatusFilterState(filter)
    setPageState(1)
  }, [])

  const setPerPage = useCallback((value: number) => {
    setPerPageState(value)
    setPageState(1)
  }, [])

  const setPage = useCallback((value: number) => {
    setPageState(value)
  }, [])

  const goToFirstPage = useCallback(() => setPageState(1), [])
  const goToPreviousPage = useCallback(() => {
    setPageState((p) => Math.max(1, p - 1))
  }, [])
  const goToNextPage = useCallback(() => {
    setPageState((p) => {
      const tp = totalPagesRef.current
      return tp > 0 ? Math.min(p + 1, tp) : p + 1
    })
  }, [])
  const goToLastPage = useCallback(() => {
    setPageState((p) => {
      const tp = totalPagesRef.current
      return tp > 0 ? tp : p
    })
  }, [])

  // Normalizador de record Favorecido para garantir objeto plano seguro sem getters/cíclicos do PocketBase.
  // Se qualquer método falhar ou JSON.parse(JSON.stringify()) der erro, extrai campo por campo de forma ultra defensiva.
  const normalizeFavorecido = useCallback((record: unknown): Favorecido | null => {
    if (!record || typeof record !== 'object') return null

    try {
      const r = record as Record<string, unknown>
      if (!r.id) return null

      // Normaliza perfis para array plano de strings (IDs)
      const rawPerfis = r.perfis
      const perfis: string[] = []
      if (Array.isArray(rawPerfis)) {
        for (const item of rawPerfis) {
          if (!item) continue
          if (typeof item === 'string' && item.trim()) {
            perfis.push(item.trim())
          } else if (typeof item === 'object' && item && 'id' in item) {
            const idVal = (item as Record<string, unknown>).id
            if (typeof idVal === 'string' && idVal.trim()) {
              perfis.push(idVal.trim())
            }
          }
        }
      } else if (typeof rawPerfis === 'string' && rawPerfis.trim()) {
        perfis.push(rawPerfis.trim())
      } else if (typeof rawPerfis === 'object' && rawPerfis && 'id' in rawPerfis) {
        const idVal = (rawPerfis as Record<string, unknown>).id
        if (typeof idVal === 'string' && idVal.trim()) {
          perfis.push(idVal.trim())
        }
      }

      // Normaliza expand e expand.perfis / expand.tipos como objetos planos novos {id, nome, cor, ordem, ativo}
      let perfisExpanded: TipoFavorecido[] = []
      let tiposExpanded: TipoFavorecido[] = []
      const rawExpand = r.expand as Record<string, unknown> | undefined

      const normalizeTipoItem = (item: unknown): TipoFavorecido | null => {
        if (!item || typeof item !== 'object') return null
        try {
          const t = item as Record<string, unknown>
          const id = String(t.id ?? '').trim()
          if (!id) return null
          const nome = String(t.nome ?? '').trim() || 'Sem nome'
          const cor = (String(t.cor ?? '').trim() || 'Cinza') as TipoFavorecido['cor']
          const ordem = typeof t.ordem === 'number' ? t.ordem : null
          const ativo = t.ativo !== undefined ? Boolean(t.ativo) : true
          const descricao = t.descricao != null ? String(t.descricao) : null
          const created = String(t.created ?? '')
          const updated = String(t.updated ?? '')
          const collectionId = String(t.collectionId ?? '')
          const collectionName = String(t.collectionName ?? '')

          return {
            id,
            collectionId,
            collectionName,
            nome,
            descricao,
            cor,
            ordem,
            ativo,
            created,
            updated,
          }
        } catch (_) {
          return null
        }
      }

      if (rawExpand && typeof rawExpand === 'object') {
        if (Array.isArray(rawExpand.perfis)) {
          perfisExpanded = rawExpand.perfis
            .map(normalizeTipoItem)
            .filter((it): it is TipoFavorecido => it !== null)
        } else if (rawExpand.perfis && typeof rawExpand.perfis === 'object') {
          const item = normalizeTipoItem(rawExpand.perfis)
          if (item) perfisExpanded = [item]
        }

        if (Array.isArray(rawExpand.tipos)) {
          tiposExpanded = rawExpand.tipos
            .map(normalizeTipoItem)
            .filter((it): it is TipoFavorecido => it !== null)
        } else if (rawExpand.tipos && typeof rawExpand.tipos === 'object') {
          const item = normalizeTipoItem(rawExpand.tipos)
          if (item) tiposExpanded = [item]
        }
      }

      const expand: Favorecido['expand'] = {
        perfis: perfisExpanded,
        tipos: tiposExpanded,
      }

      const stringOrNull = (v: unknown): string | null => {
        if (v === null || v === undefined) return null
        const s = String(v).trim()
        return s === '' ? null : s
      }

      const numberOrNull = (v: unknown): number | null => {
        if (v === null || v === undefined || v === '') return null
        const num = Number(v)
        return isNaN(num) ? null : num
      }

      const perfis_display =
        typeof r.perfis_display === 'string'
          ? r.perfis_display
          : r.perfis_display == null
            ? ''
            : String(r.perfis_display)

      const categoria_principal =
        typeof r.categoria_principal === 'string'
          ? r.categoria_principal
          : r.categoria_principal == null
            ? ''
            : String(r.categoria_principal)

      const plainFavorecido: Favorecido = {
        id: String(r.id),
        collectionId: String(r.collectionId ?? ''),
        collectionName: String(r.collectionName ?? ''),
        nome: String(r.nome ?? ''),
        tipo_pessoa: String(r.tipo_pessoa ?? 'PJ'),
        cnpj: stringOrNull(r.cnpj),
        razao_social: stringOrNull(r.razao_social),
        email: stringOrNull(r.email),
        isFornecedor: Boolean(r.isFornecedor),
        isCliente: Boolean(r.isCliente),
        isFuncionario: Boolean(r.isFuncionario),
        tipos: Array.isArray(r.tipos)
          ? (r.tipos as unknown[]).map((v) => String(v ?? '').trim()).filter(Boolean)
          : null,
        tiposExpanded: tiposExpanded.length > 0 ? tiposExpanded : undefined,
        perfis,
        perfis_display,
        categoria_principal,
        prazo_pagamento: numberOrNull(r.prazo_pagamento),
        tempo_entrega_medio: numberOrNull(r.tempo_entrega_medio),
        codigo_externo: stringOrNull(r.codigo_externo),
        limite_credito: numberOrNull(r.limite_credito),
        cargo: stringOrNull(r.cargo),
        data_admissao: stringOrNull(r.data_admissao),
        salario_base: numberOrNull(r.salario_base),
        tipo_vinculo: stringOrNull(r.tipo_vinculo),
        contato: stringOrNull(r.contato),
        contato2: stringOrNull(r.contato2),
        logradouro: stringOrNull(r.logradouro),
        numero: stringOrNull(r.numero),
        complemento: stringOrNull(r.complemento),
        bairro: stringOrNull(r.bairro),
        cidade: stringOrNull(r.cidade),
        estado: stringOrNull(r.estado),
        cep: stringOrNull(r.cep),
        chave_pix: stringOrNull(r.chave_pix),
        tipo_chave_pix: stringOrNull(r.tipo_chave_pix),
        cod_banco: stringOrNull(r.cod_banco),
        banco: stringOrNull(r.banco),
        agencia: stringOrNull(r.agencia),
        digito_agencia: stringOrNull(r.digito_agencia),
        conta: stringOrNull(r.conta),
        digito: stringOrNull(r.digito),
        documento_padrao: stringOrNull(r.documento_padrao),
        meio_pagamento_padrao: stringOrNull(r.meio_pagamento_padrao),
        plano_contas_padrao: stringOrNull(r.plano_contas_padrao),
        observacao: stringOrNull(r.observacao),
        ativo: r.ativo !== undefined ? Boolean(r.ativo) : true,
        created: String(r.created ?? ''),
        updated: String(r.updated ?? ''),
        expand,
      }

      return plainFavorecido
    } catch (err) {
      console.warn('[useFavorecidos] Erro ao normalizar favorecido:', err)
      // Fallback extremo campo por campo
      try {
        const r = record as Record<string, unknown>
        if (!r || !r.id) return null
        return {
          id: String(r.id),
          collectionId: String(r.collectionId || ''),
          collectionName: String(r.collectionName || ''),
          nome: String(r.nome || ''),
          tipo_pessoa: String(r.tipo_pessoa || 'PJ'),
          cnpj: r.cnpj ? String(r.cnpj) : null,
          razao_social: r.razao_social ? String(r.razao_social) : null,
          email: r.email ? String(r.email) : null,
          isFornecedor: Boolean(r.isFornecedor),
          isCliente: Boolean(r.isCliente),
          isFuncionario: Boolean(r.isFuncionario),
          tipos: null,
          perfis: Array.isArray(r.perfis) ? r.perfis.map(String) : [],
          perfis_display: String(r.perfis_display || ''),
          categoria_principal: String(r.categoria_principal || ''),
          prazo_pagamento: null,
          tempo_entrega_medio: null,
          codigo_externo: null,
          limite_credito: null,
          cargo: null,
          data_admissao: null,
          salario_base: null,
          tipo_vinculo: null,
          contato: r.contato ? String(r.contato) : null,
          contato2: r.contato2 ? String(r.contato2) : null,
          logradouro: null,
          numero: null,
          complemento: null,
          bairro: null,
          cidade: null,
          estado: null,
          cep: null,
          chave_pix: null,
          tipo_chave_pix: null,
          cod_banco: null,
          banco: null,
          agencia: null,
          digito_agencia: null,
          conta: null,
          digito: null,
          documento_padrao: null,
          meio_pagamento_padrao: null,
          plano_contas_padrao: null,
          observacao: null,
          ativo: r.ativo !== undefined ? Boolean(r.ativo) : true,
          created: String(r.created || ''),
          updated: String(r.updated || ''),
          expand: { perfis: [], tipos: [] },
        }
      } catch (_) {
        return null
      }
    }
  }, [])

  // PROTEÇÃO 3 — Proteção contra conflito de renderização no callback de UPDATE do realtime:
  // Verifica se o componente ainda está montado (isMountedRef) e se não há fetch em andamento (isFetchingRef).
  // Realtime: reage a INSERT, UPDATE e DELETE na collection fornecedores com normalização de objeto plano,
  // merge de expand e try/catch.
  const handleRealtime = useCallback(
    (e: RecordSubscription<Favorecido>) => {
      try {
        if (!isMountedRef.current) return

        const rawRecord = e.record
        if (!rawRecord || typeof rawRecord !== 'object') return

        const action = e.action

        if (action === 'delete') {
          setFavorecidos((prev) => {
            const safePrev = Array.isArray(prev) ? prev : []
            const idx = safePrev.findIndex((it) => it && it.id === rawRecord.id)
            if (idx === -1) return safePrev
            const next = safePrev.slice()
            next.splice(idx, 1)
            return next
          })
          setTotalItems((t) => Math.max(0, t - 1))
          return
        }

        // Normaliza o record do realtime para objeto plano
        const normalized = normalizeFavorecido(rawRecord)
        if (!normalized || !normalized.id) return

        if (action === 'create') {
          const pf = profileFilterRef.current
          const perfisArray = Array.isArray(normalized.perfis)
            ? normalized.perfis
            : typeof normalized.perfis === 'string' && normalized.perfis
              ? [normalized.perfis]
              : []

          let requiredIds: string[] = []
          if (Array.isArray(pf)) {
            requiredIds = pf.filter(
              (it): it is string => typeof it === 'string' && it.trim() !== '' && it !== 'todos',
            )
          } else if (typeof pf === 'string' && pf !== 'todos' && pf.trim() !== '') {
            requiredIds = [pf.trim()]
          }

          const matchesSingle = (target: string) => {
            if (target === 'fornecedor')
              return normalized.isFornecedor || perfisArray.includes('iddoqntk0fg38ka')
            if (target === 'cliente')
              return normalized.isCliente || perfisArray.includes('86le6djs915soox')
            if (target === 'funcionario')
              return normalized.isFuncionario || perfisArray.includes('sb5ocl0aho8fzno')
            return perfisArray.includes(target)
          }

          const matchesProfile =
            requiredIds.length === 0 || requiredIds.every((reqId) => matchesSingle(reqId))

          if (matchesProfile) {
            if (!isFetchingRef.current) {
              fetchFavorecidos()
            }
          } else {
            setTotalItems((t) => (typeof t === 'number' ? t + 1 : 1))
          }
          return
        }

        if (action === 'update') {
          const targetId = normalized.id

          // Trava de 500ms pós-save: bloqueia totalmente qualquer evento de UPDATE para este ID
          // Se o ID estiver travado, ignora completamente (não agenda, não processa depois)
          if (lockedIdsRef.current.has(targetId)) {
            return
          }

          // Update in-place no estado local com preservação de expand do item existente
          setFavorecidos((prev) => {
            try {
              const safePrev = Array.isArray(prev) ? prev : []
              const idx = safePrev.findIndex((it) => it && it.id === targetId)
              if (idx === -1) {
                // Se o item não está na página atual, nada a fazer localmente
                return safePrev
              }
              const next = safePrev.slice()
              const existing = next[idx]
              // Merge com expand e perfisExpanded do item existente se o update realtime não trouxe expand
              const mergedExpand = normalized.expand || existing?.expand
              const mergedPerfisExpanded =
                normalized.perfisExpanded && normalized.perfisExpanded.length > 0
                  ? normalized.perfisExpanded
                  : existing?.perfisExpanded || []

              next[idx] = {
                ...existing,
                ...normalized,
                expand: mergedExpand,
                perfisExpanded: mergedPerfisExpanded,
              }
              return next
            } catch (mergeErr) {
              console.warn('[useFavorecidos.handleRealtime update merge error]', mergeErr)
              return Array.isArray(prev) ? prev : []
            }
          })

          // Se não houver fetch em andamento, sincroniza a página
          if (!isFetchingRef.current) {
            fetchFavorecidos().catch((e) => {
              console.warn('[useFavorecidos.handleRealtime fetchFavorecidos error]', e)
            })
          }
        }
      } catch (err) {
        console.warn('[useFavorecidos.handleRealtime] Erro ao processar evento realtime:', err)
      }
    },
    [fetchFavorecidos, normalizeFavorecido],
  )

  useRealtime<Favorecido>('fornecedores', handleRealtime)

  const createFavorecido = useCallback(
    async (data: FavorecidoCreateInput): Promise<Favorecido> => {
      const record = await favorecidosService.create(data)
      if (record?.id) {
        markAsRecentlySaved(record.id)
      }
      await fetchFavorecidos()
      return record
    },
    [fetchFavorecidos, markAsRecentlySaved],
  )

  const updateFavorecido = useCallback(
    async (id: string, data: FavorecidoUpdateInput): Promise<Favorecido> => {
      markAsRecentlySaved(id)
      const record = await favorecidosService.update(id, data)
      markAsRecentlySaved(id)
      await fetchFavorecidos()
      return record
    },
    [fetchFavorecidos, markAsRecentlySaved],
  )

  const deleteFavorecido = useCallback(
    async (id: string): Promise<void> => {
      markAsRecentlySaved(id)
      await favorecidosService.remove(id)
      await fetchFavorecidos()
    },
    [fetchFavorecidos, markAsRecentlySaved],
  )

  const toggleAtivo = useCallback(
    async (id: string, ativo: boolean): Promise<Favorecido> => {
      markAsRecentlySaved(id)
      const currentStatusFilter = statusFilterRef.current
      // Otimista: se o filtro ativo for "Ativos" e desativarmos (ativo=false) ou "Inativos" e ativarmos (ativo=true),
      // removemos imediatamente o item da lista visual local. Caso contrário atualizamos o campo ativo no item.
      if (
        (currentStatusFilter === 'Ativos' && !ativo) ||
        (currentStatusFilter === 'Inativos' && ativo)
      ) {
        setFavorecidos((prev) => prev.filter((f) => f.id !== id))
      } else {
        setFavorecidos((prev) => prev.map((f) => (f.id === id ? { ...f, ativo } : f)))
      }

      try {
        const record = await favorecidosService.update(id, { ativo })
        markAsRecentlySaved(id)
        await fetchFavorecidos()
        return record
      } catch (e) {
        // Re-sincroniza com o servidor em caso de erro
        await fetchFavorecidos()
        throw e
      }
    },
    [fetchFavorecidos, markAsRecentlySaved],
  )

  return {
    favorecidos,
    tiposFavorecido,
    loadingTipos,
    loading,
    error,
    createFavorecido,
    updateFavorecido,
    deleteFavorecido,
    toggleAtivo,
    fetchFavorecidos,
    fetchTipos,
    profileFilter,
    setProfileFilter,
    selectedProfileIds,
    toggleProfileFilter,
    clearProfileFilter,
    statusFilter,
    setStatusFilter,
    searchQuery,
    setSearchQuery,
    page,
    setPage,
    perPage,
    setPerPage,
    totalItems,
    totalPages,
    goToFirstPage,
    goToPreviousPage,
    goToNextPage,
    goToLastPage,
  }
}

export default useFavorecidos
