import pb from '@/lib/pocketbase/client'
import type { Cargo, CargoCreateInput, CargoUpdateInput } from '@/types/cadastros'

export async function fetchCargos(): Promise<Cargo[]> {
  return await pb.collection('cargos').getFullList<Cargo>({
    sort: 'ordem,nome',
    requestKey: null,
  })
}

export async function getCargoById(id: string): Promise<Cargo> {
  return await pb.collection('cargos').getOne<Cargo>(id, {
    requestKey: null,
  })
}

export async function createCargo(data: CargoCreateInput): Promise<Cargo> {
  return await pb.collection('cargos').create<Cargo>({
    ...data,
    ativo: data.ativo ?? true,
    ordem: data.ordem ?? 1,
  })
}

export async function updateCargo(id: string, data: CargoUpdateInput): Promise<Cargo> {
  return await pb.collection('cargos').update<Cargo>(id, data)
}

export async function deleteCargo(id: string): Promise<void> {
  await pb.collection('cargos').delete(id)
}

export async function reorderCargos(updates: Array<{ id: string; ordem: number }>): Promise<void> {
  await Promise.all(
    updates.map(({ id, ordem }) =>
      pb.collection('cargos').update(id, { ordem }, { requestKey: null }),
    ),
  )
}
