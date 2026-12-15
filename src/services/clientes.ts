import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

/**
 * CRM — Clientes (Bloco 2).
 * Fonte de verdade: coleção `fornecedores` (multi-perfil) com isCliente=true.
 * Histórico de pedidos: coleção `vendas` (1 linha por pagamento; cliente = texto
 * do Mogo). O casamento cliente↔vendas é por nome normalizado (nome_norm).
 *
 * BUG DO TÍQUETE (10/10): 1 LINHA ≠ 1 PEDIDO — a linha "Desconto" do rel 58 é
 * metadado do abatimento (não é pedido nem receita) e pagamentos divididos
 * (par balcão, split de modalidade) são 1 pedido só. Stats contam PEDIDOS
 * distintos; o histórico mescla a linha Desconto no pedido pai.
 */

const COLLECTION = 'fornecedores'
const VENDAS = 'vendas'

export interface Cliente extends RecordModel {
  nome: string
  nome_norm: string
  telefone: string
  email: string
  isCliente: boolean
  isFornecedor: boolean
  isFuncionario: boolean
  tipo_favorecido: string
  tipo_pessoa: string
  ativo: boolean
  revisar: boolean
  origem_crm: string
  observacao: string
  created: string
  updated: string
}

export interface ClienteStats {
  qtd_pedidos: number
  total: number
  ultimo_pedido: string
  ticket_medio: number
}

export interface ClienteComStats extends Cliente {
  stats: ClienteStats
}

export interface ClienteListResult {
  records: ClienteComStats[]
  totalItems: number
  totalPages: number
}

function normalizeCliente(record: RecordModel | unknown): Cliente {
  const rec = (record || {}) as Record<string, unknown>
  const str = (v: unknown): string => (typeof v === 'string' ? v : v != null ? String(v) : '')
  return {
    id: String(rec.id || ''),
    collectionId: String(rec.collectionId || ''),
    collectionName: 'fornecedores',
    nome: str(rec.nome),
    nome_norm: str(rec.nome_norm),
    telefone: str(rec.telefone),
    email: str(rec.email),
    isCliente: rec.isCliente === true,
    isFornecedor: rec.isFornecedor === true,
    isFuncionario: rec.isFuncionario === true,
    tipo_favorecido: str(rec.tipo_favorecido),
    tipo_pessoa: str(rec.tipo_pessoa),
    ativo: rec.ativo !== false,
    revisar: rec.revisar === true,
    origem_crm: str(rec.origem_crm),
    observacao: str(rec.observacao),
    created: str(rec.created),
    updated: str(rec.updated),
  } as Cliente
}

/** Normalização igual à do hook clientes_ingest.js (NFKD, sem acento, upper). */
export function normalizaNome(s: string): string {
  let out = String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
  out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
  return out.replace(/\s+/g, ' ').trim()
}

/** Telefone cru (5511...) → formatado (11) 9XXXX-XXXX. */
export function formataTelefone(cru: string): string {
  const d = String(cru || '').replace(/\D/g, '')
  if (d.startsWith('55') && d.length >= 12) {
    const rest = d.slice(2)
    if (rest.length === 11) return `(${rest.slice(0, 2)}) ${rest.slice(2, 7)}-${rest.slice(7)}`
    if (rest.length === 10) return `(${rest.slice(0, 2)}) ${rest.slice(2, 6)}-${rest.slice(6)}`
  }
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return cru || ''
}

export interface ClienteFilters {
  search?: string
  filial?: 'Santo Disco' | 'Spazio' | 'BSide'
  apenasRevisar?: boolean
  comTelefone?: boolean
  page?: number
  perPage?: number
}

/**
 * Lista clientes (isCliente=true) com busca. Stats (qtd pedidos, total, último,
 * ticket médio) calculados da coleção vendas por nome normalizado — busca em
 * lote para a página inteira (1 query por página, não 1 por cliente).
 */
