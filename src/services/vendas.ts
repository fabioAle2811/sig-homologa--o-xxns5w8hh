import pb from '@/lib/pocketbase/client'
import { invalidateSummaryCache } from './lancamentos'
import type { RecordModel } from 'pocketbase'

const COLLECTION = 'vendas'

export type VendaFilial = 'Santo Disco' | 'Spazio' | 'BSide' | (string & {})
export type VendaCanal = 'Mesa' | 'Balcão' | 'Delivery' | 'Comanda'
export type VendaTipoOperacao = 'Venda' | 'Outras Receitas'
export type VendaDescontoOrigem = 'IFood' | 'Estabelecimento'

export interface Venda {
  id: string
  filial: VendaFilial
  data: string
  numero_pedido: string
  id_ped: string
  canal: VendaCanal
  canal_detalhe: string
  origem_pedido: number
  modalidade: string
  tipo_operacao: VendaTipoOperacao
  valor: number
  desconto: number
  /** parcela do desconto custeada pelo iFood (subsídio — rel de pedidos) */
  desconto_ifood: number
  /** parcela do desconto custeada pela loja (despesa de promoção) */
  desconto_loja: number
  desconto_origem?: VendaDescontoOrigem
  cliente: string
  bandeira: string
  funcionario: string
  turno: string
  caixa: string
  display_id_ifood: string
  id_ifood: string
  hora: string
  ativo: boolean
  motivo_exclusao: string
  lote_id: string
  validado: boolean
  observacao: string
  created: string
  updated: string
}

export interface VendaFilters {
  filial?: VendaFilial | VendaFilial[] | string[]
  dataDe?: string
  dataAte?: string
  canal?: VendaCanal | VendaCanal[] | string[]
  modalidade?: string | string[]
  validado?: boolean
  /** padrão: só ativas; false = só inativas; undefined = todas (lixeira) */
  incluir_inativas?: boolean
  cliente?: string
  desconto_origem?: VendaDescontoOrigem
  numero_pedido?: string
  valorDe?: number
  valorAte?: number
  sort?: string
  page?: number
  perPage?: number
}

export interface ListVendasResult {
  records: Venda[]
  totalItems: number
  totalPages: number
}

export interface VendaSummary {
  totalRegistros: number
  faturamento: number
  descontosIfood: number
  descontosLoja: number
  porCanal: { canal: string; valor: number; qtd: number }[]
}

function normalizeVenda(record: RecordModel | unknown): Venda {
  if (!record || typeof record !== 'object') {
    return {
      id: '',
      filial: 'Sem filial',
      data: '',
      numero_pedido: '',
      id_ped: '',
      canal: 'Delivery',
      canal_detalhe: '',
      origem_pedido: 0,
      modalidade: '',
      tipo_operacao: 'Venda',
      valor: 0,
      desconto: 0,
      desconto_ifood: 0,
      desconto_loja: 0,
      desconto_origem: undefined,
      cliente: '',
      bandeira: '',
      funcionario: '',
      turno: '',
      caixa: '',
      display_id_ifood: '',
      id_ifood: '',
      hora: '',
      ativo: true,
      motivo_exclusao: '',
      lote_id: '',
      validado: false,
      observacao: '',
      created: '',
      updated: '',
    }
  }

  const rec = record as Record<string, unknown>
  const num = (v: unknown): number => {
    if (typeof v === 'number') return isNaN(v) ? 0 : v
    const n = Number(v || 0)
    return isNaN(n) ? 0 : n
  }
  const str = (v: unknown): string => (typeof v === 'string' ? v : v != null ? String(v) : '')

  const rawFilial = str(rec.filial)

  return {
    id: String(rec.id || ''),
    filial: (rawFilial || 'Sem filial') as VendaFilial,
    data: str(rec.data).slice(0, 10),
    numero_pedido: str(rec.numero_pedido),
    id_ped: str(rec.id_ped),
    canal: (str(rec.canal) || 'Delivery') as VendaCanal,
    canal_detalhe: str(rec.canal_detalhe),
    origem_pedido: num(rec.origem_pedido),
    modalidade: str(rec.modalidade),
    tipo_operacao: (str(rec.tipo_operacao) || 'Venda') as VendaTipoOperacao,
    valor: num(rec.valor),
    desconto: num(rec.desconto),
    desconto_ifood: num(rec.desconto_ifood),
    desconto_loja: num(rec.desconto_loja),
    desconto_origem: (str(rec.desconto_origem) || undefined) as VendaDescontoOrigem | undefined,
    cliente: str(rec.cliente),
    bandeira: str(rec.bandeira),
    funcionario: str(rec.funcionario),
    turno: str(rec.turno),
    caixa: str(rec.caixa),
    display_id_ifood: str(rec.display_id_ifood),
    id_ifood: str(rec.id_ifood),
    hora: str(rec.hora).slice(0, 5),
    ativo: rec.ativo === undefined || rec.ativo === null ? true : Boolean(rec.ativo),
    motivo_exclusao: str(rec.motivo_exclusao),
    lote_id: str(rec.lote_id),
    validado: rec.validado === undefined || rec.validado === null ? false : Boolean(rec.validado),
    observacao: str(rec.observacao),
    created: str(rec.created),
    updated: str(rec.updated),
  }
}

