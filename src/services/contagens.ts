import pb from '@/lib/pocketbase/client'
import type {
  Contagem,
  ContagemCreateInput,
  ContagemUpdateInput,
  ContagemLinkResponse,
  ContagemLinkRevokeResponse,
  PublicContagemPayload,
  PublicItemUpdateInput,
  PublicContagemItem,
} from '@/types/contagens'

export type {
  ContagemCreateInput,
  ContagemUpdateInput,
  ContagemLinkResponse,
  ContagemLinkRevokeResponse,
  PublicContagemPayload,
  PublicItemUpdateInput,
  PublicContagemItem,
}

/**
 * Exclui uma contagem e todos os seus contagem_itens em uma única chamada ao
 * hook backend `/backend/v1/contagens/delete`, que executa tudo em uma
 * transação atômica no servidor.
 */
export async function deleteContagem(id: string): Promise<void> {
  try {
    await pb.send('/backend/v1/contagens/delete', {
      method: 'POST',
      body: { id },
      requestKey: null,
    })
  } catch (err) {
    console.error('[contagensService] Erro ao excluir contagem:', err)
    throw new Error('Erro ao excluir contagem. Tente novamente.')
  }
}

export async function fetchContagens(): Promise<Contagem[]> {
  try {
    return await pb.collection('contagens').getFullList<Contagem>({
      sort: '-data,-created',
      expand: 'templateId,contadorId,gestorValidadorId',
      requestKey: null,
    })
  } catch (err) {
    console.error('[contagensService] Erro ao buscar contagens:', err)
    throw new Error('Erro ao buscar contagens. Tente novamente.')
  }
}

export async function fetchContagemById(id: string): Promise<Contagem> {
  try {
    return await pb.collection('contagens').getOne<Contagem>(id, {
      expand: 'templateId,contadorId,gestorValidadorId',
      requestKey: null,
    })
  } catch (err) {
    console.error('[contagensService] Erro ao buscar contagem:', err)
    throw new Error('Erro ao buscar detalhes da contagem. Tente novamente.')
  }
}

export async function createContagem(data: ContagemCreateInput): Promise<Contagem> {
  try {
    const payload = {
      data: data.data,
      filialId: data.filialId || null,
      tipo: data.tipo,
      responsavel: data.responsavel || '',
      templateId: data.templateId || null,
      contadorId: data.contadorId || null,
    }

    return await pb.send<Contagem>('/backend/v1/contagens/init', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: {
        'Content-Type': 'application/json',
      },
    })
  } catch (err) {
    console.error('[contagensService] Erro ao inicializar contagem:', err)
    throw new Error('Erro ao criar contagem. Tente novamente.')
  }
}

export async function updateContagem(id: string, data: ContagemUpdateInput): Promise<Contagem> {
  try {
    return await pb.collection('contagens').update<Contagem>(id, data, {
      expand: 'templateId,contadorId,gestorValidadorId',
      requestKey: null,
    })
  } catch (err) {
    console.error('[contagensService] Erro ao atualizar contagem:', err)
    throw new Error('Erro ao atualizar contagem. Tente novamente.')
  }
}

export interface FinalizeContagemResponse {
  contagemId: string
  totalItens: number
  /** Sempre 0 desde a fase 2: finalizar não altera saldo. */
  itensAjustados: number
  tipo?: 'Semanal' | 'Mensal'
  mensagem?: string
}

export async function finalizeContagem(contagemId: string): Promise<FinalizeContagemResponse> {
  try {
    return await pb.send<FinalizeContagemResponse>('/backend/v1/contagens/finalize', {
      method: 'POST',
      body: JSON.stringify({ contagemId }),
      headers: {
        'Content-Type': 'application/json',
      },
    })
  } catch (err) {
    console.error('[contagensService] Erro ao finalizar contagem:', err)
    throw new Error('Nao foi possivel finalizar a contagem.')
  }
}

export async function finalizarContagem(id: string): Promise<Contagem> {
  try {
    const today = new Date().toISOString().slice(0, 10)
    return await pb.collection('contagens').update<Contagem>(
      id,
      {
        status: 'Finalizada',
        dataContagem: today,
      },
      {
        expand: 'templateId,contadorId,gestorValidadorId',
        requestKey: null,
      },
    )
  } catch (err) {
    console.error('[contagensService] Erro ao finalizar contagem:', err)
    throw new Error('Erro ao finalizar contagem. Tente novamente.')
  }
}

export async function validateContagem(id: string, gestorValidadorId: string): Promise<Contagem> {
  try {
    const today = new Date().toISOString().slice(0, 10)
    return await pb.collection('contagens').update<Contagem>(
      id,
      {
        status: 'Conferida',
        gestorValidadorId,
        dataValidacao: today,
      },
      {
        expand: 'templateId,contadorId,gestorValidadorId',
        requestKey: null,
      },
    )
  } catch (err) {
    console.error('[contagensService] Erro ao validar contagem:', err)
    throw new Error('Erro ao validar contagem. Tente novamente.')
  }
}

/**
 * Gera ou recupera link público ativo para a contagem (requer auth)
 */
export async function generateContagemLink(contagemId: string): Promise<ContagemLinkResponse> {
  try {
    return await pb.send<ContagemLinkResponse>('/backend/v1/contagens/link/generate', {
      method: 'POST',
      body: JSON.stringify({ contagemId }),
      headers: {
        'Content-Type': 'application/json',
      },
    })
  } catch (err) {
    console.error('[contagensService] Erro ao gerar link de contagem:', err)
    throw new Error('Não foi possível gerar o link de contagem.')
  }
}

/**
 * Revoga todos os links ativos da contagem (requer auth)
 */
export async function revokeContagemLink(contagemId: string): Promise<ContagemLinkRevokeResponse> {
  try {
    return await pb.send<ContagemLinkRevokeResponse>('/backend/v1/contagens/link/revoke', {
      method: 'POST',
      body: JSON.stringify({ contagemId }),
      headers: {
        'Content-Type': 'application/json',
      },
    })
  } catch (err) {
    console.error('[contagensService] Erro ao revogar link de contagem:', err)
    throw new Error('Não foi possível revogar o link da contagem.')
  }
}

/**
 * Busca dados públicos de uma contagem através do token (sem auth)
 */
export async function fetchPublicContagem(token: string): Promise<PublicContagemPayload> {
  try {
    const cleanToken = encodeURIComponent(token.trim())
    return await pb.send<PublicContagemPayload>(
      `/backend/v1/contagens/public/token?token=${cleanToken}`,
      {
        method: 'GET',
        requestKey: null,
      },
    )
  } catch (err: unknown) {
    const errorObj = err as { status?: number; data?: { message?: string }; message?: string }
    const msg = errorObj?.data?.message || errorObj?.message || 'Link inválido ou expirado.'
    throw new Error(msg)
  }
}

/**
 * Atualiza um contagem_item via token público (sem auth)
 */
export async function updatePublicContagemItem(
  payload: PublicItemUpdateInput,
): Promise<{ success: boolean; item: PublicContagemItem }> {
  try {
    return await pb.send<{ success: boolean; item: PublicContagemItem }>(
      '/backend/v1/contagens/public/item',
      {
        method: 'POST',
        body: JSON.stringify(payload),
        headers: {
          'Content-Type': 'application/json',
        },
        requestKey: null,
      },
    )
  } catch (err: unknown) {
    const errorObj = err as { status?: number; data?: { message?: string }; message?: string }
    const msg = errorObj?.data?.message || errorObj?.message || 'Não foi possível salvar o item.'
    throw new Error(msg)
  }
}