export async function listClientes(filters: ClienteFilters = {}): Promise<ClienteListResult> {
  const conds: string[] = ['isCliente = true']
  const bind: Record<string, unknown> = {}

  if (filters.apenasRevisar) conds.push('revisar = true')
  if (filters.comTelefone) conds.push("telefone != ''")
  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim()
    const esc = q.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    const nn = normalizaNome(q)
    // busca por nome (parcial) OU telefone (parcial)
    conds.push(
      `(nome ~ '${esc}' || telefone ~ '${esc}' || nome_norm ~ '${esc.replace(/ /g, '% ')}')`,
    )
    void nn
  }

  const page = filters.page ?? 1
  const perPage = filters.perPage ?? 50

  try {
    const list = await pb.collection(COLLECTION).getList<RecordModel>(page, perPage, {
      filter: conds.join(' && '),
      sort: '-updated',
    })

    const records = (list.items || []).map(normalizeCliente)

    // ---- stats em lote: 1 query de vendas por página de clientes
    const byNorm = new Map<string, Cliente>()
    for (const c of records) {
      const nn = c.nome_norm || normalizaNome(c.nome)
      if (nn) byNorm.set(nn, c)
    }
    if (byNorm.size > 0) {
      // cliente_norm não existe na coleção vendas — casamento é feito
      // client-side: puxa vendas do escopo e agrupa por nome normalizado.
      // Para manter 1 query: puxa só as colunas necessárias.
      const vendas = await pb.collection(VENDAS).getFullList<RecordModel>({
        fields: 'cliente,valor,data,modalidade,numero_pedido,hora',
        filter: pb.filter(
          filters.filial
            ? '(filial = {:f}) && (ativo = true || ativo = null)'
            : '(ativo = true || ativo = null)',
          filters.filial ? { f: filters.filial } : {},
        ),
        requestKey: null,
      })
      // 1 LINHA ≠ 1 PEDIDO: linha "Desconto" é metadado (excluída); pagamentos
      // divididos são 1 pedido — chave: np real; sintético → data+hora.
      const agg = new Map<string, { total: number; ultimo: string; pedidos: Set<string> }>()
      for (const v of vendas || []) {
        const nomeVenda = String(v.cliente || '').trim()
        if (!nomeVenda) continue
        if (String(v.modalidade || '') === 'Desconto') continue
        const nnV = normalizaNome(nomeVenda)
        const cli = byNorm.get(nnV)
        if (!cli) continue
        const np = String(v.numero_pedido || '')
        const dataV = String(v.data || '').slice(0, 10)
        const horaV = String(v.hora || '')
        const chavePedido =
          np && !np.startsWith('R58-') ? np : horaV ? `${dataV}|${horaV}` : `${dataV}|${np}`
        const cur = agg.get(nnV) || { total: 0, ultimo: '', pedidos: new Set<string>() }
        cur.total += Number(v.valor || 0)
        if (dataV && dataV > cur.ultimo) cur.ultimo = dataV
        cur.pedidos.add(chavePedido)
        agg.set(nnV, cur)
      }
      for (const [nn, s] of agg.entries()) {
        const cli = byNorm.get(nn)
        if (!cli) continue
        const qtd = s.pedidos.size
        ;(cli as ClienteComStats).stats = {
          qtd_pedidos: qtd,
          total: Math.round(s.total * 100) / 100,
          ultimo_pedido: s.ultimo,
          ticket_medio: qtd > 0 ? Math.round((s.total / qtd) * 100) / 100 : 0,
        }
      }
    }

    return {
      records: records as ClienteComStats[],
      totalItems: list.totalItems || 0,
      totalPages: list.totalPages || 0,
    }
  } catch (err) {
    console.error('Erro em listClientes:', err)
    return { records: [], totalItems: 0, totalPages: 0 }
  }
}

export interface VendaResumo {
  id: string
  data: string
  numero_pedido: string
  canal: string
  canal_detalhe: string
  modalidade: string
  valor: number
  desconto: number
  desconto_origem?: string
  display_id_ifood: string
}