function buildFilter(filters: VendaFilters): string {
  const conds: string[] = []

  // Filial (string ou array)
  if (Array.isArray(filters.filial)) {
    const filiais = filters.filial.filter((f) => Boolean(f && f.trim()))
    if (filiais.length === 1) {
      conds.push(`filial = {:filial_0}`)
    } else if (filiais.length > 1) {
      const orParts = filiais.map((_, i) => `filial = {:filial_${i}}`)
      conds.push(`(${orParts.join(' || ')})`)
    }
  } else if (filters.filial) {
    conds.push(`filial = {:filial_0}`)
  }

  if (filters.dataDe) conds.push(`data >= {:dataDe}`)
  if (filters.dataAte) conds.push(`data <= {:dataAte}`)

  // Soft delete: por padrão só ativas (lição do zumbi da conciliação —
  // o filtro é no service, não na tela)
  if (filters.incluir_inativas === true) {
    conds.push(`(ativo = false)`)
  } else {
    conds.push(`(ativo = true || ativo = null)`)
  }

  // Canal (string ou array)
  if (Array.isArray(filters.canal)) {
    const canais = filters.canal.filter((c) => Boolean(c && c.trim()))
    if (canais.length === 1) {
      conds.push(`canal = {:canal_0}`)
    } else if (canais.length > 1) {
      const orParts = canais.map((_, i) => `canal = {:canal_${i}}`)
      conds.push(`(${orParts.join(' || ')})`)
    }
  } else if (filters.canal) {
    conds.push(`canal = {:canal_0}`)
  }

  // Modalidade (string ou array)
  if (Array.isArray(filters.modalidade)) {
    const modalidades = filters.modalidade.filter((m) => Boolean(m && m.trim()))
    if (modalidades.length === 1) {
      conds.push(`modalidade = {:modalidade_0}`)
    } else if (modalidades.length > 1) {
      const orParts = modalidades.map((_, i) => `modalidade = {:modalidade_${i}}`)
      conds.push(`(${orParts.join(' || ')})`)
    }
  } else if (filters.modalidade) {
    conds.push(`modalidade = {:modalidade_0}`)
  }

  if (filters.validado !== undefined) conds.push(`validado = {:validado}`)
  if (filters.cliente && filters.cliente.trim()) conds.push(`cliente ~ {:cliente}`)
  if (filters.desconto_origem) conds.push(`desconto_origem = {:desconto_origem}`)
  if (filters.numero_pedido && filters.numero_pedido.trim())
    conds.push(`numero_pedido ~ {:numero_pedido}`)
  if (filters.valorDe !== undefined && filters.valorDe !== null && !isNaN(filters.valorDe)) {
    conds.push(`valor >= {:valorDe}`)
  }
  if (filters.valorAte !== undefined && filters.valorAte !== null && !isNaN(filters.valorAte)) {
    conds.push(`valor <= {:valorAte}`)
  }
  return conds.length > 0 ? conds.join(' && ') : ''
}

