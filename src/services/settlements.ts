import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

/**
 * PAYMENT BATCH — a liquidação agrupada.
 *
 * Um pagamento no banco quita N títulos: o Aldo Rosa pagou R$ 905,00 num PIX
 * só e isso quitou 3 títulos (181 + 543 + 181). O `liquidacao_id` já agrupava;
 * o que faltava era o CABEÇALHO — data, conta, valor, status e a conferência.
 *
 * Este é o objeto que o mercado chama de payment batch (SAP) / payment run
 * (NetSuite): o banco vê o PAGAMENTO, não o título.
 *
 * REGRA DE LEITURA: lista vazia NÃO é zero financeiro. Toda função devolve
 * `totalItems` e a tela diz "nenhum registro neste recorte".
 */

const ST = 'settlements'
const IT = 'settlement_itens'

const str = (v: unknown): string => (typeof v === 'string' ? v : v != null ? String(v) : '')
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v || 0)
  return Number.isFinite(n) ? n : 0
}
const dt = (v: unknown): string => str(v).slice(0, 10)

export interface Settlement extends RecordModel {
  liquidacao_id: string
  tipo: string
  modo: string
  status: string
  referencia: string
  data_compensacao: string
  data_pagamento: string
  valor_bruto_pagamentos: number
  valor_bruto_recebimentos: number
  valor_liquido: number
  valor_pago: number
  qtd_titulos: number
  moeda: string
  conta_pagamento: string
  filial: string
  favorecido: string
  movimentos: string[]
  observacao: string
  expand?: Record<string, unknown>
}

export interface SettlementItem extends RecordModel {
  settlement: string
  lancamento: string
  posicao: string
  valor_bruto: number
  conciliado: boolean
  movimento_id: string
  observacao: string
  expand?: Record<string, unknown>
}

function normalizeSettlement(record: RecordModel | unknown): Settlement {
  const r = (record || {}) as Record<string, unknown>
  return {
    ...(r as RecordModel),
    liquidacao_id: str(r.liquidacao_id),
    tipo: str(r.tipo),
    modo: str(r.modo),
    status: str(r.status),
    referencia: str(r.referencia),
    data_compensacao: dt(r.data_compensacao),
    data_pagamento: dt(r.data_pagamento),
    valor_bruto_pagamentos: num(r.valor_bruto_pagamentos),
    valor_bruto_recebimentos: num(r.valor_bruto_recebimentos),
    valor_liquido: num(r.valor_liquido),
    valor_pago: num(r.valor_pago),
    qtd_titulos: num(r.qtd_titulos),
    moeda: str(r.moeda) || 'BRL',
    conta_pagamento: str(r.conta_pagamento),
    filial: str(r.filial),
    favorecido: str(r.favorecido),
    movimentos: Array.isArray(r.movimentos) ? (r.movimentos as string[]) : [],
    observacao: str(r.observacao),
  }
}

function normalizeItem(record: RecordModel | unknown): SettlementItem {
  const r = (record || {}) as Record<string, unknown>
  return {
    ...(r as RecordModel),
    settlement: str(r.settlement),
    lancamento: str(r.lancamento),
    posicao: str(r.posicao),
    valor_bruto: num(r.valor_bruto),
    conciliado: r.conciliado === true,
    movimento_id: str(r.movimento_id),
    observacao: str(r.observacao),
  }
}

/**
 * Lista os pagamentos (payment batches).
 * Os nettings ficam fora por padrão: nesta tela o assunto é pagamento.
 */
export async function listSettlements(
  opts: {
    page?: number
    perPage?: number
    de?: string
    ate?: string
    status?: string
    filial?: string
    tipo?: string
    incluirNetting?: boolean
  } = {},
): Promise<{ records: Settlement[]; totalItems: number }> {
  const conds: string[] = []
  const bind: Record<string, unknown> = {}

  const tipo = opts.tipo ?? 'Pagamento'
  if (tipo === 'Pagamento') {
    // Pagamento + Liquidacao: os dois são liquidação de títulos.
    conds.push("(tipo = 'Pagamento' || tipo = 'Liquidacao')")
  } else if (tipo) {
    bind.tipo = tipo
    conds.push('tipo = {:tipo}')
  }

  if (opts.de) {
    bind.de = opts.de + ' 00:00:00.000Z'
    conds.push('data_compensacao >= {:de}')
  }
  if (opts.ate) {
    bind.ate = opts.ate + ' 23:59:59.999Z'
    conds.push('data_compensacao <= {:ate}')
  }
  if (opts.status) {
    bind.status = opts.status
    conds.push('status = {:status}')
  }
  if (opts.filial) {
    bind.filial = opts.filial
    conds.push('filial = {:filial}')
  }

  if (!opts.incluirNetting && tipo === 'Pagamento') {
    conds.push("liquidacao_id != ''")
  }

  try {
    const list = await pb.collection(ST).getList<RecordModel>(opts.page ?? 1, opts.perPage ?? 50, {
      filter: conds.length ? pb.filter(conds.join(' && '), bind) : '',
      sort: '-data_compensacao,-created',
      expand: 'conta_pagamento,filial,favorecido',
      requestKey: null,
    })
    return {
      records: (list.items || []).map(normalizeSettlement),
      totalItems: list.totalItems || 0,
    }
  } catch (err) {
    console.error('[settlements] listSettlements:', err)
    return { records: [], totalItems: 0 }
  }
}

