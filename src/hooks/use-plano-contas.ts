import { useState, useEffect, useCallback, useMemo } from 'react'
import { planoContasService } from '@/services/plano-contas'
import { useRealtime } from '@/hooks/use-realtime'
import { useAuth } from '@/context/AuthContext'
import type {
  PlanoContasItem,
  PlanoContasTreeNode,
  CreatePlanoContaDTO,
  UpdatePlanoContaDTO,
} from '@/types/plano-contas'

export function usePlanoContas() {
  const { user } = useAuth()
  const isAdmin = user?.role === 'Admin'

  const [items, setItems] = useState<PlanoContasItem[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<Error | null>(null)
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [selectedChave, setSelectedChave] = useState<string>('all')

  // Inactive accounts state (Admin only)
  const [inactiveItems, setInactiveItems] = useState<PlanoContasItem[]>([])
  const [inactiveLoading, setInactiveLoading] = useState<boolean>(false)
  const [inactiveError, setInactiveError] = useState<Error | null>(null)

  const fetchItems = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      // TODOS os registros, ativos E inativos (Fábio, 19/11/2026).
      //
      // Antes usava `listAtivos()` (filter ativo = true). Como o índice do
      // banco é UNIQUE (codigo) e NÃO olha `ativo`, uma conta INATIVA ocupa a
      // vaga do código — e o gerador de código, que só enxergava ativos,
      // propunha justamente o número ocupado. Resultado: "Value must be
      // unique" ao salvar a nova conta (caso 4030456 Canudos).
      //
      // A árvore e a lista continuam mostrando só ativos: o filtro de
      // exibição é aplicado depois, na derivação da árvore. Aqui a lista é a
      // fonte de verdade para numeração e validação.
      const data = await planoContasService.listAll()
      setItems(data)
      // A lista guarda ativos E inativos: é a fonte de verdade para numerar
      // código (o índice UNIQUE do banco não distingue `ativo`). A ÁRVORE
      // filtra `ativo` no seu próprio useMemo — ver `buildTree`.
    } catch (err: unknown) {
      console.error('[usePlanoContas] Erro ao carregar itens:', err)
      setError(err instanceof Error ? err : new Error('Falha ao carregar Plano de Contas'))
    } finally {
      setLoading(false)
    }
  }, [])

  const fetchInactiveItems = useCallback(async () => {
    if (!isAdmin) return
    setInactiveLoading(true)
    setInactiveError(null)
    try {
      const all = await planoContasService.listAll()
      const inativos = all.filter((it) => it && it.ativo === false)
      setInactiveItems(inativos)
    } catch (err: unknown) {
      console.error('[usePlanoContas] Erro ao carregar contas inativas:', err)
      setInactiveError(err instanceof Error ? err : new Error('Falha ao carregar contas inativas'))
    } finally {
      setInactiveLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    fetchItems()
  }, [fetchItems])

  useEffect(() => {
    if (isAdmin) {
      fetchInactiveItems()
    }
  }, [isAdmin, fetchInactiveItems])

  // Comparador padrão seguro para ordenação numérica do plano de contas por código
  // (chave_contabil, depois nivel, depois ordem, depois codigo)
  const safeSortPlano = useCallback(
    (
      a:
        | {
            chave_contabil?: string | number
            nivel?: string | number
            ordem?: string | number
            codigo?: string | number
          }
        | null
        | undefined,
      b:
        | {
            chave_contabil?: string | number
            nivel?: string | number
            ordem?: string | number
            codigo?: string | number
          }
        | null
        | undefined,
    ): number => {
      if (!a && !b) return 0
      if (!a) return 1
      if (!b) return -1

      const chaveA = Number(a.chave_contabil) || 0
      const chaveB = Number(b.chave_contabil) || 0
      if (chaveA !== chaveB) return chaveA - chaveB

      const nivelA = Number(a.nivel) || 0
      const nivelB = Number(b.nivel) || 0
      if (nivelA !== nivelB) return nivelA - nivelB

      const ordemA = Number(a.ordem) || 0
      const ordemB = Number(b.ordem) || 0
      if (ordemA !== ordemB) return ordemA - ordemB

      const codigoA = Number(a.codigo) || 0
      const codigoB = Number(b.codigo) || 0
      return codigoA - codigoB
    },
    [],
  )

  // Realtime subscription na coleção plano_contas_itens para INSERT e UPDATE com tratamento seguro e idempotente contra rajadas
  useRealtime<PlanoContasItem>(
    'plano_contas_itens',
    useCallback(
      (data) => {
        try {
          if (!data || !data.record || !data.record.id) return
          const { action, record } = data

          if (action === 'create') {
            // `items` guarda ativos E inativos (fonte de verdade da numeração
            // de código), então TODO registro entra aqui. A árvore filtra
            // `ativo` no `fullTree`.
            setItems((prev) => {
              const safePrev = (Array.isArray(prev) ? prev : []).filter(
                (item): item is PlanoContasItem => Boolean(item && item.id),
              )
              if (safePrev.some((item) => item.id === record.id)) {
                // Idempotente: atualiza caso já tenha entrado
                return safePrev
                  .map((item) => (item.id === record.id ? record : item))
                  .sort(safeSortPlano)
              }
              return [...safePrev, record].sort(safeSortPlano)
            })
          } else if (action === 'update') {
            if (!record.ativo) {
              // Desativado: PERMANECE em `items` (senão a numeração de código
              // voltaria a ficar cega para ele) e entra também nos inativos.
              setItems((prev) => {
                const safePrev = (Array.isArray(prev) ? prev : []).filter(
                  (item): item is PlanoContasItem => Boolean(item && item.id),
                )
                const exists = safePrev.some((item) => item.id === record.id)
                const next = exists
                  ? safePrev.map((item) => (item.id === record.id ? record : item))
                  : [...safePrev, record]
                return next.sort(safeSortPlano)
              })
              setInactiveItems((prev) => {
                const safePrev = (Array.isArray(prev) ? prev : []).filter(
                  (item): item is PlanoContasItem => Boolean(item && item.id),
                )
                if (safePrev.some((it) => it.id === record.id)) {
                  return safePrev
                    .map((it) => (it.id === record.id ? record : it))
                    .sort(safeSortPlano)
                }
                return [...safePrev, record].sort(safeSortPlano)
              })
            } else {
              // Se foi reativado ou atualizado enquanto ativo
              setItems((prev) => {
                const safePrev = (Array.isArray(prev) ? prev : []).filter(
                  (item): item is PlanoContasItem => Boolean(item && item.id),
                )
                const exists = safePrev.some((item) => item.id === record.id)
                const next = exists
                  ? safePrev.map((item) => (item.id === record.id ? record : item))
                  : [...safePrev, record]
                return next.sort(safeSortPlano)
              })
              // Remove dos inativos se estava lá
              setInactiveItems((prev) =>
                (Array.isArray(prev) ? prev : []).filter(
                  (it) => it && it.id && it.id !== record.id,
                ),
              )
            }
          } else if (action === 'delete') {
            setItems((prev) =>
              (Array.isArray(prev) ? prev : []).filter(
                (item) => item && item.id && item.id !== record.id,
              ),
            )
            setInactiveItems((prev) =>
              (Array.isArray(prev) ? prev : []).filter(
                (item) => item && item.id && item.id !== record.id,
              ),
            )
          }
        } catch (err) {
          console.warn('[usePlanoContas] Erro ao processar evento realtime:', err)
        }
      },
      [safeSortPlano],
    ),
  )

  // Operações CRUD
  const createItem = useCallback(
    async (data: CreatePlanoContaDTO) => {
      const created = await planoContasService.create(data)
      if (created && created.id) {
        setItems((prev) => {
          const safePrev = (Array.isArray(prev) ? prev : []).filter(
            (item): item is PlanoContasItem => Boolean(item && item.id),
          )
          if (safePrev.some((item) => item.id === created.id)) return safePrev
          return [...safePrev, created].sort(safeSortPlano)
        })
      }
      return created
    },
    [safeSortPlano],
  )

  const updateItem = useCallback(
    async (id: string, data: UpdatePlanoContaDTO) => {
      const updated = await planoContasService.update(id, data)
      if (!id) return updated
      if (data.ativo === false || updated?.ativo === false) {
        // Desativado: fica em `items` atualizado (a numeração precisa enxergar
        // o código ocupado) e entra nos inativos.
        setItems((prev) => {
          const safePrev = (Array.isArray(prev) ? prev : []).filter(
            (item): item is PlanoContasItem => Boolean(item && item.id),
          )
          if (!updated || !updated.id) {
            return safePrev.filter((item) => item.id !== id)
          }
          const exists = safePrev.some((item) => item.id === id)
          const next = exists
            ? safePrev.map((item) => (item.id === id ? updated : item))
            : [...safePrev, updated]
          return next.sort(safeSortPlano)
        })
        if (updated && updated.id) {
          setInactiveItems((prev) => {
            const safePrev = (Array.isArray(prev) ? prev : []).filter(
              (item): item is PlanoContasItem => Boolean(item && item.id),
            )
            if (safePrev.some((it) => it.id === id)) {
              return safePrev.map((it) => (it.id === id ? updated : it)).sort(safeSortPlano)
            }
            return [...safePrev, updated].sort(safeSortPlano)
          })
        }
      } else if (updated && updated.id) {
        setItems((prev) => {
          const safePrev = (Array.isArray(prev) ? prev : []).filter(
            (item): item is PlanoContasItem => Boolean(item && item.id),
          )
          const exists = safePrev.some((item) => item.id === id)
          const next = exists
            ? safePrev.map((item) => (item.id === id ? updated : item))
            : [...safePrev, updated]
          return next.sort(safeSortPlano)
        })
        setInactiveItems((prev) =>
          (Array.isArray(prev) ? prev : []).filter((it) => it && it.id && it.id !== id),
        )
      }
      return updated
    },
    [safeSortPlano],
  )

  const desativarItem = useCallback(
    async (id: string) => {
      const desativado = await planoContasService.desativar(id)
      if (!id) return desativado
      // O backend hook pode ter desativado filhas espelho em cascata.
      // A conta PERMANECE em `items` (a numeração de código precisa enxergar o
      // código ocupado) e também entra na lista de inativos abaixo.
      // A árvore filtra `ativo` no `fullTree`, então ela não reaparece.
      setItems((prev) => {
        const safePrev = (Array.isArray(prev) ? prev : []).filter((item): item is PlanoContasItem =>
          Boolean(item && item.id),
        )
        if (!desativado || !desativado.id) {
          return safePrev.filter((item) => item.id !== id)
        }
        return safePrev.map((item) => (item.id === id ? desativado : item)).sort(safeSortPlano)
      })
      if (desativado && desativado.id) {
        setInactiveItems((prev) => {
          const safePrev = (Array.isArray(prev) ? prev : []).filter(
            (item): item is PlanoContasItem => Boolean(item && item.id),
          )
          if (safePrev.some((it) => it.id === id)) {
            return safePrev.map((it) => (it.id === id ? desativado : it)).sort(safeSortPlano)
          }
          return [...safePrev, desativado].sort(safeSortPlano)
        })
      }
      // Também sincronizamos ativos e inativos para refletir cascatas do backend
      void fetchItems()
      if (isAdmin) {
        void fetchInactiveItems()
      }
      return desativado
    },
    [isAdmin, fetchItems, fetchInactiveItems, safeSortPlano],
  )

  const reativarItem = useCallback(
    async (id: string) => {
      const reativado = await planoContasService.update(id, { ativo: true })
      if (!id) return reativado
      setInactiveItems((prev) =>
        (Array.isArray(prev) ? prev : []).filter((it) => it && it.id && it.id !== id),
      )
      if (reativado && reativado.id) {
        setItems((prev) => {
          const safePrev = (Array.isArray(prev) ? prev : []).filter(
            (item): item is PlanoContasItem => Boolean(item && item.id),
          )
          if (safePrev.some((it) => it.id === id)) {
            return safePrev.map((it) => (it.id === id ? reativado : it)).sort(safeSortPlano)
          }
          return [...safePrev, reativado].sort(safeSortPlano)
        })
      }
      return reativado
    },
    [safeSortPlano],
  )

  // Construção da árvore completa com resiliência total contra loops, pais faltantes e itens N3 com pai N1 direto
  const fullTree = useMemo(() => {
    try {
      // SÓ ATIVOS NA ÁRVORE (Fábio, 19/11/2026).
      //
      // `items` agora traz ativos E inativos — é a fonte de verdade para a
      // numeração de código, porque o índice UNIQUE do banco não distingue
      // `ativo` (uma conta inativa ocupa a vaga). Mas a árvore e os contadores
      // continuam mostrando apenas ATIVOS: o inativo tem seção própria, só
      // para Admin. Sem este filtro, as contas desativadas reapareceriam aqui.
      const validItems = (Array.isArray(items) ? items : []).filter(
        (it): it is PlanoContasItem => Boolean(it && it.id) && it.ativo !== false,
      )
      const itemMap = new Map<string, PlanoContasItem>()
      validItems.forEach((it) => {
        if (it?.id) {
          itemMap.set(it.id, it)
        }
      })

      const n1List: PlanoContasTreeNode[] = []
      const n2Map = new Map<string, PlanoContasTreeNode[]>()
      const n3Map = new Map<string, PlanoContasTreeNode[]>()
      const n4Map = new Map<string, PlanoContasTreeNode[]>()
      const directN1_N3Map = new Map<string, PlanoContasTreeNode[]>()

      // Indexa por nível defensivamente
      const itemsN1 = validItems.filter((i) => Number(i?.nivel ?? 0) === 1)
      const itemsN2 = validItems.filter((i) => Number(i?.nivel ?? 0) === 2)
      const itemsN3 = validItems.filter((i) => Number(i?.nivel ?? 0) === 3)
      const itemsN4 = validItems.filter((i) => Number(i?.nivel ?? 0) === 4)

      // Agrupa N4 pelos pais N3
      itemsN4.forEach((n4) => {
        if (!n4?.id) return
        const parentKey = n4.conta_pai || ''
        if (!n4Map.has(parentKey)) {
          n4Map.set(parentKey, [])
        }
        n4Map.get(parentKey)!.push({
          ...n4,
          origem_tipo: n4.origem_tipo ?? '',
          children: [],
        })
      })

      // Agrupa N3 pelos pais e anexa os N4
      itemsN3.forEach((n3) => {
        if (!n3?.id) return
        const childrenN4 = (n4Map.get(n3.id) || []).filter(Boolean)
        const n3Node: PlanoContasTreeNode = {
          ...n3,
          origem_tipo: n3.origem_tipo ?? '',
          children: childrenN4.sort(safeSortPlano),
        }
        const parentKey = n3.conta_pai || ''
        const parent = parentKey ? itemMap.get(parentKey) : undefined

        // Se o pai for N1 direto (caso de algumas contas sem N2 intermediário)
        if (parent && Number(parent.nivel ?? 0) === 1) {
          if (!directN1_N3Map.has(parentKey)) {
            directN1_N3Map.set(parentKey, [])
          }
          directN1_N3Map.get(parentKey)!.push(n3Node)
        } else {
          if (!n3Map.has(parentKey)) {
            n3Map.set(parentKey, [])
          }
          n3Map.get(parentKey)!.push(n3Node)
        }
      })

      // Agrupa N2 pelos pais N1 e anexa os N3
      itemsN2.forEach((n2) => {
        if (!n2?.id) return
        const childrenN3 = (n3Map.get(n2.id) || []).filter(Boolean)
        const n2Node: PlanoContasTreeNode = {
          ...n2,
          origem_tipo: n2.origem_tipo ?? '',
          children: childrenN3.sort(safeSortPlano),
        }
        const parentKey = n2.conta_pai || ''
        if (!n2Map.has(parentKey)) {
          n2Map.set(parentKey, [])
        }
        n2Map.get(parentKey)!.push(n2Node)
      })

      // Monta N1 com seus filhos N2 (e possíveis N3 diretos se existirem)
      itemsN1.forEach((n1) => {
        if (!n1?.id) return
        const childrenN2 = (n2Map.get(n1.id) || []).filter(Boolean)
        const directChildrenN3 = (directN1_N3Map.get(n1.id) || []).filter(Boolean)
        const combinedChildren = [...childrenN2, ...directChildrenN3].sort(safeSortPlano)

        const n1Node: PlanoContasTreeNode = {
          ...n1,
          origem_tipo: n1.origem_tipo ?? '',
          children: combinedChildren,
        }
        n1List.push(n1Node)
      })

      return {
        tree: n1List.sort(safeSortPlano),
        itemsN1,
        itemsN2,
        itemsN3,
        itemsN4,
      }
    } catch (treeErr) {
      console.error('[usePlanoContas] Erro ao construir árvore do plano de contas:', treeErr)
      return {
        tree: [],
        itemsN1: [],
        itemsN2: [],
        itemsN3: [],
        itemsN4: [],
      }
    }
  }, [items, safeSortPlano])

  // Contagem de filhas ativas para um item
  const getActiveChildrenCount = useCallback(
    (parentId: string, parentNivel: number) => {
      if (!parentId) return 0
      const safeItems = (Array.isArray(items) ? items : []).filter((i): i is PlanoContasItem =>
        Boolean(i && i.id),
      )
      if (parentNivel === 1) {
        // Filhos N2 diretos + N3 indiretos + N4 indiretos
        const n2Items = safeItems.filter((i) => i.conta_pai === parentId)
        const n2Ids = new Set(n2Items.map((i) => i.id))
        const n3Items = safeItems.filter((i) => i.conta_pai && n2Ids.has(i.conta_pai))
        const n3Ids = new Set(n3Items.map((i) => i.id))
        const n4Items = safeItems.filter((i) => i.conta_pai && n3Ids.has(i.conta_pai))
        return n2Items.length + n3Items.length + n4Items.length
      }
      if (parentNivel === 2) {
        // Filhos N3 diretos + N4 indiretos
        const n3Items = safeItems.filter((i) => i.conta_pai === parentId)
        const n3Ids = new Set(n3Items.map((i) => i.id))
        const n4Items = safeItems.filter((i) => i.conta_pai && n3Ids.has(i.conta_pai))
        return n3Items.length + n4Items.length
      }
      if (parentNivel === 3) {
        // Filhos N4 diretos
        return safeItems.filter((i) => i.conta_pai === parentId).length
      }
      return 0
    },
    [items],
  )

  // Contagem de contas espelho ativas filhas (nível 4 com origem_tipo 'produto' ou 'insumo')
  // que serão desativadas em cascata pelo backend hook ao desativar este nó
  const getMirrorChildrenCount = useCallback(
    (parentId: string, parentNivel: number) => {
      if (!parentId) return 0
      const safeItems = (Array.isArray(items) ? items : []).filter((i): i is PlanoContasItem =>
        Boolean(i && i.id),
      )
      const isMirror = (item: PlanoContasItem | null | undefined) =>
        item != null &&
        Number(item.nivel ?? 0) === 4 &&
        Boolean(item.origem_tipo === 'produto' || item.origem_tipo === 'insumo')

      if (parentNivel === 3) {
        // N4 diretos filhos deste N3
        return safeItems.filter((i) => i.conta_pai === parentId && isMirror(i)).length
      }
      if (parentNivel === 2) {
        // Filhos N3 diretos deste N2
        const n3Items = safeItems.filter((i) => i.conta_pai === parentId)
        const n3Ids = new Set(n3Items.map((i) => i.id))
        return safeItems.filter((i) => i.conta_pai && n3Ids.has(i.conta_pai) && isMirror(i)).length
      }
      if (parentNivel === 1) {
        const n2Items = safeItems.filter((i) => i.conta_pai === parentId)
        const n2Ids = new Set(n2Items.map((i) => i.id))
        const n3Items = safeItems.filter((i) => i.conta_pai && n2Ids.has(i.conta_pai))
        const n3Ids = new Set(n3Items.map((i) => i.id))
        return safeItems.filter((i) => i.conta_pai && n3Ids.has(i.conta_pai) && isMirror(i)).length
      }
      return 0
    },
    [items],
  )

  // Filtro por chave_contabil e busca com expansão automática
  const { filteredTree, autoExpandedKeys } = useMemo(() => {
    const term = (searchQuery || '').trim().toLowerCase()
    const chaveFilterNum = selectedChave !== 'all' ? Number(selectedChave) : null

    // Função auxiliar para verificar match de um nó
    const nodeMatches = (node: PlanoContasTreeNode) => {
      if (!term) return true
      const nomeMatch = (node?.nome || '').toLowerCase().includes(term)
      const codigoMatch = String(node?.codigo ?? '').includes(term)
      const chaveMatch = (node?.chave_nome || '').toLowerCase().includes(term)
      return nomeMatch || codigoMatch || chaveMatch
    }

    const matchedKeys = new Set<string>()

    // Se temos filtro ou busca, filtramos a árvore
    const filterNode = (
      node: PlanoContasTreeNode | null | undefined,
    ): PlanoContasTreeNode | null => {
      if (!node || !node.id) return null
      // Verifica filtro de chave_contabil
      if (chaveFilterNum !== null && Number(node.chave_contabil ?? 0) !== chaveFilterNum) {
        return null
      }

      const selfMatches = nodeMatches(node)
      let filteredChildren: PlanoContasTreeNode[] = []

      if (Array.isArray(node.children) && node.children.length > 0) {
        filteredChildren = node.children
          .filter((c): c is PlanoContasTreeNode => Boolean(c && c.id))
          .map((child) => filterNode(child))
          .filter((c): c is PlanoContasTreeNode => c !== null)
      }

      const hasMatchingChildren = filteredChildren.length > 0

      if (selfMatches || hasMatchingChildren) {
        if (term && hasMatchingChildren && node.id) {
          // Auto expande o nó pai se tiver filhos correspondentes
          matchedKeys.add(node.id)
        }
        return {
          ...node,
          children: filteredChildren,
        }
      }

      return null
    }

    const rawTree = Array.isArray(fullTree.tree) ? fullTree.tree : []
    const resultTree = rawTree
      .filter((n1): n1 is PlanoContasTreeNode => Boolean(n1 && n1.id))
      .map((n1) => filterNode(n1))
      .filter((n1): n1 is PlanoContasTreeNode => n1 !== null)

    return {
      filteredTree: resultTree,
      autoExpandedKeys: matchedKeys,
    }
  }, [fullTree.tree, searchQuery, selectedChave])

  return {
    items,
    tree: filteredTree,
    fullTree: fullTree.tree,
    itemsN1: fullTree.itemsN1,
    itemsN2: fullTree.itemsN2,
    itemsN3: fullTree.itemsN3,
    itemsN4: fullTree.itemsN4,
    loading,
    error,
    refetch: fetchItems,
    searchQuery,
    setSearchQuery,
    selectedChave,
    setSelectedChave,
    autoExpandedKeys,
    createItem,
    updateItem,
    desativarItem,
    reativarItem,
    getActiveChildrenCount,
    getMirrorChildrenCount,
    inactiveItems,
    inactiveLoading,
    inactiveError,
    refetchInactive: fetchInactiveItems,
    isAdmin,
  }
}

export default usePlanoContas