function buildBind(filters: VendaFilters): Record<string, unknown> {
  const bind: Record<string, unknown> = {}

  // Filial bind
  if (Array.isArray(filters.filial)) {
    const filiais = filters.filial.filter((f) => Boolean(f && f.trim()))
    filiais.forEach((f, i) => {
      bind[`filial_${i}`] = f
    })
  } else if (filters.filial) {
    bind.filial_0 = filters.filial
  }

  if (filters.dataDe) {
    const rawDe = filters.dataDe.slice(0, 10)
    bind.dataDe = `${rawDe} 00:00:00.000Z`
  }
  if (filters.dataAte) {
    const rawAte = filters.dataAte.slice(0, 10)
    bind.dataAte = `${rawAte} 23:59:59.999Z`
  }

  // Canal bind
  if (Array.isArray(filters.canal)) {
    const canais = filters.canal.filter((c) => Boolean(c && c.trim()))
    canais.forEach((c, i) => {
      bind[`canal_${i}`] = c
    })
  } else if (filters.canal) {
    bind.canal_0 = filters.canal
  }

  // Modalidade bind
  if (Array.isArray(filters.modalidade)) {
    const modalidades = filters.modalidade.filter((m) => Boolean(m && m.trim()))
    modalidades.forEach((m, i) => {
      bind[`modalidade_${i}`] = m
    })
  } else if (filters.modalidade) {
    bind.modalidade_0 = filters.modalidade
  }

  if (filters.validado !== undefined) bind.validado = filters.validado
  if (filters.cliente && filters.cliente.trim()) bind.cliente = filters.cliente.trim()
  if (filters.desconto_origem) bind.desconto_origem = filters.desconto_origem
  if (filters.numero_pedido && filters.numero_pedido.trim()) {
    bind.numero_pedido = filters.numero_pedido.trim()
  }
  if (filters.valorDe !== undefined && filters.valorDe !== null && !isNaN(filters.valorDe)) {
    bind.valorDe = filters.valorDe
  }
  if (filters.valorAte !== undefined && filters.valorAte !== null && !isNaN(filters.valorAte)) {
    bind.valorAte = filters.valorAte
  }
  return bind
}

export async function listVendas(filters: VendaFilters = {}): Promise<ListVendasResult> {
  const filter = buildFilter(filters)
  const sort = filters.sort || '-data,-created'
  const perPage = filters.perPage ?? 75
  const page = filters.page ?? 1

  try {
    const list = await pb.collection(COLLECTION).getList<RecordModel>(page, perPage, {
      filter: pb.filter(filter, buildBind(filters)),
      sort,
    })

    const items = Array.isArray(list?.items) ? list.items : []
    const totalItems =
      typeof list?.totalItems === 'number' && !isNaN(list.totalItems) ? list.totalItems : 0
    const totalPages =
      typeof list?.totalPages === 'number' && !isNaN(list.totalPages) ? list.totalPages : 0

    return {
      records: items.map(normalizeVenda),
      totalItems,
      totalPages,
    }
  } catch (err) {
    console.error('Erro em listVendas:', err)
    return {
      records: [],
      totalItems: 0,
      totalPages: 0,
    }
  }
}

/**
 * Busca as modalidades distintas (não vazias) de vendas, no período e filial informados.
 * Usa o endpoint /backend/v1/vendas/modalidades-distinct (SELECT DISTINCT no servidor).
 * Lança erro em caso de falha; quem chama decide a mensagem exibida.
 */
export async function listDistinctModalidades(
  filial?: VendaFilial | VendaFilial[] | string[],
  dataDe?: string,
  dataAte?: string,
): Promise<string[]> {
  const filiais = (Array.isArray(filial) ? filial : filial ? [filial] : [])
    .map((f) => String(f).trim())
    .filter(Boolean)
  const body: Record<string, unknown> = { filial: filiais }
  if (dataDe) body.data_de = dataDe.slice(0, 10)
  if (dataAte) body.data_ate = dataAte.slice(0, 10)

  try {
    const res = await pb.send<{ modalidades?: unknown }>(
      '/backend/v1/vendas/modalidades-distinct',
      {
        method: 'POST',
        body,
        requestKey: null,
      },
    )
    const lista = Array.isArray(res?.modalidades) ? res.modalidades : []
    return lista.filter((m): m is string => typeof m === 'string' && m.trim().length > 0)
  } catch (err) {
    console.error('[vendas] erro ao buscar modalidades distintas:', err)
    throw new Error('Não foi possível carregar as modalidades.')
  }
}

export type VendaInput = {
  filial: VendaFilial
  data: string
  numero_pedido?: string
  id_ped?: string
  canal: VendaCanal
  canal_detalhe?: string
  origem_pedido?: number
  modalidade?: string
  tipo_operacao: VendaTipoOperacao
  valor: number
  desconto?: number
  desconto_ifood?: number
  desconto_loja?: number
  desconto_origem?: VendaDescontoOrigem | ''
  cliente?: string
  bandeira?: string
  funcionario?: string
  turno?: string
  caixa?: string
  display_id_ifood?: string
  id_ifood?: string
  hora?: string
  ativo?: boolean
  motivo_exclusao?: string
  observacao?: string
  validado?: boolean
}