/** Os títulos (obrigações) de um pagamento. */
export async function listItems(settlementId: string): Promise<SettlementItem[]> {
  try {
    const list = await pb.collection(IT).getFullList<RecordModel>({
      filter: pb.filter('settlement = {:sid}', { sid: settlementId }),
      sort: 'valor_bruto',
      expand: 'lancamento',
      requestKey: null,
    })
    return (list || []).map(normalizeItem)
  } catch (err) {
    console.error('[settlements] listItems:', err)
    return []
  }
}

/** Totais do recorte — para os cards do topo. */
export function totais(records: Settlement[]) {
  let pago = 0
  let titulos = 0
  let semConciliar = 0
  for (const r of records) {
    pago += r.valor_pago || r.valor_liquido
    titulos += r.qtd_titulos
    if (r.status !== 'Reconciliado') semConciliar++
  }
  return { pago, titulos, semConciliar, pagamentos: records.length }
}

/**
 * Concilia o pagamento inteiro contra o movimento do extrato.
 * A rota expande para todos os filhos: o extrato fecha o PAGAMENTO, não o título.
 */
export async function conciliarBatch(
  settlementId: string,
  movimentoId: string,
): Promise<{ ok: boolean; message: string; lancamentos?: string[] }> {
  try {
    const res = await pb.send<{
      success?: boolean
      message?: string
      data?: { lancamentos_ids?: string[] }
    }>('/backend/v1/conciliar-movimento', {
      method: 'POST',
      body: {
        action: 'conciliar',
        movimento_id: movimentoId,
        lancamentos_ids: [],
        conciliado_via: 'manual',
        conciliado_por: 'payment batch ' + settlementId,
      },
      requestKey: null,
    })
    const ids = res?.data?.lancamentos_ids || []
    return { ok: true, message: res?.message || 'Conciliado.', lancamentos: ids }
  } catch (err) {
    const e = err as { response?: { message?: string }; message?: string }
    const msg = e?.response?.message || e?.message || 'Não foi possível conciliar.'
    return { ok: false, message: msg }
  }
}

/** Movimentos de extrato candidatos: mesma conta, mesmo valor, janela de ±5 dias. */
export async function movimentosCandidatos(
  contaId: string,
  valor: number,
  dataRef: string,
): Promise<Array<{ id: string; data: string; valor: number; tipo: string; descricao: string }>> {
  if (!contaId || !valor) return []
  const alvo = Math.abs(valor)
  try {
    const base = dataRef ? new Date(dataRef + 'T00:00:00') : new Date()
    const de = new Date(base.getTime() - 5 * 86400000).toISOString().slice(0, 10)
    const ate = new Date(base.getTime() + 5 * 86400000).toISOString().slice(0, 10)
    const list = await pb.collection('movimentos_extrato').getFullList<RecordModel>({
      filter: pb.filter(
        'conta = {:conta} && data >= {:de} && data <= {:ate} && (conciliado_com = "" || conciliado_com = null)',
        { conta: contaId, de: de + ' 00:00:00.000Z', ate: ate + ' 23:59:59.999Z' },
      ),
      sort: 'data',
      requestKey: null,
    })
    return (list || [])
      .map((m) => ({
        id: m.id,
        data: dt(m.data),
        valor: num(m.valor),
        tipo: str(m.tipo),
        descricao: str(m.descricao),
      }))
      .filter((m) => Math.abs(Math.abs(m.valor) - alvo) <= 0.01)
  } catch (err) {
    console.error('[settlements] movimentosCandidatos:', err)
    return []
  }
}

/** CSV do recorte — mesma régua dos cards. */
export function exportCsv(records: Settlement[]): string {
  const cab = [
    'Data',
    'Favorecido',
    'Filial',
    'Conta',
    'Titulos',
    'Valor pago',
    'Status',
    'Liquidacao',
    'Referencia',
  ]
  const linhas = records.map((r) =>
    [
      r.data_pagamento || r.data_compensacao,
      nomeExpandido(r, 'favorecido'),
      nomeExpandido(r, 'filial'),
      nomeExpandido(r, 'conta_pagamento'),
      String(r.qtd_titulos),
      (r.valor_pago || r.valor_liquido).toFixed(2).replace('.', ','),
      r.status,
      r.liquidacao_id,
      r.referencia,
    ]
      .map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`)
      .join(';'),
  )
  return [cab.join(';'), ...linhas].join('\n')
}

/** Nome legível de uma relação expandida. */
export function nomeExpandido(r: Settlement | SettlementItem, campo: string): string {
  const ex = (r.expand || {}) as Record<string, unknown>
  const obj = ex[campo] as Record<string, unknown> | undefined
  if (!obj) return ''
  return str(obj.nome) || str(obj.descricao) || str(obj.title) || ''
}
