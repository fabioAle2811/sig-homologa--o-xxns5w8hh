import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

/**
 * Camada Financial — API oficial iFood (módulo Financial /financial/v3.0).
 *
 * Service de leitura: lista eventos financeiros (espelho do CSV da conta
 * iFood) + settlements (repasses semanais). Escrita é feita pelo hook
 * ifood_financial_pull.js (pull server-side com token OAuth cached).
 *
 * Homologação iFood (critérios "User presentation"):
 *  - exibição clara de vendas, comissões e taxas → tabela c/ filtros
 *  - datas de liquidação/repasse precisas → payment_date por evento
 *  - exportação CSV → exportCsv()
 *  - indicador de atualização → lote_id (data do último pull)
 */

const COLLECTION = 'ifood_fin_events'

export interface IfoodFinEvent extends RecordModel {
  evento_id: string
  merchant_id: string
  filial: string
  direcao: 'CREDIT' | 'DEBIT'
  amount: number
  category_id: string
  category_name: string
  description: string
  created_at_event: string
  payment_date: string
  competencia: string
  order_id: string
  impacto_repasse: string
  bruto: Record<string, unknown> | null
  lote_id: string
  conciliado: boolean
  ativo: boolean
}

export interface FinEventFilters {
  filial?: string
  dataDe?: string
  dataAte?: string
  direcao?: 'CREDIT' | 'DEBIT'
  impacto?: string
  busca?: string
  page?: number
  perPage?: number
}

export function normalizeEvent(
  record: RecordModel | unknown,
  branchMap?: Record<string, string> | Map<string, string>,
): IfoodFinEvent {
  const rec = (record || {}) as Record<string, unknown>
  const str = (v: unknown): string => (typeof v === 'string' ? v : v != null ? String(v) : '')
  const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v || 0))
  const dir = str(rec.direcao).toUpperCase()

  const rawFilial = str(rec.filial).trim()
  let filialNome = ''

  if (rawFilial) {
    if (branchMap) {
      if (branchMap instanceof Map) {
        if (branchMap.has(rawFilial)) {
          filialNome = branchMap.get(rawFilial) || ''
        } else {
          const knownNames = Array.from(branchMap.values())
          if (knownNames.includes(rawFilial)) {
            filialNome = rawFilial
          }
        }
      } else {
        if (Object.prototype.hasOwnProperty.call(branchMap, rawFilial)) {
          filialNome = branchMap[rawFilial] || ''
        } else {
          const knownNames = Object.values(branchMap)
          if (knownNames.includes(rawFilial)) {
            filialNome = rawFilial
          }
        }
      }
    }
  }

  return {
    id: String(rec.id || ''),
    collectionId: String(rec.collectionId || ''),
    collectionName: COLLECTION,
    evento_id: str(rec.evento_id),
    merchant_id: str(rec.merchant_id),
    filial: filialNome,
    direcao: (dir === 'DEBIT' ? 'DEBIT' : 'CREDIT') as IfoodFinEvent['direcao'],
    amount: num(rec.amount),
    category_id: str(rec.category_id),
    category_name: str(rec.category_name),
    description: str(rec.description),
    created_at_event: str(rec.created_at_event),
    payment_date: str(rec.payment_date).slice(0, 10),
    competencia: str(rec.competencia),
    order_id: str(rec.order_id),
    impacto_repasse: str(rec.impacto_repasse),
    bruto: (rec.bruto as Record<string, unknown>) || null,
    lote_id: str(rec.lote_id),
    conciliado: rec.conciliado === true,
    ativo: rec.ativo !== false,
  } as IfoodFinEvent
}

function buildFilter(filters: FinEventFilters): string {
  const conds: string[] = ['(ativo = true || ativo = null)']
  const bind: Record<string, unknown> = {}
  if (filters.filial) {
    bind.f = filters.filial
    conds.push('filial = {:f}')
  }
  if (filters.dataDe) {
    bind.de = filters.dataDe
    conds.push('created_at_event >= {:de}')
  }
  if (filters.dataAte) {
    bind.ate = filters.dataAte
    conds.push('created_at_event <= {:ate}')
  }
  if (filters.direcao) {
    bind.dir = filters.direcao
    conds.push('direcao = {:dir}')
  }
  // homologação iFood: filtro impacto_no_repasse (critério oficial)
  if (filters.impacto) {
    bind.imp = filters.impacto
    conds.push('impacto_repasse = {:imp}')
  }
  if (filters.busca) {
    bind.b = '%' + filters.busca.toLowerCase() + '%'
    conds.push('(description ~ {:b} || category_name ~ {:b} || order_id ~ {:b})')
  }
  return conds.length ? pb.filter(conds.join(' && '), bind) : ''
}