export async function createVenda(input: VendaInput): Promise<Venda> {
  const data: Record<string, unknown> = {
    filial: input.filial,
    data: input.data ? `${input.data.slice(0, 10)} 00:00:00.000Z` : '',
    numero_pedido: input.numero_pedido ?? '',
    id_ped: input.id_ped ?? '',
    canal: input.canal,
    canal_detalhe: input.canal_detalhe ?? '',
    origem_pedido: input.origem_pedido ?? 0,
    modalidade: input.modalidade ?? '',
    tipo_operacao: input.tipo_operacao,
    valor: input.valor,
    desconto: input.desconto ?? 0,
    desconto_ifood: input.desconto_ifood ?? 0,
    desconto_loja: input.desconto_loja ?? 0,
    desconto_origem: input.desconto_origem || null,
    cliente: input.cliente ?? '',
    bandeira: input.bandeira ?? '',
    funcionario: input.funcionario ?? '',
    turno: input.turno ?? '',
    caixa: input.caixa ?? '',
    display_id_ifood: input.display_id_ifood ?? '',
    id_ifood: input.id_ifood ?? '',
    hora: input.hora ?? '',
    ativo: input.ativo ?? true,
    motivo_exclusao: input.motivo_exclusao ?? '',
    lote_id: 'manual',
    validado: Boolean(input.validado),
    observacao: input.observacao ?? '',
  }

  const record = await pb.collection(COLLECTION).create(data)
  return normalizeVenda(record)
}

export async function updateVenda(id: string, input: Partial<VendaInput>): Promise<Venda> {
  const data: Record<string, unknown> = {}
  if (input.filial !== undefined) data.filial = input.filial
  if (input.data !== undefined) {
    data.data = input.data ? `${input.data.slice(0, 10)} 00:00:00.000Z` : ''
  }
  if (input.numero_pedido !== undefined) data.numero_pedido = input.numero_pedido
  if (input.id_ped !== undefined) data.id_ped = input.id_ped
  if (input.canal !== undefined) data.canal = input.canal
  if (input.canal_detalhe !== undefined) data.canal_detalhe = input.canal_detalhe
  if (input.origem_pedido !== undefined) data.origem_pedido = input.origem_pedido
  if (input.modalidade !== undefined) data.modalidade = input.modalidade
  if (input.tipo_operacao !== undefined) data.tipo_operacao = input.tipo_operacao
  if (input.valor !== undefined) data.valor = input.valor
  if (input.desconto !== undefined) data.desconto = input.desconto
  if (input.desconto_ifood !== undefined) data.desconto_ifood = input.desconto_ifood
  if (input.desconto_loja !== undefined) data.desconto_loja = input.desconto_loja
  if (input.desconto_origem !== undefined) {
    data.desconto_origem = input.desconto_origem || null
  }
  if (input.cliente !== undefined) data.cliente = input.cliente
  if (input.bandeira !== undefined) data.bandeira = input.bandeira
  if (input.funcionario !== undefined) data.funcionario = input.funcionario
  if (input.turno !== undefined) data.turno = input.turno
  if (input.caixa !== undefined) data.caixa = input.caixa
  if (input.display_id_ifood !== undefined) data.display_id_ifood = input.display_id_ifood
  if (input.id_ifood !== undefined) data.id_ifood = input.id_ifood
  if (input.hora !== undefined) data.hora = input.hora
  if (input.ativo !== undefined) data.ativo = Boolean(input.ativo)
  if (input.motivo_exclusao !== undefined) data.motivo_exclusao = input.motivo_exclusao
  if (input.observacao !== undefined) data.observacao = input.observacao
  if (input.validado !== undefined) data.validado = Boolean(input.validado)

  const record = await pb.collection(COLLECTION).update(id, data)
  return normalizeVenda(record)
}

export async function deleteVenda(id: string): Promise<void> {
  // SOFT delete: nunca apaga — inativa com motivo (regra de conduta).
  // O hard delete ficou restrito ao backend (bulk do hook, idempotência de lote).
  await updateVenda(id, { ativo: false, motivo_exclusao: 'excluído na tela /vendas' })
}

export async function reativarVenda(id: string): Promise<Venda> {
  return updateVenda(id, { ativo: true, motivo_exclusao: '' })
}

