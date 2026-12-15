import { describe, it, expect } from 'vitest'
import {
  avaliarStatusCusto,
  calcularLinhaSnapshot,
  calcularTotaisSnapshot,
  pertenceAFilial,
  type ItemSnapshotBase,
} from './fechamento-regras'

describe('fechamento-regras: consolidação de estoque valorizado', () => {
  it('SKU com custo zero vira status "Sem custo"', () => {
    const skuZero: ItemSnapshotBase = {
      item_tipo: 'sku',
      id: 'sku1',
      codigo: '1001',
      nome: 'Farinha Especial',
      unidade: 'KG',
      quantidade: 50,
      custo_unitario: 0,
    }

    const resultado = avaliarStatusCusto(skuZero)
    expect(resultado.status_custo).toBe('Sem custo')
    expect(resultado.componentes_sem_custo).toBe(0)

    const linha = calcularLinhaSnapshot(skuZero)
    expect(linha.status_custo).toBe('Sem custo')
    expect(linha.valor_total).toBe(0)
    expect(linha.origem_quantidade).toBe('saldo_atual')
    expect(linha.sku_id).toBe('sku1')
  })

  it('SKU com custo > 0 vira status "Calculado" sem noção de componente', () => {
    const skuComCusto: ItemSnapshotBase = {
      item_tipo: 'sku',
      id: 'sku2',
      codigo: '1002',
      nome: 'Queijo Muçarela',
      unidade: 'KG',
      quantidade: 10.5,
      custo_unitario: 35.5,
    }

    const resultado = avaliarStatusCusto(skuComCusto)
    expect(resultado.status_custo).toBe('Calculado')
    expect(resultado.componentes_sem_custo).toBe(0)

    const linha = calcularLinhaSnapshot(skuComCusto)
    expect(linha.status_custo).toBe('Calculado')
    expect(linha.valor_total).toBe(372.75)
  })

  it('Produto com custo zero vira "Sem custo" mesmo se tiver ficha', () => {
    const prodZero: ItemSnapshotBase = {
      item_tipo: 'produto',
      id: 'prod1',
      codigo: '2001',
      nome: 'Pizza Margherita',
      unidade: 'UN',
      quantidade: 5,
      custo_unitario: 0,
      componentes: [
        { item_tipo: 'sku', sku_id: 's1', custo: 10 },
        { item_tipo: 'sku', sku_id: 's2', custo: 5 },
      ],
    }

    const resultado = avaliarStatusCusto(prodZero)
    expect(resultado.status_custo).toBe('Sem custo')
  })

  it('Produto com custo > 0 mas com componentes sem custo vira status "Parcial" e conta componentes', () => {
    const prodParcial: ItemSnapshotBase = {
      item_tipo: 'produto',
      id: 'prod2',
      codigo: '2002',
      nome: 'Pizza Calabresa Especial',
      unidade: 'UN',
      quantidade: 8,
      custo_unitario: 28.5,
      componentes: [
        { item_tipo: 'sku', sku_id: 's1', custo: 15 },
        { item_tipo: 'sku', sku_id: 's2', custo: 0 }, // sem custo
        { item_tipo: 'produto', produto_componente_id: 'sub1', custo: 0 }, // sem custo
        { item_tipo: 'sku', sku_id: 's3', custo: 5 },
      ],
    }

    const resultado = avaliarStatusCusto(prodParcial)
    expect(resultado.status_custo).toBe('Parcial')
    expect(resultado.componentes_sem_custo).toBe(2)

    const linha = calcularLinhaSnapshot(prodParcial)
    expect(linha.status_custo).toBe('Parcial')
    expect(linha.componentes_sem_custo).toBe(2)
    expect(linha.valor_total).toBe(228)
  })

  it('Produto com custo > 0 e todos componentes com custo vira status "Calculado"', () => {
    const prodCalculado: ItemSnapshotBase = {
      item_tipo: 'produto',
      id: 'prod3',
      codigo: '2003',
      nome: 'Pizza Quatro Queijos',
      unidade: 'UN',
      quantidade: 4,
      custo_unitario: 32,
      componentes: [
        { item_tipo: 'sku', sku_id: 's1', custo: 10 },
        { item_tipo: 'sku', sku_id: 's2', custo: 12 },
        { item_tipo: 'sku', sku_id: 's3', custo: 10 },
      ],
    }

    const resultado = avaliarStatusCusto(prodCalculado)
    expect(resultado.status_custo).toBe('Calculado')
    expect(resultado.componentes_sem_custo).toBe(0)

    const linha = calcularLinhaSnapshot(prodCalculado)
    expect(linha.status_custo).toBe('Calculado')
    expect(linha.componentes_sem_custo).toBe(0)
    expect(linha.valor_total).toBe(128)
  })

  it('Calcula totais do snapshot com soma de valores e cobertura percentual com 1 casa decimal', () => {
    const linhas = [
      calcularLinhaSnapshot({
        item_tipo: 'sku',
        id: 's1',
        codigo: '1',
        nome: 'Item 1',
        unidade: 'UN',
        quantidade: 10,
        custo_unitario: 20,
      }), // Calculado (200)
      calcularLinhaSnapshot({
        item_tipo: 'sku',
        id: 's2',
        codigo: '2',
        nome: 'Item 2',
        unidade: 'UN',
        quantidade: 5,
        custo_unitario: 0,
      }), // Sem custo (0)
      calcularLinhaSnapshot({
        item_tipo: 'produto',
        id: 'p1',
        codigo: '3',
        nome: 'Item 3',
        unidade: 'UN',
        quantidade: 2,
        custo_unitario: 50,
        componentes: [{ item_tipo: 'sku', sku_id: 's1', custo: 0 }],
      }), // Parcial (100)
    ]

    const totais = calcularTotaisSnapshot(linhas)
    expect(totais.itens_total).toBe(3)
    expect(totais.itens_calculados).toBe(1)
    expect(totais.itens_parciais).toBe(1)
    expect(totais.itens_sem_custo).toBe(1)
    expect(totais.valor_total).toBe(300)
    // 1 / 3 * 100 = 33.3%
    expect(totais.cobertura_percentual).toBe(33.3)
  })

  it('Verifica regra de pertencimento à filial (ID, nome, array ou curingas)', () => {
    expect(pertenceAFilial('["alx0niqww620p6p"]', 'alx0niqww620p6p', 'Spazio Santo Disco')).toBe(
      true,
    )
    expect(pertenceAFilial('["v14tbr3kz57k5xn"]', 'alx0niqww620p6p', 'Spazio Santo Disco')).toBe(
      false,
    )
    expect(pertenceAFilial('["TODAS"]', 'alx0niqww620p6p', 'Spazio Santo Disco')).toBe(true)
    expect(pertenceAFilial('["AMBAS"]', 'alx0niqww620p6p', 'Spazio Santo Disco')).toBe(true)
    expect(pertenceAFilial('Spazio', 'alx0niqww620p6p', 'Spazio Santo Disco')).toBe(true)
    expect(pertenceAFilial(null, 'alx0niqww620p6p', 'Spazio Santo Disco')).toBe(false)
  })
})
