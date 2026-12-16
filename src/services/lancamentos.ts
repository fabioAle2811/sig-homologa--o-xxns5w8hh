import pb from '@/lib/pocketbase/client'
import { appendExclusaoTaxaMogo } from '@/lib/regras-fila'
import type { RecordModel } from 'pocketbase'
import type {
  Lancamento,
  LancamentoCreate,
  LancamentoUpdate,
  LancamentoFilters as BaseLancamentoFilters,
  LancamentoFiliais,
  TipoLancamento,
} from '@/types/lancamentos'

export type { Lancamento }
export type LancamentoFilters = BaseLancamentoFilters
import { fetchPlanoContasForCompromissos, buildPlanoContaCaminho } from '@/services/compromissos'
import type { PlanoContaItem } from '@/types/compromissos'

const COLLECTION = 'lancamentos'

// Cache em memória do plano de contas (TTL de 10 minutos)
let planoContasCache: { items: PlanoContaItem[]; timestamp: number } | null = null
const PLANO_CONTAS_CACHE_TTL = 10 * 60 * 1000 // 10 minutos

// Cache em memória dos resumos de totais calculados (TTL 3 minutos)
// Chave: filtro normalizado; Valor: summary calculado
/**
 * Item mínimo necessário para resolução do ID de edição.
 */
export type EditIdLancamentoItem = Pick<
  Lancamento,
  'id' | 'lote_id' | 'aguardando_aprovacao' | 'origem_importacao' | 'recorrencia' | 'recorrencia_id'
>

/**
 * Regra de resolução do ID para abrir LancamentoLote em modo edição:
 * Se o item for nulo ou não possuir id, retorna string vazia.
 * Se for rascunho importado (aguardando_aprovacao true ou origem_importacao 'importacao-automatica-nfe')
 * ou série recorrente (recorrencia 'Sempre' ou Boolean recorrencia_id), retorna o item.id individual com trim.
 * Caso contrário, retorna o lote_id com trim (com fallback para item.id com trim se vazio).
 */
export function getEditIdForLancamento(item: EditIdLancamentoItem | null | undefined): string {
  if (!item || !item.id) return ''
  const isDraft =
    item.aguardando_aprovacao === true || item.origem_importacao === 'importacao-automatica-nfe'
  const isSempre = item.recorrencia === 'Sempre' || Boolean(item.recorrencia_id)
  if (isDraft || isSempre) {
    return String(item.id).trim()
  }
  const rawLoteId = typeof item.lote_id === 'string' ? item.lote_id.trim() : ''
  return rawLoteId || String(item.id).trim()
}

export interface SummaryTotals {
  totalCreditos: number
  totalDebitos: number
  saldo: number
  totalXmlEstoque: number
  totalValidados: number
  totalRegistros: number
  /** Quantos registros o filtro tem no total (mesmo além do teto do resumo). */
  totalRegistrosNoFiltro?: number
  /** true quando o resumo somou menos registros que o filtro tem. */
  truncado?: boolean
}

interface SummaryCacheEntry {
  summary: SummaryTotals
  timestamp: number
}

const summaryCache = new Map<string, SummaryCacheEntry>()
const SUMMARY_CACHE_TTL = 3 * 60 * 1000 // 3 minutos

// Versão monotônica dos dados do resumo: incrementada a cada invalidação após escrita.
// A chave do cache combina esta versão com o filtro, então nenhuma entrada anterior à escrita é reutilizada.
export let summaryCacheVersion = 0

/**
 * Invalida o cache de resumo: incrementa a versão dos dados e limpa as entradas.
 * Chamar somente após escrita bem-sucedida de lançamento. Nunca lança erro,
 * para não bloquear a escrita.
 */
export function invalidateSummaryCache(): void {
  try {
    summaryCacheVersion++
    summaryCache.clear()
  } catch {
    // invalidação não pode impedir a escrita já concluída
  }
}

/**
 * Alias mantido para os chamadores existentes de invalidateLancamentosSummaryCache.
 */
export function invalidateLancamentosSummaryCache(): void {
  invalidateSummaryCache()
}

export async function getCachedPlanoContas(forceRefresh = false): Promise<PlanoContaItem[]> {
  const now = Date.now()
  if (
    !forceRefresh &&
    planoContasCache &&
    now - planoContasCache.timestamp < PLANO_CONTAS_CACHE_TTL &&
    planoContasCache.items.length > 0
  ) {
    return planoContasCache.items
  }

  try {
    const items = await fetchPlanoContasForCompromissos()
    planoContasCache = { items, timestamp: now }
    return items
  } catch (err) {
    console.warn('[lancamentosService] Falha ao atualizar cache do plano de contas:', err)
    return planoContasCache?.items || []
  }
}

interface PlanoContaItemRecord {
  id: string
  codigo?: number
  nome?: string
  conta_pai?: string | null
  [key: string]: unknown
}

/**
 * Normaliza um registro retornado pelo PocketBase para o tipo estrito Lancamento.
 */