export async function getVendaSummary(filters: VendaFilters = {}): Promise<VendaSummary> {
  try {
    const filter = buildFilter(filters)
    const records = await pb.collection(COLLECTION).getFullList<RecordModel>({
      fields:
        'valor,desconto,desconto_origem,canal,modalidade,numero_pedido,desconto_loja,desconto_ifood',
      filter: pb.filter(filter, buildBind(filters)),
      requestKey: null,
    })

    // RÉGUA NOVA (Fábio 06/11): Faturamento = BRUTO (pedido total); descontos =
    // split (desconto_loja/desconto_ifood) + linhas Desconto não-iFood não
    // cobertas pelo split — mesma matemática do consolidador DRE.
    const porCanalMap = new Map<string, { valor: number; qtd: number }>()
    const splitNps = new Set<string>()
    const linhaDescontoPorNp = new Map<string, number>()
    let faturamento = 0
    let descontosIfood = 0
    let descontosLoja = 0

    for (const raw of records || []) {
      const modalidade = typeof raw.modalidade === 'string' ? raw.modalidade : ''
      const np = String(raw.numero_pedido || '')
      if (modalidade === 'Desconto') {
        const origem = typeof raw.desconto_origem === 'string' ? raw.desconto_origem : ''
        if (origem !== 'IFood') {
          const v = Number(raw.valor || 0) || 0
          linhaDescontoPorNp.set(np, (linhaDescontoPorNp.get(np) || 0) + v)
        }
        continue
      }
      if (Number(raw.desconto_loja || 0) > 0 || Number(raw.desconto_ifood || 0) > 0) {
        splitNps.add(np)
      }
    }

    for (const raw of records || []) {
      const modalidade = typeof raw.modalidade === 'string' ? raw.modalidade : ''
      if (modalidade === 'Desconto') continue
      const valor = typeof raw.valor === 'number' ? raw.valor : Number(raw.valor || 0)
      const safeValor = isNaN(valor) ? 0 : valor
      const loja = Number(raw.desconto_loja || 0) || 0
      const ifood = Number(raw.desconto_ifood || 0) || 0
      const np = String(raw.numero_pedido || '')
      const canal =
        typeof raw.canal === 'string' && raw.canal.trim() ? raw.canal.trim() : 'Delivery'
      const bruto =
        Math.round(
          (safeValor +
            loja +
            ifood +
            (loja > 0 || ifood > 0 ? 0 : linhaDescontoPorNp.get(np) || 0)) *
            100,
        ) / 100

      faturamento += bruto
      descontosIfood += ifood
      descontosLoja += loja

      const cur = porCanalMap.get(canal) || { valor: 0, qtd: 0 }
      cur.valor += bruto
      cur.qtd += 1
      porCanalMap.set(canal, cur)
    }

    // FIX dupla contagem (Fábio 06/11, np 061091): a linha Desconto não-iFood JÁ entrou
    // no bruto do pedido (passo anterior) — somar de novo aqui inflava o Faturamento
    // (16,00 + 4,80 = 20,80). O loop só classifica o desconto; o bruto não muda.
    for (const [npL, vL] of linhaDescontoPorNp) {
      if (!splitNps.has(npL)) {
        descontosLoja += vL
      }
    }
    faturamento = Math.round(faturamento * 100) / 100
    descontosIfood = Math.round(descontosIfood * 100) / 100
    descontosLoja = Math.round(descontosLoja * 100) / 100

    return {
      totalRegistros: records.length,
      faturamento,
      descontosIfood,
      descontosLoja,
      porCanal: Array.from(porCanalMap.entries()).map(([canal, d]) => ({
        canal,
        valor: d.valor,
        qtd: d.qtd,
      })),
    }
  } catch (err) {
    console.error('Erro em getVendaSummary:', err)
    return {
      totalRegistros: 0,
      faturamento: 0,
      descontosIfood: 0,
      descontosLoja: 0,
      porCanal: [],
    }
  }
}

/**
 * Alternar validação humana (❌/✅) — padrão da coluna Validar de Lançamentos.
 */
export async function toggleVendaValidado(id: string, current: boolean): Promise<void> {
  await pb.collection(COLLECTION).update(id, { validado: !current })
}

export interface BulkOperationResult {
  successCount: number
  failedIds: string[]
  total: number
}

/**
 * Validação em lote: define validado=true para cada ID informado via PATCH individual,
 * tolerante a falhas parciais.
 */
