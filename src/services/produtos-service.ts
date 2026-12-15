import pb from '@/lib/pocketbase/client'

export interface UnidadeMedidaOption {
  id: string
  sigla: string
  nome: string
}

interface UnidadeMedidaRecord {
  id: string
  sigla: string
  nome?: string
  ativo?: boolean
}

/**
 * Fetch all active records from 'unidades_medida' collection returning sigla and nome sorted by sigla.
 */
export async function fetchUnidadesMedidaOptions(): Promise<UnidadeMedidaOption[]> {
  try {
    const list = await pb.collection('unidades_medida').getFullList<UnidadeMedidaRecord>({
      filter: 'ativo = true',
      sort: 'sigla',
      fields: 'id,sigla,nome',
      requestKey: null,
    })
    return list.map((u) => ({ id: u.id, sigla: u.sigla, nome: u.nome || u.sigla }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de unidades de medida:', err)
    return []
  }
}

/**
 * Fetch default unit (sigla) for a Plano de Contas level 3 item.
 */
export async function fetchUnidadePadraoByPlanoContaId(
  planoContaId: string,
): Promise<string | null> {
  if (!planoContaId) return null
  try {
    const record = await pb.collection('plano_contas_itens').getOne<{
      id: string
      unidade_padrao?: string
      expand?: {
        unidade_padrao?: {
          sigla: string
        }
      }
    }>(planoContaId, {
      expand: 'unidade_padrao',
      requestKey: null,
    })

    if (record.expand?.unidade_padrao?.sigla) {
      return record.expand.unidade_padrao.sigla
    }

    if (record.unidade_padrao) {
      const um = await pb
        .collection('unidades_medida')
        .getOne<{ sigla: string }>(record.unidade_padrao, {
          fields: 'sigla',
          requestKey: null,
        })
      return um.sigla || null
    }

    return null
  } catch (err: unknown) {
    console.error('Erro ao buscar unidade padrão do plano de contas:', err)
    return null
  }
}
