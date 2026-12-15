import pb from '@/lib/pocketbase/client'
import type {
  UnidadeMedida,
  UnidadeMedidaCreateInput,
  UnidadeMedidaUpdateInput,
} from '@/types/cadastros'

/**
 * 13/11/2026 — CACHE EM MEMÓRIA.
 * `unidades_medida` é dado mestre: muda quase nunca e é lido toda vez que um
 * modal abre (Plano de Contas, Lançamentos, Produtos). Cada leitura custava
 * ~70ms e 1,3KB para devolver a mesma lista.
 *
 * Regras:
 *  · TTL curto (TTL_MS) — rede de segurança para mudança feita por OUTRA aba/usuário.
 *  · INVALIDAÇÃO IMEDIATA em create/update/delete desta própria sessão — quem
 *    cadastra vê na hora, que é o caso em que "sumiu o que eu criei" apareceria.
 *  · A promessa é cacheada (não o resultado): dois componentes que pedem ao mesmo
 *    tempo compartilham UM request em vez de dispararem dois.
 */
const TTL_MS = 60_000
let cacheLista: UnidadeMedida[] | null = null
let cacheEm: number = 0
let cachePromessa: Promise<UnidadeMedida[]> | null = null

export function invalidarCacheUnidadesMedida(): void {
  cacheLista = null
  cacheEm = 0
  cachePromessa = null
}

export async function fetchUnidadesMedida(): Promise<UnidadeMedida[]> {
  if (cacheLista && Date.now() - cacheEm < TTL_MS) {
    return cacheLista
  }
  if (cachePromessa) {
    return cachePromessa
  }
  cachePromessa = pb
    .collection('unidades_medida')
    .getFullList<UnidadeMedida>({ sort: 'sigla', requestKey: null })
    .then((lista) => {
      cacheLista = lista
      cacheEm = Date.now()
      cachePromessa = null
      return lista
    })
    .catch((err) => {
      cachePromessa = null
      throw err
    })
  return cachePromessa
}

export async function createUnidadeMedida(data: UnidadeMedidaCreateInput): Promise<UnidadeMedida> {
  const criado = await pb.collection('unidades_medida').create<UnidadeMedida>({
    ...data,
    ativo: data.ativo ?? true,
  })
  invalidarCacheUnidadesMedida()
  return criado
}

export async function updateUnidadeMedida(
  id: string,
  data: UnidadeMedidaUpdateInput,
): Promise<UnidadeMedida> {
  const atualizado = await pb.collection('unidades_medida').update<UnidadeMedida>(id, data)
  invalidarCacheUnidadesMedida()
  return atualizado
}

export async function deleteUnidadeMedida(id: string): Promise<void> {
  await pb.collection('unidades_medida').delete(id)
  invalidarCacheUnidadesMedida()
}
