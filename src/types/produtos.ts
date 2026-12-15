import type { RecordModel } from 'pocketbase'

export type ProdutoTipo = 'Producao' | 'Revenda' | 'Composto'
export type ProdutoOrigem = 'Interno' | 'Externo' | 'Transferencia'

export interface FilialSelectorItem extends RecordModel {
  nome: string
  tipo?: string
  ativa?: boolean
  razao_social?: string
  cnpj?: string
}

export interface PlanoContasItemSelector extends RecordModel {
  codigo: number
  nome: string
  nivel: number
  tipo: string
  natureza: string
  grupo: string
  chave_contabil?: number
  chave_nome?: string
  ativo: boolean
}

export interface FornecedorSelectorItem extends RecordModel {
  nome: string
  cnpj?: string
  ativo?: boolean
}

export interface UnidadeMedidaSelectorItem extends RecordModel {
  sigla: string
  nome?: string
  tipo?: string
  ativo?: boolean
}

export interface ProdutoExpand {
  filial_id?: FilialSelectorItem
  filiais?: FilialSelectorItem[]
  plano_conta_pai?: PlanoContasItemSelector
  fornecedor?: FornecedorSelectorItem
  filial_origem_id?: FilialSelectorItem
  unidade_compra?: UnidadeMedidaSelectorItem
  natureza?: string | { id: string; nome: string; sigla?: string }
  sub_natureza?: string | { id: string; nome: string; sigla?: string }
}

export interface ProdutoVendaCanalEntry {
  canal_id: string
  habilitado: boolean
  preco: number
}

export interface Produto extends RecordModel {
  id: string
  codigo: number
  nome: string
  filial_id: string
  filiais?: string[]
  plano_conta_pai: string
  tipo: ProdutoTipo
  preco_venda: number
  categoria: string | null
  ativo: boolean
  descricao: string | null
  fornecedor: string | null
  custo_compra: number | null
  unidade_compra: string | null
  origem: ProdutoOrigem | null
  filial_origem_id: string | null
  natureza?: string
  sub_natureza?: string
  estoque_atual?: number | null
  estoque_minimo?: number | null
  venda_canais?: ProdutoVendaCanalEntry[]
  created: string
  updated: string
  expand?: ProdutoExpand
}

export interface ProdutoCreateInput {
  codigo: number
  nome: string
  filial_id: string
  filiais?: string[]
  plano_conta_pai: string
  tipo: ProdutoTipo
  preco_venda: number
  categoria?: string | null
  descricao?: string | null
  fornecedor?: string | null
  custo_compra?: number | null
  unidade_compra?: string | null
  origem?: ProdutoOrigem | null
  filial_origem_id?: string | null
  natureza?: string
  sub_natureza?: string
  ativo?: boolean
  venda_canais?: ProdutoVendaCanalEntry[]
  origem_plano?: boolean
}

export interface ProdutoUpdateInput {
  nome?: string
  filial_id?: string
  filiais?: string[]
  preco_venda?: number
  categoria?: string | null
  descricao?: string | null
  fornecedor?: string | null
  custo_compra?: number | null
  unidade_compra?: string | null
  origem?: ProdutoOrigem | null
  filial_origem_id?: string | null
  natureza?: string
  sub_natureza?: string
  ativo?: boolean
  venda_canais?: ProdutoVendaCanalEntry[]
}

export type ProdutoStatusFilter = 'Todos' | 'Ativos' | 'Inativos'

export interface ProdutoFilterParams {
  search?: string
  filial_id?: string
  tipo?: ProdutoTipo | 'Todos'
  categoria?: string | 'Todas'
  grupo?: string | 'Todos'
  status?: ProdutoStatusFilter
  natureza?: string
  sub_natureza?: string
}

export interface ListProdutosOptions {
  page?: number
  perPage?: number
  filterParams?: ProdutoFilterParams
}
