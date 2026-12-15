/**
 * Módulo compartilhado para cálculo de custos de componentes e receitas de Ficha Técnica.
 *
 * Utilizado de forma unificada tanto pela visualização/edição interna de Ficha Técnica
 * (/produtos/:id/ficha-tecnica) quanto pela listagem geral de produtos (/produtos).
 *
 * Semântica de cálculo:
 * 1. Para componentes do tipo 'sku':
 *    - Custo bruto: sku.custo (ou 0 se ausente/inválido).
 *    - Fator de correção: percentual de perda no processamento (0 a 100).
 *      Padronização: se null, undefined, vazio ou <= 0, o fator de correção padrão é 0 (sem majoração).
 *      calcularCustoLiquido(bruto, fc) trata fc <= 0 como sem majoração (custo liquido = custo bruto).
 *    - Custo líquido = calcularCustoLiquido(custoBruto, fatorCorrecao).
 *    - Custo total da linha = quantidade × custo líquido.
 *
 * 2. Para componentes do tipo 'produto' (Preparados):
 *    - Custo unitário de receita = resolvido recursivamente a partir dos insumos da receita do sub-produto
 *      (profundidade máxima 5, com proteção contra ciclo).
 *    - Fator de correção: 0 (não se aplica majoração de FC em sub-produto preparado).
 *    - Custo líquido = custo unitário de receita.
 *    - Custo total da linha = quantidade × custo líquido.
 *
 * 3. Custo total da Ficha Técnica:
 *    - Soma de (quantidade × custoLiquido) para todos os componentes válidos (quantidade > 0).
 */

import { calcularCustoLiquido } from './ficha-tecnica-fc'
import type { ProdutoInsumo } from '@/types/ficha-tecnica'
import type { SKU } from '@/types/inventory'

export interface SkuLike {
  id: string
  codigo?: string | number | null
  ativo?: boolean | null
  custo?: number | string | null
  fator_correcao?: number | string | null
  [key: string]: unknown
}

export interface ProdutoLike {
  id: string
  codigo?: string | number | null
  ativo?: boolean | null
  /**
   * @deprecated 06/12/2026 — espelho do custo da ficha, mantido por hooks.
   * NÃO é fonte de custo: o custo é resolvido ao vivo a partir dos SKUs.
   * O fallback que o lia foi removido (Δ0 medido). Não reintroduzir consumo;
   * o campo está em processo de desativação no banco.
   */
  custo_medio?: number | string | null
  tipo?: string | null
  [key: string]: unknown
}

export interface ComponenteCustoInfo {
  custoBruto: number
  fatorCorrecao: number
  custoLiquido: number
}

export type SubComponentesResolver =
  | Map<string, ProdutoInsumo[]>
  | Record<string, ProdutoInsumo[]>
  | ((produtoId: string) => ProdutoInsumo[] | undefined | null)

export type SkusResolver =
  | SkuLike[]
  | Map<string, SkuLike>
  | Record<string, SkuLike>
  | ((skuId: string) => SkuLike | undefined | null)

export type ProdutosResolver =
  | ProdutoLike[]
  | Map<string, ProdutoLike>
  | Record<string, ProdutoLike>
  | ((produtoIdOrCodigo: string) => ProdutoLike | undefined | null)

export interface CustoResolvers {
  subComponentes?: SubComponentesResolver | null
  skus?: SkusResolver | null
  produtos?: ProdutosResolver | null
}

/**
 * Obtém os sub-componentes de um produto usando a estrutura fornecida.
 */
function getSubComponentesList(
  resolver: SubComponentesResolver | undefined | null,
  produtoId: string,
): ProdutoInsumo[] {
  if (!resolver || !produtoId) return []
  if (typeof resolver === 'function') {
    return resolver(produtoId) || []
  }
  if (resolver instanceof Map) {
    return resolver.get(produtoId) || []
  }
  return resolver[produtoId] || []
}

/**
 * Encontra um objeto SKU usando a lista/map/função fornecida ou o expand do item.
 */
function findSku(
  resolver: SkusResolver | undefined | null,
  skuId: string | null | undefined,
  expandSku?: SkuLike | null,
): SkuLike | null {
  if (expandSku) return expandSku
  if (!resolver || !skuId) return null
  if (typeof resolver === 'function') {
    return resolver(skuId) || null
  }
  if (resolver instanceof Map) {
    return resolver.get(skuId) || null
  }
  if (Array.isArray(resolver)) {
    return resolver.find((s) => s.id === skuId) || null
  }
  return resolver[skuId] || null
}