export async function bulkValidateVendas(ids: string[]): Promise<BulkOperationResult> {
  const safeIds = Array.isArray(ids)
    ? ids.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean)
    : []

  let successCount = 0
  const failedIds: string[] = []

  for (const id of safeIds) {
    try {
      await pb.collection(COLLECTION).update(id, { validado: true })
      successCount++
    } catch (err) {
      console.error(`[bulkValidateVendas] Falha ao validar venda id ${id}:`, err)
      failedIds.push(id)
    }
  }

  return {
    successCount,
    failedIds,
    total: safeIds.length,
  }
}

/**
 * Exclusão em lote: deleta cada registro por ID interno, tolerante a falhas parciais.
 */
export async function bulkDeleteVendas(ids: string[]): Promise<BulkOperationResult> {
  const safeIds = Array.isArray(ids)
    ? ids.map((id) => (typeof id === 'string' ? id.trim() : '')).filter(Boolean)
    : []

  let successCount = 0
  const failedIds: string[] = []

  for (const id of safeIds) {
    try {
      // SOFT delete em massa: nunca apaga (regra de conduta)
      await updateVenda(id, { ativo: false, motivo_exclusao: 'excluído em massa na tela /vendas' })
      successCount++
    } catch (err) {
      console.error(`[bulkDeleteVendas] Falha ao inativar venda id ${id}:`, err)
      failedIds.push(id)
    }
  }

  return {
    successCount,
    failedIds,
    total: safeIds.length,
  }
}

export type EspelhoBancoOutcome = 'not_found' | 'updated' | 'blocked'

export interface SyncGranularLancamentoResult {
  atualizado: boolean
  bloqueado: boolean
  motivo?: 'conciliado_ou_liquidado' | 'nao_encontrado' | 'sem_documento'
  espelhoBanco?: EspelhoBancoOutcome
  /** quantos lançamentos de cada perna foram atualizados (diagnóstico) */
  pernasAtualizadas?: {
    granular: number
    banco: number
    assinada: number
    desconto: number
  }
}

/** Escopo da venda editada — sem isto a sincronização vaza para outros dias. */
export interface EscopoSyncVenda {
  filial: string
  data: string
  desconto?: number
  modalidade?: string
  cliente?: string
}

/**
 * Localiza e sincroniza in place o lançamento granular de receita da venda
 * (lote_id ~ 'vendas-granular-' e documento = numero_pedido) após a edição do valor,
 * além do espelho bancário correspondente (lote_id ~ 'banco-vendas-' e documento = numero_pedido).
 *
 * Guardas de integridade:
 * 1. Perna granular (vendas-granular-): se estiver conciliada, liquidada ou com conciliado_mov_id,
 *    NÃO altera o valor e marca bloqueado = true.
 * 2. Espelho bancário (banco-vendas-): atualiza valor e valor_liquidacao APENAS quando totalmente livre:
 *    conciliado não é true, conciliado_mov_id vazio e liquidacao_id vazio.
 *    O campo liquidado NÃO bloqueia o espelho bancário (pois nasce liquidado por design).
 *    Caso bloqueado, não toca em nenhum campo e reporta espelhoBanco = 'blocked'.
 *
 * Nunca recria o lançamento, nunca exclui e nunca inativa.
 */
