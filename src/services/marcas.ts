import pb from '@/lib/pocketbase/client'
import type { Marca, MarcaCreateInput, MarcaUpdateInput } from '@/types/cadastros'
import { getErrorMessage } from '@/lib/pocketbase/errors'

export async function fetchMarcas(): Promise<Marca[]> {
  try {
    const records = await pb.collection('marcas').getFullList<Marca>({
      sort: 'nome',
      requestKey: null,
    })
    return records
  } catch (error) {
    console.error('Erro ao buscar marcas:', error)
    throw new Error(getErrorMessage(error))
  }
}

export async function createMarca(data: MarcaCreateInput): Promise<Marca> {
  try {
    const record = await pb.collection('marcas').create<Marca>(
      {
        nome: data.nome.trim(),
        ativo: data.ativo ?? true,
      },
      { requestKey: null },
    )
    return record
  } catch (error) {
    console.error('Erro ao criar marca:', error)
    throw new Error(getErrorMessage(error))
  }
}

export async function updateMarca(id: string, data: MarcaUpdateInput): Promise<Marca> {
  try {
    const payload: Record<string, unknown> = {}
    if (data.nome !== undefined) payload.nome = data.nome.trim()
    if (data.ativo !== undefined) payload.ativo = data.ativo

    const record = await pb.collection('marcas').update<Marca>(id, payload, { requestKey: null })
    return record
  } catch (error) {
    console.error('Erro ao atualizar marca:', error)
    throw new Error(getErrorMessage(error))
  }
}

export async function deleteMarca(id: string): Promise<boolean> {
  try {
    await pb.collection('marcas').delete(id, { requestKey: null })
    return true
  } catch (error) {
    console.error('Erro ao excluir marca:', error)
    throw new Error(getErrorMessage(error))
  }
}
