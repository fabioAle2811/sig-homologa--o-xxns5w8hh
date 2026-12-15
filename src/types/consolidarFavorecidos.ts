import type { Fornecedor } from '@/types/inventory'

/** Estratégia usada para agrupar duplicatas. */
export type EstrategiaDuplicata = 'cnpj' | 'nome'

/** Um grupo de registros potencialmente duplicados. */
export interface GrupoDuplicata {
  id: string
  registros: Fornecedor[]
  estrategia: EstrategiaDuplicata
  /** Similaridade média (apenas para grupos por nome). */
  similaridade?: number
}

/** Erro ocorrido durante a consolidação de um grupo. */
export interface ErroConsolidacao {
  grupoId: string
  motivo: string
}

/** Resultado final da execução da consolidação. */
export interface ResultadoConsolidacao {
  gruposProcessados: number
  registrosDesativados: number
  erros: ErroConsolidacao[]
}

/** Estado do hook de consolidação. */
export type ConsolidarEstado = 'idle' | 'analyzing' | 'review' | 'executing' | 'done' | 'error'

/** Etapas do wizard (1 = análise, 2 = revisão, 3 = execução, 4 = resultados). */
export type ConsolidarEtapa = 1 | 2 | 3 | 4
