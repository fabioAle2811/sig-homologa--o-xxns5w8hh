import React, { useState, useEffect, useMemo, useCallback } from 'react'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  FilterX,
  Loader2,
  Package,
  PowerOff,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ToastAction } from '@/components/ui/toast'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { useDebounce } from '@/hooks/use-debounce'
import { fetchCanaisVendaAtivos } from '@/services/cadastrosGerais'
import { produtosService } from '@/services/produtos'
import type {
  Produto,
  ProdutoTipo,
  ProdutoVendaCanalEntry,
  FilialSelectorItem,
} from '@/types/produtos'
import type { CadastroGeralItem } from '@/types/cadastrosGerais'
import { cn } from '@/lib/utils'

function isCanalDesativado(entry: { habilitado?: unknown } | null | undefined): boolean {
  if (!entry) return false // entrada ausente NÃO é desativada
  const h = entry.habilitado
  return h === false || h === 'false' || h === 0 || h === '0'
}

function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return 'R$ 0,00'
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}

function formatDecimalBR(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return ''
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function parseDecimalBR(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const clean = trimmed.replace(/\./g, '').replace(',', '.')
  const num = parseFloat(clean)
  if (isNaN(num) || num < 0) return null
  return Math.round(num * 100) / 100
}

interface CellDraft {
  raw: string
  numeric: number
}

interface DraftMap {
  // key: `${produtoId}:${canalId}`
  [cellKey: string]: CellDraft
}

interface ProdutosPrecosTabProps {
  filiais: FilialSelectorItem[]
  distinctCategorias: string[]
  canManage: boolean
  onClearExternalFilters?: () => void
  canais?: CadastroGeralItem[]
  canaisLoading?: boolean
}

export function ProdutosPrecosTab({
  filiais,
  distinctCategorias,
  canManage,
  onClearExternalFilters,
  canais: externalCanais,
  canaisLoading: externalCanaisLoading,
}: ProdutosPrecosTabProps) {
  const { toast } = useToast()

  // Canais ativos de venda (tipo='canal' && ativo=true)
  const [internalCanais, setInternalCanais] = useState<CadastroGeralItem[]>([])
  const [internalCanaisLoading, setInternalCanaisLoading] = useState<boolean>(true)
  const [canaisError, setCanaisError] = useState<boolean>(false)

  const canais = externalCanais ?? internalCanais
  const canaisLoading = externalCanaisLoading ?? internalCanaisLoading

  // Obter valor gravado no produto para um canal específico
  const getStoredEntry = useCallback(
    (produto: Produto, canalId: string): ProdutoVendaCanalEntry | null => {
      if (!Array.isArray(produto.venda_canais)) return null
      const found = produto.venda_canais.find((entry) => entry && entry.canal_id === canalId)
      return found || null
    },
    [],
  )

  // Filtros próprios da grade de preços
  const [search, setSearch] = useState<string>('')
  const debouncedSearch = useDebounce(search, 300)
  const [selectedFilial, setSelectedFilial] = useState<string>('Todas')
  const [selectedTipo, setSelectedTipo] = useState<ProdutoTipo | 'Todos'>('Todos')
  const [selectedCategoria, setSelectedCategoria] = useState<string>('Todas')

  // Paginação da grade
  const [currentPage, setCurrentPage] = useState<number>(1)
  const [perPage, setPerPage] = useState<number>(50)
  const [totalItems, setTotalItems] = useState<number>(0)
  const [totalPages, setTotalPages] = useState<number>(1)

  // Produtos e estados de carregamento
  const [produtos, setProdutos] = useState<Produto[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isFetchingPage, setIsFetchingPage] = useState<boolean>(false)
  const [isError, setIsError] = useState<boolean>(false)
  const [isSaving, setIsSaving] = useState<boolean>(false)

  // Rascunho de edições em lote
  // cellKey = `${produto.id}:${canal.id}`
  const [drafts, setDrafts] = useState<DraftMap>({})
  // Células de canal editadas diretamente pelo usuário na sessão atual não salva (não sofrem sobrescrita por propagação)
  const [manuallyEditedCells, setManuallyEditedCells] = useState<Set<string>>(() => new Set())
  // Células de canal que foram alteradas pela propagação do preço mestre
  const [propagatedCells, setPropagatedCells] = useState<Set<string>>(() => new Set())

  // Contagem de produtos da página atual com ao menos um canal desativado
  const canaisDesativadosCount = useMemo(() => {
    let count = 0
    for (const prod of produtos) {
      const hasDesativado = canais.some((c) => isCanalDesativado(getStoredEntry(prod, c.id)))
      if (hasDesativado) {
        count++
      }
    }
    return count
  }, [produtos, canais, getStoredEntry])

  // Diálogo de confirmação para reativação de canais desabilitados (Grupo 2)
  interface ReativacaoItem {
    produtoId: string
    produtoNome: string
    canalId: string
    canalNome: string
    preco: number
  }
  const [reativacaoPendentes, setReativacaoPendentes] = useState<ReativacaoItem[]>([])
  const [showReativarModal, setShowReativarModal] = useState<boolean>(false)

  // Carregar canais de venda caso não fornecidos externamente
  const loadCanais = useCallback(async () => {
    if (externalCanais && externalCanais.length > 0) return externalCanais
    setInternalCanaisLoading(true)
    setCanaisError(false)
    try {
      const active = await fetchCanaisVendaAtivos()
      setInternalCanais(active)
      return active
    } catch (err) {
      console.error('[ProdutosPrecosTab] Erro ao carregar canais de venda:', err)
      setCanaisError(true)
      return []
    } finally {
      setInternalCanaisLoading(false)
    }
  }, [externalCanais])

  useEffect(() => {
    if (!externalCanais || externalCanais.length === 0) {
      void loadCanais()
    }
  }, [loadCanais, externalCanais])

  // Carregar página de produtos
  const loadProdutos = useCallback(
    async (
      page: number,
      pageSize: number,
      filters: { search?: string; filial_id?: string; tipo?: string; categoria?: string },
      isInitial = false,
    ) => {
      if (isInitial) {
        setIsLoading(true)
      } else {
        setIsFetchingPage(true)
      }
      setIsError(false)

      try {
        const res = await produtosService.listAtivos(page, pageSize, filters)
        setProdutos(res.items || [])
        setTotalItems(res.totalItems || 0)
        setTotalPages(Math.max(1, res.totalPages || 1))
      } catch (err) {
        console.error('[ProdutosPrecosTab] Erro ao carregar produtos:', err)
        setIsError(true)
        toast({
          title: 'Não foi possível carregar os preços',
          description: 'Ocorreu um erro ao buscar os produtos no banco de dados.',
          variant: 'destructive',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                void loadProdutos(page, pageSize, filters, false)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setIsLoading(false)
        setIsFetchingPage(false)
      }
    },
    [toast],
  )

  // Resetar página ao mudar filtros
  useEffect(() => {
    setCurrentPage(1)
  }, [debouncedSearch, selectedFilial, selectedTipo, selectedCategoria])

  // Recarregar produtos ao mudar parâmetros
  useEffect(() => {
    const filters = {
      search: debouncedSearch,
      filial_id: selectedFilial,
      tipo: selectedTipo,
      categoria: selectedCategoria,
    }
    void loadProdutos(currentPage, perPage, filters, false)
  }, [
    currentPage,
    perPage,
    debouncedSearch,
    selectedFilial,
    selectedTipo,
    selectedCategoria,
    loadProdutos,
  ])

  const handleClearFilters = useCallback(() => {
    setSearch('')
    setSelectedFilial('Todas')
    setSelectedTipo('Todos')
    setSelectedCategoria('Todas')
    setCurrentPage(1)
    if (onClearExternalFilters) {
      onClearExternalFilters()
    }
  }, [onClearExternalFilters])

  const hasFiltersApplied = useMemo(() => {
    return (
      Boolean(search.trim()) ||
      selectedFilial !== 'Todas' ||
      selectedTipo !== 'Todos' ||
      selectedCategoria !== 'Todas'
    )
  }, [search, selectedFilial, selectedTipo, selectedCategoria])

  // Calcular células dirty (alteradas) comparando draft com valor gravado
  const dirtyCells = useMemo(() => {
    const dirtySet = new Set<string>()
    // Mapear produtos atualmente no estado (ou buscar no produto correspondente)
    const produtosMap = new Map<string, Produto>()
    for (const p of produtos) {
      if (p?.id) produtosMap.set(p.id, p)
    }

    for (const [cellKey, draft] of Object.entries(drafts)) {
      const [produtoId, colKey] = cellKey.split(':')
      const produto = produtosMap.get(produtoId)
      if (!produto) {
        // Se o produto foi paginado para fora, ainda consideramos dirty se estiver no drafts
        dirtySet.add(cellKey)
        continue
      }

      // Caso célula de Preço Global (mestre)
      if (colKey === 'master') {
        const storedPreco =
          typeof produto.preco_venda === 'number' &&
          !isNaN(produto.preco_venda) &&
          produto.preco_venda > 0
            ? produto.preco_venda
            : 0

        if (Math.abs(storedPreco - draft.numeric) > 0.0001) {
          dirtySet.add(cellKey)
        }
        continue
      }

      const stored = getStoredEntry(produto, colKey)

      if (!stored) {
        // Entrada não existia no banco: dirty se houver texto digitado não vazio
        if (draft.raw.trim() !== '') {
          dirtySet.add(cellKey)
        }
        continue
      }

      // Entrada já existia (habilitada ou desabilitada)
      const storedPreco =
        typeof stored.preco === 'number' && !isNaN(stored.preco) && stored.preco > 0
          ? stored.preco
          : 0
      if (Math.abs(storedPreco - draft.numeric) > 0.0001) {
        dirtySet.add(cellKey)
      }
    }
    return dirtySet
  }, [drafts, produtos, getStoredEntry])

  // Quantidade de alterações pendentes (células distintas dirty)
  const pendingCount = dirtyCells.size

  // Manipular digitação na célula de Preço Global (mestre)
  // Propaga imediatamente, no mesmo estado/atualização, para os canais habilitados (ou sem entrada) da mesma linha
  // que não foram editados manualmente pelo usuário.
  const handleMasterPriceChange = useCallback(
    (produtoId: string, rawText: string) => {
      const masterCellKey = `${produtoId}:master`
      const parsed = parseDecimalBR(rawText)
      const produto = produtos.find((p) => p.id === produtoId)

      setDrafts((prev) => {
        const next = { ...prev }

        if (parsed === null || parsed <= 0) {
          // Valores vazios ou zero não propagam, apenas atualizam a célula mestre
          if (parsed === null) {
            next[masterCellKey] = { raw: rawText, numeric: 0 }
          } else {
            next[masterCellKey] = { raw: rawText, numeric: parsed }
          }
          return next
        }

        // parsed > 0: atualiza mestre
        next[masterCellKey] = { raw: rawText, numeric: parsed }

        // Propagação para canais elegíveis da linha
        const newlyPropagatedKeys: string[] = []

        for (const canal of canais) {
          const canalCellKey = `${produtoId}:${canal.id}`

          // STEP 2: Canais já editados manualmente pelo usuário nesta linha não são sobrescritos
          if (manuallyEditedCells.has(canalCellKey)) {
            continue
          }

          const stored = produto ? getStoredEntry(produto, canal.id) : null

          // STEP 1: Canais com stored.habilitado === false NUNCA são tocados pela propagação
          if (isCanalDesativado(stored)) {
            continue
          }

          // Elegível: stored.habilitado === true OU canal sem stored entry
          const formattedMaster = formatDecimalBR(parsed)
          next[canalCellKey] = {
            raw: formattedMaster,
            numeric: parsed,
          }

          // STEP 3: Se sobrescreve um canal com valor armazenado diferente, marca como propagado
          const storedPreco =
            stored && typeof stored.preco === 'number' && !isNaN(stored.preco) && stored.preco > 0
              ? stored.preco
              : 0
          if (Math.abs(storedPreco - parsed) > 0.0001) {
            newlyPropagatedKeys.push(canalCellKey)
          }
        }

        if (newlyPropagatedKeys.length > 0) {
          setPropagatedCells((prevSet) => {
            const nextSet = new Set(prevSet)
            for (const k of newlyPropagatedKeys) {
              nextSet.add(k)
            }
            return nextSet
          })
        }

        return next
      })
    },
    [produtos, canais, manuallyEditedCells, getStoredEntry],
  )

  // Formatar saída no onBlur da célula de Preço Global
  const handleMasterPriceBlur = useCallback(
    (produtoId: string) => {
      const cellKey = `${produtoId}:master`
      const draft = drafts[cellKey]
      if (!draft) return

      const parsed = parseDecimalBR(draft.raw)
      const produto = produtos.find((p) => p.id === produtoId)
      const storedPreco =
        produto &&
        typeof produto.preco_venda === 'number' &&
        !isNaN(produto.preco_venda) &&
        produto.preco_venda > 0
          ? produto.preco_venda
          : 0

      if (parsed === null) {
        setDrafts((prev) => {
          const next = { ...prev }
          if (storedPreco === 0) {
            delete next[cellKey]
          } else if (draft.numeric > 0) {
            next[cellKey] = {
              raw: formatDecimalBR(draft.numeric),
              numeric: draft.numeric,
            }
          } else {
            delete next[cellKey]
          }
          return next
        })
      } else if (Math.abs(parsed - storedPreco) < 0.0001) {
        setDrafts((prev) => {
          const next = { ...prev }
          delete next[cellKey]
          return next
        })
      } else {
        setDrafts((prev) => ({
          ...prev,
          [cellKey]: {
            raw: formatDecimalBR(parsed),
            numeric: parsed,
          },
        }))
      }
    },
    [drafts, produtos],
  )

  // Manipular digitação em uma célula de canal
  const handleCellChange = useCallback(
    (produtoId: string, canalId: string, rawText: string) => {
      const cellKey = `${produtoId}:${canalId}`

      // STEP 2 & 3: Usuário editou manualmente o canal -> registra no set de manuais e remove indicador de propagação
      setManuallyEditedCells((prev) => {
        if (prev.has(cellKey)) return prev
        const next = new Set(prev)
        next.add(cellKey)
        return next
      })
      setPropagatedCells((prev) => {
        if (!prev.has(cellKey)) return prev
        const next = new Set(prev)
        next.delete(cellKey)
        return next
      })

      const parsed = parseDecimalBR(rawText)
      const produto = produtos.find((p) => p.id === produtoId)
      const stored = produto ? getStoredEntry(produto, canalId) : null

      setDrafts((prev) => {
        const next = { ...prev }

        // Se limpou o campo e não existia entrada gravada no banco: remove da memória sem marcar dirty
        if (!stored && rawText.trim() === '') {
          delete next[cellKey]
          return next
        }

        if (parsed === null) {
          // Mantém o texto para o usuário continuar digitando, com numeric = 0
          next[cellKey] = { raw: rawText, numeric: 0 }
        } else {
          next[cellKey] = { raw: rawText, numeric: parsed }
        }
        return next
      })
    },
    [produtos, getStoredEntry],
  )

  // Formatar saída no onBlur para formato pt-BR canônico
  const handleCellBlur = useCallback(
    (produtoId: string, canalId: string) => {
      const cellKey = `${produtoId}:${canalId}`
      const draft = drafts[cellKey]
      if (!draft) return
      const parsed = parseDecimalBR(draft.raw)
      const produto = produtos.find((p) => p.id === produtoId)
      const stored = produto ? getStoredEntry(produto, canalId) : null
      const storedPreco = stored && typeof stored.preco === 'number' ? stored.preco : 0

      if (parsed === null) {
        // Se usuário deixou vazio ou inválido:
        setDrafts((prev) => {
          const next = { ...prev }
          if (!stored) {
            // Se não tinha entrada gravada, ao limpar remove completamente da memória
            delete next[cellKey]
          } else if (draft.numeric > 0) {
            next[cellKey] = {
              raw: formatDecimalBR(draft.numeric),
              numeric: draft.numeric,
            }
          } else {
            // Reverte ao armazenado
            delete next[cellKey]
          }
          return next
        })
      } else if (stored && Math.abs(parsed - storedPreco) < 0.0001) {
        // Voltou ao valor gravado existente: remove do draft
        setDrafts((prev) => {
          const next = { ...prev }
          delete next[cellKey]
          return next
        })
      } else {
        // Normaliza texto formatado
        setDrafts((prev) => ({
          ...prev,
          [cellKey]: {
            raw: formatDecimalBR(parsed),
            numeric: parsed,
          },
        }))
      }
    },
    [drafts, produtos, getStoredEntry],
  )

  // Ação de replicar preço global da linha a todos os canais habilitados daquela linha
  const handleReplicateLine = useCallback(
    (produto: Produto) => {
      const globalPreco =
        typeof produto.preco_venda === 'number' && !isNaN(produto.preco_venda)
          ? produto.preco_venda
          : 0

      if (globalPreco <= 0) return

      setDrafts((prev) => {
        const next = { ...prev }
        for (const canal of canais) {
          const stored = getStoredEntry(produto, canal.id)
          // NUNCA toca canais desabilitados
          if (stored && stored.habilitado) {
            const cellKey = `${produto.id}:${canal.id}`
            const storedPreco = typeof stored.preco === 'number' ? stored.preco : 0
            if (Math.abs(storedPreco - globalPreco) > 0.0001) {
              next[cellKey] = {
                raw: formatDecimalBR(globalPreco),
                numeric: globalPreco,
              }
            } else {
              delete next[cellKey]
            }
          }
        }
        return next
      })
    },
    [canais, getStoredEntry],
  )

  // Descartar todas as alterações pendentes
  const handleDiscard = useCallback(() => {
    setDrafts({})
    setManuallyEditedCells(new Set())
    setPropagatedCells(new Set())
  }, [])

  // Execução da gravação no backend com a opção de ativar os canais do Grupo 2 ou não
  const executeSave = useCallback(
    async (ativarGrupo2: boolean) => {
      if (dirtyCells.size === 0) return

      setIsSaving(true)

      // Agrupar alterações por produto
      // Map<produtoId, { masterPrice?: number, canalChanges: Map<canalId, number> }>
      const updatesByProduto = new Map<
        string,
        { masterPrice?: number; canalChanges: Map<string, number> }
      >()

      for (const cellKey of dirtyCells) {
        const [produtoId, colKey] = cellKey.split(':')
        const draft = drafts[cellKey]
        if (!draft) continue

        let prodUpdate = updatesByProduto.get(produtoId)
        if (!prodUpdate) {
          prodUpdate = { canalChanges: new Map<string, number>() }
          updatesByProduto.set(produtoId, prodUpdate)
        }

        if (colKey === 'master') {
          prodUpdate.masterPrice = draft.numeric
        } else {
          prodUpdate.canalChanges.set(colKey, draft.numeric)
        }
      }

      try {
        const produtosParaSalvar = Array.from(updatesByProduto.entries())

        const updatedProductsList = await Promise.all(
          produtosParaSalvar.map(async ([produtoId, changes]) => {
            let currentProd = produtos.find((p) => p.id === produtoId)
            if (!currentProd) {
              currentProd = await produtosService.getById(produtoId)
            }

            const payload: Parameters<typeof produtosService.update>[1] = {}

            // Atualiza preco_venda SOMENTE se a célula mestre deste produto foi editada
            if (changes.masterPrice !== undefined) {
              payload.preco_venda = changes.masterPrice
            }

            // Se houver mudanças de canal, calcula a lista de canais preservando entradas e status
            if (changes.canalChanges.size > 0) {
              const existingList: ProdutoVendaCanalEntry[] = Array.isArray(currentProd.venda_canais)
                ? currentProd.venda_canais.map((v) => ({
                    canal_id: String(v.canal_id || ''),
                    habilitado: Boolean(v.habilitado),
                    preco: typeof v.preco === 'number' && !isNaN(v.preco) ? Number(v.preco) : 0,
                  }))
                : []

              const existingCanalIds = new Set<string>()

              // 1. Preservar todas as entradas existentes
              const updatedList: ProdutoVendaCanalEntry[] = existingList.map((entry) => {
                if (!entry || !entry.canal_id) return entry
                existingCanalIds.add(entry.canal_id)

                if (changes.canalChanges.has(entry.canal_id)) {
                  const newPreco = changes.canalChanges.get(entry.canal_id)!
                  // Se estava desabilitado e o usuário escolheu ativar: muda habilitado para true
                  // Se não escolheu ativar: mantém habilitado=false como estava
                  // Se já estava habilitado: mantém habilitado=true
                  const novoHabilitado = entry.habilitado ? true : Boolean(ativarGrupo2)

                  return {
                    canal_id: entry.canal_id,
                    habilitado: novoHabilitado,
                    preco: newPreco,
                  }
                }
                return entry
              })

              // 2. Adicionar novas entradas para canais sem entrada prévia
              // Regra 5: criadas com habilitado=true
              for (const [canalId, preco] of changes.canalChanges.entries()) {
                if (!existingCanalIds.has(canalId)) {
                  updatedList.push({
                    canal_id: canalId,
                    habilitado: true,
                    preco,
                  })
                }
              }

              payload.venda_canais = updatedList
            }

            const updatedRecord = await produtosService.update(produtoId, payload)

            return {
              produtoId,
              venda_canais: updatedRecord.venda_canais,
              preco_venda: updatedRecord.preco_venda,
            }
          }),
        )

        setProdutos((prev) =>
          prev.map((prod) => {
            const saved = updatedProductsList.find((u) => u.produtoId === prod.id)
            if (!saved) return prod
            return {
              ...prod,
              ...(saved.venda_canais !== undefined ? { venda_canais: saved.venda_canais } : {}),
              ...(saved.preco_venda !== undefined ? { preco_venda: saved.preco_venda } : {}),
            }
          }),
        )

        setDrafts({})
        setManuallyEditedCells(new Set())
        setPropagatedCells(new Set())
        setShowReativarModal(false)
        setReativacaoPendentes([])

        toast({
          title: 'Alterações salvas com sucesso',
          description: 'Os preços por canal foram atualizados com sucesso.',
        })
      } catch (err) {
        console.error('[ProdutosPrecosTab] Erro ao salvar preços:', err)
        toast({
          title: 'Não foi possível salvar as alterações',
          description: 'Verifique sua conexão e tente novamente.',
          variant: 'destructive',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                void executeSave(ativarGrupo2)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setIsSaving(false)
      }
    },
    [dirtyCells, drafts, produtos, toast],
  )

  // Salvar alterações em lote - Separação em dois grupos
  const handleSave = useCallback(async () => {
    if (dirtyCells.size === 0) return

    // Construir lista do Grupo 2 (canais com habilitado armazenado === false que foram editados)
    const grupo2Items: ReativacaoItem[] = []

    for (const cellKey of dirtyCells) {
      const [produtoId, colKey] = cellKey.split(':')
      const draft = drafts[cellKey]
      if (!draft) continue

      // Célula mestre não pertence ao Grupo 2 (canais desativados)
      if (colKey === 'master') continue

      const canalId = colKey
      const produto = produtos.find((p) => p.id === produtoId)
      const stored = produto ? getStoredEntry(produto, canalId) : null

      if (isCanalDesativado(stored)) {
        const canal = canais.find((c) => c.id === canalId)
        grupo2Items.push({
          produtoId,
          produtoNome: produto?.nome || 'Sem nome',
          canalId,
          canalNome: canal?.nome || canalId,
          preco: draft.numeric,
        })
      }
    }

    if (grupo2Items.length > 0) {
      // Abre diálogo de confirmação para decidir se ativa ou mantém desativado
      setReativacaoPendentes(grupo2Items)
      setShowReativarModal(true)
    } else {
      // Grupo 2 vazio: salvar direto
      await executeSave(false)
    }
  }, [dirtyCells, drafts, produtos, canais, getStoredEntry, executeSave])

  const safePage = Math.min(currentPage, totalPages || 1)

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-4 animate-in fade-in duration-200">
        {/* BARRA DE FILTROS DA ABA PREÇOS */}
        <div className="bg-card border border-border p-3.5 space-y-2.5 rounded-xl shadow-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 items-end">
            {/* Buscar */}
            <div className="space-y-1">
              <Label
                htmlFor="precos-search"
                className="text-[11px] text-muted-foreground font-medium"
              >
                Buscar
              </Label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input
                  id="precos-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por código ou nome..."
                  disabled={isLoading}
                  aria-label="Buscar produto por código ou nome na aba de preços"
                  className="h-8 pl-8 pr-10 text-xs rounded-sm border-border bg-card placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Limpar busca"
                    className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground min-w-[36px] min-h-[36px] w-9 h-9 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 rounded-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Filial */}
            <div className="space-y-1">
              <Label
                htmlFor="precos-filter-filial"
                className="text-[11px] text-muted-foreground font-medium"
              >
                Filial
              </Label>
              <Select value={selectedFilial} onValueChange={setSelectedFilial} disabled={isLoading}>
                <SelectTrigger
                  id="precos-filter-filial"
                  aria-label="Filtrar por filial na aba de preços"
                  className="h-8 w-full rounded-sm border-border bg-card text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                >
                  <SelectValue placeholder="Todas as Filiais" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todas">Todas as Filiais</SelectItem>
                  {Array.isArray(filiais) &&
                    filiais.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.nome}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            {/* Tipo */}
            <div className="space-y-1">
              <Label
                htmlFor="precos-filter-tipo"
                className="text-[11px] text-muted-foreground font-medium"
              >
                Tipo
              </Label>
              <Select
                value={selectedTipo}
                onValueChange={(val) => setSelectedTipo(val as ProdutoTipo | 'Todos')}
                disabled={isLoading}
              >
                <SelectTrigger
                  id="precos-filter-tipo"
                  aria-label="Filtrar por tipo na aba de preços"
                  className="h-8 w-full rounded-sm border-border bg-card text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                >
                  <SelectValue placeholder="Todos os Tipos" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todos">Todos os Tipos</SelectItem>
                  <SelectItem value="Producao">Produção</SelectItem>
                  <SelectItem value="Revenda">Revenda</SelectItem>
                  <SelectItem value="Composto">Composto</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Categoria */}
            <div className="space-y-1">
              <Label
                htmlFor="precos-filter-categoria"
                className="text-[11px] text-muted-foreground font-medium"
              >
                Categoria
              </Label>
              <div className="flex items-center gap-2">
                <Select
                  value={selectedCategoria}
                  onValueChange={setSelectedCategoria}
                  disabled={isLoading}
                >
                  <SelectTrigger
                    id="precos-filter-categoria"
                    aria-label="Filtrar por categoria na aba de preços"
                    className="h-8 w-full rounded-sm border-border bg-card text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                  >
                    <SelectValue placeholder="Todas as Categorias" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Todas">Todas as Categorias</SelectItem>
                    {Array.isArray(distinctCategorias) &&
                      distinctCategorias.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>

                {hasFiltersApplied && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={handleClearFilters}
                        aria-label="Limpar filtros"
                        className="h-8 w-8 shrink-0 border-border text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <FilterX className="w-4 h-4" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p className="text-xs">Limpar filtros</p>
                    </TooltipContent>
                  </Tooltip>
                )}
              </div>
            </div>
          </div>

          {/* Informativo somente leitura de canais desativados na página atual */}
          <div className="pt-2 border-t border-border/40 flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Canais desativados nesta página:{' '}
              <strong className="font-medium text-foreground">{canaisDesativadosCount}</strong>
            </span>
          </div>
        </div>

        {/* ESTADOS DE EXIBIÇÃO: LOADING, ERROR, EMPTY, GRADE */}
        {isLoading || canaisLoading ? (
          /* ESTADO 1: LOADING (linhas de esqueleto no formato da grade) */
          <div className="bg-card rounded-[12px] border border-border overflow-hidden shadow-xs">
            {/* SKELETON no padrao Grafite. `bg-muted/15` nao existe no CSS gerado
                (mesma familia de bg-muted/40, /50, /60), entao a faixa saia
                transparente enquanto a tabela real ja vinha em tinta — a tela
                "piscava" de um cabecalho claro para um escuro ao carregar. */}
            <div className="bg-foreground p-[8px_16px] border-b border-border text-[0.6875rem] font-medium text-background uppercase tracking-[0.025em] flex items-center gap-4">
              <span className="min-w-[220px] flex-1">Nome</span>
              <span className="w-[130px] text-right">Preço Global</span>
              {[1, 2, 3, 4, 5].map((i) => (
                <span key={i} className="w-[120px] text-center">
                  Canal {i}
                </span>
              ))}
              <span className="w-[70px] text-center">Ações</span>
            </div>
            <div className="divide-y divide-border/50">
              {[1, 2, 3, 4, 5, 6].map((row) => (
                <div
                  key={row}
                  className="h-[56px] px-4 flex items-center gap-4 bg-card produtos-skeleton-pulse"
                >
                  <div className="min-w-[220px] flex-1">
                    <div className="h-4 w-[180px] bg-muted/20 rounded-[4px]" />
                  </div>
                  <div className="w-[130px] flex justify-end">
                    <div className="h-4 w-[80px] bg-muted/20 rounded-[4px]" />
                  </div>
                  {[1, 2, 3, 4, 5].map((col) => (
                    <div key={col} className="w-[120px] flex justify-center">
                      <div className="h-10 w-[100px] bg-muted/20 rounded-[6px]" />
                    </div>
                  ))}
                  <div className="w-[70px] flex justify-center">
                    <div className="h-8 w-8 bg-muted/20 rounded-[6px]" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : isError || canaisError ? (
          /* ESTADO 3: ERROR */
          <div className="bg-card rounded-[12px] border border-border p-12 text-center">
            <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-semibold text-foreground mb-1">
              Não foi possível carregar os preços
            </h3>
            <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
              Ocorreu uma falha na comunicação com o servidor ao consultar os preços dos produtos.
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void loadCanais()
                void loadProdutos(
                  currentPage,
                  perPage,
                  {
                    search: debouncedSearch,
                    filial_id: selectedFilial,
                    tipo: selectedTipo,
                    categoria: selectedCategoria,
                  },
                  true,
                )
              }}
              aria-label="Tentar novamente carregar preços"
              className="h-8 px-3 gap-2 mx-auto focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
            >
              <RefreshCw className="w-4 h-4" />
              Tentar novamente
            </Button>
          </div>
        ) : produtos.length === 0 ? (
          /* ESTADO 2: EMPTY */
          <div className="bg-card rounded-[12px] border border-border p-12 flex flex-col items-center justify-center text-center">
            <Package className="w-12 h-12 text-muted-foreground/50" />
            <h3 className="text-[1.125rem] font-semibold text-foreground mt-4">
              Nenhum produto encontrado
            </h3>
            <p className="text-[0.875rem] text-muted-foreground mt-2 max-w-[340px] text-center">
              Nenhum produto corresponde aos filtros atuais. Tente ajustar os parâmetros de busca.
            </p>
            {hasFiltersApplied && (
              <Button
                type="button"
                variant="outline"
                onClick={handleClearFilters}
                aria-label="Limpar filtros aplicados"
                className="mt-6 h-8 px-3 font-medium inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              >
                <FilterX className="w-4 h-4" />
                Limpar filtros
              </Button>
            )}
          </div>
        ) : (
          /* ESTADO 4: GRADE DE PREÇOS ESTILO PLANILHA */
          <div className="bg-card rounded-[12px] border border-border overflow-hidden shadow-xs relative">
            <div
              className={cn(
                'produtos-scrollbar overflow-x-auto transition-opacity duration-150',
                isFetchingPage && 'opacity-60 pointer-events-none',
              )}
            >
              <table className="grafite-head w-full text-left border-collapse min-w-[850px]">
                <thead className="sticky top-0 z-10 border-b border-border">
                  <tr>
                    {/* Coluna NOME */}
                    <th
                      scope="col"
                      className="min-w-[220px] p-[12px_16px] text-[0.75rem] font-semibold uppercase tracking-[0.05em] border-b border-border"
                    >
                      Nome
                    </th>

                    {/* Coluna PREÇO GLOBAL */}
                    <th
                      scope="col"
                      className="w-[140px] min-w-[140px] p-[12px_16px] text-[0.75rem] font-semibold uppercase tracking-[0.05em] text-right border-b border-border"
                    >
                      Preço Global
                    </th>

                    {/* Uma coluna por canal ativo */}
                    {canais.map((canal) => (
                      <th
                        key={canal.id}
                        scope="col"
                        className="w-[130px] min-w-[130px] p-[12px_12px] text-[0.75rem] font-semibold uppercase tracking-[0.05em] text-center border-b border-border"
                      >
                        {canal.nome}
                      </th>
                    ))}

                    {/* Ação de Replicar por linha */}
                    <th
                      scope="col"
                      className="w-[80px] min-w-[80px] p-[12px_12px] text-[0.75rem] font-semibold uppercase tracking-[0.05em] text-center border-b border-border"
                    >
                      Replicar
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-border/50">
                  {produtos.map((produto) => {
                    const hasMasterPrice =
                      typeof produto.preco_venda === 'number' &&
                      !isNaN(produto.preco_venda) &&
                      produto.preco_venda > 0

                    return (
                      <tr
                        key={produto.id}
                        className="h-[56px] border-b border-border/50 hover:bg-accent/40 transition-colors duration-150"
                      >
                        {/* Célula NOME (Somente leitura) */}
                        <td className="min-w-[220px] px-4 py-2 align-middle">
                          <div className="flex flex-col justify-center">
                            <span className="font-semibold text-[0.875rem] text-foreground leading-snug">
                              {produto.nome || 'Sem nome'}
                            </span>
                            <div className="flex items-center gap-2 text-[0.75rem] text-muted-foreground">
                              <span className="font-mono">
                                #{produto.codigo != null ? produto.codigo : '—'}
                              </span>
                              {produto.categoria ? (
                                <>
                                  <span>•</span>
                                  <span className="truncate max-w-[140px]">
                                    {produto.categoria}
                                  </span>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </td>

                        {/* Célula PREÇO GLOBAL (Editável) */}
                        {(() => {
                          const masterCellKey = `${produto.id}:master`
                          const isMasterDirty = dirtyCells.has(masterCellKey)
                          const masterDisplayValue =
                            drafts[masterCellKey] !== undefined
                              ? drafts[masterCellKey].raw
                              : hasMasterPrice
                                ? formatDecimalBR(produto.preco_venda)
                                : ''

                          return (
                            <td
                              className={cn(
                                'w-[140px] px-2 py-2 text-right align-middle relative transition-colors',
                                isMasterDirty && 'bg-amber-500/10 dark:bg-amber-500/15',
                              )}
                            >
                              <div className="relative flex items-center justify-center">
                                <span className="absolute left-2 text-[11px] text-muted-foreground/60 select-none pointer-events-none">
                                  R$
                                </span>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="—"
                                  value={masterDisplayValue}
                                  onChange={(e) =>
                                    handleMasterPriceChange(produto.id, e.target.value)
                                  }
                                  onBlur={() => handleMasterPriceBlur(produto.id)}
                                  disabled={!canManage || isSaving}
                                  aria-label={`Preço global do produto ${produto.nome || ''}`}
                                  className={cn(
                                    'h-10 min-h-[44px] w-full pr-2 text-right text-xs font-mono font-medium rounded-md border transition-all pl-7 bg-background',
                                    'text-foreground placeholder:text-muted-foreground/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                                    isMasterDirty
                                      ? 'border-amber-500/80 ring-1 ring-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20 font-semibold'
                                      : 'border-border hover:border-muted-foreground/50',
                                  )}
                                />
                                {isMasterDirty && (
                                  <span
                                    title="Alteração pendente não salva"
                                    className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 shadow-xs animate-pulse pointer-events-none"
                                  />
                                )}
                              </div>
                            </td>
                          )
                        })()}

                        {/* Células por Canal */}
                        {canais.map((canal) => {
                          const cellKey = `${produto.id}:${canal.id}`
                          const stored = getStoredEntry(produto, canal.id)
                          const isExplicitlyDisabled = isCanalDesativado(
                            getStoredEntry(produto, canal.id),
                          )
                          const isDirty = dirtyCells.has(cellKey)
                          const isPropagated = isDirty && propagatedCells.has(cellKey)

                          // Valor da célula:
                          // Rascunho em edição sempre vence.
                          // Se não houver rascunho:
                          // - Entrada armazenada com preco > 0: formatDecimalBR(stored.preco)
                          // - Preço zero ou sem entrada: '' (exibindo placeholder '—')
                          const hasStoredPrice =
                            stored &&
                            typeof stored.preco === 'number' &&
                            !isNaN(stored.preco) &&
                            stored.preco > 0
                          const displayValue =
                            drafts[cellKey] !== undefined
                              ? drafts[cellKey].raw
                              : hasStoredPrice
                                ? formatDecimalBR(stored.preco)
                                : ''

                          return (
                            <td
                              key={canal.id}
                              className={cn(
                                'w-[130px] px-2 py-2 text-center align-middle relative transition-colors',
                                isDirty && 'bg-amber-500/10 dark:bg-amber-500/15',
                              )}
                            >
                              <div className="relative flex items-center justify-center">
                                {isExplicitlyDisabled ? (
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <span
                                        className="absolute left-1.5 z-10 flex items-center justify-center text-muted-foreground/50 hover:text-muted-foreground cursor-help"
                                        aria-label="Canal desativado para este produto"
                                      >
                                        <PowerOff className="w-3.5 h-3.5" />
                                      </span>
                                    </TooltipTrigger>
                                    <TooltipContent side="top" className="text-xs">
                                      Canal desativado para este produto
                                    </TooltipContent>
                                  </Tooltip>
                                ) : (
                                  <span className="absolute left-2 text-[11px] text-muted-foreground/60 select-none pointer-events-none">
                                    R$
                                  </span>
                                )}
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  placeholder="—"
                                  value={displayValue}
                                  onChange={(e) =>
                                    handleCellChange(produto.id, canal.id, e.target.value)
                                  }
                                  onBlur={() => handleCellBlur(produto.id, canal.id)}
                                  disabled={!canManage || isSaving}
                                  aria-label={`Preço do produto ${produto.nome || ''} para o canal ${canal.nome}`}
                                  className={cn(
                                    'h-10 min-h-[44px] w-full pr-2 text-right text-xs font-mono font-medium rounded-md border transition-all',
                                    isExplicitlyDisabled
                                      ? 'pl-6 bg-muted/10'
                                      : 'pl-7 bg-background',
                                    'text-foreground placeholder:text-muted-foreground/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                                    isDirty
                                      ? isPropagated
                                        ? 'border-blue-500/80 ring-1 ring-blue-500/50 bg-blue-50/50 dark:bg-blue-950/20 font-semibold'
                                        : 'border-amber-500/80 ring-1 ring-amber-500/50 bg-amber-50/50 dark:bg-amber-950/20 font-semibold'
                                      : 'border-border hover:border-muted-foreground/50',
                                  )}
                                />
                                {isDirty &&
                                  (isPropagated ? (
                                    <span
                                      title="Preço propagado automaticamente a partir do Preço Global"
                                      aria-label="Preço propagado do Preço Global"
                                      className="absolute -top-1 -right-1 flex items-center justify-center pointer-events-none"
                                    >
                                      <span className="w-2.5 h-2.5 rounded-full bg-blue-500 shadow-xs animate-pulse ring-2 ring-background" />
                                    </span>
                                  ) : (
                                    <span
                                      title="Alteração pendente não salva"
                                      className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 shadow-xs animate-pulse pointer-events-none"
                                    />
                                  ))}
                              </div>
                            </td>
                          )
                        })}

                        {/* Ação de Replicar Preço Global */}
                        <td className="w-[80px] px-2 py-2 text-center align-middle">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  disabled={!canManage || !hasMasterPrice || isSaving}
                                  onClick={() => handleReplicateLine(produto)}
                                  aria-label={
                                    hasMasterPrice
                                      ? `Replicar preço global de ${produto.nome} (${formatCurrency(produto.preco_venda)}) para todos os canais habilitados`
                                      : `Produto ${produto.nome} não possui preço global para replicar`
                                  }
                                  className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-40"
                                >
                                  <Copy className="w-4 h-4" />
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="left" className="text-xs max-w-xs">
                              {hasMasterPrice
                                ? `Replicar ${formatCurrency(produto.preco_venda)} para todos os canais habilitados desta linha`
                                : 'Produto sem preço global válido cadastrado'}
                            </TooltipContent>
                          </Tooltip>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* PAGINAÇÃO DA GRADE */}
            <nav
              aria-label="Paginação da grade de preços"
              className="p-[14px_20px] border-t border-border flex flex-wrap items-center justify-between gap-3 bg-card text-[0.8125rem] text-muted-foreground"
            >
              <div className="flex items-center gap-2">
                <span>
                  Exibindo{' '}
                  <strong className="font-semibold text-foreground">{produtos.length}</strong> de{' '}
                  <strong className="font-semibold text-foreground">{totalItems}</strong> produtos
                </span>
                {isFetchingPage && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2">
                  <span>Itens por página</span>
                  <Select
                    value={String(perPage)}
                    onValueChange={(val) => {
                      setPerPage(Number(val))
                      setCurrentPage(1)
                    }}
                  >
                    <SelectTrigger className="h-8 w-[72px] text-[0.8125rem]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {[20, 50, 100].map((sz) => (
                        <SelectItem key={sz} value={String(sz)} className="text-xs">
                          {sz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="h-4 w-px bg-border" />

                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setCurrentPage(1)}
                    disabled={safePage <= 1 || isFetchingPage}
                    aria-label="Primeira página"
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs gap-1"
                    onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                    disabled={safePage <= 1 || isFetchingPage}
                    aria-label="Página anterior"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Anterior
                  </Button>
                  <span className="px-2 text-xs font-medium text-foreground tabular-nums">
                    Página {safePage} de {totalPages || 1}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 px-2.5 text-xs gap-1"
                    onClick={() => setCurrentPage(Math.min(totalPages || 1, safePage + 1))}
                    disabled={safePage >= (totalPages || 1) || isFetchingPage}
                    aria-label="Próxima página"
                  >
                    Próxima
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8"
                    onClick={() => setCurrentPage(totalPages || 1)}
                    disabled={safePage >= (totalPages || 1) || isFetchingPage}
                    aria-label="Última página"
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </nav>
          </div>
        )}

        {/* DIÁLOGO DE CONFIRMAÇÃO PARA CANAIS DESATIVADOS (GRUPO 2) */}
        <AlertDialog
          open={showReativarModal}
          onOpenChange={(open) => {
            if (!open && !isSaving) {
              setShowReativarModal(false)
            }
          }}
        >
          <AlertDialogContent className="max-w-md">
            <AlertDialogHeader>
              <AlertDialogTitle>
                Deseja ativar os canais desativados que foram editados?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Você alterou os preços de canais que estão atualmente desativados para os seguintes
                produtos:
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="max-h-52 overflow-y-auto divide-y divide-border/60 border rounded-md p-2 bg-muted/10 text-xs">
              {reativacaoPendentes.map((item, idx) => (
                <div
                  key={`${item.produtoId}-${item.canalId}-${idx}`}
                  className="py-1.5 flex items-center justify-between gap-2"
                >
                  <div className="truncate">
                    <strong className="text-foreground">{item.produtoNome}</strong>
                    <span className="text-muted-foreground ml-1.5">({item.canalNome})</span>
                  </div>
                  <span className="font-mono text-foreground shrink-0 font-medium">
                    {formatCurrency(item.preco)}
                  </span>
                </div>
              ))}
            </div>

            <p className="text-xs text-muted-foreground">
              Você pode ativar esses canais para que fiquem disponíveis para venda imediatamente, ou
              apenas salvar os novos preços mantendo os canais desativados.
            </p>

            <AlertDialogFooter className="flex-col-reverse sm:flex-row gap-2">
              <AlertDialogCancel
                type="button"
                disabled={isSaving}
                onClick={() => {
                  setShowReativarModal(false)
                }}
                className="min-h-[44px]"
              >
                Cancelar
              </AlertDialogCancel>
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => {
                  void executeSave(false)
                }}
                className="min-h-[44px]"
              >
                Salvar sem ativar
              </Button>
              <AlertDialogAction
                type="button"
                disabled={isSaving}
                onClick={(e) => {
                  e.preventDefault()
                  void executeSave(true)
                }}
                className="min-h-[44px]"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                    Salvando...
                  </>
                ) : (
                  'Ativar e salvar'
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* RODAPÉ FIXO (STICKY FOOTER) DE SALVAMENTO EM LOTE */}
        {pendingCount > 0 && (
          <aside
            aria-label="Barra de alterações pendentes"
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-card/95 backdrop-blur-md border border-border rounded-xl shadow-xl p-3 sm:px-6 flex flex-wrap items-center justify-between gap-4 w-[92%] max-w-2xl animate-in slide-in-from-bottom-4 duration-200"
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500/20 text-amber-600 dark:text-amber-400 font-bold text-xs">
                {pendingCount}
              </span>
              <p className="text-sm font-medium text-foreground">
                {pendingCount === 1
                  ? '1 alteração pendente'
                  : `${pendingCount} alterações pendentes`}
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={handleDiscard}
                disabled={isSaving}
                aria-label="Descartar todas as alterações pendentes"
                className="h-8 px-3 text-xs font-medium rounded-sm gap-1.5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Descartar alterações
              </Button>
              <Button
                type="button"
                variant="default"
                onClick={handleSave}
                disabled={isSaving}
                aria-label="Salvar alterações de preços"
                className="h-8 px-3 text-xs font-semibold rounded-sm gap-1.5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    Salvar alterações
                  </>
                )}
              </Button>
            </div>
          </aside>
        )}
      </div>
    </TooltipProvider>
  )
}
