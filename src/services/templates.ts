import pb from '@/lib/pocketbase/client'
import type {
  Template,
  TemplateInput,
  TemplateItem,
  TemplateItemInput,
} from '@/types/ambientes-templates'

export interface TemplateWithItemCount extends Template {
  itemCount: number
}

export async function fetchTemplatesPaginated(options: {
  page?: number
  perPage?: number
  filialId?: string
  search?: string
}): Promise<{
  items: TemplateWithItemCount[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}> {
  const { page = 1, perPage = 20, filialId, search } = options
  const filterParts: string[] = []

  if (filialId) {
    const escapedFilial = filialId.replace(/'/g, "\\'")
    filterParts.push(`filialId = '${escapedFilial}'`)
  }

  /* Busca em NOME e DESCRICAO. Antes so `nome ~`, entao escrever um termo que
     existe apenas na descricao nao achava nada — o campo aparece na grade e
     nao e pesquisavel. Mesmo defeito ja corrigido em ambientes.ts. */
  if (search && search.trim() !== '') {
    const escapedTerm = search.trim().replace(/'/g, "\\'")
    filterParts.push(`(nome ~ '${escapedTerm}' || descricao ~ '${escapedTerm}')`)
  }

  const filter = filterParts.join(' && ')

  const res = await pb.collection('templates').getList<Template>(page, perPage, {
    filter: filter || undefined,
    sort: 'nome',
    expand: 'filialId,ambienteId,createdBy',
    requestKey: null,
  })

  // Fetch item counts for each template
  const templateIds = res.items.map((t) => t.id)
  let itemCounts: Record<string, number> = {}

  if (templateIds.length > 0) {
    try {
      const allItens = await pb.collection('template_itens').getFullList<TemplateItem>({
        fields: 'id,templateId',
        requestKey: null,
      })
      for (const item of allItens) {
        itemCounts[item.templateId] = (itemCounts[item.templateId] || 0) + 1
      }
    } catch (_) {
      itemCounts = {}
    }
  }

  const itemsWithCounts: TemplateWithItemCount[] = res.items.map((t) => ({
    ...t,
    itemCount: itemCounts[t.id] || 0,
  }))

  return {
    items: itemsWithCounts,
    totalItems: res.totalItems,
    totalPages: res.totalPages,
    page: res.page,
    perPage: res.perPage,
  }
}

export async function fetchTemplateById(id: string): Promise<Template> {
  return await pb.collection('templates').getOne<Template>(id, {
    expand: 'filialId,ambienteId,createdBy',
    requestKey: null,
  })
}

export async function createTemplate(data: TemplateInput): Promise<Template> {
  return await pb.collection('templates').create<Template>(data)
}

export async function updateTemplate(id: string, data: Partial<TemplateInput>): Promise<Template> {
  return await pb.collection('templates').update<Template>(id, data)
}

/**
 * Retorna quantas contagens estão associadas a este template.
 */
export async function countContagensByTemplate(templateId: string): Promise<number> {
  try {
    const escaped = templateId.replace(/'/g, "\\'")
    const res = await pb.collection('contagens').getList(1, 1, {
      filter: `templateId = '${escaped}'`,
      fields: 'id',
      requestKey: null,
    })
    return res.totalItems
  } catch (err) {
    console.warn('[templatesService] Erro ao contar contagens vinculadas:', err)
    return 0
  }
}

/**
 * Exclui um template e todos os seus template_itens dependentes em cascata.
 * Tenta executar através do endpoint backend transacional atômico (/backend/v1/templates/delete)
 * para evitar rate-limit (HTTP 429). Caso indisponível, usa fallback local com throttling.
 */
export async function deleteTemplate(id: string): Promise<boolean> {
  try {
    const res = await pb.send<{ success: boolean; id: string }>('/backend/v1/templates/delete', {
      method: 'POST',
      body: { id },
      requestKey: null,
    })
    if (res?.success) {
      return true
    }
  } catch (hookErr) {
    console.warn(
      '[templatesService] Endpoint /backend/v1/templates/delete indisponível, usando fallback SDK:',
      hookErr,
    )
  }

  const escaped = id.replace(/'/g, "\\'")

  // 1. Buscar todos os template_itens dependentes e excluir com delay entre requisições
  try {
    const itens = await pb.collection('template_itens').getFullList<{ id: string }>({
      filter: `templateId = '${escaped}'`,
      fields: 'id',
      requestKey: null,
    })

    if (itens.length > 0) {
      const batchSize = 5
      for (let i = 0; i < itens.length; i += batchSize) {
        const chunk = itens.slice(i, i + batchSize)
        await Promise.all(chunk.map((it) => pb.collection('template_itens').delete(it.id)))
        if (i + batchSize < itens.length) {
          await new Promise((r) => setTimeout(r, 60))
        }
      }
    }
  } catch (cascadeErr) {
    console.warn('[templatesService] Aviso na limpeza em cascata de template_itens:', cascadeErr)
  }

  // 2. Exclui o próprio template
  return await pb.collection('templates').delete(id)
}

/**
 * Clona um template existente com todos os seus template_itens.
 * - Copia: nome (novo), filialId, ambienteId, descricao, ativo
 * - Itens: skuId, ambienteId, ordem
 * - createdBy: usuário atual autenticado
 * - createdAt: data do momento
 */
export async function cloneTemplate(
  sourceTemplateId: string,
  newNome: string,
  currentUserId?: string | null,
): Promise<Template> {
  // 1. Obter template original
  const source = await fetchTemplateById(sourceTemplateId)

  // 2. Criar novo template
  const newTemplate = await createTemplate({
    nome: newNome.trim(),
    filialId: source.filialId,
    ambienteId: source.ambienteId || null,
    descricao: source.descricao || undefined,
    ativo: source.ativo !== false,
    createdBy: currentUserId || null,
  })

  // 3. Obter itens do template original
  const sourceItens = await fetchTemplateItens(sourceTemplateId)
  const safeItens = Array.isArray(sourceItens) ? sourceItens : []

  // 4. Duplicar itens para o novo template
  for (const item of safeItens) {
    if (!item || !item.skuId) continue
    await createTemplateItem({
      templateId: newTemplate.id,
      skuId: item.skuId,
      ambienteId: item.ambienteId || undefined,
      ordem: typeof item.ordem === 'number' && !isNaN(item.ordem) ? item.ordem : 0,
    })
  }

  return newTemplate
}

// Template Itens Operations
export async function fetchTemplateItens(templateId: string): Promise<TemplateItem[]> {
  const escapedTemplateId = templateId.replace(/'/g, "\\'")
  return await pb.collection('template_itens').getFullList<TemplateItem>({
    filter: `templateId = '${escapedTemplateId}'`,
    sort: 'ordem,created',
    expand: 'skuId,ambienteId',
    requestKey: null,
  })
}

export async function createTemplateItem(data: TemplateItemInput): Promise<TemplateItem> {
  return await pb.collection('template_itens').create<TemplateItem>(data)
}

export async function updateTemplateItem(
  id: string,
  data: Partial<TemplateItemInput>,
): Promise<TemplateItem> {
  return await pb.collection('template_itens').update<TemplateItem>(id, data)
}

export async function deleteTemplateItem(id: string): Promise<boolean> {
  return await pb.collection('template_itens').delete(id)
}

export interface TemplateItemDiffPayload {
  id?: string // existing item ID if exists
  skuId: string
  ambienteId?: string
  ordem?: number
}

export interface SyncTemplateItensResult {
  success: boolean
  templateId: string
  created?: number
  updated?: number
  deleted?: number
  total?: number
}

/**
 * Sincroniza a lista de itens de um template (criação, atualização e remoção).
 * Executa primariamente através do endpoint backend transacional (/backend/v1/templates/sync-itens),
 * processando todas as alterações em uma única transação atômica e eliminando o erro de
 * rate-limit (HTTP 429 "Too Many Requests").
 * Caso o endpoint retorne falha de rota/rede, utiliza fallback serializado com throttling.
 */
export async function syncTemplateItens(
  templateId: string,
  currentItens: TemplateItemDiffPayload[],
): Promise<void> {
  // 1. Tentar via endpoint backend transacional atômico
  try {
    const res = await pb.send<SyncTemplateItensResult>('/backend/v1/templates/sync-itens', {
      method: 'POST',
      body: {
        templateId,
        itens: currentItens,
      },
      requestKey: null,
    })

    if (res?.success) {
      return
    }
  } catch (hookErr) {
    console.warn(
      '[templatesService] Endpoint /backend/v1/templates/sync-itens falhou ou indisponível; tentando fallback:',
      hookErr,
    )
    // Se o erro for 429 ou erro estrutural do backend conhecido, propaga
    // para fallback controlado
  }

  // 2. Fallback controlado via SDK com throttling para evitar rate-limit
  const existingItens = await fetchTemplateItens(templateId)
  const existingMap = new Map<string, TemplateItem>()
  existingItens.forEach((item) => existingMap.set(item.id, item))

  const processedIds = new Set<string>()

  // Ações a realizar
  const toUpdate: Array<{ id: string; ambienteId?: string; ordem: number }> = []
  const toCreate: Array<{
    templateId: string
    skuId: string
    ambienteId?: string
    ordem: number
  }> = []

  for (let i = 0; i < currentItens.length; i++) {
    const item = currentItens[i]
    const itemOrdem = typeof item.ordem === 'number' && !isNaN(item.ordem) ? item.ordem : i + 1

    if (item.id && existingMap.has(item.id)) {
      processedIds.add(item.id)
      const existing = existingMap.get(item.id)!
      const needsUpdate =
        existing.ambienteId !== (item.ambienteId || '') ||
        Number(existing.ordem || 0) !== Number(itemOrdem)

      if (needsUpdate) {
        toUpdate.push({
          id: item.id,
          ambienteId: item.ambienteId || undefined,
          ordem: itemOrdem,
        })
      }
    } else {
      toCreate.push({
        templateId,
        skuId: item.skuId,
        ambienteId: item.ambienteId || undefined,
        ordem: itemOrdem,
      })
    }
  }

  const toDelete = existingItens.filter((existing) => !processedIds.has(existing.id))

  // Executa updates em blocos com pequeno intervalo para respeitar taxa máxima
  const BATCH_SIZE = 5
  const DELAY_MS = 60

  for (let i = 0; i < toUpdate.length; i += BATCH_SIZE) {
    const chunk = toUpdate.slice(i, i + BATCH_SIZE)
    await Promise.all(
      chunk.map((it) =>
        updateTemplateItem(it.id, {
          ambienteId: it.ambienteId,
          ordem: it.ordem,
        }),
      ),
    )
    if (i + BATCH_SIZE < toUpdate.length) {
      await new Promise((r) => setTimeout(r, DELAY_MS))
    }
  }

  for (let i = 0; i < toCreate.length; i += BATCH_SIZE) {
    const chunk = toCreate.slice(i, i + BATCH_SIZE)
    await Promise.all(
      chunk.map((it) =>
        createTemplateItem({
          templateId: it.templateId,
          skuId: it.skuId,
          ambienteId: it.ambienteId,
          ordem: it.ordem,
        }),
      ),
    )
    if (i + BATCH_SIZE < toCreate.length) {
      await new Promise((r) => setTimeout(r, DELAY_MS))
    }
  }

  for (let i = 0; i < toDelete.length; i += BATCH_SIZE) {
    const chunk = toDelete.slice(i, i + BATCH_SIZE)
    await Promise.all(chunk.map((existing) => deleteTemplateItem(existing.id)))
    if (i + BATCH_SIZE < toDelete.length) {
      await new Promise((r) => setTimeout(r, DELAY_MS))
    }
  }
}
