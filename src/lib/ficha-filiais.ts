import type { Produto } from '@/types/produtos'
import type { ProdutoComponenteSelectorItem, SkuSelectorItem } from '@/types/ficha-tecnica'

/**
 * Filiais de um produto para efeito de DISPONIBILIDADE.
 *
 * Decisao do Fabio (08/12/2026): "a filial e filtro, ou seja, os itens estao
 * disponiveis conforme as filiais que constam no cadastro do item".
 *
 * Um produto de ficha pode estar disponivel em varias filiais (`filiais`), e o
 * seletor tem de aceitar item disponivel em QUALQUER uma delas. Antes usavamos
 * `filial_id` (uma filial so, congelada na criacao): o "Molho para Pizza", que
 * tem [SD, Spazio, Matriz, BSide], listava apenas o que estava na filial do
 * cadastro.
 *
 * `filial_id` fica como fallback quando `filiais` vier vazio.
 */
export function filiaisDoProduto(produto: Pick<Produto, 'filiais' | 'filial_id'> | null): string[] {
  if (!produto) return []
  const lista = Array.isArray(produto.filiais) ? produto.filiais.filter((f) => !!f) : []
  if (lista.length > 0) return lista
  const so = (produto.filial_id || '').trim()
  return so ? [so] : []
}

/** Mesma regra, a partir de um item ja carregado do seletor. */
export function filiaisDoRegistro(record: {
  filiais?: string[] | null
  filial_id?: string | null
}): string[] {
  const lista = Array.isArray(record.filiais) ? record.filiais.filter((f) => !!f) : []
  if (lista.length > 0) return lista
  const so = (record.filial_id || '').trim()
  return so ? [so] : []
}

export type { ProdutoComponenteSelectorItem, SkuSelectorItem }
