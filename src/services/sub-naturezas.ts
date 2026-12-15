import pb from '@/lib/pocketbase/client'
import type { SubNatureza, SubNaturezaCreateInput, SubNaturezaUpdateInput } from '@/types/cadastros'

export async function fetchSubNaturezas(): Promise<SubNatureza[]> {
  return await pb.collection('sub_naturezas').getFullList<SubNatureza>({
    sort: 'nome',
    expand: 'natureza_id',
    requestKey: null,
  })
}

export async function createSubNatureza(data: SubNaturezaCreateInput): Promise<SubNatureza> {
  return await pb.collection('sub_naturezas').create<SubNatureza>(
    {
      ...data,
      ativo: data.ativo ?? true,
    },
    { expand: 'natureza_id' },
  )
}

export async function updateSubNatureza(
  id: string,
  data: SubNaturezaUpdateInput,
): Promise<SubNatureza> {
  return await pb.collection('sub_naturezas').update<SubNatureza>(id, data, {
    expand: 'natureza_id',
  })
}

export async function deleteSubNatureza(id: string): Promise<void> {
  await pb.collection('sub_naturezas').delete(id)
}
