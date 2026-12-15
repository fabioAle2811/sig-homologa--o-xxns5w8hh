import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

/**
 * Conciliação de Vendas (Nível 2) — service.
 * Coleção recebiveis (pull F360) × vendas (captura Mogo).
 * Match: cupom (1.0) / nsu / valor_hora (0.7) / manual — ver match_recebiveis.py.
 */

const RECEBIVEIS = 'recebiveis'

export interface Recebivel extends RecordModel {
  parcela_id_f360: string
  filial: string
  registro: string
  tipo: string
  adquirente: string
  bandeira: string
  modalidade: string
  nsu: string
  cod_autorizacao: string
  numero_pedido_pdv: string
  total_parcelas: number
  numero_parcela: string
  data_venda: string
  data_apresentacao: string
  vencimento: string
  liquidacao: string
  valor_bruto: number
  valor_liquido: number
  taxa: number
  pct_taxa_acordo: number
  pct_taxa_realizado: number
  conta_f360: string
  empresa_cnpj: string
  status_f360: string
  conciliada_com_extrato: boolean
  conciliada_com_pdv: boolean
  match_venda_id: string
  match_metodo: string
  match_score: number
  lote_id: string
}

export interface RecebivelVendaInfo {
  id: string
  data: string
  numero_pedido: string
  canal: string
  canal_detalhe: string
  modalidade: string
  valor: number
  desconto: number
  desconto_origem: string
  display_id_ifood: string
}

export interface RecebivelMatch extends Recebivel {
  venda?: RecebivelVendaInfo
}

export interface ConciliacaoVendasFilters {
  filial?: string
  dataDe?: string
  dataAte?: string
  matchEstado?: 'com' | 'sem' | 'ifood'
  page?: number
  perPage?: number
}

function normalizeRecebivel(record: RecordModel | unknown): Recebivel {
  const rec = (record || {}) as Record<string, unknown>
  const str = (v: unknown): string => (typeof v === 'string' ? v : v != null ? String(v) : '')
  const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v || 0))
  return {
    id: String(rec.id || ''),
    collectionId: String(rec.collectionId || ''),
    collectionName: 'recebiveis',
    parcela_id_f360: str(rec.parcela_id_f360),
    filial: str(rec.filial) || 'Sem filial',
    registro: str(rec.registro),
    tipo: str(rec.tipo),
    adquirente: str(rec.adquirente),
    bandeira: str(rec.bandeira),
    modalidade: str(rec.modalidade),
    nsu: str(rec.nsu),
    cod_autorizacao: str(rec.cod_autorizacao),
    numero_pedido_pdv: str(rec.numero_pedido_pdv),
    total_parcelas: num(rec.total_parcelas),
    numero_parcela: str(rec.numero_parcela),
    data_venda: str(rec.data_venda).slice(0, 10),
    data_apresentacao: str(rec.data_apresentacao).slice(0, 10),
    vencimento: str(rec.vencimento).slice(0, 10),
    liquidacao: str(rec.liquidacao).slice(0, 10),
    valor_bruto: num(rec.valor_bruto),
    valor_liquido: num(rec.valor_liquido),
    taxa: num(rec.taxa),
    pct_taxa_acordo: num(rec.pct_taxa_acordo),
    pct_taxa_realizado: num(rec.pct_taxa_realizado),
    conta_f360: str(rec.conta_f360),
    empresa_cnpj: str(rec.empresa_cnpj),
    status_f360: str(rec.status_f360),
    conciliada_com_extrato: rec.conciliada_com_extrato === true,
    conciliada_com_pdv: rec.conciliada_com_pdv === true,
    match_venda_id: str(rec.match_venda_id),
    match_metodo: str(rec.match_metodo),
    match_score: num(rec.match_score),
    lote_id: str(rec.lote_id),
  } as Recebivel
}