function normalizeLancamento(record: RecordModel, planoContasItens?: PlanoContaItem[]): Lancamento {
  const r = record as Record<string, unknown>
  const expand = (record.expand || {}) as Record<string, unknown>
  const contaExpand = expand.conta as PlanoContaItemRecord | undefined
  const favorecidoExpand = expand.favorecido as
    | { id?: string; nome?: string; [key: string]: unknown }
    | undefined
  const contaPagamentoExpand = expand.conta_pagamento as
    | { id?: string; nome?: string; [key: string]: unknown }
    | undefined
  const contaLiquidacaoExpand = expand.conta_liquidacao as
    | { id?: string; nome?: string; [key: string]: unknown }
    | undefined

  let contaNome: string | undefined = undefined
  let contaCodigo: number | undefined = undefined
  let contaCaminho: string | undefined = undefined

  if (contaExpand) {
    contaNome = typeof contaExpand.nome === 'string' ? contaExpand.nome : undefined
    contaCodigo = typeof contaExpand.codigo === 'number' ? contaExpand.codigo : undefined

    if (planoContasItens && planoContasItens.length > 0 && contaExpand.id) {
      contaCaminho = buildPlanoContaCaminho(planoContasItens, contaExpand.id)
    }
  }

  const favorecidoNome =
    typeof r.favorecido_nome === 'string' && r.favorecido_nome
      ? r.favorecido_nome
      : favorecidoExpand && typeof favorecidoExpand.nome === 'string'
        ? favorecidoExpand.nome
        : undefined

  const contaPagamentoNome =
    typeof r.conta_pagamento_nome === 'string' && r.conta_pagamento_nome
      ? r.conta_pagamento_nome
      : contaPagamentoExpand && typeof contaPagamentoExpand.nome === 'string'
        ? contaPagamentoExpand.nome
        : undefined

  const contaLiquidacaoNome =
    typeof r.conta_liquidacao_nome === 'string' && r.conta_liquidacao_nome
      ? r.conta_liquidacao_nome
      : contaLiquidacaoExpand && typeof contaLiquidacaoExpand.nome === 'string'
        ? contaLiquidacaoExpand.nome
        : undefined

  const rawValor = typeof r.valor === 'number' ? r.valor : Number(r.valor || 0)
  const safeValor = isNaN(rawValor) ? 0 : rawValor
  const filialVal = (r.filial ? String(r.filial) : 'Santo Disco') as LancamentoFiliais
  const rawTipo = r.tipo ? String(r.tipo) : ''
  const tipoVal: TipoLancamento =
    rawTipo.toLowerCase().includes('credito') || rawTipo.toLowerCase().includes('crédito')
      ? 'Credito'
      : 'Debito'

  const rawNatureza = r.natureza ? String(r.natureza).trim() : ''
  const normNatureza = rawNatureza
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  const naturezaVal =
    normNatureza === 'credito'
      ? 'Credito'
      : normNatureza === 'debito'
        ? 'Debito'
        : tipoVal === 'Credito'
          ? 'Credito'
          : 'Debito'

  return {
    id: String(record.id || ''),
    data: String(r.data || ''),
    conta: String(r.conta || ''),
    conta_nome: String(contaNome || 'Conta não informada'),
    conta_codigo: typeof contaCodigo === 'number' && !isNaN(contaCodigo) ? contaCodigo : 0,
    conta_caminho: String(contaCaminho || contaNome || ''),
    filial: filialVal,
    valor: safeValor,
    tipo: tipoVal,
    natureza: naturezaVal,
    descricao: String(r.descricao || ''),
    documento: r.documento ? String(r.documento) : undefined,
    conciliado: Boolean(r.conciliado),
    compromisso_id: r.compromisso_id ? String(r.compromisso_id) : undefined,
    created_at: String(record.created || ''),
    updated_at: String(record.updated || ''),
    vencimento: r.vencimento ? String(r.vencimento) : undefined,
    sku: r.sku ? String(r.sku) : undefined,
    produto: r.produto ? String(r.produto) : undefined,
    data_competencia: r.data_competencia ? String(r.data_competencia).slice(0, 10) : null,
    tipo_mov: r.tipo_mov ? String(r.tipo_mov) : undefined,
    favorecido: (favorecidoExpand ||
      (typeof r.favorecido === 'string' ? r.favorecido : undefined)) as Lancamento['favorecido'],
    favorecido_nome: favorecidoNome ? String(favorecidoNome) : undefined,
    conta_pagamento: (contaPagamentoExpand ||
      (typeof r.conta_pagamento === 'string'
        ? r.conta_pagamento
        : undefined)) as Lancamento['conta_pagamento'],
    conta_pagamento_nome: contaPagamentoNome ? String(contaPagamentoNome) : undefined,
    unidade_medida: r.unidade_medida ? String(r.unidade_medida) : undefined,
    qtd: typeof r.qtd === 'number' && !isNaN(r.qtd) ? r.qtd : undefined,
    peso_total: typeof r.peso_total === 'number' && !isNaN(r.peso_total) ? r.peso_total : undefined,
    valor_unit: typeof r.valor_unit === 'number' && !isNaN(r.valor_unit) ? r.valor_unit : undefined,
    valor_peso_kg:
      typeof r.valor_peso_kg === 'number' && !isNaN(r.valor_peso_kg) ? r.valor_peso_kg : undefined,
    destino: r.destino ? String(r.destino) : undefined,
    transf_mogo: r.transf_mogo ? String(r.transf_mogo) : undefined,
    mogo_erro_motivo: r.mogo_erro_motivo ? String(r.mogo_erro_motivo) : undefined,
    nf_assinada: typeof r.nf_assinada === 'boolean' ? r.nf_assinada : Boolean(r.nf_assinada),
    conferente_id: r.conferente_id ? String(r.conferente_id) : undefined,
    lote_id: r.lote_id ? String(r.lote_id) : undefined,
    modalidade: r.modalidade ? String(r.modalidade) : undefined,
    recorrencia:
      typeof r.recorrencia === 'string' ? (r.recorrencia as Lancamento['recorrencia']) : undefined,
    num_parcelas:
      typeof r.num_parcelas === 'number' && !isNaN(r.num_parcelas) ? r.num_parcelas : undefined,
    parcela_atual:
      typeof r.parcela_atual === 'number' && !isNaN(r.parcela_atual) ? r.parcela_atual : undefined,
    peso_por_parcela: r.peso_por_parcela === true ? true : undefined,
    tipo_pgto: r.tipo_pgto ? String(r.tipo_pgto) : undefined,
    recorrencia_id:
      typeof r.recorrencia_id === 'string' && r.recorrencia_id.trim()
        ? r.recorrencia_id.trim()
        : null,
    encerrada_em: r.encerrada_em ? String(r.encerrada_em).slice(0, 10) : null,
    ativo:
      typeof r.ativo === 'boolean'
        ? r.ativo
        : r.ativo === undefined || r.ativo === null
          ? true
          : Boolean(r.ativo),
    validado: typeof r.validado === 'boolean' ? r.validado : Boolean(r.validado),
    editado: typeof r.editado === 'boolean' ? r.editado : Boolean(r.editado),
    conferido: typeof r.conferido === 'boolean' ? r.conferido : Boolean(r.conferido),
    liquidado: Boolean(r.liquidado),
    aguardando_aprovacao: Boolean(r.aguardando_aprovacao),
    origem_importacao: r.origem_importacao ? String(r.origem_importacao) : undefined,
    data_liquidacao: r.data_liquidacao ? String(r.data_liquidacao) : undefined,
    conta_liquidacao: (contaLiquidacaoExpand ||
      (typeof r.conta_liquidacao === 'string'
        ? r.conta_liquidacao
        : undefined)) as Lancamento['conta_liquidacao'],
    conta_liquidacao_nome: contaLiquidacaoNome ? String(contaLiquidacaoNome) : undefined,
    valor_liquidacao:
      typeof r.valor_liquidacao === 'number' && !isNaN(r.valor_liquidacao)
        ? r.valor_liquidacao
        : r.valor_liquidacao != null
          ? Number(r.valor_liquidacao)
          : undefined,
    multa:
      typeof r.multa === 'number' && !isNaN(r.multa)
        ? r.multa
        : r.multa != null
          ? Number(r.multa)
          : undefined,
    juros:
      typeof r.juros === 'number' && !isNaN(r.juros)
        ? r.juros
        : r.juros != null
          ? Number(r.juros)
          : undefined,
    outras_taxas:
      typeof r.outras_taxas === 'number' && !isNaN(r.outras_taxas)
        ? r.outras_taxas
        : r.outras_taxas != null
          ? Number(r.outras_taxas)
          : undefined,
    desconto:
      typeof r.desconto === 'number' && !isNaN(r.desconto)
        ? r.desconto
        : r.desconto != null
          ? Number(r.desconto)
          : undefined,
    liquidacao_id: r.liquidacao_id ? String(r.liquidacao_id) : undefined,
    tipo_origem: (r.tipo_origem
      ? String(r.tipo_origem)
      : 'lancamento') as Lancamento['tipo_origem'],
    is_rateio_master: Boolean(r.is_rateio_master),
    origem_rateio: r.origem_rateio ? String(r.origem_rateio) : null,
  }
}

/**
 * Lista os lançamentos de acordo com os filtros informados.
 * Ordena por data DESC.
 * Expande a relação "conta" e constrói o caminho hierárquico quando aplicável.
 * O filtro "busca" é aplicado no lado do cliente (descricao / documento, case-insensitive).
 */
export interface ListLancamentosPaginatedResult {
  items: Lancamento[]
  page: number
  perPage: number
  totalItems: number
  totalPages: number
  summary: SummaryTotals
}

function normalizeDateFilterBound(raw: string, bound: 'start' | 'end'): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  // Se for apenas YYYY-MM-DD (10 chars), completa para início ou fim do dia UTC/ISO
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    // FIX Mulder 08/11: 'end' com "23:59:59" excluía o último segundo do dia —
    // o campo é DATETIME ("2026-10-31 23:59:59.000Z" > "2026-10-31 23:59:59").
    return bound === 'start' ? `${trimmed} 00:00:00` : `${trimmed} 23:59:59.999Z`
  }
  return trimmed
}

