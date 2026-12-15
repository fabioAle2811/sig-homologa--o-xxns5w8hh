import pb from '@/lib/pocketbase/client'
import type {
  TipoFavorecido,
  TipoFavorecidoCreateInput,
  TipoFavorecidoUpdateInput,
} from '@/types/tiposFavorecido'
import { getErrorMessage } from '@/lib/pocketbase/errors'

const COLLECTION = 'tipos_favorecido'

/** Busca todos os tipos de favorecido ordenados por ordem e nome. */
export async function list(): Promise<TipoFavorecido[]> {
  try {
    const records = await pb.collection(COLLECTION).getFullList<TipoFavorecido>({
      sort: 'ordem,nome',
      requestKey: null,
    })
    return records
  } catch (error) {
    console.error('Erro ao buscar tipos de favorecido:', error)
    throw new Error(getErrorMessage(error))
  }
}

/** Cria um novo tipo de favorecido. */
export async function create(data: TipoFavorecidoCreateInput): Promise<TipoFavorecido> {
  try {
    const payload = {
      nome: data.nome.trim(),
      descricao: data.descricao?.trim() ?? '',
      cor: data.cor,
      ordem: data.ordem ?? null,
      ativo: data.ativo ?? true,
    }
    const record = await pb
      .collection(COLLECTION)
      .create<TipoFavorecido>(payload, { requestKey: null })
    return record
  } catch (error) {
    console.error('Erro ao criar tipo de favorecido:', error)
    throw new Error(getErrorMessage(error))
  }
}

/** Atualiza um tipo de favorecido existente. */
export async function update(id: string, data: TipoFavorecidoUpdateInput): Promise<TipoFavorecido> {
  try {
    const payload: Record<string, unknown> = {}
    if (data.nome !== undefined) payload.nome = data.nome.trim()
    if (data.descricao !== undefined) payload.descricao = data.descricao.trim()
    if (data.cor !== undefined) payload.cor = data.cor
    if (data.ordem !== undefined) payload.ordem = data.ordem
    if (data.ativo !== undefined) payload.ativo = data.ativo

    const record = await pb
      .collection(COLLECTION)
      .update<TipoFavorecido>(id, payload, { requestKey: null })
    return record
  } catch (error) {
    console.error('Erro ao atualizar tipo de favorecido:', error)
    throw new Error(getErrorMessage(error))
  }
}

/** Exclui um tipo de favorecido. */
export async function remove(id: string): Promise<boolean> {
  try {
    await pb.collection(COLLECTION).delete(id, { requestKey: null })
    return true
  } catch (error) {
    console.error('Erro ao excluir tipo de favorecido:', error)
    throw new Error(getErrorMessage(error))
  }
}