/** Histórico de pedidos de UM cliente (por nome normalizado). */
export async function fetchHistoricoCliente(
  clienteNorm: string,
  filial?: string,
): Promise<VendaResumo[]> {
  try {
    const conds: string[] = []
    const bind: Record<string, unknown> = { cn: clienteNorm }
    // casamento client-side por nome normalizado (vendas.cliente é texto cru)
    if (filial) {
      bind.f = filial
      conds.push('filial = {:f}')
    }
    const vendas = await pb.collection(VENDAS).getFullList<RecordModel>({
      fields:
        'cliente,valor,desconto,desconto_origem,data,numero_pedido,canal,canal_detalhe,modalidade,display_id_ifood,filial',
      filter:
        conds.length > 0
          ? `${conds.join(' && ')} && (ativo = true || ativo = null)`
          : '(ativo = true || ativo = null)',
      requestKey: null,
    })
    // A linha "Desconto" do mesmo pedido é metadado — mescla no pedido pai:
    // desconto/origem vão pra linha do pedido; split de modalidade soma no
    // valor (1 pedido = valor total, modalidade mostra "+N" pagamentos).
    interface Crua extends VendaResumo {
      splits: number
    }
    const cruas: Crua[] = (vendas || [])
      .filter((v) => normalizaNome(String(v.cliente || '')) === clienteNorm)
      .map((v) => ({
        id: String(v.id),
        data: String(v.data || '').slice(0, 10),
        numero_pedido: String(v.numero_pedido || ''),
        canal: String(v.canal || ''),
        canal_detalhe: String(v.canal_detalhe || ''),
        modalidade: String(v.modalidade || ''),
        valor: Number(v.valor || 0),
        desconto: Number(v.desconto || 0),
        desconto_origem: v.desconto_origem ? String(v.desconto_origem) : undefined,
        display_id_ifood: String(v.display_id_ifood || ''),
        splits: 1,
      }))
    const porChave = new Map<string, Crua>()
    for (const v of cruas) {
      const chave =
        v.numero_pedido && !v.numero_pedido.startsWith('R58-')
          ? v.numero_pedido
          : `${v.data}|${v.modalidade}|${v.valor}`
      const pai = porChave.get(chave)
      if (pai && v.modalidade === 'Desconto') {
        pai.desconto_origem = pai.desconto_origem || v.desconto_origem
        if (!pai.desconto && v.valor) pai.desconto = v.valor
        continue
      }
      if (pai) {
        // split de modalidade do MESMO pedido: soma o valor, conta o split
        pai.valor += v.valor
        pai.splits += 1
        continue
      }
      porChave.set(chave, v)
    }
    return Array.from(porChave.values())
      .map((v) => {
        if (v.splits > 1) v.modalidade = `${v.modalidade} (+${v.splits - 1})`
        delete (v as Partial<Crua>).splits
        return v as VendaResumo
      })
      .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0))
  } catch (err) {
    console.error('Erro em fetchHistoricoCliente:', err)
    return []
  }
}

/** Total de clientes na base (para o header). */
export async function countClientes(): Promise<number> {
  try {
    const list = await pb.collection(COLLECTION).getList<RecordModel>(1, 1, {
      filter: 'isCliente = true',
      requestKey: null,
    })
    return list.totalItems || 0
  } catch (_) {
    return 0
  }
}

/** Contagem de clientes pendentes de revisão (badge). */
export async function countRevisar(): Promise<number> {
  try {
    const list = await pb.collection(COLLECTION).getList<RecordModel>(1, 1, {
      filter: 'isCliente = true && revisar = true',
      requestKey: null,
    })
    return list.totalItems || 0
  } catch (_) {
    return 0
  }
}

/** Resolve a fila de revisão: marca revisar=false. */
export async function resolverRevisao(id: string): Promise<void> {
  await pb.collection(COLLECTION).update(id, { revisar: false })
}

/* ===== Enriquecimento do histórico (coleção vendas_itens — Bloco 2.1) ===== */

export interface VendaItemDetalhe {
  id: string
  numero_pedido: string
  produto: string
  quantidade: number
  valor: number
  sabores: string
  grupo: string
  observacao: string
  entregador: string
  hora_entrega: string
  duracao_min: number | null
  origem: string
}

/**
 * Itens de UM pedido (pizzas/sabores, obs, entregador, duração) por
 * numero_pedido — fonte: coleção vendas_itens (rel 3/24 + 120 do Mogo).
 */
export async function fetchItensPedido(numeroPedido: string): Promise<VendaItemDetalhe[]> {
  if (!numeroPedido) return []
  try {
    const esc = numeroPedido.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
    const list = await pb.collection('vendas_itens').getFullList<RecordModel>({
      filter: `numero_pedido = '${esc}'`,
      sort: 'id',
      requestKey: null,
    })
    return (list || []).map((r) => ({
      id: String(r.id),
      numero_pedido: String(r.numero_pedido || ''),
      produto: String(r.produto || ''),
      quantidade: Number(r.quantidade || 0),
      valor: Number(r.valor || 0),
      sabores: String(r.sabores || ''),
      grupo: String(r.grupo || ''),
      observacao: String(r.observacao || ''),
      entregador: String(r.entregador || ''),
      hora_entrega: String(r.hora_entrega || ''),
      duracao_min:
        r.duracao_min === null || r.duracao_min === undefined ? null : Number(r.duracao_min),
      origem: String(r.origem || ''),
    }))
  } catch (err) {
    console.error('Erro em fetchItensPedido:', err)
    return []
  }
}
