import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

/**
 * Camada Financial — famílias novas da API oficial iFood (v3.0).
 *
 * Espelha as coleções que os hooks de pull alimentam:
 *   ifood_fin_sales          — vendas (1 linha por pedido)
 *   ifood_fin_settlements    — repasses semanais (componentes)
 *   ifood_fin_anticipations  — antecipação de recebíveis
 *   ifood_fin_reconciliation — extrato/conciliação mensal (32 colunas)
 *
 * REGRA DE LEITURA (herdada do blueprint): lista vazia NÃO é zero financeiro.
 * Toda função devolve `totalItems`, e a tela diz "nenhum registro neste
 * recorte" em vez de "R$ 0,00" — ausência de título só é zero quando a
 * consulta rodou e o recorte é o certo.
 */

const S = 'ifood_fin_sales'
const ST = 'ifood_fin_settlements'
const AN = 'ifood_fin_anticipations'
const RE = 'ifood_fin_reconciliation'

const str = (v: unknown): string => (typeof v === 'string' ? v : v != null ? String(v) : '')
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v || 0)
  return Number.isFinite(n) ? n : 0
}

function fmtFilial(raw: unknown, branchMap?: Record<string, string> | Map<string, string>): string {
  const id = str(raw).trim()
  if (!id) return ''
  if (!branchMap) return id
  if (branchMap instanceof Map) {
    if (branchMap.has(id)) return branchMap.get(id) || id
    if (Array.from(branchMap.values()).includes(id)) return id
    return ''
  }
  if (Object.prototype.hasOwnProperty.call(branchMap, id)) return branchMap[id] || id
  if (Object.values(branchMap).includes(id)) return id
  return ''
}

/* ─────────────────────────────  SALES  ───────────────────────────── */

export interface IfoodFinSale extends RecordModel {
  sale_id: string
  short_id: string
  filial: string
  merchant_id: string
  status: string
  tipo: string
  categoria: string
  canal: string
  data_venda: string
  valor_cesta: number
  valor_entrega: number
  valor_taxa_servico: number
  valor_bruto: number
  beneficio_ifood: number
  beneficio_loja: number
  saldo_venda: number
  comissao: number
  taxa_transacao: number
  taxa_servico: number
  subsidio: number
  pgto_metodo: string
  pgto_tipo: string
  pgto_valor: number
  pgto_responsavel: string
  cobertura: string
  lote_id: string
  ativo: boolean
}

export function normalizeSale(
  record: RecordModel | unknown,
  branchMap?: Record<string, string> | Map<string, string>,
): IfoodFinSale {
  const r = (record || {}) as Record<string, unknown>
  return {
    ...(r as RecordModel),
    sale_id: str(r.sale_id),
    short_id: str(r.short_id),
    filial: fmtFilial(r.filial, branchMap),
    merchant_id: str(r.merchant_id),
    status: str(r.status),
    tipo: str(r.tipo),
    categoria: str(r.categoria),
    canal: str(r.canal),
    data_venda: str(r.data_venda).slice(0, 10),
    valor_cesta: num(r.valor_cesta),
    valor_entrega: num(r.valor_entrega),
    valor_taxa_servico: num(r.valor_taxa_servico),
    valor_bruto: num(r.valor_bruto),
    beneficio_ifood: num(r.beneficio_ifood),
    beneficio_loja: num(r.beneficio_loja),
    saldo_venda: num(r.saldo_venda),
    comissao: num(r.comissao),
    taxa_transacao: num(r.taxa_transacao),
    taxa_servico: num(r.taxa_servico),
    subsidio: num(r.subsidio),
    pgto_metodo: str(r.pgto_metodo),
    pgto_tipo: str(r.pgto_tipo),
    pgto_valor: num(r.pgto_valor),
    pgto_responsavel: str(r.pgto_responsavel),
    cobertura: str(r.cobertura),
    lote_id: str(r.lote_id),
    ativo: r.ativo !== false,
  } as IfoodFinSale
}

export async function listSales(
  opts: { page?: number; perPage?: number; de?: string; ate?: string } = {},
  branchMap?: Record<string, string> | Map<string, string>,
): Promise<{ records: IfoodFinSale[]; totalItems: number }> {
  const conds: string[] = ['ativo = true']
  const bind: Record<string, unknown> = {}
  if (opts.de) {
    bind.de = opts.de
    conds.push('data_venda >= {:de}')
  }
  if (opts.ate) {
    bind.ate = opts.ate
    conds.push('data_venda <= {:ate}')
  }
  try {
    const list = await pb.collection(S).getList<RecordModel>(opts.page ?? 1, opts.perPage ?? 50, {
      filter: pb.filter(conds.join(' && '), bind),
      sort: '-data_venda,-saldo_venda',
      requestKey: null,
    })
    return {
      records: (list.items || []).map((i) => normalizeSale(i, branchMap)),
      totalItems: list.totalItems || 0,
    }
  } catch (err) {
    console.error('[ifoodFinancial] listSales:', err)
    return { records: [], totalItems: 0 }
  }
}

