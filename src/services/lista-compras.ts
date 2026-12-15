import pb from '@/lib/pocketbase/client'

/** Uma linha da necessidade de compra (rota /compras/necessidade — fase 1, fórmula da planilha). */
export interface NecessidadeItem {
  parametro_id: string
  item_tipo: 'sku' | 'produto'
  item_id: string
  codigo: string
  nome: string
  /** unidade de contagem — a do tablet e da planilha */
  unidade: string
  fator_contagem: number
  fornecedor_id: string
  /** rótulo do agrupamento: fornecedor do parâmetro > grupo de compra > fornecedor do cadastro */
  fornecedor: string
  fornecedor_cadastro: string
  grupo_compra: string
  /** "contagem Semanal" | "contagem Mensal" | "inventário" | "sem contagem (saldo do filme)" */
  fonte: string
  dia_base: string
  estoque_base: number | null
  movimento_desde_base: number | null
  estoque: number
  minimo: number
  consumo_dia: number
  dias_cobertura: number
  lote_economico: number
  tolerancia_lote: number
  /** média diária de saídas de consumo (venda pela FT, equipe, perda) nos últimos 28 dias */
  consumo_real_dia: number
  regular: number
  comprar: number
}

export interface NecessidadeResponse {
  sucesso: boolean
  filial: { id: string; nome: string }
  gerado_em: string
  resumo: { parametros: number; com_compra: number; sem_contagem: number }
  itens: NecessidadeItem[]
}

export async function fetchNecessidadeCompra(filialId: string): Promise<NecessidadeResponse> {
  const params = new URLSearchParams({ filial: filialId })
  return await pb.send(`/backend/v1/compras/necessidade?${params.toString()}`, {
    method: 'GET',
    requestKey: null,
  })
}
