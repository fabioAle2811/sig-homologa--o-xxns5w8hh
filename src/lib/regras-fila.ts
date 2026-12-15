// Regras canônicas da fila de conferência de lançamentos.
// Fonte única dos filtros PocketBase e dos predicados usados pelo badge e pela aba.

export const FILTRO_PENDENTE_CONFERENCIA =
  'aguardando_aprovacao = true && (validado = false || validado = null) && (ativo = true || ativo = null)'

export const FILTRO_APROVADO = 'aguardando_aprovacao = false || aguardando_aprovacao = null'

export const FILTRO_VALIDADO = 'validado = true'

export const FILTRO_NAO_VALIDADO = 'validado = false || validado = null'

/**
 * Taxas de serviço de venda destacadas pelo Mogo (ingestão rel 117).
 *
 * CRITÉRIO ESCOLHIDO: prefixo exato do documento "Mogo taxa". Verificado no banco
 * (11/2026): toda linha ativa com documento "Mogo taxa AAAA-MM-DD" tem conta
 * jd0yslg9ma0m44v e lote_id "taxa-servico-…"; os documentos "DRE Mogo AAAA-MM-DD"
 * (apropriações da DRE de vendas, lote_id "dre-vendas-…") NÃO casam com esse
 * prefixo. Conta e lote_id não entram no predicado: o documento é a marca de
 * origem da ingestão — os demais são consequência e poderiam divergir. Essas
 * linhas NÃO aparecem nas abas principais de /lancamentos, apenas na guia DRE de
 * vendas (que busca com incluir_dre_vendas/somente_dre_vendas e ignora este
 * predicado).
 */
export function isTaxaServicoMogo(record: unknown): boolean {
  if (record === null || record === undefined) return false
  const d = (record as Record<string, unknown>).documento
  return typeof d === 'string' && d.startsWith('Mogo taxa')
}

/**
 * Cláusula PocketBase que EXCLUI as taxas de serviço Mogo do diário
 * (grade principal de /lancamentos e fila de conferência). Aplicada via
 * appendExclusaoTaxaMogo (services/lancamentos.ts) em todo caminho de listagem
 * que NÃO seja a guia DRE de vendas.
 */
export const FILTRO_EXCLUSAO_TAXA_MOGO =
  '(documento !~ "Mogo taxa" && (lote_id !~ "taxa-servico-" || lote_id = "" || lote_id = null))'

/** Anexa a exclusão das taxas Mogo a um filtro já montado. */
export function appendExclusaoTaxaMogo(filterString: string): string {
  const base = filterString.trim()
  return base ? `${base} && ${FILTRO_EXCLUSAO_TAXA_MOGO}` : FILTRO_EXCLUSAO_TAXA_MOGO
}

export function ehPendenteDeConferencia(record: unknown): boolean {
  if (record === null || record === undefined) return false
  const r = record as Record<string, unknown>
  return (
    r.aguardando_aprovacao === true &&
    (r.validado === false || r.validado === null || r.validado === undefined) &&
    (r.ativo === true || r.ativo === null || r.ativo === undefined)
  )
}

export function ehMestreDeRateio(record: unknown): boolean {
  if (record === null || record === undefined) return false
  return (record as Record<string, unknown>).is_rateio_master === true
}