/**
 * Encontra um objeto Produto vivo (ou por ID ou por código) usando a estrutura fornecida ou o expand.
 */
function findProdutoByCodigo(
  resolver: ProdutosResolver | undefined | null,
  codigo: string | number | null | undefined,
): ProdutoLike | null {
  if (!resolver || codigo === null || codigo === undefined) return null
  const trimmed = String(codigo).trim()
  if (!trimmed) return null

  if (typeof resolver === 'function') {
    return resolver(trimmed) || null
  }
  if (resolver instanceof Map) {
    // Procura por chave direta (id ou código) ou varre valores
    if (resolver.has(trimmed)) {
      const direct = resolver.get(trimmed)
      if (
        direct &&
        (direct.ativo === undefined || direct.ativo === null || Boolean(direct.ativo))
      ) {
        return direct
      }
    }
    for (const p of resolver.values()) {
      if (p && String(p.codigo || '').trim() === trimmed) {
        if (p.ativo === undefined || p.ativo === null || Boolean(p.ativo)) {
          return p
        }
      }
    }
    return null
  }
  if (Array.isArray(resolver)) {
    return (
      resolver.find(
        (p) =>
          p &&
          String(p.codigo || '').trim() === trimmed &&
          (p.ativo === undefined || p.ativo === null || Boolean(p.ativo)),
      ) || null
    )
  }
  // Record<string, ProdutoLike>
  if (resolver[trimmed]) {
    const direct = resolver[trimmed]
    if (direct && (direct.ativo === undefined || direct.ativo === null || Boolean(direct.ativo))) {
      return direct
    }
  }
  for (const key of Object.keys(resolver)) {
    const p = resolver[key]
    if (p && String(p.codigo || '').trim() === trimmed) {
      if (p.ativo === undefined || p.ativo === null || Boolean(p.ativo)) {
        return p
      }
    }
  }
  return null
}

/**
 * Resolve o custo unitário de receita de um produto preparado de forma recursiva.
 * Profundidade máxima de 5 níveis e proteção contra dependências cíclicas.
 */
export function resolverCustoProdutoRecursivo(
  produtoId: string,
  subComponentes: SubComponentesResolver | undefined | null,
  skus?: SkusResolver | null,
  depth = 1,
  visited: Set<string> = new Set(),
  produtos?: ProdutosResolver | null,
): number {
  if (depth > 5) return 0
  if (!produtoId || visited.has(produtoId)) return 0

  const nextVisited = new Set(visited)
  nextVisited.add(produtoId)

  const subComps = getSubComponentesList(subComponentes, produtoId)
  if (!subComps || subComps.length === 0) {
    return 0
  }

  let soma = 0
  for (const comp of subComps) {
    const qtd = Number(comp.quantidade) || 0
    if (qtd <= 0) continue

    let custoUnit = 0
    if (comp.item_tipo === 'sku') {
      const skuObj = findSku(
        skus,
        comp.sku_id,
        comp.expand?.sku_id as unknown as SkuLike | undefined,
      )
      let bruto = skuObj?.custo !== undefined && skuObj?.custo !== null ? Number(skuObj.custo) : 0
      let fc =
        skuObj?.fator_correcao !== undefined && skuObj?.fator_correcao !== null
          ? Number(skuObj.fator_correcao)
          : 0

      // Fallback: se o SKU estiver inativo ou com custo zero, tentar resolver via produto vivo com o mesmo código
      //
      // NOTA (06/12/2026): o fallback para `produto.custo_medio` foi REMOVIDO.
      // Aquele campo era um espelho do custo da ficha, mantido por hooks — e um
      // espelho só existe para poder discordar da fonte. Aqui a fonte já é
      // resolvida ao vivo (recursivamente), então o espelho nunca era a resposta
      // certa; era apenas uma segunda opinião capaz de errar. Medido antes de
      // remover: 0 de 9 fichas mudavam de custo sem ele (Δ0).
      const isSkuInativo = skuObj?.ativo === false
      const codigoSku = skuObj?.codigo || (comp.expand?.sku_id as any)?.codigo
      if ((isSkuInativo || bruto <= 0) && codigoSku !== null && codigoSku !== undefined) {
        const prodSubstituto = findProdutoByCodigo(produtos, codigoSku)
        if (prodSubstituto && prodSubstituto.id) {
          const subReceita = resolverCustoProdutoRecursivo(
            prodSubstituto.id,
            subComponentes,
            skus,
            depth + 1,
            nextVisited,
            produtos,
          )
          if (subReceita > 0) {
            bruto = subReceita
            fc = 0
          }
        }
      }

      custoUnit = calcularCustoLiquido(bruto, fc)
    } else if (comp.item_tipo === 'produto') {
      const childProdId = comp.produto_componente_id
      if (childProdId) {
        custoUnit = resolverCustoProdutoRecursivo(
          childProdId,
          subComponentes,
          skus,
          depth + 1,
          nextVisited,
          produtos,
        )
      }
    }
    soma += qtd * custoUnit
  }

  return soma
}

