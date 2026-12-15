import pb from '@/lib/pocketbase/client'
import type {
  SubgrupoCadastros,
  SubgrupoCadastrosCreateInput,
  SubgrupoCadastrosUpdateInput,
} from '@/types/cadastros'

export async function fetchSubgruposCadastros(): Promise<SubgrupoCadastros[]> {
  return await pb.collection('subgrupos').getFullList<SubgrupoCadastros>({
    sort: 'nome',
    expand: 'grupo_id',
    requestKey: null,
  })
}

export async function createSubgrupoCadastros(
  data: SubgrupoCadastrosCreateInput,
): Promise<SubgrupoCadastros> {
  return await pb.collection('subgrupos').create<SubgrupoCadastros>(
    {
      ...data,
      ativo: data.ativo ?? true,
    },
    { expand: 'grupo_id' },
  )
}

export async function updateSubgrupoCadastros(
  id: string,
  data: SubgrupoCadastrosUpdateInput,
): Promise<SubgrupoCadastros> {
  return await pb.collection('subgrupos').update<SubgrupoCadastros>(id, data, {
    expand: 'grupo_id',
  })
}

export async function deleteSubgrupoCadastros(id: string): Promise<void> {
  await pb.collection('subgrupos').delete(id)
}
