import pb from '@/lib/pocketbase/client'
import type { FormaPgto, FormaPgtoCreateInput, FormaPgtoUpdateInput } from '@/types/cadastros'

export async function fetchFormasPgto(): Promise<FormaPgto[]> {
  return await pb.collection('formas_pgto').getFullList<FormaPgto>({
    sort: 'ordem,nome',
    requestKey: null,
  })
}

export async function createFormaPgto(data: FormaPgtoCreateInput): Promise<FormaPgto> {
  return await pb.collection('formas_pgto').create<FormaPgto>({
    ...data,
    ativo: data.ativo ?? true,
  })
}

export async function updateFormaPgto(id: string, data: FormaPgtoUpdateInput): Promise<FormaPgto> {
  return await pb.collection('formas_pgto').update<FormaPgto>(id, data)
}

export async function deleteFormaPgto(id: string): Promise<void> {
  await pb.collection('formas_pgto').delete(id)
}

export async function reorderFormasPgto(
  updates: Array<{ id: string; ordem: number }>,
): Promise<void> {
  await Promise.all(
    updates.map(({ id, ordem }) =>
      pb.collection('formas_pgto').update(id, { ordem }, { requestKey: null }),
    ),
  )
}
