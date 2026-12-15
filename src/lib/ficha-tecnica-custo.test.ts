import { describe, it, expect } from 'vitest'
import {
  resolverCustoProdutoRecursivo,
  getComponenteCustoInfo,
  calcularCustoTotalFicha,
  calcularCmvTeorico,
} from './ficha-tecnica-custo'
import type { ProdutoInsumo } from '@/types/ficha-tecnica'
import type { SKU } from '@/types/inventory'

function mockInsumoSku(params: {
  id: string
  produto_id: string
  sku_id: string
  quantidade: number
  custo: number
  fator_correcao?: number | null
}): ProdutoInsumo {
  return {
    id: params.id,
    produto_id: params.produto_id,
    sku_id: params.sku_id,
    produto_componente_id: '',
    item_tipo: 'sku',
    quantidade: params.quantidade,
    unidade: 'KG',
    ordem: 1,
    observacao: '',
    created: '2026-01-01',
    updated: '2026-01-01',
    expand: {
      sku_id: {
        id: params.sku_id,
        nome: `SKU ${params.sku_id}`,
        custo: params.custo,
        fator_correcao: params.fator_correcao,
      } as unknown as SKU,
    },
  } as ProdutoInsumo
}

function mockInsumoProduto(params: {
  id: string
  produto_id: string
  produto_componente_id: string
  quantidade: number
  unidade?: string
}): ProdutoInsumo {
  return {
    id: params.id,
    produto_id: params.produto_id,
    sku_id: '',
    produto_componente_id: params.produto_componente_id,
    item_tipo: 'produto',
    quantidade: params.quantidade,
    unidade: params.unidade || 'Unid',
    ordem: 1,
    observacao: '',
    created: '2026-01-01',
    updated: '2026-01-01',
  } as ProdutoInsumo
}