/* ──────────────────────────  SETTLEMENTS  ────────────────────────── */

export interface IfoodFinSettlement extends RecordModel {
  settlement_key: string
  filial: string
  merchant_id: string
  item_id: string
  tipo: string
  e_repasse: boolean
  valor: number
  status: string
  transaction_id: string
  data_pagamento: string
  calculo_inicio: string
  calculo_fim: string
  banco: string
  banco_codigo: string
  agencia: string
  conta: string
  conta_digito: string
  documento: string
  repasse_id: string
  id_saldo: string
  balance_periodo: number
  lote_id: string
  ativo: boolean
}

export function normalizeSettlement(
  record: RecordModel | unknown,
  branchMap?: Record<string, string> | Map<string, string>,
): IfoodFinSettlement {
  const r = (record || {}) as Record<string, unknown>
  return {
    ...(r as RecordModel),
    settlement_key: str(r.settlement_key),
    filial: fmtFilial(r.filial, branchMap),
    merchant_id: str(r.merchant_id),
    item_id: str(r.item_id),
    tipo: str(r.tipo),
    e_repasse: r.e_repasse === true,
    valor: num(r.valor),
    status: str(r.status),
    transaction_id: str(r.transaction_id),
    data_pagamento: str(r.data_pagamento).slice(0, 10),
    calculo_inicio: str(r.calculo_inicio).slice(0, 10),
    calculo_fim: str(r.calculo_fim).slice(0, 10),
    banco: str(r.banco),
    banco_codigo: str(r.banco_codigo),
    agencia: str(r.agencia),
    conta: str(r.conta),
    conta_digito: str(r.conta_digito),
    documento: str(r.documento),
    repasse_id: str(r.repasse_id),
    id_saldo: str(r.id_saldo),
    balance_periodo: num(r.balance_periodo),
    lote_id: str(r.lote_id),
    ativo: r.ativo !== false,
  } as IfoodFinSettlement
}

export async function listSettlements(
  opts: { page?: number; perPage?: number; de?: string; ate?: string } = {},
  branchMap?: Record<string, string> | Map<string, string>,
): Promise<{ records: IfoodFinSettlement[]; totalItems: number }> {
  const conds: string[] = ['ativo = true']
  const bind: Record<string, unknown> = {}
  if (opts.de) {
    bind.de = opts.de
    conds.push('data_pagamento >= {:de}')
  }
  if (opts.ate) {
    bind.ate = opts.ate
    conds.push('data_pagamento <= {:ate}')
  }
  try {
    const list = await pb.collection(ST).getList<RecordModel>(opts.page ?? 1, opts.perPage ?? 50, {
      filter: pb.filter(conds.join(' && '), bind),
      sort: '-data_pagamento,-valor',
      requestKey: null,
    })
    return {
      records: (list.items || []).map((i) => normalizeSettlement(i, branchMap)),
      totalItems: list.totalItems || 0,
    }
  } catch (err) {
    console.error('[ifoodFinancial] listSettlements:', err)
    return { records: [], totalItems: 0 }
  }
}

/* ─────────────────────────  ANTICIPATIONS  ───────────────────────── */

export interface IfoodFinAnticipation extends RecordModel {
  anticipation_key: string
  filial: string
  merchant_id: string
  item_id: string
  tipo: string
  valor: number
  status: string
  transaction_id: string
  data_pagamento: string
  data_antecipada: string
  calculo_inicio: string
  calculo_fim: string
  taxa_antecipacao: number
  valor_bruto: number
  banco: string
  banco_codigo: string
  agencia: string
  conta: string
  documento: string
  cobertura: string
  ativo: boolean
}

export function normalizeAnticipation(
  record: RecordModel | unknown,
  branchMap?: Record<string, string> | Map<string, string>,
): IfoodFinAnticipation {
  const r = (record || {}) as Record<string, unknown>
  return {
    ...(r as RecordModel),
    anticipation_key: str(r.anticipation_key),
    filial: fmtFilial(r.filial, branchMap),
    merchant_id: str(r.merchant_id),
    item_id: str(r.item_id),
    tipo: str(r.tipo),
    valor: num(r.valor),
    status: str(r.status),
    transaction_id: str(r.transaction_id),
    data_pagamento: str(r.data_pagamento).slice(0, 10),
    data_antecipada: str(r.data_antecipada).slice(0, 10),
    calculo_inicio: str(r.calculo_inicio).slice(0, 10),
    calculo_fim: str(r.calculo_fim).slice(0, 10),
    taxa_antecipacao: num(r.taxa_antecipacao),
    valor_bruto: num(r.valor_bruto),
    banco: str(r.banco),
    banco_codigo: str(r.banco_codigo),
    agencia: str(r.agencia),
    conta: str(r.conta),
    documento: str(r.documento),
    cobertura: str(r.cobertura),
    ativo: r.ativo !== false,
  } as IfoodFinAnticipation
}

