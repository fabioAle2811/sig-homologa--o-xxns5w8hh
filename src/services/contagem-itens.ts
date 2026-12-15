import pb from '@/lib/pocketbase/client'
import type {
  ContagemItem,
  ContagemItemCreateInput,
  ContagemItemUpdateInput,
} from '@/types/contagens'

export type { ContagemItemCreateInput, ContagemItemUpdateInput }

export async function fetchContagemItens(contagemId: string): Promise<ContagemItem[]> {
  try {
    const escaped = contagemId.replace(/'/g, "\\'")
    return await pb.collection('contagem_itens').getFullList<ContagemItem>({
      filter: `contagem = '${escaped}'`,
      expand: 'ambienteId,sku',
      sort: 'ordem,item',
      requestKey: null,
    })
  } catch (err) {
    console.error('[contagemItensService] Erro ao buscar itens da contagem:', err)
    throw new Error('Erro ao buscar itens da contagem. Tente novamente.')
  }
}

export async function updateContagemItem(
  id: string,
  data: ContagemItemUpdateInput,
): Promise<ContagemItem> {
  try {
    return await pb.collection('contagem_itens').update<ContagemItem>(id, data, {
      expand: 'ambienteId,sku',
      requestKey: null,
    })
  } catch (err) {
    console.error('[contagemItensService] Erro ao atualizar item da contagem:', err)
    throw new Error('Erro ao atualizar item da contagem. Tente novamente.')
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Cria registros de contagem_itens em lotes de 50, de forma serializada e com
 * um delay de 300ms entre cada lote.
 */
export async function createContagemItensBatch(
  items: ContagemItemCreateInput[],
): Promise<ContagemItem[]> {
  const BATCH_SIZE = 50
  const BATCH_DELAY_MS = 300
  const created: ContagemItem[] = []
  try {
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const slice = items.slice(i, i + BATCH_SIZE)
      for (const item of slice) {
        const record = await pb.collection('contagem_itens').create<ContagemItem>(item, {
          expand: 'ambienteId,sku',
        })
        created.push(record)
      }
      if (i + BATCH_SIZE < items.length) {
        await sleep(BATCH_DELAY_MS)
      }
    }
    return created
  } catch (err) {
    console.error('[contagemItensService] Erro ao criar itens em lote:', err)
    throw new Error('Erro ao criar itens da contagem. Tente novamente.')
  }
}