describe('ficha-tecnica-custo', () => {
  describe('Insumo SKU com FC preenchido e null', () => {
    it('calcula custo líquido com FC null/undefined/0 usando default sem majoração (bruto puro)', () => {
      const itemNullFc = mockInsumoSku({
        id: 'i1',
        produto_id: 'p1',
        sku_id: 's1',
        quantidade: 0.5,
        custo: 100,
        fator_correcao: null,
      })

      const info = getComponenteCustoInfo(itemNullFc)
      expect(info.custoBruto).toBe(100)
      expect(info.fatorCorrecao).toBe(0)
      expect(info.custoLiquido).toBe(100)

      const total = calcularCustoTotalFicha([itemNullFc])
      expect(total).toBe(50) // 0.5 * 100
    })

    it('calcula custo líquido majorado quando FC está preenchido (> 0)', () => {
      // 110 / (1 - 0.28) = 152.7777...
      const itemComFc = mockInsumoSku({
        id: 'i2',
        produto_id: 'p1',
        sku_id: 's2',
        quantidade: 0.3,
        custo: 110,
        fator_correcao: 28,
      })

      const info = getComponenteCustoInfo(itemComFc)
      expect(info.custoBruto).toBe(110)
      expect(info.fatorCorrecao).toBe(28)
      expect(info.custoLiquido).toBeCloseTo(152.78, 2)

      const total = calcularCustoTotalFicha([itemComFc])
      expect(total).toBeCloseTo(45.83, 2)
    })
  })

  describe('Componente Preparado (item_tipo: produto)', () => {
    it('resolve receita de 1 nível de profundidade', () => {
      // Preparado "Molho Especial" (prep1) usa 0.2 kg de tomate (custo 10) + 0.1 kg de tempero (custo 20)
      // Custo prep1 = (0.2 * 10) + (0.1 * 20) = 2 + 2 = 4
      const subReceitas: Record<string, ProdutoInsumo[]> = {
        prep1: [
          mockInsumoSku({
            id: 'sub1',
            produto_id: 'prep1',
            sku_id: 's_tomate',
            quantidade: 0.2,
            custo: 10,
          }),
          mockInsumoSku({
            id: 'sub2',
            produto_id: 'prep1',
            sku_id: 's_tempero',
            quantidade: 0.1,
            custo: 20,
          }),
        ],
      }

      // Produto final "Pizza" usa 2 unidades de prep1 + 1 kg de queijo (custo 30)
      const fichaPizza: ProdutoInsumo[] = [
        mockInsumoProduto({
          id: 'pz1',
          produto_id: 'pizza',
          produto_componente_id: 'prep1',
          quantidade: 2,
        }),
        mockInsumoSku({
          id: 'pz2',
          produto_id: 'pizza',
          sku_id: 's_queijo',
          quantidade: 1,
          custo: 30,
        }),
      ]

      const custoPrep = resolverCustoProdutoRecursivo('prep1', subReceitas)
      expect(custoPrep).toBe(4)

      const infoPrep = getComponenteCustoInfo(fichaPizza[0], subReceitas)
      expect(infoPrep.custoBruto).toBe(4)
      expect(infoPrep.fatorCorrecao).toBe(0)
      expect(infoPrep.custoLiquido).toBe(4)

      // Custo total pizza: 2 * 4 + 1 * 30 = 8 + 30 = 38
      const custoTotal = calcularCustoTotalFicha(fichaPizza, subReceitas)
      expect(custoTotal).toBe(38)
    })

    it('resolve receita aninhada de múltiplos níveis (nível 2 e 3)', () => {
      // Base (lvl3): sku_farinha custo 5 * 2 = 10
      // Massa (lvl2): usa 1 Base (10) + sku_fermento custo 2 * 1 = 12
      // Kit (lvl1): usa 1 Massa (12) + sku_embalagem custo 3 * 1 = 15
      // Produto final: usa 1 Kit (15) + recheio 25 = 40
      const subReceitas = new Map<string, ProdutoInsumo[]>([
        [
          'lvl3_base',
          [
            mockInsumoSku({
              id: 'l3',
              produto_id: 'lvl3_base',
              sku_id: 's_farinha',
              quantidade: 2,
              custo: 5,
            }),
          ],
        ],
        [
          'lvl2_massa',
          [
            mockInsumoProduto({
              id: 'l2_1',
              produto_id: 'lvl2_massa',
              produto_componente_id: 'lvl3_base',
              quantidade: 1,
            }),
            mockInsumoSku({
              id: 'l2_2',
              produto_id: 'lvl2_massa',
              sku_id: 's_fermento',
              quantidade: 1,
              custo: 2,
            }),
          ],
        ],
        [
          'lvl1_kit',
          [
            mockInsumoProduto({
              id: 'l1_1',
              produto_id: 'lvl1_kit',
              produto_componente_id: 'lvl2_massa',
              quantidade: 1,
            }),
            mockInsumoSku({
              id: 'l1_2',
              produto_id: 'lvl1_kit',
              sku_id: 's_embalagem',
              quantidade: 1,
              custo: 3,
            }),
          ],
        ],
      ])

      const custoLvl1 = resolverCustoProdutoRecursivo('lvl1_kit', subReceitas)
      expect(custoLvl1).toBe(15)

      const produtoFinal: ProdutoInsumo[] = [
        mockInsumoProduto({
          id: 'pf_1',
          produto_id: 'p_final',
          produto_componente_id: 'lvl1_kit',
          quantidade: 1,
        }),
        mockInsumoSku({
          id: 'pf_2',
          produto_id: 'p_final',
          sku_id: 's_recheio',
          quantidade: 1,
          custo: 25,
        }),
      ]

      const custoFinal = calcularCustoTotalFicha(produtoFinal, subReceitas)
      expect(custoFinal).toBe(40)
    })

    it('protege contra ciclos de dependência (A -> B -> A)', () => {
      const subReceitasComCiclo: Record<string, ProdutoInsumo[]> = {
        prodA: [
          mockInsumoProduto({
            id: 'a1',
            produto_id: 'prodA',
            produto_componente_id: 'prodB',
            quantidade: 1,
          }),
          mockInsumoSku({
            id: 'a2',
            produto_id: 'prodA',
            sku_id: 's_a',
            quantidade: 1,
            custo: 10,
          }),
        ],
        prodB: [
          mockInsumoProduto({
            id: 'b1',
            produto_id: 'prodB',
            produto_componente_id: 'prodA',
            quantidade: 1,
          }),
          mockInsumoSku({
            id: 'b2',
            produto_id: 'prodB',
            sku_id: 's_b',
            quantidade: 1,
            custo: 5,
          }),
        ],
      }

      // Ao resolver prodA, ele entra em prodB, que tentaria voltar para prodA.
      // O visited Set impede re-entrada em prodA (retorna 0 para essa chamada cíclica),
      // somando apenas os componentes sem ciclo: prodB = 5 + 0 = 5; prodA = 10 + 1 * 5 = 15.
      expect(() => {
        const custoA = resolverCustoProdutoRecursivo('prodA', subReceitasComCiclo)
        expect(custoA).toBe(15)
      }).not.toThrow()
    })

    it('respeita a profundidade máxima de 5 níveis', () => {
      // Cria cadeia p1 -> p2 -> p3 -> p4 -> p5 -> p6 -> p7
      const subReceitasProfunda: Record<string, ProdutoInsumo[]> = {}
      for (let i = 1; i <= 6; i++) {
        subReceitasProfunda[`p${i}`] = [
          mockInsumoProduto({
            id: `ip${i}`,
            produto_id: `p${i}`,
            produto_componente_id: `p${i + 1}`,
            quantidade: 1,
          }),
          mockInsumoSku({
            id: `is${i}`,
            produto_id: `p${i}`,
            sku_id: `s${i}`,
            quantidade: 1,
            custo: 1,
          }),
        ]
      }
      subReceitasProfunda['p7'] = [
        mockInsumoSku({
          id: 'is7',
          produto_id: 'p7',
          sku_id: 's7',
          quantidade: 1,
          custo: 100,
        }),
      ]

      // p1 (depth 1) -> p2 (2) -> p3 (3) -> p4 (4) -> p5 (5) -> p6 (6 > 5 -> retorna 0)
      const custo = resolverCustoProdutoRecursivo('p1', subReceitasProfunda)
      // Deve somar apenas os skus de p1 até p5 (1 * 5 = 5), e p6 é descartado por depth > 5
      expect(custo).toBe(5)
    })
  })

  describe('Fallback para produto vivo por código quando SKU é inativo ou tem custo zero', () => {
    it('componente apontando para sku inativo com produto vivo de mesmo codigo resolve o custo do produto', () => {
      // Cenário idêntico ao Kit Pizza Grande (3011710):
      // - SKU 'ah7kpeqoztfa4wx' inativo (ativo: false), custo: 0
      // - Produto 'wooiuwxl673s3q5' ativo (ativo: true), código 3011710, com sub-receita de R$ 3,75
      const skuInativo = {
        id: 'ah7kpeqoztfa4wx',
        codigo: '3011710',
        nome: 'Kit Pizza Grande',
        ativo: false,
        custo: 0,
        fator_correcao: null,
      }

      const subReceitaKitPizza = [
        mockInsumoSku({
          id: 'sub_kit_1',
          produto_id: 'wooiuwxl673s3q5',
          sku_id: 's_caixa',
          quantidade: 1,
          custo: 2.5,
        }),
        mockInsumoSku({
          id: 'sub_kit_2',
          produto_id: 'wooiuwxl673s3q5',
          sku_id: 's_lacre',
          quantidade: 1,
          custo: 1.25,
        }),
      ]

      const subReceitas: Record<string, ProdutoInsumo[]> = {
        wooiuwxl673s3q5: subReceitaKitPizza,
      }

      const produtosVivos = [
        {
          id: 'wooiuwxl673s3q5',
          codigo: '3011710',
          nome: 'Kit Pizza Grande',
          ativo: true,
          custo_medio: 2.6162,
          tipo: 'Producao',
        },
      ]

      // Linha de Ficha Técnica antiga da Benedetta apontando para item_tipo='sku'
      const itemBenedetta: ProdutoInsumo = {
        id: 'fehgx6blnt2fd60',
        produto_id: '7wm7yof2cu1aoc4',
        sku_id: 'ah7kpeqoztfa4wx',
        produto_componente_id: '',
        item_tipo: 'sku',
        quantidade: 1,
        unidade: 'Unid',
        ordem: 1,
        observacao: '',
        created: '2026-01-01',
        updated: '2026-01-01',
        expand: {
          sku_id: skuInativo as unknown as SKU,
        },
      } as ProdutoInsumo

      // Sem o resolver de produtos, devolveria 0
      const infoSemFallback = getComponenteCustoInfo(itemBenedetta, subReceitas, [skuInativo])
      expect(infoSemFallback.custoLiquido).toBe(0)

      // Com o resolver de produtos (fallback por código ativo), deve resolver a sub-receita do produto vivo (R$ 3,75)
      const infoComFallback = getComponenteCustoInfo(
        itemBenedetta,
        subReceitas,
        [skuInativo],
        produtosVivos,
      )
      expect(infoComFallback.custoBruto).toBe(3.75)
      expect(infoComFallback.fatorCorrecao).toBe(0)
      expect(infoComFallback.custoLiquido).toBe(3.75)

      // Cálculo total da ficha com fallback
      const totalFicha = calcularCustoTotalFicha(
        [itemBenedetta],
        subReceitas,
        [skuInativo],
        produtosVivos,
      )
      expect(totalFicha).toBe(3.75)
    })
  })

  describe('Cálculo de CMV Teórico', () => {
    it('calcula CMV corretamente (% custo / preço venda)', () => {
      // Custo 35.96 e preço venda 116 -> 31.0%
      const cmv = calcularCmvTeorico(35.96, 116)
      expect(cmv).not.toBeNull()
      expect(cmv!).toBeCloseTo(31.0, 1)
    })

    it('retorna null quando custo ou preço de venda é <= 0 ou ausente', () => {
      expect(calcularCmvTeorico(0, 116)).toBeNull()
      expect(calcularCmvTeorico(null, 116)).toBeNull()
      expect(calcularCmvTeorico(35.96, 0)).toBeNull()
      expect(calcularCmvTeorico(35.96, null)).toBeNull()
      expect(calcularCmvTeorico(35.96, -10)).toBeNull()
    })
  })
})