export async function listAnticipations(
  opts: { page?: number; perPage?: number } = {},
  branchMap?: Record<string, string> | Map<string, string>,
): Promise<{ records: IfoodFinAnticipation[]; totalItems: number }> {
  try {
    const list = await pb.collection(AN).getList<RecordModel>(opts.page ?? 1, opts.perPage ?? 50, {
      filter: 'ativo = true',
      sort: '-data_pagamento',
      requestKey: null,
    })
    return {
      records: (list.items || []).map((i) => normalizeAnticipation(i, branchMap)),
      totalItems: list.totalItems || 0,
    }
  } catch (err) {
    console.error('[ifoodFinancial] listAnticipations:', err)
    return { records: [], totalItems: 0 }
  }
}

/* ────────────────────────  RECONCILIATION  ──────────────────────── */

export interface IfoodFinRecon extends RecordModel {
  competencia: string
  filial: string
  merchant_id: string
  data_fato_gerador: string
  fato_gerador: string
  tipo_lancamento: string
  descricao_lancamento: string
  valor: number
  base_calculo: number
  percentual_taxa: number
  pedido_ifood: string
  pedido_curto: string
  impacto_no_repasse: string
  data_repasse_esperada: string
  data_faturamento: string
  cnpj: string
  titulo: string
  id_saldo: string
  responsavel_transacao: string
  canal_vendas: string
  arquivo_hash: string
  ativo: boolean
}

export function normalizeRecon(
  record: RecordModel | unknown,
  branchMap?: Record<string, string> | Map<string, string>,
): IfoodFinRecon {
  const r = (record || {}) as Record<string, unknown>
  return {
    ...(r as RecordModel),
    competencia: str(r.competencia),
    filial: fmtFilial(r.filial, branchMap),
    merchant_id: str(r.merchant_id),
    data_fato_gerador: str(r.data_fato_gerador),
    fato_gerador: str(r.fato_gerador),
    tipo_lancamento: str(r.tipo_lancamento),
    descricao_lancamento: str(r.descricao_lancamento),
    valor: num(r.valor),
    base_calculo: num(r.base_calculo),
    percentual_taxa: num(r.percentual_taxa),
    pedido_ifood: str(r.pedido_ifood),
    pedido_curto: str(r.pedido_curto),
    impacto_no_repasse: str(r.impacto_no_repasse).toUpperCase(),
    data_repasse_esperada: str(r.data_repasse_esperada).slice(0, 10),
    data_faturamento: str(r.data_faturamento),
    cnpj: str(r.cnpj),
    titulo: str(r.titulo),
    id_saldo: str(r.id_saldo),
    responsavel_transacao: str(r.responsavel_transacao),
    canal_vendas: str(r.canal_vendas),
    arquivo_hash: str(r.arquivo_hash),
    ativo: r.ativo !== false,
  } as IfoodFinRecon
}

export interface ReconResumo {
  total: number
  sim: number
  nao: number
  indeterminado: number
  pedidos: number
  semPedido: number
  competencias: string[]
}

export async function listRecon(
  opts: {
    page?: number
    perPage?: number
    competencia?: string
    impacto?: string
    busca?: string
  } = {},
  branchMap?: Record<string, string> | Map<string, string>,
): Promise<{ records: IfoodFinRecon[]; totalItems: number }> {
  const conds: string[] = ['ativo = true']
  const bind: Record<string, unknown> = {}
  if (opts.competencia) {
    bind.c = opts.competencia
    conds.push('competencia = {:c}')
  }
  if (opts.impacto) {
    bind.i = opts.impacto
    conds.push('impacto_no_repasse = {:i}')
  }
  if (opts.busca) {
    bind.b = '%' + opts.busca.toLowerCase() + '%'
    conds.push(
      '(descricao_lancamento ~ {:b} || fato_gerador ~ {:b} || pedido_curto ~ {:b} || titulo ~ {:b})',
    )
  }
  try {
    const list = await pb.collection(RE).getList<RecordModel>(opts.page ?? 1, opts.perPage ?? 50, {
      filter: pb.filter(conds.join(' && '), bind),
      sort: '-data_fato_gerador,-valor',
      requestKey: null,
    })
    return {
      records: (list.items || []).map((i) => normalizeRecon(i, branchMap)),
      totalItems: list.totalItems || 0,
    }
  } catch (err) {
    console.error('[ifoodFinancial] listRecon:', err)
    return { records: [], totalItems: 0 }
  }
}

