export type DedupeConfianca = 'Confiança alta' | 'Confiança média'

/** Tier de evidência do grupo de duplicatas (v2, 2026-10-27).
 *  A = mesmo documento/telefone (evidência forte — seguro mesclar)
 *  B = nome idêntico após normalização
 *  C = CONFLITO: documento/telefone diferentes no grupo — NÃO mesclar
 *  D = nome parecido sem documento nem telefone (revisão humana)
 */
export type DedupeTier = 'A' | 'B' | 'C' | 'D'

export interface DedupeCandidato {
  idA: string
  nomeA: string
  ponteA: boolean
  criadoA?: string
  origemCadastroA?: string
  idB: string
  nomeB: string
  ponteB: boolean
  criadoB?: string
  origemCadastroB?: string
  confianca: DedupeConfianca
  motivo: string
  score: number
  lancamentosA: number
  lancamentosB: number
  /** Campos do scanner v2 — opcionais para retrocompatibilidade. */
  tier?: DedupeTier
  evidencia?: string
  grupoId?: string
  canonicoSugerido?: string
  canonicoNome?: string
  tamanhoGrupo?: number
}

export interface DedupeScanResponse {
  total: number
  truncado: boolean
  candidatos: DedupeCandidato[]
  versao?: string
  gruposTotal?: number
  tiers?: { A: number; B: number; C: number; D: number }
}