export async function syncLancamentoGranularVenda(
  numeroPedido: string,
  novoValor: number,
  escopo?: EscopoSyncVenda,
): Promise<SyncGranularLancamentoResult> {
  const numPed = (numeroPedido || '').trim()
  const pernas = { granular: 0, banco: 0, assinada: 0, desconto: 0 }

  if (!numPed) {
    return {
      atualizado: false,
      bloqueado: false,
      motivo: 'sem_documento',
      espelhoBanco: 'not_found',
      pernasAtualizadas: pernas,
    }
  }

  // ESCOPO OBRIGATÓRIO (FIX 07/12/2026): a versão anterior filtrava SÓ por
  // `documento = numero_pedido`, sem filial e sem data. Como o numero_pedido se
  // repete em vários dias (o R58-010 existia em 10 dias de 2026), editar a
  // venda do dia 15/11 sobrescreveu os lançamentos de set a dez com o valor do
  // dia 15/11 — medido: 10 lançamentos, erro líquido +R$ 91,97.
  // Sem filial+data a função agora NÃO grava: melhor não sincronizar do que
  // vazar para outros dias.
  const filial = (escopo?.filial || '').trim()
  const dataISO = (escopo?.data || '').trim().slice(0, 10)
  if (!filial || !dataISO) {
    console.warn(
      '[syncLancamentoGranularVenda] chamada sem escopo (filial+data) — nada foi sincronizado',
    )
    return {
      atualizado: false,
      bloqueado: false,
      motivo: 'sem_documento',
      espelhoBanco: 'not_found',
      pernasAtualizadas: pernas,
    }
  }

  const de = `${dataISO} 00:00:00.000Z`
  const ate = `${dataISO} 23:59:59.999Z`
  const escopoFiltro = 'documento = {:doc} && filial = {:fil} && data >= {:de} && data <= {:ate}'
  const params = { doc: numPed, fil: filial, de, ate }

  /** Um lançamento pode receber o novo valor? */
  const livreParaValor = (rec: RecordModel) =>
    !(
      Boolean(rec.conciliado) ||
      Boolean(rec.liquidado) ||
      (typeof rec.conciliado_mov_id === 'string' && rec.conciliado_mov_id.trim() !== '')
    )

  let houveBloqueio = false
  let houveAtualizacao = false
  let granularEncontrado = false
  let espelhoOutcome: EspelhoBancoOutcome = 'not_found'

  // Lookup 1: Pernas granulares (vendas-granular-) — com ESCOPO filial+data
  try {
    const recordsGranular = await pb.collection('lancamentos').getFullList<RecordModel>({
      filter: pb.filter(`${escopoFiltro} && lote_id ~ "vendas-granular-"`, params),
      requestKey: null,
    })

    if (recordsGranular && recordsGranular.length > 0) {
      granularEncontrado = true
      for (const rec of recordsGranular) {
        if (!livreParaValor(rec)) {
          houveBloqueio = true
          continue
        }
        if (Math.abs(Number(rec.valor) - novoValor) < 0.005) continue
        await pb
          .collection('lancamentos')
          .update(rec.id, { valor: novoValor }, { requestKey: null })
        pernas.granular++
        houveAtualizacao = true
      }
    }
  } catch (err) {
    console.error(
      '[syncLancamentoGranularVenda] Erro ao sincronizar pernas granulares de venda:',
      err instanceof Error ? err.message : 'Erro desconhecido',
    )
  }

  // Lookup 2: Espelho bancário (banco-vendas-) — com ESCOPO filial+data
  try {
    const recordsBanco = await pb.collection('lancamentos').getFullList<RecordModel>({
      filter: pb.filter(`${escopoFiltro} && lote_id ~ "banco-vendas-"`, params),
      requestKey: null,
    })

    if (recordsBanco && recordsBanco.length > 0) {
      let bancoBloqueado = false
      let bancoAtualizado = false

      for (const rec of recordsBanco) {
        const isConciliado = Boolean(rec.conciliado)
        const hasConciliadoMovId = Boolean(
          typeof rec.conciliado_mov_id === 'string' && rec.conciliado_mov_id.trim() !== '',
        )
        const hasLiquidacaoId = Boolean(
          typeof rec.liquidacao_id === 'string' && rec.liquidacao_id.trim() !== '',
        )

        // Guarda do espelho bancário:
        // Bloqueado se conciliado === true, ou conciliado_mov_id preenchido, ou liquidacao_id preenchido.
        // NOTA: O campo liquidado NÃO bloqueia o espelho bancário.
        if (isConciliado || hasConciliadoMovId || hasLiquidacaoId) {
          bancoBloqueado = true
          houveBloqueio = true
          continue
        }

        // Registro livre: atualiza apenas valor e valor_liquidacao
        await pb.collection('lancamentos').update(
          rec.id,
          {
            valor: novoValor,
            valor_liquidacao: novoValor,
          },
          { requestKey: null },
        )
        // Cache do resumo precisa ser limpo: a escrita alterou o valor, os totais devem bater com a lista.
        try {
          invalidateSummaryCache()
        } catch {
          /* invalidação do resumo não pode quebrar a escrita */
        }
        bancoAtualizado = true
        houveAtualizacao = true
      }

      if (bancoBloqueado) {
        espelhoOutcome = 'blocked'
      } else if (bancoAtualizado) {
        espelhoOutcome = 'updated'
      }
    } else {
      espelhoOutcome = 'not_found'
    }
  } catch (err) {
    console.error(
      '[syncLancamentoGranularVenda] Erro ao sincronizar espelho bancário de venda:',
      err instanceof Error ? err.message : 'Erro desconhecido',
    )
  }

  // ---- Perna 3: assinada / fiado (assinada-vendas-) -------------------------
  // Era IGNORADA pela versão anterior: editar uma venda Assinada não mudava
  // nada na grade (o valor ficava o velho, como no R58-010 de 15/11).
  try {
    const recordsAssinada = await pb.collection('lancamentos').getFullList<RecordModel>({
      filter: pb.filter(`${escopoFiltro} && lote_id ~ "assinada-vendas-"`, params),
      requestKey: null,
    })
    for (const rec of recordsAssinada) {
      if (!livreParaValor(rec)) {
        houveBloqueio = true
        continue
      }
      if (Math.abs(Number(rec.valor) - novoValor) < 0.005) continue
      await pb.collection('lancamentos').update(rec.id, { valor: novoValor }, { requestKey: null })
      pernas.assinada++
      houveAtualizacao = true
    }
  } catch (err) {
    console.error(
      '[syncLancamentoGranularVenda] Erro ao sincronizar perna assinada:',
      err instanceof Error ? err.message : 'Erro desconhecido',
    )
  }

  // ---- Perna 4: par de desconto (assinada-desconto-vendas-) ----------------
  // Também era ignorada: o desconto editado na venda não virava lançamento.
  const desconto = Number(escopo?.desconto || 0)
  try {
    const recordsDesconto = await pb.collection('lancamentos').getFullList<RecordModel>({
      filter: pb.filter(`${escopoFiltro} && lote_id ~ "assinada-desconto-vendas-"`, params),
      requestKey: null,
    })

    if (desconto > 0) {
      if (recordsDesconto.length > 0) {
        for (const rec of recordsDesconto) {
          if (!livreParaValor(rec)) {
            houveBloqueio = true
            continue
          }
          if (Math.abs(Number(rec.valor) - desconto) < 0.005) continue
          await pb
            .collection('lancamentos')
            .update(rec.id, { valor: desconto }, { requestKey: null })
          pernas.desconto++
          houveAtualizacao = true
        }
      } else {
        // O par não existe: cria, no formato do consolidador.
        const principal = await pb.collection('lancamentos').getFullList<RecordModel>({
          filter: pb.filter(`${escopoFiltro} && lote_id ~ "assinada-vendas-"`, params),
          requestKey: null,
        })
        const modelo = principal[0]
        if (modelo) {
          const loteModelo = String(modelo.lote_id || '')
          // assinada-vendas-<slug>-<AAAA-MM-DD>-<npslug>
          const m = loteModelo.match(/^assinada-vendas-(.+)-(\d{4}-\d{2}-\d{2})-/)
          const slug = m ? m[1] : ''
          const npSlug =
            numPed
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '')
              .slice(0, 24) || 'snp'
          const loteDesconto = `assinada-desconto-vendas-${slug}-${dataISO}-${npSlug}`
          const cliente = String(escopo?.cliente || '').trim()
          await pb.collection('lancamentos').create(
            {
              ativo: true,
              filial,
              data: `${dataISO} 00:00:00.000Z`,
              data_competencia: `${dataISO} 00:00:00.000Z`,
              vencimento: `${dataISO} 00:00:00.000Z`,
              conta: modelo.conta,
              valor: desconto,
              tipo: 'Debito',
              natureza: 'Debito',
              descricao: `Desconto funcionário ${numPed}${cliente ? ' ' + cliente : ''}`,
              documento: numPed,
              lote_id: loteDesconto,
              favorecido: modelo.favorecido || '',
              modalidade: 'Assinada',
              validado: false,
              conciliado: false,
              liquidado: false,
            },
            { requestKey: null },
          )
          pernas.desconto++
          houveAtualizacao = true
        }
      }
    } else if (recordsDesconto.length > 0) {
      // desconto zerado na venda: o par não deve continuar com valor
      for (const rec of recordsDesconto) {
        if (!livreParaValor(rec)) {
          houveBloqueio = true
          continue
        }
        if (Number(rec.valor) === 0) continue
        await pb.collection('lancamentos').update(rec.id, { valor: 0 }, { requestKey: null })
        pernas.desconto++
        houveAtualizacao = true
      }
    }
  } catch (err) {
    console.error(
      '[syncLancamentoGranularVenda] Erro ao sincronizar par de desconto:',
      err instanceof Error ? err.message : 'Erro desconhecido',
    )
  }

  const motivo = houveBloqueio
    ? 'conciliado_ou_liquidado'
    : !granularEncontrado && espelhoOutcome === 'not_found' && !houveAtualizacao
      ? 'nao_encontrado'
      : undefined

  return {
    atualizado: houveAtualizacao,
    bloqueado: houveBloqueio,
    motivo,
    espelhoBanco: espelhoOutcome,
    pernasAtualizadas: pernas,
  }
}
