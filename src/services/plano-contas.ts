import pb from '@/lib/pocketbase/client'
import type {
  PlanoContasItem,
  CreatePlanoContaDTO,
  UpdatePlanoContaDTO,
} from '@/types/plano-contas'

const COLLECTION = 'plano_contas_itens'

export interface EnableRecorrenciaResponse {
  totalUpdated?: number
  message?: string
}

export const planoContasService = {
  /**
   * Habilita ou desabilita a recorrência de uma conta e/ou seus descendentes.
   * Endpoint: POST /backend/v1/plano-contas/enable-recorrencia
   */
  async enableRecorrencia(contaId: string, habilitar: boolean): Promise<EnableRecorrenciaResponse> {
    try {
      return await pb.send<EnableRecorrenciaResponse>(
        '/backend/v1/plano-contas/enable-recorrencia',
        {
          method: 'POST',
          body: {
            conta_id: contaId,
            habilitar,
          },
        },
      )
    } catch (err: unknown) {
      const errObj = err as {
        response?: { message?: string }
        data?: { message?: string }
        message?: string
      }
      const backendMessage =
        errObj.response?.message ||
        errObj.data?.message ||
        (typeof errObj.message === 'string' &&
        !errObj.message.toLowerCase().includes('failed to fetch')
          ? errObj.message
          : null) ||
        'Não foi possível alterar a recorrência da conta.'

      throw new Error(backendMessage)
    }
  },
  /**
   * Busca todos os registros ativos ordenados por chave_contabil asc, nivel asc, ordem asc.
   */
  async listAtivos(): Promise<PlanoContasItem[]> {
    return await pb.collection(COLLECTION).getFullList<PlanoContasItem>({
      filter: 'ativo = true',
      sort: 'chave_contabil,nivel,ordem',
      requestKey: null,
    })
  },

  /**
   * Busca todos os registros (incluindo inativos se necessário) ordenados.
   */
  async listAll(): Promise<PlanoContasItem[]> {
    return await pb.collection(COLLECTION).getFullList<PlanoContasItem>({
      sort: 'chave_contabil,nivel,ordem',
      requestKey: null,
    })
  },

  /**
   * Busca um registro por ID.
   */
  async getById(id: string): Promise<PlanoContasItem> {
    return await pb.collection(COLLECTION).getOne<PlanoContasItem>(id, {
      requestKey: null,
    })
  },

  /**
   * Cria uma nova conta sintética.
   */
  async create(data: CreatePlanoContaDTO): Promise<PlanoContasItem> {
    const payload = {
      tipo: data.tipo ?? 'Sintetica',
      ativo: true,
      ordem: data.ordem ?? 1,
      ...data,
    }

    // BLINDAGEM DE CÓDIGO ÚNICO (Fábio, 19/11/2026 — caso 4030456 Canudos).
    //
    // O índice do banco é `UNIQUE (codigo)` e NÃO considera `ativo`: uma conta
    // INATIVA continua ocupando a vaga. Quando a tela propunha um código já
    // usado por um registro inativo, o PocketBase devolvia só
    // "Value must be unique" — sem dizer o campo nem o que fazer.
    //
    // Esta consulta vai ao SERVIDOR (não ao estado da tela, que pode estar
    // incompleto) e devolve uma mensagem acionável antes de gravar.
    const codigo = Number((data as { codigo?: number | string }).codigo)
    if (codigo && !isNaN(codigo)) {
      let ocupante: PlanoContasItem | null = null
      try {
        ocupante = await pb
          .collection(COLLECTION)
          .getFirstListItem<PlanoContasItem>(`codigo = ${codigo}`, { requestKey: null })
      } catch {
        // 404 = código livre; qualquer erro aqui não deve travar a criação
        ocupante = null
      }
      if (ocupante) {
        const situacao = ocupante.ativo ? 'ATIVO' : 'INATIVO'
        throw new Error(
          `O código ${codigo} já existe (conta "${ocupante.nome}", ${situacao}). ` +
            (ocupante.ativo
              ? 'Escolha outro código.'
              : 'Reative essa conta na lista à direita ou escolha o próximo código livre.'),
        )
      }
    }

    return await pb.collection(COLLECTION).create<PlanoContasItem>(payload, {
      requestKey: null,
    })
  },

  /**
   * Atualiza uma conta sintética existente.
   */
  async update(id: string, data: UpdatePlanoContaDTO): Promise<PlanoContasItem> {
    return await pb.collection(COLLECTION).update<PlanoContasItem>(id, data, {
      requestKey: null,
    })
  },

  /**
   * Soft-delete: desativa a conta setando ativo para false.
   */
  async desativar(id: string): Promise<PlanoContasItem> {
    return await pb
      .collection(COLLECTION)
      .update<PlanoContasItem>(id, { ativo: false }, { requestKey: null })
  },

  /**
   * Busca contas ativas de nível 3 filtradas por natureza, ordenadas por código crescente.
   */
  async fetchPlanoContasNivel3ByNatureza(natureza: string): Promise<PlanoContasItem[]> {
    const escapedNatureza = natureza.replace(/"/g, '\\"')
    return await pb.collection(COLLECTION).getFullList<PlanoContasItem>({
      filter: `nivel = 3 && ativo = true && natureza = "${escapedNatureza}"`,
      sort: 'codigo',
      requestKey: null,
    })
  },
}

/**
 * Função exportada para buscar contas de nível 3 por natureza.
 */
export async function fetchPlanoContasNivel3ByNatureza(
  natureza: string,
): Promise<PlanoContasItem[]> {
  const escapedNatureza = natureza.replace(/"/g, '\\"')
  return await pb.collection(COLLECTION).getFullList<PlanoContasItem>({
    filter: `nivel = 3 && ativo = true && natureza = "${escapedNatureza}"`,
    sort: 'codigo',
    requestKey: null,
  })
}

/**
 * Função exportada para habilitar/desabilitar recorrência via POST /backend/v1/plano-contas/enable-recorrencia.
 */
export async function enableRecorrencia(
  contaId: string,
  habilitar: boolean,
): Promise<EnableRecorrenciaResponse> {
  return planoContasService.enableRecorrencia(contaId, habilitar)
}