export function buildLancamentoFilterString(
  filters?: LancamentoFilters,
  incluir_todas_vendas = false,
): string {
  const filterClauses: string[] = []

  if (filters?.data_de && filters.data_de.trim()) {
    const start = normalizeDateFilterBound(filters.data_de, 'start')
    if (start) {
      filterClauses.push(
        `(data_competencia >= "${start}" || ((data_competencia = "" || data_competencia = null) && data >= "${start}"))`,
      )
    }
  }

  if (filters?.data_ate && filters.data_ate.trim()) {
    const end = normalizeDateFilterBound(filters.data_ate, 'end')
    if (end) {
      filterClauses.push(
        `(data_competencia <= "${end}" || ((data_competencia = "" || data_competencia = null) && data <= "${end}"))`,
      )
    }
  }

  if (filters?.vencimento_de && filters.vencimento_de.trim()) {
    const start = normalizeDateFilterBound(filters.vencimento_de, 'start')
    if (start) {
      filterClauses.push(`vencimento >= "${start}"`)
    }
  }

  if (filters?.vencimento_ate && filters.vencimento_ate.trim()) {
    const end = normalizeDateFilterBound(filters.vencimento_ate, 'end')
    if (end) {
      filterClauses.push(`vencimento <= "${end}"`)
    }
  }

  if (filters?.data_liquidacao_de && filters.data_liquidacao_de.trim()) {
    const start = normalizeDateFilterBound(filters.data_liquidacao_de, 'start')
    if (start) {
      filterClauses.push(
        `(data_liquidacao >= "${start}" || ((data_liquidacao = "" || data_liquidacao = null) && data >= "${start}"))`,
      )
    }
  } else if (filters?.data_pgto_de && filters.data_pgto_de.trim()) {
    const start = normalizeDateFilterBound(filters.data_pgto_de, 'start')
    if (start) {
      filterClauses.push(`data_liquidacao >= "${start}"`)
    }
  }

  if (filters?.data_liquidacao_ate && filters.data_liquidacao_ate.trim()) {
    const end = normalizeDateFilterBound(filters.data_liquidacao_ate, 'end')
    if (end) {
      filterClauses.push(
        `(data_liquidacao <= "${end}" || ((data_liquidacao = "" || data_liquidacao = null) && data <= "${end}"))`,
      )
    }
  } else if (filters?.data_pgto_ate && filters.data_pgto_ate.trim()) {
    const end = normalizeDateFilterBound(filters.data_pgto_ate, 'end')
    if (end) {
      filterClauses.push(`data_liquidacao <= "${end}"`)
    }
  }

  const itemId = (filters?.item || filters?.conta || '').trim()
  if (itemId) {
    const escapedConta = itemId.replace(/"/g, '\\"')
    filterClauses.push(`conta = "${escapedConta}"`)
  }

  if (filters?.recorrente === 'Sim') {
    filterClauses.push(`recorrencia = "Sempre"`)
  } else if (filters?.recorrente === 'Nao') {
    filterClauses.push(`recorrencia != "Sempre"`)
  }

  if (filters?.parcelado === 'Sim') {
    filterClauses.push(`num_parcelas > 1`)
  } else if (filters?.parcelado === 'Nao') {
    filterClauses.push(`(num_parcelas <= 1 || num_parcelas = null || num_parcelas = 0)`)
  }

  if (filters?.rateio === 'Rateio') {
    filterClauses.push(`(origem_rateio != "" && origem_rateio != null)`)
  } else if (filters?.rateio === 'Nao rateio') {
    filterClauses.push(
      `((origem_rateio = "" || origem_rateio = null) && (is_rateio_master != true || is_rateio_master = null))`,
    )
  }

  if (filters?.filial && filters.filial.trim()) {
    const escapedFilial = filters.filial.trim().replace(/"/g, '\\"')
    filterClauses.push(`filial = "${escapedFilial}"`)
  }

  if (filters?.tipo && filters.tipo.trim()) {
    const escapedTipo = filters.tipo.trim().replace(/"/g, '\\"')
    filterClauses.push(`tipo = "${escapedTipo}"`)
  }

  if (typeof filters?.conciliado === 'boolean') {
    filterClauses.push(`conciliado = ${filters.conciliado}`)
  }

  if (typeof filters?.liquidado === 'boolean') {
    if (filters.liquidado) {
      filterClauses.push('liquidado = true')
    } else {
      filterClauses.push('(liquidado = false || liquidado = null)')
    }
  } else if (filters?.liquidado === 'Liquidados') {
    filterClauses.push('liquidado = true')
  } else if (filters?.liquidado === 'Pendentes') {
    filterClauses.push('(liquidado = false || liquidado = null)')
  } else if (filters?.liquidado === 'A Vencer D30' || filters?.liquidado === 'Vencidos D30') {
    // Filtro "Liquidado" D30: não liquidados com janela de VENCIMENTO de 30 dias.
    // Datas geradas localmente (padrão formatLocalDate dos helpers da página):
    // hoje = dia local corrente; "A Vencer" inclui hoje (>= hoje); "Vencidos"
    // exclui hoje (< hoje), janela terminando hoje-1ms do fim do dia.
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const toYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    const isVencidos = filters.liquidado === 'Vencidos D30'
    const inicio = new Date(now)
    if (isVencidos) inicio.setDate(inicio.getDate() - 29)
    const fim = new Date(now)
    if (!isVencidos) fim.setDate(fim.getDate() + 30)
    const inicioYMD = toYMD(inicio)
    const fimYMD = toYMD(fim)
    filterClauses.push('(liquidado = false || liquidado = null)')
    if (isVencidos) {
      // Vencido = vencimento < hoje (dia completo); janela: hoje-29d .. hoje-1ms
      filterClauses.push(`vencimento >= "${inicioYMD} 00:00:00"`)
      filterClauses.push(`vencimento <= "${fimYMD} 23:59:59.999Z"`)
    } else {
      // A vencer = vencimento >= hoje (inclui hoje); janela: hoje .. hoje+30d
      filterClauses.push(`vencimento >= "${inicioYMD} 00:00:00"`)
      filterClauses.push(`vencimento <= "${fimYMD} 23:59:59.999Z"`)
    }
  }

  if (filters?.conta_liquidacao && filters.conta_liquidacao.trim()) {
    const escapedContaLiq = filters.conta_liquidacao.trim().replace(/"/g, '\\"')
    filterClauses.push(`conta_liquidacao = "${escapedContaLiq}"`)
  }

  if (filters?.validado === 'Validados') {
    filterClauses.push('validado = true')
  } else if (filters?.validado === 'Pendentes') {
    filterClauses.push('(validado = false || validado = null)')
  }

  if (filters?.aguardando_aprovacao === true || filters?.aguardando_aprovacao === 'Aguardando') {
    filterClauses.push('aguardando_aprovacao = true')
  } else if (
    filters?.aguardando_aprovacao === false ||
    filters?.aguardando_aprovacao === 'Aprovados'
  ) {
    filterClauses.push('(aguardando_aprovacao = false || aguardando_aprovacao = null)')
  }

  if (filters?.origem_importacao && filters.origem_importacao.trim()) {
    const escapedOrigem = filters.origem_importacao.trim().replace(/"/g, '\\"')
    filterClauses.push(`origem_importacao = "${escapedOrigem}"`)
  }

  const rawFavorecido =
    (filters?.favorecido && filters.favorecido.trim()) ||
    ((filters as any)?.fornecedor && String((filters as any).fornecedor).trim()) ||
    ((filters as any)?.fornecedor_id && String((filters as any).fornecedor_id).trim()) ||
    ''

  if (rawFavorecido) {
    const escapedFav = rawFavorecido.replace(/"/g, '\\"')
    filterClauses.push(`favorecido = "${escapedFav}"`)
  }

  if (filters?.conta_pagamento && filters.conta_pagamento.trim()) {
    const escapedCp = filters.conta_pagamento.trim().replace(/"/g, '\\"')
    filterClauses.push(`conta_pagamento = "${escapedCp}"`)
  }

  if (filters?.tipo_mov && filters.tipo_mov.trim()) {
    const escapedTm = filters.tipo_mov.trim().replace(/"/g, '\\"')
    filterClauses.push(`tipo_mov = "${escapedTm}"`)
  }

  if (
    filters?.transf_mogo &&
    filters.transf_mogo.trim() &&
    filters.transf_mogo.trim() !== 'Todos'
  ) {
    const escapedTransfMogo = filters.transf_mogo.trim().replace(/"/g, '\\"')
    filterClauses.push(`transf_mogo = "${escapedTransfMogo}"`)
  }

  if (filters?.somente_inativos === true) {
    // Filtro "Inativos" marcado: alternador — traz SOMENTE inativos (ativo=false).
    filterClauses.push('ativo = false')
  } else if (filters?.somente_ativos === true) {
    filterClauses.push('(ativo = true || ativo = null)')
  }

  if (filters?.busca && filters.busca.trim()) {
    const escapedBusca = filters.busca.trim().replace(/"/g, '\\"')
    filterClauses.push(`(descricao ~ "${escapedBusca}" || documento ~ "${escapedBusca}")`)
  }

  if (filters?.incluir_transferencias === true) {
    // não filtra — inclui as pernas de transferência
  } else {
    filterClauses.push("(transferencia_id = '' || transferencia_id = null)")
  }

  filterClauses.push('(is_rateio_master != true || is_rateio_master = null)')

  if (filters?.somente_dre_vendas === true) {
    // Guia DRE de vendas: inclui também as taxas de serviço Mogo (v0.0.1958).
    filterClauses.push(
      '(lote_id ~ "dre-vendas-" || lote_id ~ "ifood-" || lote_id ~ "vendas-granular-" || lote_id ~ "banco-vendas-" || lote_id ~ "taxa-servico-")',
    )
    filterClauses.push('ativo = true')
  } else {
    const permitirTodasVendas = incluir_todas_vendas || filters?.incluir_todas_vendas === true
    if (!permitirTodasVendas) {
      filterClauses.push(
        '(lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-")',
      )
    }

    if (filters?.incluir_dre_vendas === true || permitirTodasVendas) {
      // não filtra — inclui a camada DRE de vendas quando solicitado
    } else {
      filterClauses.push(
        '((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
      )
    }
  }
  return filterClauses.join(' && ')
}

/**
 * RESUMO SERVER-SIDE — POST /backend/v1/lancamentos/resumo
 *
 * Devolve Créditos/Débitos/Saldo numa única agregação feita no banco.
 * Retorna null quando a rota não está disponível (backend antigo, offline,
 * erro), e aí o chamador cai no caminho antigo por lotes.
 */
async function fetchResumoViaRota(filters: LancamentoFilters): Promise<SummaryTotals | null> {
  try {
    const baseUrl = String(import.meta.env.VITE_POCKETBASE_URL || '').replace(/\/$/, '')
    if (!baseUrl) return null
    const resp = await fetch(`${baseUrl}/backend/v1/lancamentos/resumo`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: pb.authStore.token || '',
      },
      body: JSON.stringify({ filtros: filters || {} }),
    })
    if (!resp.ok) {
      console.warn('[lancamentosService] resumo via rota respondeu', resp.status)
      return null
    }
    const data = (await resp.json()) as { summary?: SummaryTotals } | null
    const s = data?.summary
    if (!s || typeof s.totalCreditos !== 'number') return null
    return {
      totalCreditos: Number(s.totalCreditos) || 0,
      totalDebitos: Number(s.totalDebitos) || 0,
      saldo: Number(s.saldo) || 0,
      totalXmlEstoque: Number(s.totalXmlEstoque) || 0,
      totalValidados: Number(s.totalValidados) || 0,
      totalRegistros: Number(s.totalRegistros) || 0,
      totalRegistrosNoFiltro: Number(s.totalRegistrosNoFiltro) || Number(s.totalRegistros) || 0,
      truncado: s.truncado === true,
    }
  } catch (err) {
    console.warn('[lancamentosService] resumo via rota falhou:', err)
    return null
  }
}

/**
 * FALLBACK do resumo: soma em lotes de 500 (caminho antigo).
 *
 * Só roda quando a rota server-side não responde. Cada lote é um request HTTP
 * sequencial — por isso o teto de 20 lotes (10.000 registros) e o orçamento de
 * 4s: subir esse teto satura o pool de conexões do browser (6 por host) e trava
 * os comboboxes. Truncamento é detectado pelo totalItems da 1ª página, sem
 * request extra.
 */
async function calcularResumoPorLotes(filterString: string): Promise<SummaryTotals | null> {
  let creditos = 0
  let debitos = 0
  let xmlEstoque = 0
  let totalValidados = 0
  let totalRegistros = 0
  let batchPage = 1
  const batchSize = 500
  const maxBatches = 20
  const orcamentoMs = 4000
  const inicioResumo = Date.now()
  let summaryTotalDisponivel = 0
  let summaryTruncado = false

  while (batchPage <= maxBatches) {
    if (Date.now() - inicioResumo > orcamentoMs) {
      summaryTruncado = true
      console.warn(
        '[lancamentosService] Resumo interrompido por orçamento de tempo em ' +
          totalRegistros +
          ' registros. Refine o período.',
      )
      break
    }
    const batch = await pb.collection(COLLECTION).getList<RecordModel>(batchPage, batchSize, {
      filter: filterString || undefined,
      fields: 'valor,tipo,natureza,tipo_mov,is_rateio_master,validado',
      requestKey: null,
    })

    for (const rec of batch.items) {
      if (rec.is_rateio_master === true) continue
      totalRegistros++
      if (rec.validado === true) totalValidados++

      const v = typeof rec.valor === 'number' ? rec.valor : Number(rec.valor || 0)
      if (isNaN(v)) continue

      const recNat = rec.natureza ? String(rec.natureza).trim() : ''
      const normNat = recNat
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const effectiveNat =
        normNat === 'credito'
          ? 'Credito'
          : normNat === 'debito'
            ? 'Debito'
            : rec.tipo === 'Credito'
              ? 'Credito'
              : 'Debito'

      if (effectiveNat === 'Credito') creditos += v
      else if (effectiveNat === 'Debito') debitos += v
      if (rec.tipo_mov === 'Gera XML') xmlEstoque += v
    }

    summaryTotalDisponivel = Math.max(summaryTotalDisponivel, batch.totalItems || 0)
    if (batch.page >= batch.totalPages || batch.items.length < batchSize) break
    batchPage++
  }

  if (summaryTotalDisponivel > totalRegistros) {
    summaryTruncado = true
    console.warn(
      '[lancamentosService] Resumo PARCIAL: somados ' +
        totalRegistros +
        ' de ' +
        summaryTotalDisponivel +
        ' registros do filtro. Refine o período.',
    )
  }

  return {
    totalCreditos: creditos,
    totalDebitos: debitos,
    saldo: creditos - debitos,
    totalXmlEstoque: xmlEstoque,
    totalValidados,
    totalRegistros,
    totalRegistrosNoFiltro: summaryTotalDisponivel,
    truncado: summaryTruncado,
  }
}

/**
 * Lista os lançamentos de acordo com os filtros informados (compatibilidade getFullList).
 */
export async function listLancamentos(filters?: LancamentoFilters): Promise<Lancamento[]> {
  try {
    const filterString = buildLancamentoFilterString(filters, filters?.incluir_todas_vendas)
    const planoContasItens = await getCachedPlanoContas()

    const records = await pb.collection(COLLECTION).getFullList<RecordModel>({
      filter: filterString || undefined,
      sort: '-data',
      expand: 'conta,favorecido,conta_pagamento',
      requestKey: null,
    })

    return records.map((record) => normalizeLancamento(record, planoContasItens))
  } catch (err) {
    console.error('[lancamentosService] Erro ao listar lançamentos:', err)
    throw new Error('Não foi possível carregar os lançamentos financeiros. Tente novamente.')
  }
}

/**
 * Lista os lançamentos paginados no server-side (75 por página padrão).
 * Também busca campos mínimos para cálculo do resumo financeiro dos filtros aplicados.
 */
export async function listLancamentosPaginated(
  filters?: LancamentoFilters,
  page = 1,
  perPage = 75,
): Promise<ListLancamentosPaginatedResult> {
  try {
    // Guia DRE de vendas (somente_dre_vendas) busca por lote_id (dre-vendas-, ifood-,
    // vendas-granular-, banco-vendas-) e NÃO passa pela exclusão abaixo — ela deve
    // continuar exibindo as taxas Mogo. Nas abas principais, as taxas de serviço
    // destacadas pelo Mogo (documento "Mogo taxa …", ver isTaxaServicoMogo em
    // regras-fila) saem da grade: pertencem apenas à camada gerencial da DRE.
    const ehGuiaDre = filters?.somente_dre_vendas === true
    const filterString = ehGuiaDre
      ? buildLancamentoFilterString(filters, filters?.incluir_todas_vendas)
      : appendExclusaoTaxaMogo(buildLancamentoFilterString(filters, filters?.incluir_todas_vendas))
    const planoContasItens = await getCachedPlanoContas()

    const sortParam =
      filters?.sort && filters.sort.trim() ? filters.sort.trim() : '-data,lote_id,parcela_atual'

    const pageResultPromise = pb.collection(COLLECTION).getList<RecordModel>(page, perPage, {
      filter: filterString || undefined,
      sort: sortParam,
      expand: 'conta,favorecido,conta_pagamento',
      requestKey: null,
    })

    const cacheKey = `${summaryCacheVersion}|${filterString || '__ALL__'}`
    const now = Date.now()
    const cachedSummary = summaryCache.get(cacheKey)
    const hasValidCache = cachedSummary && now - cachedSummary.timestamp < SUMMARY_CACHE_TTL

    let summaryPromise: Promise<SummaryTotals | null>
    if (hasValidCache) {
      summaryPromise = Promise.resolve(cachedSummary.summary)
    } else {
      // RESUMO SERVER-SIDE (12/11/2026, v0.0.1835)
      //
      // Antes: soma em lotes de 500 com `await` DENTRO do while -> ate 20 requests
      // HTTP SEQUENCIAIS. Medido com o filtro padrao da tela (9.580 registros):
      // 20 requests, 10.657 ms. Com o pool de 6 conexoes do browser ocupado, os
      // comboboxes (Favorecido/Item/Conta) ficavam presos em "Carregando...".
      //
      // Agora: UMA chamada a POST /backend/v1/lancamentos/resumo, que agrega no
      // banco e devolve os tres numeros. Se a rota falhar (offline, 404 numa versao
      // antiga do backend), cai no caminho por lotes - a tela nunca fica sem resumo.
      summaryPromise = fetchResumoViaRota(filters ?? {})
        .then((viaRota) => {
          if (viaRota) {
            summaryCache.set(cacheKey, { summary: viaRota, timestamp: Date.now() })
            return viaRota
          }
          return calcularResumoPorLotes(filterString)
            .then((calculado) => {
              if (calculado) {
                summaryCache.set(cacheKey, { summary: calculado, timestamp: Date.now() })
              }
              return calculado
            })
            .catch((summaryErr) => {
              console.warn('[lancamentosService] Falha ao buscar resumo de totais:', summaryErr)
              return null
            })
        })
        .catch((summaryErr) => {
          console.warn('[lancamentosService] Falha no resumo server-side:', summaryErr)
          return null
        })
    }

    const [pageResult, calculatedSummary] = await Promise.all([pageResultPromise, summaryPromise])

    let finalSummary: SummaryTotals
    if (calculatedSummary) {
      finalSummary = calculatedSummary
    } else {
      let fallbackCreditos = 0
      let fallbackDebitos = 0
      let fallbackXmlEstoque = 0
      let fallbackValidados = 0
      let fallbackRegistros = 0
      for (const rec of pageResult.items) {
        if (rec.is_rateio_master === true) continue
        fallbackRegistros++
        if (rec.validado === true) {
          fallbackValidados++
        }
        const v = typeof rec.valor === 'number' ? rec.valor : Number(rec.valor || 0)
        if (isNaN(v)) continue
        const recNat = rec.natureza ? String(rec.natureza).trim() : ''
        const normNat = recNat
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        const effectiveNat =
          normNat === 'credito'
            ? 'Credito'
            : normNat === 'debito'
              ? 'Debito'
              : rec.tipo === 'Credito'
                ? 'Credito'
                : 'Debito'
        if (effectiveNat === 'Credito') fallbackCreditos += v
        else fallbackDebitos += v
        if (rec.tipo_mov === 'Gera XML') fallbackXmlEstoque += v
      }
      finalSummary = {
        totalCreditos: fallbackCreditos,
        totalDebitos: fallbackDebitos,
        saldo: fallbackCreditos - fallbackDebitos,
        totalXmlEstoque: fallbackXmlEstoque,
        totalValidados: fallbackValidados,
        totalRegistros: fallbackRegistros,
      }
    }

    const items = pageResult.items.map((record) => normalizeLancamento(record, planoContasItens))

    return {
      items,
      page: pageResult.page,
      perPage: pageResult.perPage,
      totalItems: pageResult.totalItems,
      totalPages: Math.max(1, pageResult.totalPages),
      summary: finalSummary,
    }
  } catch (err) {
    console.error('[lancamentosService] Erro ao listar lançamentos paginados:', err)
    throw new Error('Não foi possível carregar os lançamentos financeiros. Tente novamente.')
  }
}

/**
 * Monta o corpo de CRIAÇÃO de um lançamento a partir do que a tela envia: a lista de
 * campos aceitos (whitelist), igual para o create unitário e para o lote atômico
 * (salvarLoteAtomico). Fonte única — campo novo entra AQUI, uma vez.
 */
export function montarPayloadCriacao(data: LancamentoCreate): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    data: data.data,
    conta: data.conta,
    filial: data.filial,
    valor: data.valor,
    tipo: data.tipo,
    descricao: data.descricao.trim(),
    conciliado: Boolean(data.conciliado),
  }

  if (data.natureza !== undefined && data.natureza !== null) {
    payload.natureza = data.natureza
  }

  if (data.documento !== undefined && data.documento !== null && data.documento.trim() !== '') {
    payload.documento = data.documento.trim()
  }

  if (
    data.compromisso_id !== undefined &&
    data.compromisso_id !== null &&
    data.compromisso_id.trim() !== ''
  ) {
    payload.compromisso_id = data.compromisso_id.trim()
  }

  if (data.vencimento !== undefined) payload.vencimento = data.vencimento
  if (data.data_competencia !== undefined) payload.data_competencia = data.data_competencia
  if (data.tipo_mov !== undefined) payload.tipo_mov = data.tipo_mov
  if (data.favorecido !== undefined) payload.favorecido = data.favorecido
  if (data.conta_pagamento !== undefined) payload.conta_pagamento = data.conta_pagamento
  if (data.unidade_medida !== undefined) payload.unidade_medida = data.unidade_medida
  if (data.qtd !== undefined) payload.qtd = data.qtd
  if (data.peso_total !== undefined) payload.peso_total = data.peso_total
  if (data.valor_unit !== undefined) payload.valor_unit = data.valor_unit
  if (data.valor_peso_kg !== undefined) payload.valor_peso_kg = data.valor_peso_kg
  if (data.destino !== undefined) payload.destino = data.destino
  if (data.transf_mogo !== undefined) payload.transf_mogo = data.transf_mogo
  if (data.nf_assinada !== undefined) payload.nf_assinada = data.nf_assinada
  if (data.conferente_id !== undefined) payload.conferente_id = data.conferente_id
  if (data.lote_id !== undefined) payload.lote_id = data.lote_id
  if (data.modalidade !== undefined) payload.modalidade = data.modalidade
  if (data.recorrencia !== undefined) payload.recorrencia = data.recorrencia
  if (data.num_parcelas !== undefined) payload.num_parcelas = data.num_parcelas
  if (data.parcela_atual !== undefined) payload.parcela_atual = data.parcela_atual
  if (data.tipo_pgto !== undefined) payload.tipo_pgto = data.tipo_pgto
  if (data.chave_acesso !== undefined) payload.chave_acesso = data.chave_acesso
  if (data.recorrencia_id !== undefined) payload.recorrencia_id = data.recorrencia_id
  if (data.ativo !== undefined) payload.ativo = data.ativo
  if (data.validado !== undefined) payload.validado = Boolean(data.validado)
  // `editado` NAO e enviado na CRIACAO (Fábio, 13/12/2026).
  //
  // Criação é criação: um registro que nasce não "foi editado". Antes, se o
  // objeto viesse com `editado: true` (ex.: cópia de um lançamento existente,
  // ou tela reaproveitando o form de edição), o campo ia junto e o registro
  // NASCIA marcado — medido em 07/12: 2 lançamentos da assinada com
  // `created == updated` e `editado = true`, o que travou a re-consolidação
  // do 03/12 e deixou a dedução fora do DRE.
  // A marca passa a ser exclusivamente do hook `lancamentos_editado_guard`,
  // que a aplica em UPDATE de conteúdo feito por humano.
  // `conferido` (Fábio, 14/12/2026): "rascunho de NF-e que eu abri, conferi e
  // salvei". Separado de `editado` porque o form de lote APAGA e RECRIA os
  // registros — marcar `editado` neles seria dizer que alguém alterou um
  // registro que acabou de nascer.
  if (data.conferido !== undefined) payload.conferido = Boolean(data.conferido)
  if (data.aguardando_aprovacao !== undefined)
    payload.aguardando_aprovacao = Boolean(data.aguardando_aprovacao)
  if (data.origem_importacao !== undefined) payload.origem_importacao = data.origem_importacao
  if (data.print !== undefined) payload.print = data.print
  // PESO POR PARCELA (Fábio, 04/12/2026).
  // A grade divide a quantidade/peso no save e marca a linha com
  // `peso_por_parcela = true` para a LEITURA saber que o valor gravado já é a
  // parte da parcela e não dividir de novo. A flag existia no payload da tela
  // (`payloadsToCreate`), no tipo `LancamentoCreate` e na coluna do banco, mas
  // este whitelist a descartava: o registro ficava com o valor dividido e SEM
  // a marca, então cada reabertura dividia outra vez (1 ÷ 2 = 0,5 → 0,25) e o
  // `$ Unit` dobrava. Mesmo defeito no update, logo abaixo.
  if (data.peso_por_parcela !== undefined) payload.peso_por_parcela = Boolean(data.peso_por_parcela)

  // FLAG DE APONTAMENTO (Fábio, 07/12/2026).
  // Mesmo furo do `peso_por_parcela` acima: sem esta linha a marca é
  // descartada em silêncio e o lançamento nunca aparece no livro.
  if (data.aponta_folha !== undefined) payload.aponta_folha = Boolean(data.aponta_folha)

  // VÍNCULO DO ITEM (Fábio, 11/12/2026).
  // TERCEIRA vez que o mesmo furo aparece neste arquivo (as outras duas:
  // `peso_por_parcela` e `aponta_folha`). O whitelist é manual, campo a campo,
  // e `sku`/`produto` simplesmente não estavam na lista: a tela enviava o item
  // escolhido, o service descartava em silêncio e o lançamento continuava na
  // Transitória. O backend sempre aceitou o campo — provado com PATCH direto.
  // `codigo_xml` e `descricao_xml` entram junto: são a chave do de-para e
  // também estavam fora, pelo mesmo motivo.
  if (data.sku !== undefined) payload.sku = data.sku ? String(data.sku).trim() : ''
  if (data.produto !== undefined) payload.produto = data.produto ? String(data.produto).trim() : ''
  if (data.codigo_xml !== undefined)
    payload.codigo_xml = data.codigo_xml ? String(data.codigo_xml).trim() : ''
  if (data.descricao_xml !== undefined)
    payload.descricao_xml = data.descricao_xml ? String(data.descricao_xml).trim() : ''
  return payload
}

/**
 * Monta o corpo de ATUALIZAÇÃO de um lançamento (whitelist campo a campo), igual para
 * o update unitário e para o lote atômico. Fonte única — campo novo entra AQUI, uma vez.
 */
export function montarPayloadAtualizacao(data: LancamentoUpdate): Record<string, unknown> {
  const payload: Record<string, unknown> = {}

  if (data.data !== undefined) payload.data = data.data
  if (data.conta !== undefined) payload.conta = data.conta
  if (data.filial !== undefined) payload.filial = data.filial
  if (data.valor !== undefined) payload.valor = data.valor
  if (data.tipo !== undefined) payload.tipo = data.tipo
  if (data.natureza !== undefined) payload.natureza = data.natureza
  if (data.descricao !== undefined) payload.descricao = data.descricao.trim()
  if (data.documento !== undefined) {
    payload.documento = data.documento ? data.documento.trim() : ''
  }
  if (data.conciliado !== undefined) payload.conciliado = Boolean(data.conciliado)
  if (data.conciliado_mov_id !== undefined) {
    payload.conciliado_mov_id = data.conciliado_mov_id ? String(data.conciliado_mov_id).trim() : ''
  }
  if (data.compromisso_id !== undefined) {
    payload.compromisso_id = data.compromisso_id ? data.compromisso_id.trim() : null
  }
  if (data.vencimento !== undefined) payload.vencimento = data.vencimento
  if (data.data_competencia !== undefined) payload.data_competencia = data.data_competencia
  if (data.tipo_mov !== undefined) payload.tipo_mov = data.tipo_mov
  if (data.favorecido !== undefined) payload.favorecido = data.favorecido
  if (data.conta_pagamento !== undefined) payload.conta_pagamento = data.conta_pagamento
  if (data.unidade_medida !== undefined) payload.unidade_medida = data.unidade_medida
  if (data.qtd !== undefined) payload.qtd = data.qtd
  if (data.peso_total !== undefined) payload.peso_total = data.peso_total
  if (data.valor_unit !== undefined) payload.valor_unit = data.valor_unit
  if (data.valor_peso_kg !== undefined) payload.valor_peso_kg = data.valor_peso_kg
  if (data.destino !== undefined) payload.destino = data.destino
  if (data.transf_mogo !== undefined) payload.transf_mogo = data.transf_mogo
  if (data.nf_assinada !== undefined) payload.nf_assinada = data.nf_assinada
  if (data.conferente_id !== undefined) payload.conferente_id = data.conferente_id
  if (data.lote_id !== undefined) payload.lote_id = data.lote_id
  if (data.modalidade !== undefined) payload.modalidade = data.modalidade
  if (data.recorrencia !== undefined) payload.recorrencia = data.recorrencia
  if (data.num_parcelas !== undefined) payload.num_parcelas = data.num_parcelas
  if (data.parcela_atual !== undefined) payload.parcela_atual = data.parcela_atual
  if (data.tipo_pgto !== undefined) payload.tipo_pgto = data.tipo_pgto
  if (data.chave_acesso !== undefined) payload.chave_acesso = data.chave_acesso
  if (data.recorrencia_id !== undefined) payload.recorrencia_id = data.recorrencia_id
  if (data.ativo !== undefined) payload.ativo = data.ativo
  if (data.validado !== undefined) payload.validado = Boolean(data.validado)
  if (data.editado !== undefined) payload.editado = Boolean(data.editado)
  if (data.conferido !== undefined) payload.conferido = Boolean(data.conferido)
  if (data.liquidado !== undefined) payload.liquidado = Boolean(data.liquidado)
  if (data.aguardando_aprovacao !== undefined)
    payload.aguardando_aprovacao = Boolean(data.aguardando_aprovacao)
  if (data.origem_importacao !== undefined) payload.origem_importacao = data.origem_importacao
  if (data.data_liquidacao !== undefined) payload.data_liquidacao = data.data_liquidacao
  if (data.conta_liquidacao !== undefined) payload.conta_liquidacao = data.conta_liquidacao
  if (data.valor_liquidacao !== undefined) payload.valor_liquidacao = data.valor_liquidacao
  if (data.multa !== undefined) payload.multa = data.multa
  if (data.juros !== undefined) payload.juros = data.juros
  if (data.outras_taxas !== undefined) payload.outras_taxas = data.outras_taxas
  if (data.desconto !== undefined) payload.desconto = data.desconto
  if (data.liquidacao_id !== undefined) payload.liquidacao_id = data.liquidacao_id
  if (data.tipo_origem !== undefined) payload.tipo_origem = data.tipo_origem
  if (data.print !== undefined) payload.print = data.print
  // Ver a nota no create: sem esta linha o update descarta a marca
  // `peso_por_parcela` e a próxima leitura divide o peso uma vez a mais.
  if (data.peso_por_parcela !== undefined) payload.peso_por_parcela = Boolean(data.peso_por_parcela)

  // FLAG DE APONTAMENTO — mesma nota do create.
  if (data.aponta_folha !== undefined) payload.aponta_folha = Boolean(data.aponta_folha)

  // VÍNCULO DO ITEM — mesma nota do create.
  if (data.sku !== undefined) payload.sku = data.sku ? String(data.sku).trim() : ''
  if (data.produto !== undefined) payload.produto = data.produto ? String(data.produto).trim() : ''
  if (data.codigo_xml !== undefined)
    payload.codigo_xml = data.codigo_xml ? String(data.codigo_xml).trim() : ''
  if (data.descricao_xml !== undefined)
    payload.descricao_xml = data.descricao_xml ? String(data.descricao_xml).trim() : ''
  return payload
}

/**
 * Cria um novo lançamento financeiro.
 */
export async function createLancamento(data: LancamentoCreate): Promise<Lancamento> {
  try {
    const payload = montarPayloadCriacao(data)

    const created = await pb.collection(COLLECTION).create<RecordModel>(payload, {
      expand: 'conta,favorecido,conta_pagamento',
      requestKey: null,
    })

    // Escrita bem-sucedida: invalida o cache do resumo (totais devem bater com a lista)
    invalidateSummaryCache()
    // Escrita bem-sucedida: lança fora o cache do GET por id (novo registro)
    invalidateLancamentoCacheById(created.id)

    const planoContasItens = await getCachedPlanoContas()
    return normalizeLancamento(created, planoContasItens)
  } catch (err) {
    console.error('[lancamentosService] Erro ao criar lançamento:', err)
    // O erro do servidor carrega os detalhes por campo em `response.data` (400 com
    // o mapa campo -> mensagem). Trocar por um `new Error` genérico apagava esse
    // detalhe: a tela dizia "verifique os dados" sem dizer QUAL campo (13/12/2026).
    // Só repassa o erro original quando há detalhe por campo: sem chaves em
    // `response.data` a mensagem do PocketBase é o inglês "Failed to create
    // record.", que não pode chegar ao usuário.
    const dadosResposta = (err as { response?: { data?: Record<string, unknown> } })?.response?.data
    if (
      dadosResposta &&
      typeof dadosResposta === 'object' &&
      Object.keys(dadosResposta).length > 0
    ) {
      throw err
    }
    throw new Error(
      'Não foi possível registrar o lançamento financeiro. Verifique os dados e tente novamente.',
    )
  }
}

/**
 * Atualiza um lançamento financeiro existente.
 */
export async function updateLancamento(id: string, data: LancamentoUpdate): Promise<Lancamento> {
  try {
    const payload = montarPayloadAtualizacao(data)

    const updated = await pb.collection(COLLECTION).update<RecordModel>(id, payload, {
      expand: 'conta,favorecido,conta_pagamento',
      requestKey: null,
    })

    // Escrita bem-sucedida: invalida o cache do resumo (totais devem bater com a lista)
    invalidateSummaryCache()
    // Escrita bem-sucedida: lança fora o cache do GET por id (registro alterado)
    invalidateLancamentoCacheById(id)

    const planoContasItens = await getCachedPlanoContas()
    const normalized = normalizeLancamento(updated, planoContasItens)
    return { ...normalized, expand: updated.expand || {} } as Lancamento
  } catch (err) {
    console.error(`[lancamentosService] Erro ao atualizar lançamento ${id}:`, err)
    // Mesmo defeito do create: sem preservar o erro do servidor, o mapa de campos
    // em `response.data` se perde e a tela não sabe qual campo recusou.
    if (
      err &&
      typeof err === 'object' &&
      'response' in err &&
      (err as { response?: { data?: unknown } }).response?.data
    ) {
      throw err
    }
    throw new Error(
      'Não foi possível atualizar o lançamento financeiro. Verifique os dados e tente novamente.',
    )
  }
}

/** Entrada do lote atômico: o que criar, o que atualizar NO LUGAR (pelo id) e o que excluir. */
export interface LoteAtomicoEntrada {
  criar: LancamentoCreate[]
  atualizar: Array<{ id: string; dados: LancamentoUpdate }>
  excluir: string[]
}

export interface LoteAtomicoResultado {
  criados: string[]
  atualizados: string[]
  excluidos: string[]
}

/**
 * GRAVAÇÃO ATÔMICA DE LOTE (decisão do dono 15/12/2026 — frente Lançamentos).
 *
 * Por que existe: o modal gravava registro a registro pelo navegador e, na edição, RECRIAVA
 * o lote (ids novos a cada edição) e apagava os antigos depois; uma falha no meio deixava a
 * nota pela metade. Aqui tudo vai numa ÚNICA requisição de batch do PocketBase, que roda numa
 * transação: ou grava tudo, ou nada. Cada sub-requisição passa pelas MESMAS regras e hooks
 * da API (filial obrigatória, N1/N2, guarda de receita, vínculo, editado/conferido, trava de
 * exclusão de pago/conciliado) — nenhuma validação é pulada.
 *
 * Ordem: atualizar, criar, excluir. Os corpos saem de montarPayloadCriacao /
 * montarPayloadAtualizacao (whitelist única).
 */
export async function salvarLoteAtomico(
  entrada: LoteAtomicoEntrada,
): Promise<LoteAtomicoResultado> {
  const total = entrada.criar.length + entrada.atualizar.length + entrada.excluir.length
  if (total === 0) return { criados: [], atualizados: [], excluidos: [] }
  const batch = pb.createBatch()
  for (const u of entrada.atualizar) {
    batch.collection(COLLECTION).update(u.id, montarPayloadAtualizacao(u.dados))
  }
  for (const c of entrada.criar) {
    batch.collection(COLLECTION).create(montarPayloadCriacao(c))
  }
  for (const id of entrada.excluir) {
    batch.collection(COLLECTION).delete(id)
  }
  const respostas = (await batch.send({ requestKey: null })) as Array<{
    status: number
    body?: { id?: string } | null
  }>
  invalidateSummaryCache()
  const atualizados = entrada.atualizar.map((u) => u.id)
  const criados = respostas
    .slice(entrada.atualizar.length, entrada.atualizar.length + entrada.criar.length)
    .map((r) => String(r?.body?.id || ''))
  for (const id of [...atualizados, ...criados, ...entrada.excluir]) {
    if (id) invalidateLancamentoCacheById(id)
  }
  return { criados, atualizados, excluidos: entrada.excluir.slice() }
}

/**
 * Exclui um lançamento financeiro por ID.
 */
export async function deleteLancamento(id: string): Promise<void> {
  try {
    await pb.collection(COLLECTION).delete(id)
    // Escrita bem-sucedida: invalida o cache do resumo (totais devem bater com a lista)
    invalidateSummaryCache()
    // Escrita bem-sucedida: lança fora o cache do GET por id (registro removido)
    invalidateLancamentoCacheById(id)
  } catch (err) {
    console.error(`[lancamentosService] Erro ao excluir lançamento ${id}:`, err)
    throw new Error('Não foi possível excluir o lançamento financeiro. Tente novamente.')
  }
}

/**
 * Cache curto (30s) + dedupe de promessas em voo para getLancamentoById.
 * Evita a rajada de GETs repetidos em /api/collections/lancamentos/records/{id}
 * (que causava 429) quando vários componentes pedem o mesmo lançamento em
 * sequência ou simultaneamente: chamadas concorrentes ao mesmo id compartilham
 * a MESMA promessa e chamadas dentro da janela de 30s reaproveitam o cache.
 * A invalidação acontece em create/update/delete de lançamento.
 */
const GET_BY_ID_CACHE_TTL_MS = 30_000
const lancamentoByIdCache = new Map<string, { at: number; value: Lancamento }>()
const lancamentoByIdInFlight = new Map<string, Promise<Lancamento>>()

function invalidateLancamentoCacheById(id: string): void {
  lancamentoByIdCache.delete(id)
  lancamentoByIdInFlight.delete(id)
}

/**
 * Invalida manualmente o cache/dedupe de getLancamentoById para um id.
 * Útil quando o lançamento é alterado por um caminho que não passa por
 * create/update/delete deste serviço (ex.: liquidação, conciliação).
 */
export function invalidateLancamentoByIdCache(id: string): void {
  invalidateLancamentoCacheById(id)
}

/**
 * Busca um lançamento único por ID, expandindo a relação "conta".
 * Com dedupe de promessa em voo + cache curto (30s) por id.
 */
export function getLancamentoById(id: string): Promise<Lancamento> {
  const cached = lancamentoByIdCache.get(id)
  if (cached && Date.now() - cached.at <= GET_BY_ID_CACHE_TTL_MS) {
    return Promise.resolve(cached.value)
  }

  const inFlight = lancamentoByIdInFlight.get(id)
  if (inFlight) {
    return inFlight
  }

  const promise = (async () => {
    try {
      const record = await pb.collection(COLLECTION).getOne<RecordModel>(id, {
        expand: 'conta,favorecido,conta_pagamento',
        requestKey: null,
      })

      const planoContasItens = await getCachedPlanoContas()
      const normalized = normalizeLancamento(record, planoContasItens)
      lancamentoByIdCache.set(id, { at: Date.now(), value: normalized })
      return normalized
    } catch (err) {
      console.error(`[lancamentosService] Erro ao buscar lançamento ${id}:`, err)
      throw new Error(
        'Não foi possível carregar os dados do lançamento financeiro. Tente novamente.',
      )
    } finally {
      lancamentoByIdInFlight.delete(id)
    }
  })()

  lancamentoByIdInFlight.set(id, promise)
  return promise
}

export interface ExportarMogoFile {
  nome: string
  xmlContent: string
}

export interface ExportarMogoResult {
  success: boolean
  count: number
  files: ExportarMogoFile[]
  updatedLancamentos: number
  ignoredCount?: number
  message: string
}

/**
 * Exporta os lançamentos pendentes (tipo_mov = "Gera XML" e transf_mogo = "Pendente")
 * gerando os arquivos XML de transferência para o Mogo via endpoint backend dedicado.
 */
export async function exportarMogo(lancamentoIds: string[] = []): Promise<ExportarMogoResult> {
  try {
    const res = await pb.send<ExportarMogoResult>('/backend/v1/mogo/exportar', {
      method: 'POST',
      body: { lancamentoIds },
      requestKey: null,
    })

    if (res?.updatedLancamentos && res.updatedLancamentos > 0) {
      invalidateSummaryCache()
    }

    return {
      success: Boolean(res?.success),
      count:
        typeof res?.count === 'number'
          ? res.count
          : Array.isArray(res?.files)
            ? res.files.length
            : 0,
      files: Array.isArray(res?.files) ? res.files : [],
      updatedLancamentos: typeof res?.updatedLancamentos === 'number' ? res.updatedLancamentos : 0,
      ignoredCount: typeof res?.ignoredCount === 'number' ? res.ignoredCount : 0,
      message: typeof res?.message === 'string' ? res.message : '',
    }
  } catch (err) {
    console.error('[lancamentosService] Erro ao exportar para o Mogo:', err)
    throw new Error('Não foi possível exportar para o Mogo')
  }
}

export interface PossibleDuplicatePayload {
  chave_acesso?: string | null
  documento?: string | null
  filial?: string | null
  valor?: number | null
  favorecido?: string | null
  vencimento?: string | null
  data?: string | null
}

export interface PossibleDuplicateMatch {
  id: string
  data: string
  documento?: string
  favorecidoNome?: string
  filial: string
  valor: number
}

/**
 * Busca possíveis duplicatas de um lançamento com base em:
 * 1) chave_acesso
 * 2) documento + filial + valor (+ favorecido) (+ data)
 * 3) manual sem doc/chave: favorecido + vencimento + filial + valor (+ data)
 * Ignora registros em exclusionIds (lote sendo editado).
 */
export async function findPossibleDuplicates(
  payload: PossibleDuplicatePayload,
  exclusionIds: string[] = [],
  cap = 3,
): Promise<PossibleDuplicateMatch[]> {
  try {
    const exclusionSet = new Set(exclusionIds.map((id) => String(id).trim()).filter(Boolean))
    const validChave =
      typeof payload.chave_acesso === 'string' && payload.chave_acesso.trim() !== ''
        ? payload.chave_acesso.trim()
        : null
    const validDoc =
      typeof payload.documento === 'string' && payload.documento.trim() !== ''
        ? payload.documento.trim()
        : null
    const validFavorecido =
      typeof payload.favorecido === 'string' && payload.favorecido.trim() !== ''
        ? payload.favorecido.trim()
        : null
    const validVencimento =
      typeof payload.vencimento === 'string' && payload.vencimento.trim() !== ''
        ? payload.vencimento.trim()
        : null
    const validData =
      typeof payload.data === 'string' && payload.data.trim() !== '' ? payload.data.trim() : null

    let filter = ''

    if (validChave) {
      filter = `chave_acesso = "${validChave.replace(/"/g, '\\"')}" && ativo = true`
    } else if (validDoc) {
      const clauses: string[] = ['ativo = true']
      clauses.push(`documento = "${validDoc.replace(/"/g, '\\"')}"`)

      if (payload.filial && payload.filial.trim() !== '') {
        clauses.push(`filial = "${payload.filial.trim().replace(/"/g, '\\"')}"`)
      }

      const numValor =
        typeof payload.valor === 'number' && !isNaN(payload.valor) ? payload.valor : 0
      clauses.push(`valor = ${numValor}`)

      if (validFavorecido) {
        clauses.push(`favorecido = "${validFavorecido.replace(/"/g, '\\"')}"`)
      }

      // O sufixo .999Z é obrigatório: o datetime gravado carrega milissegundos
      // ("2026-10-31 23:59:59.000Z" > "2026-10-31 23:59:59"), então um bound
      // final sem milissegundos excluiria registros do último segundo do dia
      // — mesmo raciocínio documentado em normalizeDateFilterBound.
      if (validData) {
        const dataPart = validData.slice(0, 10)
        if (/^\d{4}-\d{2}-\d{2}$/.test(dataPart)) {
          clauses.push(`data >= "${dataPart} 00:00:00"`)
          clauses.push(`data <= "${dataPart} 23:59:59.999Z"`)
        } else {
          clauses.push(`data = "${validData.replace(/"/g, '\\"')}"`)
        }
      }

      filter = clauses.join(' && ')
    } else if (validFavorecido && validVencimento) {
      const clauses: string[] = ['ativo = true']

      const numValor =
        typeof payload.valor === 'number' && !isNaN(payload.valor) ? payload.valor : 0
      clauses.push(`valor = ${numValor}`)

      if (payload.filial && payload.filial.trim() !== '') {
        clauses.push(`filial = "${payload.filial.trim().replace(/"/g, '\\"')}"`)
      }

      clauses.push(`favorecido = "${validFavorecido.replace(/"/g, '\\"')}"`)

      const datePart = validVencimento.slice(0, 10)
      if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
        clauses.push(`vencimento >= "${datePart} 00:00:00"`)
        clauses.push(`vencimento <= "${datePart} 23:59:59.999Z"`)
      } else {
        clauses.push(`vencimento = "${validVencimento.replace(/"/g, '\\"')}"`)
      }

      if (validData) {
        const dataPart = validData.slice(0, 10)
        if (/^\d{4}-\d{2}-\d{2}$/.test(dataPart)) {
          clauses.push(`data >= "${dataPart} 00:00:00"`)
          clauses.push(`data <= "${dataPart} 23:59:59.999Z"`)
        } else {
          clauses.push(`data = "${validData.replace(/"/g, '\\"')}"`)
        }
      }

      filter = clauses.join(' && ')
    } else {
      return []
    }

    const fetchLimit = Math.max(cap + exclusionSet.size, 10)
    const res = await pb.collection(COLLECTION).getList<RecordModel>(1, fetchLimit, {
      filter,
      sort: '-data',
      expand: 'favorecido',
      requestKey: null,
    })

    const matches: PossibleDuplicateMatch[] = []
    for (const item of res.items || []) {
      if (exclusionSet.has(item.id)) continue

      const r = item as Record<string, unknown>
      const expand = (item.expand || {}) as Record<string, unknown>
      const favExpand = expand.favorecido as
        | { id?: string; nome?: string; [key: string]: unknown }
        | undefined
      const favNome =
        typeof r.favorecido_nome === 'string' && r.favorecido_nome
          ? r.favorecido_nome
          : favExpand && typeof favExpand.nome === 'string'
            ? favExpand.nome
            : undefined

      const rawVal = typeof r.valor === 'number' ? r.valor : Number(r.valor || 0)

      matches.push({
        id: item.id,
        data: String(r.data || ''),
        documento: r.documento ? String(r.documento) : undefined,
        favorecidoNome: favNome ? String(favNome) : undefined,
        filial: String(r.filial || ''),
        valor: isNaN(rawVal) ? 0 : rawVal,
      })

      if (matches.length >= cap) break
    }

    return matches
  } catch (err) {
    console.error('[lancamentosService] Erro ao buscar possíveis duplicatas:', err)
    throw new Error('Não foi possível verificar duplicidades. Tente novamente.')
  }
}

/**
 * Para a recorrência de uma série contínua ("Sempre").
 * Fábio 08/11: Parar ENCERRA a série (encerrada_em = agora, ativo mantido true).
 * O histórico permanece ativo e no DRE; novas ocorrências deixam de ser geradas.
 * Nunca exclui nenhum registro.
 */
export async function pararRecorrencia(recorrenciaId: string): Promise<void> {
  const safeId = (recorrenciaId || '').trim()
  if (!safeId) {
    throw new Error('ID de recorrência inválido.')
  }

  try {
    const escapedId = safeId.replace(/"/g, '\\"')
    const records = await pb.collection(COLLECTION).getFullList<RecordModel>({
      filter: `recorrencia_id = "${escapedId}"`,
      fields: 'id',
      requestKey: null,
    })

    if (!records || records.length === 0) {
      return
    }

    const hoje = new Date().toISOString().replace('T', ' ').slice(0, 19) + '.000Z'
    // FIX Mulder 08/11: Promise.all sem throttle dá 429 em rajada (regra da casa);
    // falha é silenciosa dentro do Promise.all. Agora: lote de 5, erro propaga.
    for (let i = 0; i < records.length; i += 5) {
      const lote = records.slice(i, i + 5)
      await Promise.all(
        lote.map((r) =>
          pb
            .collection(COLLECTION)
            .update(r.id, { encerrada_em: hoje, ativo: true }, { requestKey: null }),
        ),
      )
    }

    invalidateSummaryCache()
  } catch (err) {
    console.error(`[lancamentosService] Erro ao parar recorrência ${safeId}:`, err)
    throw new Error('Não foi possível parar a recorrência')
  }
}

/**
 * Retoma uma série encerrada (encerrada_em): limpa a flag em todos os irmãos
 * (via endpoint reativar-serie) e volta a gerar ocorrências no próximo ciclo.
 */
export async function retomarRecorrencia(recorrenciaId: string): Promise<void> {
  const safeId = (recorrenciaId || '').trim()
  if (!safeId) {
    throw new Error('ID de recorrência inválido.')
  }

  try {
    await pb.send('/backend/v1/lancamentos/recorrencia/reativar-serie', {
      method: 'POST',
      body: { recorrencia_id: safeId },
    })
    invalidateSummaryCache()
  } catch (err) {
    console.error(`[lancamentosService] Erro ao retomar recorrência ${safeId}:`, err)
    throw new Error('Não foi possível retomar a recorrência')
  }
}
