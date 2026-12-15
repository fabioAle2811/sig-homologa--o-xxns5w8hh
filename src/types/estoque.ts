import type { RecordModel } from 'pocketbase'
import type { SKU } from '@/types/inventory'
import type { Produto } from '@/types/produtos'
import type { Filial } from '@/types/inventory'

export type ItemTipoMovimentacao = 'sku' | 'produto'
export type TipoMovimentacaoEstoque = 'entrada' | 'baixa' | 'estorno' | 'ajuste'
export type OrigemMovimentacaoEstoque = 'nfe' | 'manual' | 'inventario'

export interface MovimentacaoEstoqueExpand {
  item_sku?: SKU
  item_produto?: Produto
  filial?: Filial
}

export interface MovimentacaoEstoque extends RecordModel {
  id: string
  item_tipo: ItemTipoMovimentacao
  item_sku?: string | null
  item_produto?: string | null
  tipo: TipoMovimentacaoEstoque
  quantidade: number
  saldo_resultante?: number | null
  unidade?: string | null
  filial: string
  data: string
  observacao?: string | null
  origem: OrigemMovimentacaoEstoque
  documento?: string | null
  usuario?: string | null
  created: string
  updated: string
  expand?: MovimentacaoEstoqueExpand
}

export interface MovimentacaoEstoqueCreateInput {
  item_tipo: ItemTipoMovimentacao
  item_sku?: string | null
  item_produto?: string | null
  tipo: TipoMovimentacaoEstoque
  quantidade: number
  saldo_resultante?: number | null
  unidade?: string | null
  filial: string
  data: string
  observacao?: string | null
  origem: OrigemMovimentacaoEstoque
  documento?: string | null
  usuario?: string | null
}

export interface MovimentacoesFilterParams {
  periodoDe?: string
  periodoAte?: string
  tipo?: TipoMovimentacaoEstoque | 'todos'
  filialId?: string | 'todas'
  searchItem?: string
}

export interface ListMovimentacoesOptions {
  page?: number
  perPage?: number
  filterParams?: MovimentacoesFilterParams
}

export type StatusFechamentoEstoque = 'Rascunho' | 'Consolidado' | 'Cancelado'
export type StatusCustoItem = 'Calculado' | 'Parcial' | 'Sem custo'
export type OrigemQuantidadeFechamento = 'saldo_atual' | 'contagem_fisica' | 'manual'

export interface FechamentoEstoque extends RecordModel {
  id: string
  referencia: string
  data_fechamento: string
  status: StatusFechamentoEstoque
  filial: string
  valor_total?: number
  itens_total?: number
  itens_calculados?: number
  itens_parciais?: number
  itens_sem_custo?: number
  cobertura_percentual?: number
  observacao?: string
  created: string
  updated: string
}

export interface FechamentoItem extends RecordModel {
  id: string
  fechamento: string
  item_tipo: 'sku' | 'produto'
  sku?: string
  produto?: string
  codigo?: string
  nome?: string
  unidade?: string
  quantidade: number
  custo_unitario?: number
  valor_total?: number
  origem_quantidade?: OrigemQuantidadeFechamento
  status_custo?: StatusCustoItem
  componentes_sem_custo?: number
  observacao?: string
  created: string
}

export interface ConsolidarFechamentoInput {
  filial: string
  referencia: string
  data_fechamento?: string
  apenas_positivos?: boolean
  observacao?: string
}

export interface ConsolidarFechamentoResponse {
  sucesso: boolean
  id: string
  valor_total: number
  itens_total: number
  itens_calculados: number
  itens_parciais: number
  itens_sem_custo: number
  cobertura_percentual: number
  referencia: string
  filial: string
  status: StatusFechamentoEstoque
}

export interface CancelarFechamentoInput {
  id: string
  motivo?: string
}

export interface CancelarFechamentoResponse {
  sucesso: boolean
  mensagem?: string
  id: string
  referencia?: string
  filial?: string
  status: StatusFechamentoEstoque
  ja_cancelado?: boolean
}

export interface ListarItensPaginadosOptions {
  fechamentoId: string
  page?: number
  perPage?: number
  search?: string
}

export interface ListarItensPaginadosResult {
  items: FechamentoItem[]
  page: number
  perPage: number
  totalItems: number
  totalPages: number
}
