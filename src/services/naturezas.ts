import pb from '@/lib/pocketbase/client'
import type { Natureza, NaturezaCreateInput, NaturezaUpdateInput } from '@/types/cadastros'

export async function fetchNaturezas(): Promise<Natureza[]> {
  return await pb.collection('naturezas').getFullList<Natureza>({
    sort: 'nome',
    requestKey: null,
  })
}

export async function createNatureza(data: NaturezaCreateInput): Promise<Natureza> {
  return await pb.collection('naturezas').create<Natureza>({
    ...data,
    ativo: data.ativo ?? true,
  })
}

export async function updateNatureza(id: string, data: NaturezaUpdateInput): Promise<Natureza> {
  return await pb.collection('naturezas').update<Natureza>(id, data)
}

export async function deleteNatureza(id: string): Promise<void> {
  await pb.collection('naturezas').delete(id)
}
