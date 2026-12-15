import pb from '@/lib/pocketbase/client'
import type { ListResult } from 'pocketbase'
import type {
  MovimentacaoEstoque,
  MovimentacaoEstoqueCreateInput,
  ListMovimentacoesOptions,
} from '@/types/estoque'
import type { SKU } from '@/types/inventory'
import type { Produto } from '@/types/produtos'

export async function listMovimentacoesEstoque(
  options: ListMovimentacoesOptions = {},
): Promise<ListResult<MovimentacaoEstoque>> {
  const { page = 1, perPage = 20, filterParams = {} } = options

  const filterParts: string[] = []

  if (filterParams.periodoDe) {
    const dataDe = `${filterParams.periodoDe} 00:00:00.000Z`
    filterParts.push(`data >= "${dataDe}"`)
  }

  if (filterParams.periodoAte) {
    const dataAte = `${filterParams.periodoAte} 23:59:59.999Z`
    filterParts.push(`data <= "${dataAte}"`)
  }

  if (filterParams.tipo && filterParams.tipo !== 'todos') {
    filterParts.push(`tipo = "${filterParams.tipo}"`)
  }

  if (filterParams.filialId && filterParams.filialId !== 'todas') {
    filterParts.push(`filial = "${filterParams.filialId}"`)
  }

  if (filterParams.searchItem && filterParams.searchItem.trim()) {
    const term = filterParams.searchItem.trim().replace(/["\\]/g, '')
    // Busca em item_sku.item ou item_produto.nome ou documento ou observacao
    filterParts.push(
      `(item_sku.item ~ "${term}" || item_produto.nome ~ "${term}" || documento ~ "${term}" || observacao ~ "${term}")`,
    )
  }

  const filter = filterParts.join(' && ')

  return await pb.collection('movimentacoes_estoque').getList<MovimentacaoEstoque>(page, perPage, {
    filter: filter || undefined,
    sort: '-data,-created',
    expand: 'item_sku,item_produto,filial',
    requestKey: null,
  })
}

export async function createMovimentacaoEstoque(
  input: MovimentacaoEstoqueCreateInput,
): Promise<MovimentacaoEstoque> {
  const payload: Record<string, unknown> = {
    item_tipo: input.item_tipo,
    tipo: input.tipo,
    quantidade: input.quantidade,
    filial: input.filial,
    data: input.data.includes('T') ? input.data : `${input.data} 00:00:00.000Z`,
    origem: input.origem,
    observacao: input.observacao || '',
    documento: input.documento || '',
    usuario: input.usuario || '',
  }

  if (input.unidade) {
    payload.unidade = input.unidade
  }
  if (input.saldo_resultante !== undefined && input.saldo_resultante !== null) {
    payload.saldo_resultante = input.saldo_resultante
  }
  if (input.item_tipo === 'sku') {
    payload.item_sku = input.item_sku
  } else if (input.item_tipo === 'produto') {
    payload.item_produto = input.item_produto
  }

  return await pb.collection('movimentacoes_estoque').create<MovimentacaoEstoque>(payload, {
    expand: 'item_sku,item_produto,filial',
  })
}

export interface ItemElegivelMovimento {
  id: string
  tipo: 'sku' | 'produto'
  nome: string
  codigo?: number | string
  unidade?: string
  saldoAtual?: number
}

/** Saldo por filial derivado do filme (rota server-side /estoque/saldo — mig 0374). */
export interface SaldoFilialResponse {
  sucesso: boolean
  item_tipo: 'sku' | 'produto'
  item_id: string
  data: string
  filiais: { filial: string; saldo: number }[]
  total: number
  movs_considerados: number
  saldos_mov?: Record<string, number>
}

export async function fetchSaldoEstoque(
  itemTipo: 'sku' | 'produto',
  itemId: string,
  filial: string,
  data?: string,
  includeMovs = false,
): Promise<SaldoFilialResponse> {
  const params = new URLSearchParams({
    item_tipo: itemTipo,
    item_id: itemId,
    filial,
  })
  if (data) params.set('data', data)
  if (includeMovs) params.set('include_movs', '1')
  return await pb.send(`/backend/v1/estoque/saldo?${params.toString()}`, {
    method: 'GET',
  })
}

export async function listItensElegiveis(): Promise<ItemElegivelMovimento[]> {
  const [skusRes, produtosRes] = await Promise.all([
    pb.collection('skus').getFullList<SKU>({
      filter: 'conta_estoque = true && ativo = true',
      sort: 'item',
      fields: 'id,item,codigo,unidade_consumo,unidade_contagem,unidade_compra,estoque_atual',
      requestKey: null,
    }),
    pb.collection('produtos').getFullList<Produto>({
      filter: 'tipo = "Revenda" && ativo = true',
      sort: 'nome',
      fields: 'id,nome,codigo,unidade_compra,estoque_atual',
      requestKey: null,
    }),
  ])

  const itensSku: ItemElegivelMovimento[] = skusRes.map((s) => ({
    id: s.id,
    tipo: 'sku' as const,
    nome: s.item,
    codigo: s.codigo,
    unidade: s.unidade_contagem || s.unidade_consumo || s.unidade_compra || '',
    saldoAtual: s.estoque_atual ?? 0,
  }))

  const itensProduto: ItemElegivelMovimento[] = produtosRes.map((p) => ({
    id: p.id,
    tipo: 'produto' as const,
    nome: p.nome,
    codigo: p.codigo,
    unidade: p.unidade_compra || 'UN',
    saldoAtual: p.estoque_atual ?? 0,
  }))

  return [...itensSku, ...itensProduto].sort((a, b) => a.nome.localeCompare(b.nome))
}

/** Correção, transferência e perda lançadas pelo gestor (rota /estoque/movimento-gestor). */
export type AcaoMovimentoGestor = 'correcao' | 'transferencia' | 'perda'

export interface MovimentoGestorInput {
  acao: AcaoMovimentoGestor
  item_tipo: 'sku' | 'produto'
  item_id: string
  filial: string
  filial_destino?: string
  /** Correção: com sinal (positiva soma, negativa subtrai). Transferência e perda: > 0. */
  quantidade: number
  /** AAAA-MM-DD */
  data: string
  motivo: string
}

export interface MovimentoGestorResponse {
  sucesso: boolean
  acao: AcaoMovimentoGestor
  item: string
  ids: string[]
  mensagem: string
}

export async function lancarMovimentoGestor(
  input: MovimentoGestorInput,
): Promise<MovimentoGestorResponse> {
  return await pb.send('/backend/v1/estoque/movimento-gestor', {
    method: 'POST',
    body: input,
  })
}
