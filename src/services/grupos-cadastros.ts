import pb from '@/lib/pocketbase/client'
import type { Grupo, GrupoCreateInput, GrupoUpdateInput } from '@/types/cadastros'

export async function fetchGrupos(): Promise<Grupo[]> {
  return await pb.collection('grupos').getFullList<Grupo>({
    sort: 'nome',
    requestKey: null,
  })
}

export async function createGrupo(data: GrupoCreateInput): Promise<Grupo> {
  return await pb.collection('grupos').create<Grupo>({
    ...data,
    ativo: data.ativo ?? true,
  })
}

export async function updateGrupo(id: string, data: GrupoUpdateInput): Promise<Grupo> {
  return await pb.collection('grupos').update<Grupo>(id, data)
}

export async function deleteGrupo(id: string): Promise<void> {
  await pb.collection('grupos').delete(id)
}
