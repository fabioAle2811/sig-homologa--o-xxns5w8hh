import pb from '@/lib/pocketbase/client'

export interface ItemVendidoRow {
  filial: string
  grupo: string
  produto: string
  sabores: string
  qtde: number
  valorTotal: number
  valorMedio: number
}

export interface SaboresRow {
  sabor: string
  mencoes: number
  equivalentes: number
  valorAtribuido: number
}

export interface CombinacaoRow {
  combinacao: string
  nSabores: number
  tamanhos: string
  qtde: number
  valorTotal: number
}

export interface AgrupadoRow {
  tipo: 'pizza_sabor' | 'produto'
  nome: string
  grupo: string
  filial: string
  qtde: number
  valorTotal: number
  custo?: number | null
  custoCobertura?: number
  cmvPrev?: number | null
  cmvDelta?: number | null
  cmvClass?: 'cresc' | 'decresc' | 'estavel' | null
}

export interface RelatorioItensTotals {
  registros: number
  linhas: number
  qtde: number
  valorTotal: number
  valorMedio: number
  pizzas: number
  pizzasMultiSabor: number
  pctMultiSabor: number
  valorProdutos?: number
  qtdeProdutos?: number
}

export interface RelatorioItensResponse {
  periodo: {
    de: string
    ate: string
    filial: string
    grupo: string
  }
  totals: RelatorioItensTotals
  agrupados: AgrupadoRow[]
  taxas?: { qtde: number; valor: number }
  itens: ItemVendidoRow[]
  sabores: SaboresRow[]
  combinacoes: CombinacaoRow[]
}

export type RelatorioItensParams = {
  data_de: string
  data_ate: string
  filial?: string
  grupo?: string
}

/**
 * Consulta o endpoint backend /backend/v1/vendas/relatorio-itens —
 * agregação de vendas_itens por produto+sabores combinados, com rankings
 * de sabores individuais e combinações (pizza 2-3 sabores).
 */
export async function fetchRelatorioItens(
  params: RelatorioItensParams,
): Promise<RelatorioItensResponse> {
  const { data_de, data_ate, filial, grupo } = params

  if (!data_de || !data_ate) {
    throw new Error('Período inicial e final são obrigatórios.')
  }

  const body: RelatorioItensParams = { data_de, data_ate }
  if (filial && filial !== 'Todas') body.filial = filial
  if (grupo && grupo !== 'Todos') body.grupo = grupo

  try {
    const res = await pb.send<RelatorioItensResponse>('/backend/v1/vendas/relatorio-itens', {
      method: 'POST',
      body,
    })
    return res
  } catch (err: unknown) {
    console.error('[relatorioItensService] Erro ao consultar relatório de itens:', err)
    throw new Error('Não foi possível gerar o relatório de itens. Tente novamente.')
  }
}
