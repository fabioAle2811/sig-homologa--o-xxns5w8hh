import { useState, useEffect, useMemo, useCallback } from 'react'
import { useDebounce } from '@/hooks/use-debounce'
import { produtosService } from '@/services/produtos'
import { fetchPlanoContasNivel3ByNatureza } from '@/services/plano-contas'
import type {
  Produto,
  ProdutoCreateInput,
  ProdutoUpdateInput,
  ProdutoTipo,
  FilialSelectorItem,
  PlanoContasItemSelector,
  FornecedorSelectorItem,
} from '@/types/produtos'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { useRealtime } from '@/hooks/use-realtime'

export interface UseProdutosReturn {
  produtos: Produto[]
  filteredProdutos: Produto[]
  paginatedProdutos: Produto[]
  filiais: FilialSelectorItem[]
  planoContasNivel3: PlanoContasItemSelector[]
  fornecedores: FornecedorSelectorItem[]
  distinctCategorias: string[]
  categoriaOptions: string[]
  isLoading: boolean
  isFetchingPage: boolean
  isError: boolean
  errorMessage: string | null
  // Filtros & Busca
  search: string
  setSearch: (value: string) => void
  selectedFilial: string
  setSelectedFilial: (value: string) => void
  selectedTipo: ProdutoTipo | 'Todos'
  setSelectedTipo: (value: ProdutoTipo | 'Todos') => void
  selectedCategoria: string
  setSelectedCategoria: (value: string) => void
  selectedGrupo: string
  setSelectedGrupo: (value: string) => void
  selectedStatus: 'Todos' | 'Ativos' | 'Inativos'
  setSelectedStatus: (value: 'Todos' | 'Ativos' | 'Inativos') => void
  resetFilters: () => void
  // Paginação
  currentPage: number
  setCurrentPage: (page: number) => void
  perPage: number
  setPerPage: (size: number) => void
  totalPages: number
  totalItems: number
  totalGlobalItems: number
  pageSize: number
  // Operações CRUD
  refresh: () => Promise<void>
  createProduto: (data: ProdutoCreateInput) => Promise<Produto>
  updateProduto: (id: string, data: ProdutoUpdateInput) => Promise<Produto>
  desativarProduto: (id: string) => Promise<Produto>
}

const PAGE_SIZE = 20

interface UseProdutosOptions {
  enabled?: boolean
}

