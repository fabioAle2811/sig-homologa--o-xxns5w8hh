import pb from '@/lib/pocketbase/client'
import type {
  Produto,
  ProdutoCreateInput,
  ProdutoUpdateInput,
  FilialSelectorItem,
  PlanoContasItemSelector,
  FornecedorSelectorItem,
} from '@/types/produtos'

const COLLECTION = 'produtos'

export const produtosService = {
  /**
   * Busca produtos com ativo=true paginados no servidor ordenados por codigo asc.
   * Suporta busca e filtros server-side (busca por código ou nome, filial, tipo, categoria, grupo).
   * Expande filiais, plano_conta_pai, fornecedor e filial_origem_id para visualização completa.
   */
  async listAtivos(
    page = 1,
    perPage = 20,
    filters?: {
      search?: string
      filial_id?: string
      tipo?: string
      categoria?: string
      grupo?: string
      status?: 'Todos' | 'Ativos' | 'Inativos'
    },
  ): Promise<{
    items: Produto[]
    totalItems: number
    totalPages: number
    page: number
    perPage: number
  }> {
    const filterClauses: string[] = []

    const status = filters?.status ?? 'Ativos'
    if (status === 'Ativos') {
      filterClauses.push('ativo = true')
    } else if (status === 'Inativos') {
      filterClauses.push('ativo = false')
    }

    if (filters?.filial_id && filters.filial_id !== 'Todas') {
      filterClauses.push(`filial_id = "${filters.filial_id.replace(/"/g, '\\"')}"`)
    }

    if (filters?.tipo && filters.tipo !== 'Todos') {
      filterClauses.push(`tipo = "${filters.tipo.replace(/"/g, '\\"')}"`)
    }

    if (filters?.categoria && filters.categoria !== 'Todas') {
      filterClauses.push(`categoria = "${filters.categoria.replace(/"/g, '\\"')}"`)
    }

    if (filters?.grupo && filters.grupo !== 'Todos') {
      filterClauses.push(`categoria = "${filters.grupo.replace(/"/g, '\\"')}"`)
    }

    if (filters?.search && filters.search.trim()) {
      const term = filters.search.trim()
      const escapedTerm = term.replace(/"/g, '\\"')
      const isNum = !isNaN(Number(term)) && /^\d+$/.test(term)

      if (isNum) {
        filterClauses.push(`(codigo = ${term} || nome ~ "${escapedTerm}")`)
      } else {
        filterClauses.push(`(nome ~ "${escapedTerm}" || categoria ~ "${escapedTerm}")`)
      }
    }

    const filterString = filterClauses.join(' && ')

    const res = await pb.collection(COLLECTION).getList<Produto>(page, perPage, {
      filter: filterString,
      sort: 'codigo',
      expand: 'filial_id,filiais,plano_conta_pai,fornecedor,filial_origem_id,unidade_compra',
      requestKey: null,
    })
    return {
      items: res.items || [],
      totalItems: res.totalItems || 0,
      totalPages: Math.max(1, res.totalPages || 1),
      page: res.page || 1,
      perPage: res.perPage || perPage,
    }
  },

  /**
   * Busca todas as categorias distintas de produtos da base inteira
   */
  async fetchDistinctCategorias(): Promise<string[]> {
    try {
      const all = await pb.collection(COLLECTION).getFullList<Produto>({
        filter: 'ativo = true',
        fields: 'categoria',
        requestKey: null,
      })
      const set = new Set<string>()
      all.forEach((p) => {
        if (p.categoria && p.categoria.trim()) {
          set.add(p.categoria.trim())
        }
      })
      return Array.from(set).sort((a, b) => a.localeCompare(b))
    } catch (err) {
      console.warn('[produtosService] Erro ao buscar categorias distintas:', err)
      return []
    }
  },

  /**
   * Busca um produto por ID
   */
  async getById(id: string): Promise<Produto> {
    return await pb.collection(COLLECTION).getOne<Produto>(id, {
      expand: 'filial_id,filiais,plano_conta_pai,fornecedor,filial_origem_id,unidade_compra',
      requestKey: null,
    })
  },

  /**
   * Cria um novo produto e espelha em plano_contas_itens como N4
   */
  async create(data: ProdutoCreateInput): Promise<Produto> {
    if (data.origem_plano !== true) {
      throw new Error('A criação de itens deve ser feita no Plano de Contas.')
    }

    const payload: Record<string, any> = {
      ...data,
      ativo: data.ativo ?? true,
    }

    // CHANGE 3: Auto-derivar categoria a partir do N3 parent (se plano_conta_pai informado)
    if (payload.plano_conta_pai) {
      try {
        const n3Parent = await pb.collection('plano_contas_itens').getOne(payload.plano_conta_pai, {
          requestKey: null,
        })
        if (n3Parent && n3Parent.nome) {
          payload.categoria = n3Parent.nome
        }
      } catch (err) {
        console.error('[produtosService] Erro ao buscar pai N3 para derivar categoria:', err)
      }
    }

    // Limpar campos nulos/vazios se não aplicáveis
    if (data.tipo !== 'Revenda') {
      delete payload.fornecedor
      delete payload.custo_compra
      delete payload.unidade_compra
    }

    if (data.origem !== 'Transferencia') {
      delete payload.filial_origem_id
    }

    const createdProduto = await pb.collection(COLLECTION).create<Produto>(payload, {
      expand: 'filial_id,filiais,plano_conta_pai,fornecedor,filial_origem_id,unidade_compra',
      requestKey: null,
    })

    // CHANGE 4: Espelhamento N4 em plano_contas_itens (best-effort)
    try {
      const n3ParentId = createdProduto.plano_conta_pai
      if (n3ParentId) {
        // Fetch N3 parent record
        const n3Parent = await pb.collection('plano_contas_itens').getOne(n3ParentId, {
          requestKey: null,
        })

        // Guard 1: Se já existe espelho ATIVO com mesmo origem_tipo e origem_id, reutilizar e não criar
        let existingEspelho = await pb
          .collection('plano_contas_itens')
          .getFirstListItem(
            `origem_tipo = "produto" && origem_id = "${createdProduto.id}" && ativo = true`,
            { requestKey: null },
          )
          .catch(() => null)

        // Guard adicional: se o item está ligado via produto_insumos a um sku que já possui espelho ATIVO, reutilizar aquela conta
        if (!existingEspelho) {
          try {
            const piList = await pb.collection('produto_insumos').getFullList({
              filter: `produto_id = "${createdProduto.id}"`,
              requestKey: null,
            })
            for (const pi of piList) {
              const sId = pi.sku_id ? String(pi.sku_id).trim() : ''
              if (sId) {
                const skuEspelho = await pb
                  .collection('plano_contas_itens')
                  .getFirstListItem(
                    `origem_tipo = "insumo" && origem_id = "${sId}" && ativo = true`,
                    { requestKey: null },
                  )
                  .catch(() => null)
                if (skuEspelho) {
                  existingEspelho = skuEspelho
                  break
                }
              }
            }
          } catch {
            /* intentionally ignored */
          }
        }

        if (!existingEspelho) {
          // Calculate N4 codigo: finding max codigo where conta_pai equals N3 parent ID and adding 1
          let nextCodigo = Number(n3Parent.codigo) + 1
          const existingChildren = await pb.collection('plano_contas_itens').getList(1, 1, {
            filter: `conta_pai = "${n3ParentId}"`,
            sort: '-codigo',
            requestKey: null,
          })

          if (existingChildren.items.length > 0 && existingChildren.items[0].codigo) {
            nextCodigo = Number(existingChildren.items[0].codigo) + 1
          }

          // Create N4 record com nome limpo
          await pb.collection('plano_contas_itens').create(
            {
              nivel: 4,
              conta_pai: n3ParentId,
              conta_pai_codigo: n3Parent.codigo,
              conta_pai_nome: n3Parent.nome,
              nome: createdProduto.nome,
              codigo: nextCodigo,
              chave_contabil: n3Parent.chave_contabil,
              chave_nome: n3Parent.chave_nome,
              natureza: n3Parent.natureza,
              grupo: n3Parent.grupo,
              tipo: 'Analitica',
              origem_tipo: 'produto',
              origem_id: createdProduto.id,
              ativo: true,
              ordem: createdProduto.codigo,
            },
            { requestKey: null },
          )
        }
      }
    } catch (n4Err) {
      console.error('[produtosService] Erro ao criar espelho N4 no plano de contas:', n4Err)
    }

    return createdProduto
  },

  /**
   * Atualiza um produto existente (campos mutáveis) e sincroniza espelho N4
   */
  async update(
    id: string,
    data: ProdutoUpdateInput & { plano_conta_pai?: string },
  ): Promise<Produto> {
    // Buscar estado anterior para detectar mudanças
    let previousRecord: Produto | null = null
    try {
      previousRecord = await pb.collection(COLLECTION).getOne<Produto>(id, { requestKey: null })
    } catch (fetchErr) {
      console.warn(
        '[produtosService] Não foi possível obter produto anterior para sync N4:',
        fetchErr,
      )
    }

    const updatedProduto = await pb.collection(COLLECTION).update<Produto>(id, data, {
      expand: 'filial_id,filiais,plano_conta_pai,fornecedor,filial_origem_id,unidade_compra',
      requestKey: null,
    })

    // CHANGE 5: Sincronização do espelho N4
    try {
      const existingN4List = await pb.collection('plano_contas_itens').getFullList({
        filter: `origem_tipo = "produto" && origem_id = "${id}"`,
        requestKey: null,
      })

      const planoContaPaiChanged =
        data.plano_conta_pai &&
        previousRecord &&
        previousRecord.plano_conta_pai &&
        data.plano_conta_pai !== previousRecord.plano_conta_pai

      if (planoContaPaiChanged) {
        // Desativar N4 antigo(s)
        for (const n4 of existingN4List) {
          if (n4.ativo) {
            await pb
              .collection('plano_contas_itens')
              .update(n4.id, { ativo: false }, { requestKey: null })
          }
        }

        // Criar novo N4 sob o novo pai N3
        const newN3ParentId = data.plano_conta_pai!
        const n3Parent = await pb.collection('plano_contas_itens').getOne(newN3ParentId, {
          requestKey: null,
        })

        let nextCodigo = Number(n3Parent.codigo) + 1
        const existingChildren = await pb.collection('plano_contas_itens').getList(1, 1, {
          filter: `conta_pai = "${newN3ParentId}"`,
          sort: '-codigo',
          requestKey: null,
        })

        if (existingChildren.items.length > 0 && existingChildren.items[0].codigo) {
          nextCodigo = Number(existingChildren.items[0].codigo) + 1
        }

        await pb.collection('plano_contas_itens').create(
          {
            nivel: 4,
            conta_pai: newN3ParentId,
            conta_pai_codigo: n3Parent.codigo,
            conta_pai_nome: n3Parent.nome,
            nome: updatedProduto.nome,
            codigo: nextCodigo,
            chave_contabil: n3Parent.chave_contabil,
            chave_nome: n3Parent.chave_nome,
            natureza: n3Parent.natureza,
            grupo: n3Parent.grupo,
            tipo: 'Analitica',
            origem_tipo: 'produto',
            origem_id: updatedProduto.id,
            ativo: updatedProduto.ativo ?? true,
            ordem: updatedProduto.codigo,
          },
          { requestKey: null },
        )
      } else {
        // Atualizar N4 existente(s)
        for (const n4 of existingN4List) {
          const updates: Record<string, any> = {}

          if (data.nome && data.nome !== n4.nome) {
            updates.nome = data.nome
          }

          if (typeof data.ativo === 'boolean' && data.ativo !== n4.ativo) {
            updates.ativo = data.ativo
          }

          if (Object.keys(updates).length > 0) {
            await pb.collection('plano_contas_itens').update(n4.id, updates, {
              requestKey: null,
            })
          }
        }
      }
    } catch (n4Err) {
      console.error('[produtosService] Erro ao sincronizar espelho N4 no plano de contas:', n4Err)
    }

    return updatedProduto
  },

  /**
   * Soft-delete de um produto setando ativo=false e desativa espelho N4
   */
  async desativar(id: string): Promise<Produto> {
    const updated = await pb.collection(COLLECTION).update<Produto>(
      id,
      { ativo: false },
      {
        expand: 'filial_id,filiais,plano_conta_pai,fornecedor,filial_origem_id,unidade_compra',
        requestKey: null,
      },
    )

    // CHANGE 5: Desativar espelho N4 correspondente
    try {
      const existingN4List = await pb.collection('plano_contas_itens').getFullList({
        filter: `origem_tipo = "produto" && origem_id = "${id}" && ativo = true`,
        requestKey: null,
      })
      for (const n4 of existingN4List) {
        await pb
          .collection('plano_contas_itens')
          .update(n4.id, { ativo: false }, { requestKey: null })
      }
    } catch (n4Err) {
      console.error('[produtosService] Erro ao desativar espelho N4 no plano de contas:', n4Err)
    }

    return updated
  },

  /**
   * Busca filiais ativas para seletores
   */
  async fetchFiliais(): Promise<FilialSelectorItem[]> {
    return await pb.collection('filiais').getFullList<FilialSelectorItem>({
      filter: 'ativa = true',
      sort: 'nome',
      requestKey: null,
    })
  },

  /**
   * Busca contas de nível 3 ativas do plano de contas para seletores
   */
  async fetchPlanoContasNivel3(): Promise<PlanoContasItemSelector[]> {
    return await pb.collection('plano_contas_itens').getFullList<PlanoContasItemSelector>({
      filter: 'nivel = 3 && ativo = true',
      sort: 'codigo',
      requestKey: null,
    })
  },

  /**
   * Busca fornecedores ativos para seletores
   */
  async fetchFornecedores(): Promise<FornecedorSelectorItem[]> {
    return await pb.collection('fornecedores').getFullList<FornecedorSelectorItem>({
      filter: '(isFornecedor = true || perfis ~ "iddoqntk0fg38ka") && ativo = true',
      sort: 'nome',
      requestKey: null,
    })
  },
}

/**
 * CHANGE 2: Calcula o próximo código de produto disponível para uma conta sintética N3.
 * Intervalo de códigos válidos: [n3.codigo + 1 .. n3.codigo + 299]
 */
export async function getNextAvailableCodeForProduto(n3ParentId: string): Promise<number | null> {
  try {
    if (!n3ParentId) return null

    // 1. Fetch N3 parent record to read its codigo
    const n3 = await pb.collection('plano_contas_itens').getOne(n3ParentId, {
      requestKey: null,
    })

    const n3Codigo = Number(n3.codigo)
    if (isNaN(n3Codigo) || n3Codigo <= 0) {
      return null
    }

    const rangeMin = n3Codigo + 1
    const rangeMax = n3Codigo + 299

    // 2. Query produtos collection where plano_conta_pai equals n3ParentId, requesting only codigo, sorted by -codigo
    const produtosRecords = await pb.collection(COLLECTION).getFullList<Pick<Produto, 'codigo'>>({
      filter: `plano_conta_pai = "${n3ParentId.replace(/"/g, '\\"')}"`,
      fields: 'codigo',
      sort: '-codigo',
      requestKey: null,
    })

    // 3. Filter returned codigos to only those within rangeMin..rangeMax
    const codigosInRange: number[] = produtosRecords
      .map((r) => Number(r.codigo))
      .filter((c) => !isNaN(c) && c >= rangeMin && c <= rangeMax)

    // 4. If no valid codes exist in range, return rangeMin
    if (codigosInRange.length === 0) {
      return rangeMin
    }

    // 5. Otherwise return the maximum code in range plus 1
    const maxCode = Math.max(...codigosInRange)
    const nextCode = maxCode + 1

    if (nextCode <= rangeMax) {
      return nextCode
    }

    // 6. If the next code exceeds rangeMax, search for the first unused code between rangeMin and rangeMax (first hole)
    const usedSet = new Set<number>(codigosInRange)
    for (let candidate = rangeMin; candidate <= rangeMax; candidate++) {
      if (!usedSet.has(candidate)) {
        return candidate
      }
    }

    // 7. If the entire range is exhausted, return null
    return null
  } catch (err) {
    console.error('[produtosService] Erro ao calcular próximo código para produto:', err)
    return null
  }
}
