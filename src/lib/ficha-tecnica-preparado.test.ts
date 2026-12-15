import { describe, it, expect } from 'vitest'
import {
  resolverCustoProdutoRecursivo,
  getComponenteCustoInfo,
  calcularCustoTotalFicha,
} from './ficha-tecnica-custo'
import type { ProdutoInsumo } from '@/types/ficha-tecnica'
import type { SKU } from '@/types/inventory'
import type { ProdutoComponenteSelectorItem } from '@/types/ficha-tecnica'

describe('Ficha Técnica - Adição de Produtos Preparados como Componentes', () => {
  it('calcula o custo correto para item_tipo="produto" adicionado em ficha Produção (ex: Base Pizza 3013604)', () => {
    // Base Pizza (id: 'prod_base_pizza', codigo: '3013604')
    // Composta por Farinha (0.2 kg * R$ 8,00 = R$ 1,60) + Azeite (0.02 L * R$ 45,00 = R$ 0,90) = R$ 2,50
    const skuFarinha: SKU = {
      id: 'sku_farinha',
      codigo: '1001',
      item: 'Farinha de Trigo Especial',
      custo: 8.0,
      fator_correcao: 0,
    } as unknown as SKU

    const skuAzeite: SKU = {
      id: 'sku_azeite',
      codigo: '1002',
      item: 'Azeite Extra Virgem',
      custo: 45.0,
      fator_correcao: 0,
    } as unknown as SKU

    const subReceitas = new Map<string, ProdutoInsumo[]>([
      [
        'prod_base_pizza',
        [
          {
            id: 'sub_item_1',
            produto_id: 'prod_base_pizza',
            item_tipo: 'sku',
            sku_id: 'sku_farinha',
            produto_componente_id: '',
            quantidade: 0.2,
            unidade: 'KG',
            ordem: 1,
            created: '2026-01-01',
            updated: '2026-01-01',
            expand: { sku_id: skuFarinha },
          } as ProdutoInsumo,
          {
            id: 'sub_item_2',
            produto_id: 'prod_base_pizza',
            item_tipo: 'sku',
            sku_id: 'sku_azeite',
            produto_componente_id: '',
            quantidade: 0.02,
            unidade: 'L',
            ordem: 2,
            created: '2026-01-01',
            updated: '2026-01-01',
            expand: { sku_id: skuAzeite },
          } as ProdutoInsumo,
        ],
      ],
    ])

    const produtosDisponiveis: ProdutoComponenteSelectorItem[] = [
      {
        id: 'prod_base_pizza',
        codigo: 3013604,
        nome: 'Base Pizza',
        preco_venda: 0,
        unidade_compra: 'Unid',
        tipo: 'Producao',
        filial_id: 'filial_1',
        collectionId: 'produtos',
        collectionName: 'produtos',
        created: '2026-01-01',
        updated: '2026-01-01',
      },
    ]

    // Componente recém adicionado na Ficha Técnica da Benedetta:
    // item_tipo = 'produto', produto_componente_id = 'prod_base_pizza', quantidade = 1
    const componenteAdicionado: ProdutoInsumo = {
      id: 'comp_benedetta_base',
      produto_id: 'prod_benedetta',
      item_tipo: 'produto',
      produto_componente_id: 'prod_base_pizza',
      sku_id: '',
      quantidade: 1.0,
      unidade: 'Unid',
      ordem: 2,
      created: '2026-01-01',
      updated: '2026-01-01',
    } as ProdutoInsumo

    // 1. O custo recursivo da Base Pizza deve ser R$ 2,50
    const custoRecursivo = resolverCustoProdutoRecursivo(
      'prod_base_pizza',
      subReceitas,
      [skuFarinha, skuAzeite],
      1,
      new Set(),
      produtosDisponiveis,
    )
    expect(custoRecursivo).toBeCloseTo(2.5, 2)

    // 2. getComponenteCustoInfo deve retornar custo unitário bruto e líquido = R$ 2,50
    const custoInfo = getComponenteCustoInfo(
      componenteAdicionado,
      subReceitas,
      [skuFarinha, skuAzeite],
      produtosDisponiveis,
    )
    expect(custoInfo.custoBruto).toBeCloseTo(2.5, 2)
    expect(custoInfo.custoLiquido).toBeCloseTo(2.5, 2)

    // 3. Ficha com Kit Pizza Grande (R$ 3,75) + Base Pizza (R$ 2,50) = R$ 6,25
    const componenteKit: ProdutoInsumo = {
      id: 'comp_benedetta_kit',
      produto_id: 'prod_benedetta',
      item_tipo: 'produto',
      produto_componente_id: 'prod_kit_pizza',
      sku_id: '',
      quantidade: 1.0,
      unidade: 'Unid',
      ordem: 1,
      created: '2026-01-01',
      updated: '2026-01-01',
    } as ProdutoInsumo

    subReceitas.set('prod_kit_pizza', [
      {
        id: 'sub_kit_1',
        produto_id: 'prod_kit_pizza',
        item_tipo: 'sku',
        sku_id: 'sku_farinha',
        produto_componente_id: '',
        quantidade: 0.3, // 0.3 * 8 = 2.40
        unidade: 'KG',
        ordem: 1,
        created: '2026-01-01',
        updated: '2026-01-01',
        expand: { sku_id: skuFarinha },
      } as ProdutoInsumo,
      {
        id: 'sub_kit_2',
        produto_id: 'prod_kit_pizza',
        item_tipo: 'sku',
        sku_id: 'sku_azeite',
        produto_componente_id: '',
        quantidade: 0.03, // 0.03 * 45 = 1.35
        unidade: 'L',
        ordem: 2,
        created: '2026-01-01',
        updated: '2026-01-01',
        expand: { sku_id: skuAzeite },
      } as ProdutoInsumo,
    ])

    const totalFicha = calcularCustoTotalFicha(
      [componenteKit, componenteAdicionado],
      subReceitas,
      [skuFarinha, skuAzeite],
      produtosDisponiveis,
    )
    // 2.40 + 1.35 = 3.75 + 2.50 = 6.25
    expect(totalFicha).toBeCloseTo(6.25, 2)
  })

  it('herança de unidade funciona corretamente conforme item_tipo (sku vs produto)', () => {
    const skus = [{ id: 'sku_1', codigo: '1001', item: 'Farinha', unidade_contagem: 'KG' }]
    const produtos = [
      { id: 'prod_1', codigo: '3013604', nome: 'Base Pizza', unidade_compra: 'Unid' },
    ]

    const resolveItemTipo = (itemId: string): 'sku' | 'produto' => {
      if (produtos.some((p) => p.id === itemId)) return 'produto'
      return 'sku'
    }

    const getInheritedUnit = (itemId: string): string | null => {
      const tipo = resolveItemTipo(itemId)
      if (tipo === 'sku') {
        return skus.find((s) => s.id === itemId)?.unidade_contagem || null
      }
      return produtos.find((p) => p.id === itemId)?.unidade_compra || null
    }

    expect(resolveItemTipo('sku_1')).toBe('sku')
    expect(getInheritedUnit('sku_1')).toBe('KG')

    expect(resolveItemTipo('prod_1')).toBe('produto')
    expect(getInheritedUnit('prod_1')).toBe('Unid')
  })

  it('exclui a própria ficha técnica para evitar autorreferência e filtra apenas preparados', () => {
    const produtoAtualId = 'prod_benedetta'
    const produtosDisponiveis = [
      { id: 'prod_benedetta', codigo: '3011700', nome: 'Pizza Benedetta', tipo: 'Producao' },
      { id: 'prod_base', codigo: '3013604', nome: 'Base Pizza', tipo: 'Producao' },
      { id: 'prod_kit', codigo: '3011710', nome: 'Kit Pizza Grande', tipo: 'Producao' },
      { id: 'prod_revenda', codigo: '4010100', nome: 'Coca Cola 2L', tipo: 'Revenda' },
    ]

    // Filtro simulando produtosPreparadosDisponiveis
    const preparados = produtosDisponiveis.filter((p) => {
      if (p.id === produtoAtualId) return false
      return p.tipo === 'Producao'
    })

    expect(preparados.map((p) => p.codigo)).toEqual(['3013604', '3011710'])
    expect(preparados.some((p) => p.id === produtoAtualId)).toBe(false)
  })
})
