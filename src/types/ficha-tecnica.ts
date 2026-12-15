import type { RecordModel } from 'pocketbase'
import type { Produto } from './produtos'
import type { SKU } from './inventory'

export type ProdutoInsumoItemTipo = 'sku' | 'produto'

export interface ProdutoInsumoExpand {
  produto_id?: Produto
  sku_id?: SKU
  produto_componente_id?: Produto
}

export interface ProdutoInsumo extends RecordModel {
  id: string
  produto_id: string
  item_tipo: ProdutoInsumoItemTipo
  sku_id: string | null
  produto_componente_id: string | null
  quantidade: number
  unidade: string | null
  ordem: number | null
  observacao: string | null
  created: string
  updated: string
  expand?: ProdutoInsumoExpand
}

export interface ProdutoInsumoCreateInput {
  produto_id: string
  item_tipo: ProdutoInsumoItemTipo
  sku_id?: string | null
  produto_componente_id?: string | null
  quantidade: number
  unidade?: string | null
  ordem?: number | null
  observacao?: string | null
}

export interface ProdutoInsumoUpdateInput {
  quantidade?: number
  unidade?: string | null
  ordem?: number | null
  observacao?: string | null
}

export interface SkuSelectorItem extends RecordModel {
  id: string
  codigo: number
  item: string
  filial_id?: string
  custo?: number
  fator_correcao?: number
  unidade_consumo?: string
  unidade_compra?: string
  unidade_contagem?: string
}

export interface ProdutoComponenteSelectorItem extends RecordModel {
  id: string
  codigo: number
  nome: string
  filial_id: string
  tipo: string
  preco_venda: number
  unidade_compra?: string | null
}