export async function listRecebiveis(
  filters: ConciliacaoVendasFilters = {},
): Promise<{ records: RecebivelMatch[]; totalItems: number; totalPages: number }> {
  const conds: string[] = []
  const bind: Record<string, unknown> = {}

  if (filters.filial) {
    bind.f = filters.filial
    conds.push('filial = {:f}')
  }
  if (filters.dataDe) {
    bind.de = filters.dataDe + ' 00:00:00'
    conds.push('data_venda >= {:de}')
  }
  if (filters.dataAte) {
    bind.ate = filters.dataAte + ' 23:59:59'
    conds.push('data_venda <= {:ate}')
  }
  if (filters.matchEstado === 'com') conds.push("match_metodo != ''")
  if (filters.matchEstado === 'sem') {
    conds.push("match_metodo = ''")
    conds.push("adquirente != 'IFood - API'")
  }
  if (filters.matchEstado === 'ifood') conds.push("adquirente = 'IFood - API'")

  const page = filters.page ?? 1
  const perPage = filters.perPage ?? 50

  try {
    const list = await pb.collection(RECEBIVEIS).getList<RecordModel>(page, perPage, {
      filter: pb.filter(conds.join(' && '), bind),
      sort: '-data_venda,-valor_liquido',
      requestKey: null,
    })

    const records = (list.items || []).map(normalizeRecebivel)

    // ---- enriquecimento: vendas casadas (1 query por página)
    const vendaIds = Array.from(new Set(records.map((r) => r.match_venda_id).filter(Boolean)))
    if (vendaIds.length > 0) {
      const orParts = vendaIds.map((_, i) => `id = {:v${i}}`)
      const vendas = await pb.collection('vendas').getFullList<RecordModel>({
        filter: pb.filter(
          `(${orParts.join(' || ')}) && (ativo = true || ativo = null)`,
          Object.fromEntries(vendaIds.map((v, i) => [`v${i}`, v])),
        ),
        fields:
          'numero_pedido,canal,canal_detalhe,modalidade,valor,desconto,desconto_origem,display_id_ifood,data',
        requestKey: null,
      })
      const byId = new Map((vendas || []).map((v) => [String(v.id), v]))
      for (const r of records) {
        if (!r.match_venda_id) continue
        const v = byId.get(r.match_venda_id)
        if (!v) continue
        r.venda = {
          id: String(v.id),
          data: String(v.data || '').slice(0, 10),
          numero_pedido: String(v.numero_pedido || ''),
          canal: String(v.canal || ''),
          canal_detalhe: String(v.canal_detalhe || ''),
          modalidade: String(v.modalidade || ''),
          valor: Number(v.valor || 0),
          desconto: Number(v.desconto || 0),
          desconto_origem: String(v.desconto_origem || ''),
          display_id_ifood: String(v.display_id_ifood || ''),
        }
      }
    }

    return {
      records: records as RecebivelMatch[],
      totalItems: list.totalItems || 0,
      totalPages: list.totalPages || 0,
    }
  } catch (err) {
    console.error('Erro em listRecebiveis:', err)
    return { records: [], totalItems: 0, totalPages: 0 }
  }
}

/** Resumo agregado do escopo filtrado (calendário Adquirente × Pendente). */
export interface ResumoDia {
  data: string
  adquirente_bruto: number
  adquirente_liquido: number
  pendente: number
}

export async function resumoPorDia(filters: ConciliacaoVendasFilters = {}): Promise<ResumoDia[]> {
  try {
    const all = await pb.collection(RECEBIVEIS).getFullList<RecordModel>({
      fields: 'data_venda,valor_bruto,valor_liquido,adquirente,match_metodo',
      filter: buildFilter(filters),
      requestKey: null,
    })
    const agg = new Map<string, ResumoDia>()
    for (const r of all || []) {
      const dia = String(r.data_venda || '').slice(0, 10)
      if (!dia) continue
      const cur = agg.get(dia) || {
        data: dia,
        adquirente_bruto: 0,
        adquirente_liquido: 0,
        pendente: 0,
      }
      cur.adquirente_bruto += Number(r.valor_bruto || 0)
      cur.adquirente_liquido += Number(r.valor_liquido || 0)
      if (!r.match_metodo) cur.pendente += 1
      agg.set(dia, cur)
    }
    return Array.from(agg.values()).sort((a, b) => (a.data < b.data ? -1 : 1))
  } catch (err) {
    console.error('Erro em resumoPorDia:', err)
    return []
  }
}

function buildFilter(filters: ConciliacaoVendasFilters): string {
  const conds: string[] = []
  const bind: Record<string, unknown> = {}
  if (filters.filial) {
    bind.f = filters.filial
    conds.push('filial = {:f}')
  }
  if (filters.dataDe) {
    bind.de = filters.dataDe + ' 00:00:00'
    conds.push('data_venda >= {:de}')
  }
  if (filters.dataAte) {
    bind.ate = filters.dataAte + ' 23:59:59'
    conds.push('data_venda <= {:ate}')
  }
  return conds.length ? pb.filter(conds.join(' && '), bind) : ''
}

