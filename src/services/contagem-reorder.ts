import pb from '@/lib/pocketbase/client'
import type { ContagemItem, PublicContagemItem } from '@/types/contagens'
import type { TemplateItem } from '@/types/ambientes-templates'

export interface ItemOrderPayload {
  id: string
  ordem: number
  skuId?: string
  ambienteId?: string | null
  ordemAnterior?: number | null
}

/**
 * Persiste a nova ordem de uma lista de itens de contagem (contagem_itens)
 * e, se a contagem possuir template de origem (templateId), sincroniza
 * automaticamente o campo ordem dos template_itens casando por insumo (skuId/sku)
 * + ambiente (ambienteId).
 *
 * Utiliza pb.createBatch() para enviar contagem_itens E template_itens
 * em uma única requisição HTTP transacional, gravando SOMENTE os registros
 * cuja posição realmente mudou.
 */
export async function persistContagemItensReorder(params: {
  contagemId: string
  templateId?: string | null
  orderedItens: Array<{
    id: string
    ordem: number
    skuId?: string
    ambienteId?: string | null
    ordemAnterior?: number | null
  }>
}): Promise<void> {
  const { contagemId, templateId, orderedItens } = params
  if (!orderedItens || orderedItens.length === 0) return

  // Determinar quais contagem_itens sofreram alteração no campo ordem
  let changedContagemItens: Array<{
    id: string
    ordem: number
    skuId?: string
    ambienteId?: string | null
  }> = []

  // Se o chamador forneceu ordemAnterior em cada item, podemos comparar diretamente em memória
  const hasOrdemAnterior = orderedItens.every((it) => it.ordemAnterior !== undefined)

  if (hasOrdemAnterior) {
    changedContagemItens = orderedItens.filter((it) => it.ordemAnterior !== it.ordem)
  } else {
    // Caso contrário, busca os itens atuais do banco (1 request GET rápido) para comparar
    try {
      const cleanContagemId = contagemId.replace(/'/g, "\\'")
      const currentItens = await pb.collection('contagem_itens').getFullList<ContagemItem>({
        filter: `contagem = '${cleanContagemId}'`,
        fields: 'id,ordem',
        requestKey: null,
      })
      const currentOrderMap = new Map<string, number | null | undefined>()
      for (const cit of currentItens) {
        currentOrderMap.set(cit.id, cit.ordem)
      }

      changedContagemItens = orderedItens.filter((it) => {
        const cur = currentOrderMap.get(it.id)
        return cur !== it.ordem
      })
    } catch (fetchErr) {
      console.warn(
        '[contagem-reorder] Não foi possível verificar ordem anterior no banco; enviando itens fornecidos:',
        fetchErr,
      )
      changedContagemItens = orderedItens
    }
  }

  // Se houver template de origem, verificar quais template_itens precisam ser atualizados
  let changedTemplateItens: Array<{ id: string; ordem: number }> = []

  if (templateId) {
    try {
      const cleanTemplateId = templateId.replace(/'/g, "\\'")
      const templateItens = await pb.collection('template_itens').getFullList<TemplateItem>({
        filter: `templateId = '${cleanTemplateId}'`,
        requestKey: null,
      })

      // Criar mapa de lookup: `${skuId}__${ambienteId || ''}` -> nova ordem
      const orderMap = new Map<string, number>()
      for (const it of orderedItens) {
        if (it.skuId) {
          const ambKey = it.ambienteId || ''
          orderMap.set(`${it.skuId}__${ambKey}`, it.ordem)
        }
      }

      for (const tItem of templateItens) {
        const ambKey = tItem.ambienteId || ''
        const key = `${tItem.skuId}__${ambKey}`
        if (orderMap.has(key)) {
          const newOrder = orderMap.get(key)!
          if (tItem.ordem !== newOrder) {
            changedTemplateItens.push({
              id: tItem.id,
              ordem: newOrder,
            })
          }
        }
      }
    } catch (tmplErr) {
      // Se falhar a busca do template, logar aviso sem interromper a contagem
      console.warn(
        '[contagem-reorder] Aviso ao carregar template_itens para sincronização:',
        tmplErr,
      )
    }
  }

  // Se nada mudou em contagem_itens nem em template_itens, não envia request
  if (changedContagemItens.length === 0 && changedTemplateItens.length === 0) {
    return
  }

  // Criar um único batch para contagem_itens E template_itens
  const batch = pb.createBatch()

  for (const cItem of changedContagemItens) {
    batch.collection('contagem_itens').update(cItem.id, { ordem: cItem.ordem })
  }

  for (const tItem of changedTemplateItens) {
    batch.collection('template_itens').update(tItem.id, { ordem: tItem.ordem })
  }

  await batch.send()
}

/**
 * Função utilitária para reordenar uma lista de itens em memória após drag and drop,
 * atualizando a numeração sequencial de ordem (1, 2, 3...) dentro do ambiente.
 */
export function reorderArrayWithinGroup<T extends { id: string; ordem?: number | null }>(
  items: T[],
  sourceId: string,
  targetId: string,
  dropPosition: 'above' | 'below',
): T[] {
  const sourceIndex = items.findIndex((it) => it.id === sourceId)
  const targetIndex = items.findIndex((it) => it.id === targetId)

  if (sourceIndex === -1 || targetIndex === -1 || sourceIndex === targetIndex) {
    return items
  }

  const list = [...items]
  const [movedItem] = list.splice(sourceIndex, 1)
  if (!movedItem) return items

  let insertIndex = targetIndex
  if (sourceIndex < targetIndex) {
    insertIndex = dropPosition === 'above' ? targetIndex - 1 : targetIndex
  } else {
    insertIndex = dropPosition === 'below' ? targetIndex + 1 : targetIndex
  }

  insertIndex = Math.max(0, Math.min(insertIndex, list.length))
  list.splice(insertIndex, 0, movedItem)

  return list.map((item, idx) => ({
    ...item,
    ordem: idx + 1,
  }))
}
