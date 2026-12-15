import pb from '@/lib/pocketbase/client'
import type { FilialCnae, FilialCnaeCreateInput, FilialCnaeUpdateInput } from '@/types/cadastros'

const CLASSIFICACAO_ORDER: Record<string, number> = {
  Primario: 1,
  Secundario: 2,
  Terciario: 3,
  Quarto: 4,
  Quinto: 5,
  Sexto: 6,
  Outros: 7,
}

export async function listFilialCnaes(filialId: string): Promise<FilialCnae[]> {
  if (!filialId) return []

  const records = await pb.collection('filial_cnaes').getFullList<FilialCnae>({
    filter: `filial = "${filialId}"`,
    sort: 'created',
    requestKey: null,
  })

  // Ordenados por classificacao com Primario primeiro e depois os demais por created
  return [...records].sort((a, b) => {
    const orderA = CLASSIFICACAO_ORDER[a.classificacao] ?? 99
    const orderB = CLASSIFICACAO_ORDER[b.classificacao] ?? 99

    if (orderA !== orderB) {
      return orderA - orderB
    }

    const dateA = new Date(a.created).getTime() || 0
    const dateB = new Date(b.created).getTime() || 0
    return dateA - dateB
  })
}

export async function createFilialCnae(payload: FilialCnaeCreateInput): Promise<FilialCnae> {
  return await pb.collection('filial_cnaes').create<FilialCnae>(payload)
}

export async function updateFilialCnae(
  id: string,
  payload: FilialCnaeUpdateInput,
): Promise<FilialCnae> {
  return await pb.collection('filial_cnaes').update<FilialCnae>(id, payload)
}

export async function deleteFilialCnae(id: string): Promise<boolean> {
  return await pb.collection('filial_cnaes').delete(id)
}
