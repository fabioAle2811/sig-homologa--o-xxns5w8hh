import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

/**
 * Baixa manual — refeição da equipe (spec Fábio 02/11/2026).
 * Coleção consumos_equipe + rota server-side /backend/v1/consumos-equipe/ingest.
 */

export interface ConsumoEquipeItem {
  item_tipo: 'sku' | 'produto'
  item_id: string
  nome: string
  unidade: string
  quantidade: number
  custo_unitario?: number
  status_custo?: 'Calculado' | 'Sem custo'
  valor?: number
  observacao?: string
}

export interface ConsumoEquipe extends RecordModel {
  data: string
  filial: string
  usuario: string
  qtd_pessoas?: number
  itens: ConsumoEquipeItem[] | string
  valor_total?: number
  valor_com_custo?: number
  cobertura_custo?: number
  status: 'Baixado' | 'Cancelado'
  observacao?: string
  expand?: {
    filial?: { id: string; nome: string }
    usuario?: { id: string; name: string; email: string }
  }
}

export interface ItemElegivelConsumo {
  id: string
  tipo: 'sku' | 'produto'
  nome: string
  codigo?: number | string
  unidade: string
  custo: number
  saldoAtual: number
}

export interface IngestConsumoInput {
  data: string
  qtd_pessoas?: number
  observacao?: string
  filial_id?: string
  itens: { item_tipo: 'sku' | 'produto'; item_id: string; quantidade: number }[]
}

export interface IngestConsumoResponse {
  sucesso: boolean
  consumo_id?: string
  erro?: string
  baixas?: number
  movs_criados?: number
  valor_total?: number
  valor_com_custo?: number
  cobertura_custo?: number
}

/** Itens elegíveis: produtos do cardápio (Producao/Composto/Revenda ativos) + insumos (skus conta_estoque). */
export async function listarItensConsumo(): Promise<ItemElegivelConsumo[]> {
  const [produtosRes, skusRes] = await Promise.all([
    pb.collection('produtos').getFullList<RecordModel>({
      filter: 'ativo = true && (tipo = "Producao" || tipo = "Composto" || tipo = "Revenda")',
      sort: 'nome',
      fields: 'id,nome,codigo,custo_medio,estoque_atual,unidade_compra',
      requestKey: null,
    }),
    pb.collection('skus').getFullList<RecordModel>({
      filter: 'conta_estoque = true && ativo = true',
      sort: 'item',
      fields: 'id,item,codigo,custo,estoque_atual,unidade_contagem,unidade_consumo,unidade_compra',
      requestKey: null,
    }),
  ])

  /** A unidade_compra de PRODUTO pode vir como RELACAO (id de outro registro) em
   *  vez de sigla. Medido 19/11: "Molho para Pizza" trazia "di1k4xibsq4x2wc" na
   *  coluna de unidade. Id tem 15 caracteres e sigla nao passa de 5 — entao
   *  qualquer coisa acima disso nao e unidade e cai no padrao UN. */
  const unidadeProduto = (bruto: unknown): string => {
    const s = String(bruto ?? '').trim()
    if (!s || s.length > 5) return 'UN'
    return s
  }

  const produtos: ItemElegivelConsumo[] = produtosRes.map((p) => ({
    id: String(p.id),
    tipo: 'produto',
    nome: String(p.nome || ''),
    codigo: p.codigo as number | undefined,
    unidade: unidadeProduto(p.unidade_compra),
    custo: Number(p.custo_medio || 0),
    saldoAtual: Number(p.estoque_atual || 0),
  }))

  const skus: ItemElegivelConsumo[] = skusRes.map((s) => ({
    id: String(s.id),
    tipo: 'sku',
    nome: String(s.item || ''),
    codigo: s.codigo as number | undefined,
    unidade: String(s.unidade_contagem || s.unidade_consumo || s.unidade_compra || 'UN'),
    custo: Number(s.custo || 0),
    saldoAtual: Number(s.estoque_atual || 0),
  }))

  return [...produtos, ...skus].sort((a, b) => a.nome.localeCompare(b.nome))
}

/** Registra o consumo (idempotente por data+filial — reenvio substitui). */
export async function ingestConsumoEquipe(
  input: IngestConsumoInput,
): Promise<IngestConsumoResponse> {
  const res = await pb.send('/backend/v1/consumos-equipe/ingest', {
    method: 'POST',
    body: input,
  })
  return res as IngestConsumoResponse
}

/** Histórico de consumos (filial do usuário é filtrada pelas regras da coleção). */
export async function listarConsumosEquipe(
  options: {
    dataDe?: string
    dataAte?: string
    perPage?: number
  } = {},
): Promise<{ items: ConsumoEquipe[]; totalItems: number }> {
  const { dataDe, dataAte, perPage = 30 } = options
  const parts: string[] = []
  if (dataDe) parts.push(`data >= "${dataDe} 00:00:00.000Z"`)
  if (dataAte) parts.push(`data <= "${dataAte} 23:59:59.999Z"`)
  const res = await pb.collection('consumos_equipe').getList<ConsumoEquipe>(1, perPage, {
    filter: parts.join(' && ') || undefined,
    sort: '-data,-created',
    expand: 'filial,usuario',
    requestKey: null,
  })
  return { items: res.items, totalItems: res.totalItems }
}

/** Cancela um consumo (Admin): marca Cancelado e apaga os movs de baixa. */
export async function cancelarConsumoEquipe(consumoId: string): Promise<void> {
  await pb.send('/backend/v1/consumos-equipe/cancelar', {
    method: 'POST',
    body: { consumo_id: consumoId },
  })
}
