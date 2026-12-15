import pb from '@/lib/pocketbase/client'

export interface ConciliarFaturaResponse {
  success: boolean
  message: string
  marcador?: string
  marcados?: number
  jaConciliada?: boolean
  desconciliados?: number
}

/**
 * Conciliação INTERNA da fatura de cartão (Caminho A, 01/11/2026):
 * crédito da transferência de pagamento × lote de itens liquidados.
 * A rota server-side prova a soma (crédito == itens) antes de marcar.
 */
export async function conciliarFatura(
  contaId: string,
  competencia: string,
  action: 'conciliar' | 'desconciliar' = 'conciliar',
): Promise<ConciliarFaturaResponse> {
  const res = await pb.send<ConciliarFaturaResponse>('/backend/v1/conciliar-fatura', {
    method: 'POST',
    body: { contaId, competencia, action },
    requestKey: null,
  })
  if (!res || res.success === false) {
    throw new Error(res?.message || 'Não foi possível conciliar a fatura')
  }
  return res
}