/** Contadores por estado de match (badges do header). */
export async function contadoresMatch(
  filters: ConciliacaoVendasFilters = {},
): Promise<{ com: number; sem: number; ifood: number }> {
  try {
    const all = await pb.collection(RECEBIVEIS).getFullList<RecordModel>({
      fields: 'match_metodo,adquirente',
      filter: buildFilter(filters),
      requestKey: null,
    })
    let com = 0
    let sem = 0
    let ifood = 0
    for (const r of all || []) {
      const met = String(r.match_metodo || '')
      const isIfood = String(r.adquirente || '') === 'IFood - API'
      if (isIfood) ifood++
      else if (met) com++
      else sem++
    }
    return { com, sem, ifood }
  } catch (_) {
    return { com: 0, sem: 0, ifood: 0 }
  }
}

/** Match manual: liga recebível a uma venda (fila humana ❌/✅). */
export async function matchManual(recebivelId: string, vendaId: string): Promise<void> {
  await pb.collection(RECEBIVEIS).update(recebivelId, {
    match_venda_id: vendaId,
    match_metodo: 'manual',
    match_score: 1,
  })
}

/** Desfaz match (volta pra fila). */
export async function desmarcarMatch(recebivelId: string): Promise<void> {
  await pb.collection(RECEBIVEIS).update(recebivelId, {
    match_venda_id: '',
    match_metodo: '',
    match_score: 0,
  })
}

/** Venda de cartão p/ conciliação manual (painel esquerdo F360). */
export interface VendaParaConciliar {
  id: string
  data: string
  numero_pedido: string
  canal: string
  modalidade: string
  valor: number
  cliente: string
  hora: string
}

/**
 * Vendas de cartão do período SEM recebível casado (lado esquerdo do painel F360).
 * Só modalidades de rota 'cartoes' (Crédito à Vista, Débito, Vouchers, IFood Online) —
 * PIX/Dinheiro/Fiado não têm recebível de adquirente.
 */
export async function listVendasSemRecebivel(
  filters: Pick<ConciliacaoVendasFilters, 'filial' | 'dataDe' | 'dataAte'> = {},
): Promise<VendaParaConciliar[]> {
  const conds: string[] = ['(ativo = true || ativo = null)']
  const bind: Record<string, unknown> = {}
  if (filters.filial) {
    bind.f = filters.filial
    conds.push('filial = {:f}')
  }
  if (filters.dataDe) {
    bind.de = filters.dataDe + ' 00:00:00'
    conds.push('data >= {:de}')
  }
  if (filters.dataAte) {
    bind.ate = filters.dataAte + ' 23:59:59'
    conds.push('data <= {:ate}')
  }
  // modalidades de rota cartoes (as que geram recebível)
  const mods = ['Crédito à Vista', 'Débito', 'Vouchers', 'IFood Online']
  const modParts = mods.map((m, i) => `modalidade = {:m${i}}`)
  conds.push(`(${modParts.join(' || ')})`)
  mods.forEach((m, i) => {
    bind[`m${i}`] = m
  })

  try {
    const list = await pb.collection('vendas').getList<RecordModel>(1, 300, {
      filter: pb.filter(conds.join(' && '), bind),
      sort: '-data,-hora',
      fields: 'id,data,numero_pedido,canal,modalidade,valor,cliente,hora',
      requestKey: null,
    })
    const vendas = (list.items || []).map((v) => ({
      id: String(v.id),
      data: String(v.data || '').slice(0, 10),
      numero_pedido: String(v.numero_pedido || ''),
      canal: String(v.canal || ''),
      modalidade: String(v.modalidade || ''),
      valor: Number(v.valor || 0),
      cliente: String(v.cliente || ''),
      hora: String(v.hora || ''),
    })) as VendaParaConciliar[]

    // remove as que JÁ têm recebível casado (match_venda_id aponta p/ venda)
    const ids = vendas.map((v) => v.id)
    const casadas = new Set<string>()
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100)
      const orParts = chunk.map((_, j) => `match_venda_id = {:c${j}}`)
      const recs = await pb.collection(RECEBIVEIS).getFullList<RecordModel>({
        filter: pb.filter(
          `(${orParts.join(' || ')})`,
          Object.fromEntries(chunk.map((v, j) => [`c${j}`, v])),
        ),
        fields: 'match_venda_id',
        requestKey: null,
      })
      for (const r of recs || []) casadas.add(String(r.match_venda_id || ''))
    }
    return vendas.filter((v) => !casadas.has(v.id))
  } catch (err) {
    console.error('Erro em listVendasSemRecebivel:', err)
    return []
  }
}
