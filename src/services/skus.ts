import pb from '@/lib/pocketbase/client'
import type { SKU, SKUFilters, SKUListResult, Fornecedor } from '@/types/inventory'

export async function fetchSKUs(filters: SKUFilters): Promise<SKUListResult> {
  const page = filters.page || 1
  const perPage = filters.perPage || 25

  const filterParts: string[] = []

  if (filters.search && filters.search.trim() !== '') {
    const term = filters.search.trim().replace(/'/g, "\\'")
    const isNum = !isNaN(Number(term))
    if (isNum) {
      filterParts.push(
        `(item ~ '${term}' || grupo ~ '${term}' || codigo = ${term} || cod_grupo = ${term})`,
      )
    } else {
      filterParts.push(`(item ~ '${term}' || grupo ~ '${term}')`)
    }
  }

  if (filters.grupo && filters.grupo !== 'Todos') {
    const grupoEscaped = filters.grupo.replace(/'/g, "\\'")
    filterParts.push(`grupo = '${grupoEscaped}'`)
  }

  if (filters.chave && filters.chave !== 'TODOS') {
    const chaveEscaped = filters.chave.replace(/'/g, "\\'")
    filterParts.push(`chave ~ '${chaveEscaped}'`)
  }

  const filter = filterParts.length > 0 ? filterParts.join(' && ') : ''

  let sort = 'codigo'
  if (filters.sortField) {
    const prefix = filters.sortOrder === 'desc' ? '-' : ''
    sort = `${prefix}${filters.sortField}`
  }

  const res = await pb.collection('skus').getList<SKU>(page, perPage, {
    filter,
    sort,
    requestKey: null,
  })

  return {
    items: res.items,
    totalItems: res.totalItems,
    totalPages: res.totalPages,
    page: res.page,
    perPage: res.perPage,
  }
}

export async function fetchAllSKUs(): Promise<SKU[]> {
  return await pb.collection('skus').getFullList<SKU>({
    sort: 'codigo',
    requestKey: null,
  })
}

export async function fetchDistinctGrupos(): Promise<string[]> {
  const all = await pb.collection('skus').getFullList<{ grupo: string }>({
    fields: 'grupo',
    requestKey: null,
  })
  const set = new Set<string>()
  for (const s of all) {
    if (s.grupo) set.add(s.grupo)
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b))
}

export async function isCodigoTaken(codigo: number, excludeId?: string): Promise<boolean> {
  try {
    const escaped = String(codigo).replace(/'/g, "\\'")
    const filter = `codigo = ${escaped}${excludeId ? ` && id != '${excludeId.replace(/'/g, "\\'")}'` : ''}`
    const existing = await pb.collection('skus').getFirstListItem<SKU>(filter, {
      requestKey: null,
    })
    return !!existing
  } catch (_) {
    return false
  }
}

export async function fetchFornecedoresForSKU(sku: SKU): Promise<Fornecedor[]> {
  if (!sku.fornecedor || sku.fornecedor.length === 0) return []
  try {
    const ids = sku.fornecedor.map((id) => `'${id.replace(/'/g, "\\'")}'`).join(',')
    const list = await pb.collection('fornecedores').getFullList<Fornecedor>({
      filter: `id ?in [${ids}]`,
      requestKey: null,
    })
    return list
  } catch (_) {
    return []
  }
}

export async function createSKU(
  data: Omit<SKU, 'id' | 'created' | 'updated' | 'collectionId' | 'collectionName'> & {
    origem_plano?: boolean
  },
): Promise<SKU> {
  if (data.origem_plano !== true) {
    console.warn(
      `[criacao_insumo_bloqueada] Tentativa de criação de insumo fora do Plano de Contas. Código: ${(data as any).codigo}, Item: ${(data as any).item}`,
      data,
    )
    throw new Error('A criação de itens deve ser feita no Plano de Contas.')
  }

  const createdSKU = await pb.collection('skus').create<SKU>(data)

  // Espelhamento N4 em plano_contas_itens (best-effort)
  try {
    const codGrupo = createdSKU.cod_grupo
    if (codGrupo) {
      // 2. Query plano_contas_itens where codigo equals the SKU's cod_grupo to find the N3 parent record
      const n3Parent = await pb
        .collection('plano_contas_itens')
        .getFirstListItem(`codigo = ${codGrupo}`, {
          requestKey: null,
        })

      if (n3Parent) {
        // Guard 1: Se já existe espelho ATIVO com mesmo origem_tipo e origem_id, reutilizar e não criar
        let existingEspelho = await pb
          .collection('plano_contas_itens')
          .getFirstListItem(
            `origem_tipo = "insumo" && origem_id = "${createdSKU.id}" && ativo = true`,
            {
              requestKey: null,
            },
          )
          .catch(() => null)

        // Guard adicional: se o item está ligado via produto_insumos a um produto que já possui espelho ATIVO, reutilizar aquela conta
        if (!existingEspelho) {
          try {
            const piList = await pb.collection('produto_insumos').getFullList({
              filter: `sku_id = "${createdSKU.id}"`,
              requestKey: null,
            })
            for (const pi of piList) {
              const pId = pi.produto_id ? String(pi.produto_id).trim() : ''
              if (pId) {
                const prodEspelho = await pb
                  .collection('plano_contas_itens')
                  .getFirstListItem(
                    `origem_tipo = "produto" && origem_id = "${pId}" && ativo = true`,
                    { requestKey: null },
                  )
                  .catch(() => null)
                if (prodEspelho) {
                  existingEspelho = prodEspelho
                  break
                }
              }
            }
          } catch {
            /* intentionally ignored */
          }
        }

        if (!existingEspelho) {
          // 3. Calculate N4 codigo: find maximum codigo in plano_contas_itens where conta_pai equals N3 parent ID, then add 1
          let nextCodigo = Number(n3Parent.codigo) + 1
          const existingChildren = await pb.collection('plano_contas_itens').getList(1, 1, {
            filter: `conta_pai = "${n3Parent.id}"`,
            sort: '-codigo',
            requestKey: null,
          })

          if (existingChildren.items.length > 0 && existingChildren.items[0].codigo) {
            nextCodigo = Number(existingChildren.items[0].codigo) + 1
          }

          // 4. Create the N4 record com nome limpo
          await pb.collection('plano_contas_itens').create(
            {
              nivel: 4,
              conta_pai: n3Parent.id,
              conta_pai_codigo: n3Parent.codigo,
              conta_pai_nome: n3Parent.nome,
              nome: createdSKU.item,
              codigo: nextCodigo,
              chave_contabil: n3Parent.chave_contabil,
              chave_nome: n3Parent.chave_nome,
              natureza: n3Parent.natureza,
              grupo: n3Parent.grupo,
              tipo: 'Analitica',
              origem_tipo: 'insumo',
              origem_id: createdSKU.id,
              ativo: true,
              ordem: createdSKU.codigo,
            },
            { requestKey: null },
          )
        }
      }
    }
  } catch (n4Err) {
    console.error('[skusService] Erro ao criar espelho N4 no plano de contas:', n4Err)
  }

  return createdSKU
}

export async function updateSKU(
  id: string,
  data: Partial<Omit<SKU, 'id' | 'created' | 'updated' | 'collectionId' | 'collectionName'>>,
): Promise<SKU> {
  // Buscar estado anterior para detectar mudanças
  let previousRecord: SKU | null = null
  try {
    previousRecord = await pb.collection('skus').getOne<SKU>(id, { requestKey: null })
  } catch (fetchErr) {
    console.warn('[skusService] Não foi possível obter SKU anterior para sync N4:', fetchErr)
  }

  const updatedSKU = await pb.collection('skus').update<SKU>(id, data)

  // Sincronização do espelho N4 em plano_contas_itens (best-effort)
  try {
    const existingN4List = await pb.collection('plano_contas_itens').getFullList({
      filter: `origem_tipo = "insumo" && origem_id = "${id}"`,
      requestKey: null,
    })

    const codGrupoChanged =
      data.cod_grupo !== undefined &&
      previousRecord &&
      previousRecord.cod_grupo !== undefined &&
      data.cod_grupo !== previousRecord.cod_grupo

    if (codGrupoChanged) {
      // Desativar N4 antigo(s)
      for (const n4 of existingN4List) {
        if (n4.ativo) {
          await pb
            .collection('plano_contas_itens')
            .update(n4.id, { ativo: false }, { requestKey: null })
        }
      }

      // Criar novo N4 sob o novo pai N3 se cod_grupo for válido
      const newCodGrupo = data.cod_grupo || updatedSKU.cod_grupo
      if (newCodGrupo) {
        const n3Parent = await pb
          .collection('plano_contas_itens')
          .getFirstListItem(`codigo = ${newCodGrupo}`, {
            requestKey: null,
          })

        if (n3Parent) {
          let nextCodigo = Number(n3Parent.codigo) + 1
          const existingChildren = await pb.collection('plano_contas_itens').getList(1, 1, {
            filter: `conta_pai = "${n3Parent.id}"`,
            sort: '-codigo',
            requestKey: null,
          })

          if (existingChildren.items.length > 0 && existingChildren.items[0].codigo) {
            nextCodigo = Number(existingChildren.items[0].codigo) + 1
          }

          await pb.collection('plano_contas_itens').create(
            {
              nivel: 4,
              conta_pai: n3Parent.id,
              conta_pai_codigo: n3Parent.codigo,
              conta_pai_nome: n3Parent.nome,
              nome: updatedSKU.item,
              codigo: nextCodigo,
              chave_contabil: n3Parent.chave_contabil,
              chave_nome: n3Parent.chave_nome,
              natureza: n3Parent.natureza,
              grupo: n3Parent.grupo,
              tipo: 'Analitica',
              origem_tipo: 'insumo',
              origem_id: updatedSKU.id,
              ativo: updatedSKU.ativo ?? true,
              ordem: updatedSKU.codigo,
            },
            { requestKey: null },
          )
        }
      }
    } else {
      // Atualizar N4 existente(s)
      for (const n4 of existingN4List) {
        const updates: Record<string, any> = {}

        if (data.item !== undefined && data.item !== n4.nome) {
          updates.nome = data.item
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
    console.error('[skusService] Erro ao sincronizar espelho N4 no plano de contas:', n4Err)
  }

  return updatedSKU
}

export async function deleteSKU(id: string): Promise<boolean> {
  return await pb.collection('skus').delete(id)
}

/**
 * Edição em massa: envia UMA ÚNICA requisição para o backend com o array de
 * IDs e o campo+valor a atualizar. O processamento (UPDATE em lote) acontece
 * no servidor via rota `POST /backend/v1/bulk-update-skus`, disparando os
 * eventos de realtime de cada registro atualizado.
 */
export async function bulkUpdateSkus(
  ids: string[],
  field: string,
  value: unknown,
): Promise<{ updated: number; failed: { id: string; error: string }[] }> {
  const res = await pb.send('/backend/v1/bulk-update-skus', {
    method: 'POST',
    body: { ids, field, value },
    requestKey: null,
  })
  return {
    updated: Number(res?.updated) || 0,
    failed: Array.isArray(res?.failed) ? res.failed : [],
  }
}

export async function getNextAvailableCodeForGroup(
  codGrupo: number,
  grupoName?: string,
): Promise<number | null> {
  try {
    let grupo: any = null
    if (codGrupo) {
      grupo = await pb
        .collection('mogo_tabela')
        .getFirstListItem<any>(`cod_grupo = ${codGrupo}`)
        .catch(() => null)
    }
    if (!grupo && grupoName) {
      const sanitized = grupoName.replace(/'/g, "\\'")
      grupo = await pb
        .collection('mogo_tabela')
        .getFirstListItem<any>(`grupo = '${sanitized}'`)
        .catch(() => null)

      // Se não achar em mogo_tabela, busca em plano_contas_itens
      if (!grupo) {
        const planoItem = await pb
          .collection('plano_contas_itens')
          .getFirstListItem<any>(`nome = '${sanitized}' && nivel = 3`)
          .catch(() => null)
        if (planoItem) {
          grupo = {
            cod_grupo: planoItem.codigo,
            grupo: planoItem.nome,
            itens_de: planoItem.codigo + 1,
            itens_ate: planoItem.codigo === 3014800 ? 3999999 : planoItem.codigo + 299,
          }
        }
      }
    }

    if (!grupo) return null

    const minCode = Number(grupo.itens_de) || 0
    const maxCode = Number(grupo.itens_ate) || 999999999

    // Find all SKUs in this group or code range
    const filterConds: string[] = []
    if (grupo.cod_grupo) filterConds.push(`cod_grupo = ${grupo.cod_grupo}`)
    if (grupo.grupo) filterConds.push(`grupo = '${grupo.grupo.replace(/'/g, "\\'")}'`)
    if (minCode > 0 && maxCode > 0)
      filterConds.push(`(codigo >= ${minCode} && codigo <= ${maxCode})`)

    const existing = await pb.collection('skus').getFullList<SKU>({
      filter: filterConds.join(' || '),
      fields: 'codigo',
      sort: '-codigo',
      requestKey: null,
    })

    // Find highest existing code within the group range [minCode, maxCode]
    const validCodes = existing
      .map((s) => Number(s.codigo))
      .filter((c) => !isNaN(c) && c >= minCode && (maxCode === 0 || c <= maxCode))

    if (validCodes.length === 0) {
      return minCode || null
    }

    const maxExisting = Math.max(...validCodes)
    const nextCode = maxExisting + 1
    if (maxCode > 0 && nextCode > maxCode) {
      // If interval exhausted, fallback to first gap or minCode
      const usedCodes = new Set(validCodes)
      for (let c = minCode; c <= maxCode; c++) {
        if (!usedCodes.has(c)) return c
      }
      return null
    }

    return nextCode
  } catch (_) {
    return null
  }
}

export async function getNextAvailableCodeForGrupoName(grupoName: string): Promise<number | null> {
  if (!grupoName || !grupoName.trim()) return null
  return getNextAvailableCodeForGroup(0, grupoName.trim())
}

export interface RecalcularCustoResponse {
  sucesso: boolean
  totalProcessados?: number
  totalErros?: number
  produtosProcessados?: number
  produtosErros?: number
  movimentosGerados?: number
  fallbackQtd?: number
  duplicatasEvitadas?: number
  vinculacoesAuto?: number
  offset?: number
  limit?: number
  processed?: number
  skipped?: number
  hasMore?: boolean
  mensagem: string
}

export interface BackfillSimulacaoResponse {
  sucesso: boolean
  dryRun: boolean
  totalElegiveis: number
  comEspelho: number
  viaFallback: number
  liquidados: number
  conciliados: number
  jaVinculados: number
  filialInvalida?: number
  movimentosQueSeriamGerados: number
  mensagem?: string
}

export async function recalcularCustoMovel(skuIds?: string[]): Promise<RecalcularCustoResponse> {
  const doFetch = async () => {
    return await pb.send<RecalcularCustoResponse>('/backend/v1/skus/recalcular-custo-movel', {
      method: 'POST',
      body: skuIds && skuIds.length > 0 ? { ids: skuIds } : {},
    })
  }

  try {
    return await doFetch()
  } catch (err) {
    // Retry único automático em caso de falha de rede
    try {
      return await doFetch()
    } catch (secondErr: any) {
      console.error('[skusService] Falha ao recalcular custo móvel:', secondErr)
      return {
        sucesso: false,
        mensagem: 'Não foi possível recalcular o custo médio dos insumos.',
      }
    }
  }
}

export async function simularBackfill(): Promise<BackfillSimulacaoResponse> {
  return await pb.send<BackfillSimulacaoResponse>('/backend/v1/skus/recalcular-custo-movel', {
    method: 'POST',
    body: { dryRun: true },
  })
}

export async function executarBackfillLote(
  offset = 0,
  limit = 50,
): Promise<RecalcularCustoResponse> {
  return await pb.send<RecalcularCustoResponse>('/backend/v1/skus/recalcular-custo-movel', {
    method: 'POST',
    body: { dryRun: false, offset, limit },
  })
}
