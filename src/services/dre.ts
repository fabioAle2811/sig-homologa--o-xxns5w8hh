import pb from '@/lib/pocketbase/client'

export interface DRETreeNode {
  id: string
  name: string
  code: string
  nivel: number
  value: number
  directValue?: number
  children?: DRETreeNode[]
}

export interface DREBreakdownItem {
  grupo: string
  creditos: number
  debitos: number
  saldo: number
}

export interface DREResponse {
  receitaBruta: number
  deducoes: number
  receitaLiquida: number
  cmv: number
  margemBruta: number
  margemBrutaPercent: number
  despesasFixas: number
  resultadoOperacional: number
  resultadoOperacionalPercent: number
  receitasNaoOp: number
  investimento?: number
  resultadoLiquido: number
  resultadoLiquidoPercent: number
  totalCreditos: number
  totalDebitos: number
  saldo: number
  breakdown: DREBreakdownItem[]
  tree?: DRETreeNode[]
}

export type DRERegime = 'competencia' | 'caixa'

export interface FetchDREParams {
  data_de: string
  data_ate: string
  filial?: string
  regime: DRERegime
}

/**
 * Consulta o endpoint backend /backend/v1/lancamentos/dre para geração do DRE hierárquico
 */
export async function fetchDRE(params: FetchDREParams): Promise<DREResponse> {
  const { data_de, data_ate, filial, regime } = params

  if (!data_de || !data_ate) {
    throw new Error('Período inicial e final são obrigatórios para gerar o DRE.')
  }

  const body: {
    data_de: string
    data_ate: string
    filial?: string
    regime: DRERegime
  } = {
    data_de,
    data_ate,
    regime: regime === 'caixa' ? 'caixa' : 'competencia',
  }

  if (filial && filial !== 'Todas') {
    body.filial = filial
  }

  try {
    const res = await pb.send<DREResponse>('/backend/v1/lancamentos/dre', {
      method: 'POST',
      body,
    })

    return res
  } catch (err: unknown) {
    console.error('[dreService] Erro ao consultar DRE:', err)
    throw new Error('Não foi possível gerar a DRE. Tente novamente.')
  }
}