export function useProdutos(options?: UseProdutosOptions): UseProdutosReturn {
  const enabled = options?.enabled ?? true
  const [produtos, setProdutos] = useState<Produto[]>([])
  const [totalItems, setTotalItems] = useState<number>(0)
  const [totalGlobalItems, setTotalGlobalItems] = useState<number>(0)
  const [perPage, setPerPageState] = useState<number>(50)
  const [totalPages, setTotalPages] = useState<number>(1)
  const [filiais, setFiliais] = useState<FilialSelectorItem[]>([])
  const [planoContasNivel3, setPlanoContasNivel3] = useState<PlanoContasItemSelector[]>([])
  const [fornecedores, setFornecedores] = useState<FornecedorSelectorItem[]>([])
  const [distinctCategorias, setDistinctCategorias] = useState<string[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isFetchingPage, setIsFetchingPage] = useState<boolean>(false)
  const [isError, setIsError] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Filtros
  const [search, setSearch] = useState<string>('')
  const debouncedSearch = useDebounce(search, 300)
  const [selectedFilial, setSelectedFilial] = useState<string>('Todas')
  const [selectedTipo, setSelectedTipo] = useState<ProdutoTipo | 'Todos'>('Todos')
  const [selectedCategoria, setSelectedCategoria] = useState<string>('Todas')
  const [selectedGrupo, setSelectedGrupo] = useState<string>('Todos')
  const [selectedStatus, setSelectedStatus] = useState<'Todos' | 'Ativos' | 'Inativos'>('Ativos')
  const [currentPage, setCurrentPage] = useState<number>(1)

  // Buscar dados paginados do servidor com os filtros ativos
  const fetchPage = useCallback(
    async (
      page: number,
      pageSizeToFetch: number,
      filters: {
        search?: string
        filial_id?: string
        tipo?: string
        categoria?: string
        grupo?: string
        status?: 'Todos' | 'Ativos' | 'Inativos'
      },
      isInitial = false,
    ) => {
      if (isInitial) {
        setIsLoading(true)
      } else {
        setIsFetchingPage(true)
      }
      setIsError(false)
      setErrorMessage(null)

      try {
        const pageResult = await produtosService.listAtivos(page, pageSizeToFetch, filters)
        setProdutos(Array.isArray(pageResult.items) ? pageResult.items : [])
        setTotalItems(pageResult.totalItems || 0)
        setTotalPages(Math.max(1, pageResult.totalPages || 1))
      } catch (err) {
        console.error('[useProdutos] Erro ao carregar página de produtos:', err)
        setIsError(true)
        setErrorMessage(
          getErrorMessage(err) || 'Não foi possível carregar os produtos. Tente novamente.',
        )
      } finally {
        setIsLoading(false)
        setIsFetchingPage(false)
      }
    },
    [],
  )

  const setPerPage = useCallback((newSize: number) => {
    setPerPageState(newSize)
    setCurrentPage(1)
  }, [])

  // Carregar dados auxiliares na inicialização
  const loadAuxiliaryData = useCallback(async () => {
    try {
      const [filiaisData, planoContasData, fornecedoresData, categoriasData, globalCountData] =
        await Promise.allSettled([
          produtosService.fetchFiliais(),
          fetchPlanoContasNivel3ByNatureza('Custo Variavel'),
          produtosService.fetchFornecedores(),
          produtosService.fetchDistinctCategorias(),
          produtosService.listAtivos(1, 1),
        ])

      if (filiaisData.status === 'fulfilled' && Array.isArray(filiaisData.value)) {
        setFiliais(filiaisData.value)
      }
      if (planoContasData.status === 'fulfilled' && Array.isArray(planoContasData.value)) {
        setPlanoContasNivel3(planoContasData.value)
      }
      if (fornecedoresData.status === 'fulfilled' && Array.isArray(fornecedoresData.value)) {
        setFornecedores(fornecedoresData.value)
      }
      if (categoriasData.status === 'fulfilled' && Array.isArray(categoriasData.value)) {
        setDistinctCategorias(categoriasData.value)
      }
      if (
        globalCountData.status === 'fulfilled' &&
        typeof globalCountData.value?.totalItems === 'number'
      ) {
        setTotalGlobalItems(globalCountData.value.totalItems)
      }
    } catch (err) {
      console.warn('[useProdutos] Erro ao carregar metadados auxiliares:', err)
    }
  }, [])

  useEffect(() => {
    loadAuxiliaryData()
  }, [loadAuxiliaryData])

  // Resetar para a página 1 ao mudar filtros de busca/filial/tipo/categoria/grupo/status
  useEffect(() => {
    setCurrentPage(1)
  }, [
    debouncedSearch,
    selectedFilial,
    selectedTipo,
    selectedCategoria,
    selectedGrupo,
    selectedStatus,
  ])

  // Buscar produtos no servidor toda vez que mudar página, perPage ou filtros (somente se enabled)
  useEffect(() => {
    if (!enabled) return
    const filters = {
      search: debouncedSearch,
      filial_id: selectedFilial,
      tipo: selectedTipo,
      categoria: selectedCategoria,
      grupo: selectedGrupo,
      status: selectedStatus,
    }
    fetchPage(currentPage, perPage, filters, false)
  }, [
    enabled,
    currentPage,
    perPage,
    debouncedSearch,
    selectedFilial,
    selectedTipo,
    selectedCategoria,
    selectedGrupo,
    selectedStatus,
    fetchPage,
  ])

  // Realtime subscription para colecao 'produtos' com tratamento defensivo
  useRealtime<Produto>('produtos', (e) => {
    try {
      if (!e || !e.record) return

      const currentFilters = {
        search: debouncedSearch,
        filial_id: selectedFilial,
        tipo: selectedTipo,
        categoria: selectedCategoria,
        grupo: selectedGrupo,
        status: selectedStatus,
      }

      if (e.action === 'create') {
        if (e.record.ativo) {
          setTotalGlobalItems((prev) => prev + 1)
        }
        fetchPage(currentPage, perPage, currentFilters, false)
        // Atualiza lista de categorias distintas
        produtosService.fetchDistinctCategorias().then((cats) => {
          if (Array.isArray(cats)) setDistinctCategorias(cats)
        })
      } else if (e.action === 'update') {
        if (!e.record.ativo) {
          // Soft deleted
          setTotalGlobalItems((prev) => Math.max(0, prev - 1))
          if (selectedStatus === 'Ativos') {
            setTotalItems((prev) => Math.max(0, prev - 1))
            setProdutos((prev) => prev.filter((p) => p.id !== e.record.id))
          } else {
            fetchPage(currentPage, perPage, currentFilters, false)
          }
        } else {
          if (selectedStatus === 'Inativos') {
            setTotalItems((prev) => Math.max(0, prev - 1))
            setProdutos((prev) => prev.filter((p) => p.id !== e.record.id))
          } else {
            // Atualizar produto no estado da página atual
            produtosService
              .getById(e.record.id)
              .then((fullRecord) => {
                setProdutos((prev) => prev.map((p) => (p.id === fullRecord.id ? fullRecord : p)))
              })
              .catch(() => {
                setProdutos((prev) =>
                  prev.map((p) => (p.id === e.record.id ? { ...p, ...e.record } : p)),
                )
              })
          }
        }
      } else if (e.action === 'delete') {
        setTotalGlobalItems((prev) => Math.max(0, prev - 1))
        setTotalItems((prev) => Math.max(0, prev - 1))
        setProdutos((prev) => prev.filter((p) => p.id !== e.record.id))
      }
    } catch (err) {
      console.warn('[useProdutos] Erro ao processar evento realtime:', err)
    }
  })

  // Opções sugeridas de categoria: Nomes únicos de contas do plano_contas_itens (nivel = 3)
  const categoriaOptions = useMemo(() => {
    const set = new Set<string>()
    if (Array.isArray(planoContasNivel3)) {
      planoContasNivel3.forEach((p) => {
        if (p?.nome && p.nome.trim()) {
          set.add(p.nome.trim())
        }
      })
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [planoContasNivel3])

  // Produtos retornados do servidor já vêm filtrados e paginados
  const filteredProdutos = produtos
  const paginatedProdutos = produtos

  const resetFilters = useCallback(() => {
    setSearch('')
    setSelectedFilial('Todas')
    setSelectedTipo('Todos')
    setSelectedCategoria('Todas')
    setSelectedGrupo('Todos')
    setSelectedStatus('Ativos')
    setCurrentPage(1)
  }, [])

  // Operações CRUD
  const createProduto = useCallback(
    async (data: ProdutoCreateInput): Promise<Produto> => {
      const created = await produtosService.create(data)
      setTotalGlobalItems((prev) => prev + 1)
      const currentFilters = {
        search: debouncedSearch,
        filial_id: selectedFilial,
        tipo: selectedTipo,
        categoria: selectedCategoria,
        grupo: selectedGrupo,
        status: selectedStatus,
      }
      fetchPage(currentPage, perPage, currentFilters, false)
      produtosService.fetchDistinctCategorias().then((cats) => {
        if (Array.isArray(cats)) setDistinctCategorias(cats)
      })
      return created
    },
    [
      currentPage,
      perPage,
      debouncedSearch,
      selectedFilial,
      selectedTipo,
      selectedCategoria,
      selectedGrupo,
      selectedStatus,
      fetchPage,
    ],
  )

  const updateProduto = useCallback(
    async (id: string, data: ProdutoUpdateInput): Promise<Produto> => {
      const updated = await produtosService.update(id, data)
      setProdutos((prev) => prev.map((p) => (p.id === id ? updated : p)))
      return updated
    },
    [],
  )

  const desativarProduto = useCallback(
    async (id: string): Promise<Produto> => {
      const updated = await produtosService.desativar(id)
      setTotalGlobalItems((prev) => Math.max(0, prev - 1))
      if (selectedStatus === 'Ativos') {
        setTotalItems((prev) => Math.max(0, prev - 1))
        setProdutos((prev) => prev.filter((p) => p.id !== id))
      } else {
        setProdutos((prev) => prev.map((p) => (p.id === id ? updated : p)))
      }
      return updated
    },
    [selectedStatus],
  )

  return {
    produtos,
    filteredProdutos,
    paginatedProdutos,
    filiais,
    planoContasNivel3,
    fornecedores,
    distinctCategorias,
    categoriaOptions,
    isLoading,
    isFetchingPage,
    isError,
    errorMessage,
    search,
    setSearch,
    selectedFilial,
    setSelectedFilial,
    selectedTipo,
    setSelectedTipo,
    selectedCategoria,
    setSelectedCategoria,
    selectedStatus,
    setSelectedStatus,
    resetFilters,
    currentPage,
    setCurrentPage,
    perPage,
    setPerPage,
    totalPages,
    totalItems,
    totalGlobalItems,
    pageSize: perPage,
    selectedGrupo,
    setSelectedGrupo,
    refresh: () =>
      fetchPage(
        currentPage,
        perPage,
        {
          search: debouncedSearch,
          filial_id: selectedFilial,
          tipo: selectedTipo,
          categoria: selectedCategoria,
          grupo: selectedGrupo,
          status: selectedStatus,
        },
        false,
      ),
    createProduto,
    updateProduto,
    desativarProduto,
  }
}
