import pb from '@/lib/pocketbase/client'

export interface LiquidarPayload {
  liquidado: boolean
  data_liquidacao?: string | null
  conta_liquidacao?: string | null
  modo?: 'taxas' | 'total'
  valor_liquidacao?: number | null
  multa?: number | null
  juros?: number | null
  outras_taxas?: number | null
  desconto?: number | null
  obs_liquidacao?: string | null
}

export interface LiquidarResponse {
  success: boolean
  message: string
  count?: number
  failed_ids?: string[]
  liquidacao_id?: string | null
  has_ajustes?: boolean
  record?: {
    id: string
    liquidado: boolean
    data_liquidacao: string | null
    conta_liquidacao: string | null
    valor_liquidacao?: number | null
    multa?: number | null
    juros?: number | null
    outras_taxas?: number | null
    desconto?: number | null
    liquidacao_id?: string | null
    tipo_origem?: string | null
    obs_liquidacao?: string | null
  }
}

/**
 * Envia requisição para POST /backend/v1/liquidar-lancamento para um único lançamento.
 * Mantém total compatibilidade retroativa.
 */
export async function liquidarLancamento(
  id: string,
  payload: LiquidarPayload,
): Promise<LiquidarResponse> {
  const safeId = (id || '').trim()
  if (!safeId) {
    throw new Error('Identificador do lançamento não fornecido.')
  }

  const body: Record<string, unknown> = {
    id: safeId,
    liquidado: Boolean(payload.liquidado),
    data_liquidacao: payload.data_liquidacao || null,
    conta_liquidacao: payload.conta_liquidacao || null,
  }

  if (payload.modo !== undefined) {
    body.modo = payload.modo
  }
  if (payload.valor_liquidacao !== undefined) {
    body.valor_liquidacao = payload.valor_liquidacao
  }
  if (payload.multa !== undefined) {
    body.multa = payload.multa
  }
  if (payload.juros !== undefined) {
    body.juros = payload.juros
  }
  if (payload.outras_taxas !== undefined) {
    body.outras_taxas = payload.outras_taxas
  }
  if (payload.desconto !== undefined) {
    body.desconto = payload.desconto
  }
  if (payload.obs_liquidacao !== undefined) {
    body.obs_liquidacao = payload.obs_liquidacao
  }

  try {
    const response = await pb.send<LiquidarResponse>('/backend/v1/liquidar-lancamento', {
      method: 'POST',
      body,
      requestKey: null,
    })

    if (!response || response.success === false) {
      throw new Error(response?.message || 'Não foi possível atualizar a liquidação')
    }

    return response
  } catch (err: unknown) {
    if (err instanceof Error) {
      throw err
    }
    const errAny = err as { response?: { message?: string }; message?: string }
    const msg =
      errAny?.response?.message || errAny?.message || 'Não foi possível atualizar a liquidação'
    throw new Error(msg)
  }
}

/**
 * Envia requisição para POST /backend/v1/liquidar-lancamento para liquidação em lote com IDs compartilhando liquidacao_id.
 */
export async function liquidarLancamentosBatch(
  ids: string[],
  payload: LiquidarPayload,
): Promise<LiquidarResponse> {
  const safeIds = (ids || []).map((id) => (id || '').trim()).filter(Boolean)
  if (safeIds.length === 0) {
    throw new Error('Nenhum lançamento fornecido para liquidação em lote.')
  }

  const body: Record<string, unknown> = {
    ids: safeIds,
    liquidado: Boolean(payload.liquidado),
    data_liquidacao: payload.data_liquidacao || null,
    conta_liquidacao: payload.conta_liquidacao || null,
  }

  if (payload.modo !== undefined) {
    body.modo = payload.modo
  }
  if (payload.valor_liquidacao !== undefined) {
    body.valor_liquidacao = payload.valor_liquidacao
  }
  if (payload.multa !== undefined) {
    body.multa = payload.multa
  }
  if (payload.juros !== undefined) {
    body.juros = payload.juros
  }
  if (payload.outras_taxas !== undefined) {
    body.outras_taxas = payload.outras_taxas
  }
  if (payload.desconto !== undefined) {
    body.desconto = payload.desconto
  }
  if (payload.obs_liquidacao !== undefined) {
    body.obs_liquidacao = payload.obs_liquidacao
  }

  try {
    const response = await pb.send<LiquidarResponse>('/backend/v1/liquidar-lancamento', {
      method: 'POST',
      body,
      requestKey: null,
    })

    if (!response || response.success === false) {
      throw new Error(response?.message || 'Não foi possível processar a liquidação em lote.')
    }

    return response
  } catch (err: unknown) {
    if (err instanceof Error) {
      throw err
    }
    const errAny = err as { response?: { message?: string }; message?: string }
    const msg =
      errAny?.response?.message ||
      errAny?.message ||
      'Não foi possível processar a liquidação em lote.'
    throw new Error(msg)
  }
}