/**
 * Retorna as informações detalhadas de custo (bruto, FC, líquido) para um componente da ficha técnica.
 */
export function getComponenteCustoInfo(
  item: ProdutoInsumo,
  subComponentes?: SubComponentesResolver | null,
  skus?: SkusResolver | null,
  produtos?: ProdutosResolver | null,
): ComponenteCustoInfo {
  if (item.item_tipo === 'sku') {
    const skuObj = findSku(skus, item.sku_id, item.expand?.sku_id as unknown as SkuLike | undefined)
    let custoBruto =
      skuObj?.custo !== undefined && skuObj?.custo !== null ? Number(skuObj.custo) : 0
    // Padronização: FC ausente/null/undefined usa 0 (sem majoração)
    let fatorCorrecao =
      skuObj?.fator_correcao !== undefined && skuObj?.fator_correcao !== null
        ? Number(skuObj.fator_correcao)
        : 0

    // Fallback por código: se SKU estiver inativo ou com custo zero, tentar resolver via produto vivo com o mesmo código
    // (sem o espelho `custo_medio` — ver a nota em resolverCustoProdutoRecursivo)
    const isSkuInativo = skuObj?.ativo === false
    const codigoSku = skuObj?.codigo || (item.expand?.sku_id as any)?.codigo
    if ((isSkuInativo || custoBruto <= 0) && codigoSku !== null && codigoSku !== undefined) {
      const prodSubstituto = findProdutoByCodigo(produtos, codigoSku)
      if (prodSubstituto && prodSubstituto.id) {
        const subReceita = resolverCustoProdutoRecursivo(
          prodSubstituto.id,
          subComponentes,
          skus,
          1,
          new Set(),
          produtos,
        )
        if (subReceita > 0) {
          custoBruto = subReceita
          fatorCorrecao = 0
        }
      }
    }

    const custoLiquido = calcularCustoLiquido(custoBruto, fatorCorrecao)
    return { custoBruto, fatorCorrecao, custoLiquido }
  }

  if (item.item_tipo === 'produto') {
    let prodId = item.produto_componente_id
    if (!prodId) {
      return { custoBruto: 0, fatorCorrecao: 0, custoLiquido: 0 }
    }
    const custoReceita = resolverCustoProdutoRecursivo(
      prodId,
      subComponentes,
      skus,
      1,
      new Set(),
      produtos,
    )
    return { custoBruto: custoReceita, fatorCorrecao: 0, custoLiquido: custoReceita }
  }

  return { custoBruto: 0, fatorCorrecao: 0, custoLiquido: 0 }
}

/**
 * Calcula o custo total da ficha técnica de um produto a partir de seus componentes.
 */
export function calcularCustoTotalFicha(
  componentes: ProdutoInsumo[] | undefined | null,
  subComponentes?: SubComponentesResolver | null,
  skus?: SkusResolver | null,
  produtos?: ProdutosResolver | null,
): number {
  if (!componentes || componentes.length === 0) return 0

  return componentes.reduce((acc, curr) => {
    const qtd = Number(curr.quantidade) || 0
    if (qtd <= 0) return acc

    const { custoLiquido } = getComponenteCustoInfo(curr, subComponentes, skus, produtos)
    return acc + custoLiquido * qtd
  }, 0)
}

/**
 * Calcula o CMV Teórico (%) dado o custo da ficha técnica e o preço de venda do produto.
 * Retorna null se não houver preço de venda ou se for <= 0.
 */
export function calcularCmvTeorico(
  custoTotal: number | null | undefined,
  precoVenda: number | null | undefined,
): number | null {
  if (custoTotal === null || custoTotal === undefined || custoTotal <= 0) return null
  if (precoVenda === null || precoVenda === undefined || precoVenda <= 0) return null
  return (custoTotal / precoVenda) * 100
}
