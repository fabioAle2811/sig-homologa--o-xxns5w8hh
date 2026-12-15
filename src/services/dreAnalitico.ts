// Serviço: DRE Analítico — linha a linha, para exportação em XLSX.
//
// A régua (o que entra e o que não entra na DRE) é decidida no BACKEND
// (pocketbase/hooks/lancamentos_dre_analitico.js), que usa exatamente a mesma
// classificação de lancamentos_dre.js. Aqui só transportamos e conferimos.
//
// Se a régua for duplicada no front, um dia ela diverge e o export passa a
// mostrar número diferente da tela. Nunca reimplementar a classificação aqui.

import pb from '@/lib/pocketbase/client'
import type { DRERegime } from '@/services/dre'

export interface LinhaDreAnalitico {
  id: string
  competencia: string
  vencimento: string
  data: string
  filial: string
  grupo: string
  codigo: string
  conta: string
  nivel: number
  chave: number
  tipo: string
  valor: number
  entra_na_dre: 'SIM' | 'NÃO'
  raiz_dre: string
  descricao: string
  documento: string
  favorecido: string
  origem: string
  lote: string
  liquidado: string
  validado: string
}

export interface ResumoDreAnalitico {
  raiz: string
  valor: number
}

export interface DreAnaliticoResponse {
  periodo: { de: string; ate: string; regime: DRERegime }
  filial: string
  total_linhas: number
  linhas_na_dre: number
  linhas_fora: number
  resumo: ResumoDreAnalitico[]
  linhas: LinhaDreAnalitico[]
}

export interface FetchDreAnaliticoParams {
  data_de: string
  data_ate: string
  filial?: string
  regime: DRERegime
}

export async function fetchDreAnalitico(
  params: FetchDreAnaliticoParams,
): Promise<DreAnaliticoResponse> {
  const { data_de, data_ate, filial, regime } = params

  if (!data_de || !data_ate) {
    throw new Error('Período inicial e final são obrigatórios para exportar o analítico.')
  }

  const body: Record<string, string> = {
    data_de,
    data_ate,
    regime: regime === 'caixa' ? 'caixa' : 'competencia',
  }
  if (filial && filial !== 'Todas') body.filial = filial

  try {
    return await pb.send<DreAnaliticoResponse>('/backend/v1/lancamentos/dre/analitico', {
      method: 'POST',
      body,
    })
  } catch (err: unknown) {
    console.error('[dreAnaliticoService] Erro ao consultar o analítico da DRE:', err)
    throw new Error('Não foi possível gerar o analítico da DRE. Tente novamente.')
  }
}