export async function listFinEvents(
  filters: FinEventFilters = {},
  branchMap?: Record<string, string> | Map<string, string>,
): Promise<{ records: IfoodFinEvent[]; totalItems: number; totalPages: number }> {
  const page = filters.page ?? 1
  const perPage = filters.perPage ?? 75
  try {
    const list = await pb.collection(COLLECTION).getList<RecordModel>(page, perPage, {
      filter: buildFilter(filters),
      sort: '-created_at_event,-amount',
      requestKey: null,
    })
    return {
      records: (list.items || []).map((item) => normalizeEvent(item, branchMap)),
      totalItems: list.totalItems || 0,
      totalPages: list.totalPages || 0,
    }
  } catch (err) {
    console.error('Erro em listFinEvents:', err)
    throw new Error('Não foi possível carregar os eventos financeiros.')
  }
}

/** Resumo por dia (gráfico de caixa da API: créditos − débitos). */
export interface ResumoFinDia {
  data: string
  creditos: number
  debitos: number
  saldo: number
}

export async function resumoFinPorDia(filters: FinEventFilters = {}): Promise<ResumoFinDia[]> {
  try {
    const all = await pb.collection(COLLECTION).getFullList<RecordModel>({
      fields: 'created_at_event,direcao,amount',
      filter: buildFilter(filters),
      requestKey: null,
    })
    const agg = new Map<string, ResumoFinDia>()
    for (const r of all || []) {
      const dia = String(r.created_at_event || '').slice(0, 10)
      if (!dia) continue
      const cur = agg.get(dia) || { data: dia, creditos: 0, debitos: 0, saldo: 0 }
      const amt = Number(r.amount || 0)
      if (String(r.direcao) === 'CREDIT') cur.creditos += amt
      else cur.debitos += amt
      agg.set(dia, cur)
    }
    const out = Array.from(agg.values())
    for (const r of out) r.saldo = r.creditos - r.debitos
    return out.sort((a, b) => (a.data < b.data ? -1 : 1))
  } catch (err) {
    console.error('Erro em resumoFinPorDia:', err)
    return []
  }
}

/** Totais do escopo (cards do header). */
export async function totaisFin(
  filters: FinEventFilters = {},
): Promise<{ creditos: number; debitos: number; saldo: number; total: number }> {
  try {
    const all = await pb.collection(COLLECTION).getFullList<RecordModel>({
      fields: 'direcao,amount',
      filter: buildFilter(filters),
      requestKey: null,
    })
    let creditos = 0
    let debitos = 0
    for (const r of all || []) {
      if (String(r.direcao) === 'CREDIT') creditos += Number(r.amount || 0)
      else debitos += Number(r.amount || 0)
    }
    return { creditos, debitos, saldo: creditos - debitos, total: all?.length || 0 }
  } catch (_) {
    return { creditos: 0, debitos: 0, saldo: 0, total: 0 }
  }
}

/** Dispara o pull server-side (rota do hook, autenticada pelo usuário). */
export async function dispararPull(opts: { dias?: number } = {}): Promise<Record<string, unknown>> {
  return pb.send('/backend/v1/ifood/financial-pull', {
    method: 'POST',
    body: { dias: opts.dias ?? 7, gatilho: 'manual' },
  })
}

/** Exporta os eventos do escopo filtrado p/ CSV (critério de homologação). */
export function exportCsv(events: IfoodFinEvent[], filename = 'ifood-financial.csv'): void {
  const header = [
    'evento_id',
    'filial',
    'direcao',
    'amount',
    'category_name',
    'description',
    'created_at_event',
    'payment_date',
    'competencia',
    'order_id',
    'impacto_repasse',
  ]
  const lines = [header.join(';')]
  for (const ev of events) {
    lines.push(
      [
        ev.evento_id,
        ev.filial,
        ev.direcao,
        ev.amount.toFixed(2).replace('.', ','),
        ev.category_name,
        ev.description,
        ev.created_at_event,
        ev.payment_date,
        ev.competencia,
        ev.order_id,
        ev.impacto_repasse,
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