/**
 * Resumo da conciliação: soma por impacto + pedidos distintos.
 * ATENÇÃO: só `valor` é somável — `valor_transacao` se repete em várias
 * linhas e somá-lo duplica o repasse (armadilha do blueprint).
 */
export async function resumoRecon(competencia?: string): Promise<ReconResumo> {
  const conds: string[] = ['ativo = true']
  const bind: Record<string, unknown> = {}
  if (competencia) {
    bind.c = competencia
    conds.push('competencia = {:c}')
  }
  try {
    const all = await pb.collection(RE).getFullList<RecordModel>({
      fields: 'valor,impacto_no_repasse,pedido_ifood,competencia',
      filter: pb.filter(conds.join(' && '), bind),
      requestKey: null,
    })
    let sim = 0
    let nao = 0
    let ind = 0
    const pedidos = new Set<string>()
    const comps = new Set<string>()
    let semPedido = 0
    for (const r of all || []) {
      const v = num(r.valor)
      const imp = str(r.impacto_no_repasse).toUpperCase()
      if (imp === 'SIM') sim += v
      else if (imp === 'NAO') nao += v
      else ind += v
      const p = str(r.pedido_ifood).trim()
      if (p) pedidos.add(p)
      else semPedido++
      const c = str(r.competencia).trim()
      if (c) comps.add(c)
    }
    return {
      total: sim + nao + ind,
      sim,
      nao,
      indeterminado: ind,
      pedidos: pedidos.size,
      semPedido,
      competencias: Array.from(comps).sort().reverse(),
    }
  } catch (err) {
    console.error('[ifoodFinancial] resumoRecon:', err)
    return {
      total: 0,
      sim: 0,
      nao: 0,
      indeterminado: 0,
      pedidos: 0,
      semPedido: 0,
      competencias: [],
    }
  }
}

/* ───────────────────────────  PULLS  ─────────────────────────── */

export async function dispararPullSales(): Promise<Record<string, unknown>> {
  return pb.send('/backend/v1/ifood/financial-sales-pull', { method: 'POST', body: {} })
}

export async function dispararPullSettlements(de?: string, ate?: string) {
  return pb.send('/backend/v1/ifood/financial-settlements-pull', {
    method: 'POST',
    body: { inicio: de, fim: ate },
  })
}

export async function dispararPullAnticipations(inicio?: string, fim?: string) {
  return pb.send('/backend/v1/ifood/financial-anticipations-pull', {
    method: 'POST',
    body: { inicio, fim },
  })
}

export async function dispararPullRecon(competencia: string, onDemand = false) {
  return pb.send('/backend/v1/ifood/financial-reconciliation-pull', {
    method: 'POST',
    body: { competencia, on_demand: onDemand },
  })
}

/* ────────────────────────────  CSV  ──────────────────────────── */

export function exportReconCsv(rows: IfoodFinRecon[], filename = 'ifood-conciliacao.csv'): void {
  const header = [
    'competencia',
    'data_fato_gerador',
    'fato_gerador',
    'tipo_lancamento',
    'descricao_lancamento',
    'valor',
    'base_calculo',
    'percentual_taxa',
    'pedido_associado_ifood',
    'pedido_associado_ifood_curto',
    'impacto_no_repasse',
    'data_repasse_esperada',
    'cnpj',
    'titulo',
    'id_saldo',
    'canal_vendas',
    'responsavel_transacao',
  ]
  const lines = [header.join(';')]
  for (const r of rows) {
    lines.push(
      [
        r.competencia,
        r.data_fato_gerador,
        r.fato_gerador,
        r.tipo_lancamento,
        r.descricao_lancamento,
        r.valor.toFixed(2).replace('.', ','),
        r.base_calculo ? r.base_calculo.toFixed(2).replace('.', ',') : '',
        r.percentual_taxa ? r.percentual_taxa.toFixed(2).replace('.', ',') : '',
        r.pedido_ifood,
        r.pedido_curto,
        r.impacto_no_repasse,
        r.data_repasse_esperada,
        r.cnpj,
        r.titulo,
        r.id_saldo,
        r.canal_vendas,
        r.responsavel_transacao,
      ]
        .map((v) => String(v ?? '').replace(/;/g, ','))
        .join(';'),
    )
  }
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}
