import pb from '@/lib/pocketbase/client'
import type { Conferente, ConferenteCreateInput, ConferenteUpdateInput } from '@/types/cadastros'

export async function fetchConferentes(): Promise<Conferente[]> {
  return await pb.collection('conferentes').getFullList<Conferente>({
    sort: 'nome',
    requestKey: null,
  })
}

export async function createConferente(data: ConferenteCreateInput): Promise<Conferente> {
  return await pb.collection('conferentes').create<Conferente>({
    ...data,
    ativo: data.ativo ?? true,
  })
}

export async function updateConferente(
  id: string,
  data: ConferenteUpdateInput,
): Promise<Conferente> {
  return await pb.collection('conferentes').update<Conferente>(id, data)
}

export async function deleteConferente(id: string): Promise<void> {
  await pb.collection('conferentes').delete(id)
}
