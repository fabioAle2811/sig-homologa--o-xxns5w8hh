import { describe, it, expect } from 'vitest'
import { sugerirSku, montarIndice, type IndicesHistorico } from './sugestao-depara'

/**
 * A sugestão é o que faz a fila ser utilizável: sem ela, cada item exige
 * digitar. Mas sugestão errada aceita por confiança é PIOR que fila vazia —
 * ela grava um vínculo errado que ninguém confere depois.
 *
 * Estes testes travam as três camadas e, principalmente, o silêncio.
 */

const vazio: IndicesHistorico = {
  deparaPorCodigo: {},
  deparaPorDescricao: {},
  historicoPorCodigo: {},
  historicoPorDescricao: {},
}

describe('camada 1 — de-para por código do fornecedor', () => {
  it('usa o código quando o par fornecedor+código já está no de-para', () => {
    const idx = { ...vazio, deparaPorCodigo: { 'f1|1234': 'skuA' } }
    const r = sugerirSku({ fornecedor: 'f1', codigo_xml: '1234', descricao_xml: 'X' }, idx)
    expect(r).toEqual({ tipo: 'sugestao', sugestao: { sku: 'skuA', camada: 'depara_codigo' } })
  })

  it('não mistura fornecedores com o mesmo código', () => {
    // O código 1234 do fornecedor f2 pode ser OUTRO produto.
    const idx = { ...vazio, deparaPorCodigo: { 'f1|1234': 'skuA' } }
    const r = sugerirSku({ fornecedor: 'f2', codigo_xml: '1234', descricao_xml: 'X' }, idx)
    expect(r).toEqual({ tipo: 'nenhuma' })
  })
})

describe('camada 2 — histórico por código', () => {
  it('usa o histórico quando é coerente com a descrição', () => {
    const idx = {
      ...vazio,
      historicoPorCodigo: { 'f1|99': 'skuB' },
      historicoPorDescricao: { 'f1|batata rustica': 'skuB' },
    }
    const r = sugerirSku(
      { fornecedor: 'f1', codigo_xml: '99', descricao_xml: 'BATATA RÚSTICA' },
      idx,
    )
    expect(r).toEqual({ tipo: 'sugestao', sugestao: { sku: 'skuB', camada: 'historico_codigo' } })
  })

  it('código e descrição apontando para SKUs diferentes é CONFLITO, não escolha', () => {
    // O fornecedor reutilizou o código 99 para outro produto. Escolher a
    // descrição em silêncio gravaria um vínculo que ninguém confere depois.
    const idx = {
      ...vazio,
      historicoPorCodigo: { 'f1|99': 'skuB' },
      historicoPorDescricao: { 'f1|bacon suino': 'skuC' },
    }
    const r = sugerirSku({ fornecedor: 'f1', codigo_xml: '99', descricao_xml: 'BACON SUINO' }, idx)
    expect(r).toEqual({ tipo: 'conflito', codigo: 'skuB', descricao: 'skuC' })
  })
})

describe('camada 3 — descrição idêntica', () => {
  it('cai para o de-para por descrição', () => {
    const idx = { ...vazio, deparaPorDescricao: { 'f1|gorgonzola kg': 'skuD' } }
    const r = sugerirSku({ fornecedor: 'f1', codigo_xml: '', descricao_xml: 'GORGONZOLA KG' }, idx)
    expect(r).toEqual({ tipo: 'sugestao', sugestao: { sku: 'skuD', camada: 'depara_descricao' } })
  })

  it('depois do de-para, tenta o histórico por descrição', () => {
    const idx = { ...vazio, historicoPorDescricao: { 'f1|tomate italiano': 'skuE' } }
    const r = sugerirSku(
      { fornecedor: 'f1', codigo_xml: '', descricao_xml: 'TOMATE ITALIANO' },
      idx,
    )
    expect(r).toEqual({
      tipo: 'sugestao',
      sugestao: { sku: 'skuE', camada: 'historico_descricao' },
    })
  })
})

describe('silêncio é resultado legítimo', () => {
  it('sem nenhum histórico não sugere nada', () => {
    const r = sugerirSku({ fornecedor: 'f1', codigo_xml: 'x', descricao_xml: 'Y' }, vazio)
    expect(r).toEqual({ tipo: 'nenhuma' })
  })

  it('descrição parecida mas não idêntica não sugere', () => {
    // Casar por palavra solta foi o que produziu "BACON SUINO" -> "Esponja".
    const idx = { ...vazio, deparaPorDescricao: { 'f1|queijo mussarela': 'skuQ' } }
    const r = sugerirSku(
      { fornecedor: 'f1', codigo_xml: '', descricao_xml: 'QUEIJO MUSSARELA FATIADO' },
      idx,
    )
    expect(r).toEqual({ tipo: 'nenhuma' })
  })

  it('item sem código e sem descrição não lança', () => {
    expect(() =>
      sugerirSku({ fornecedor: 'f1', codigo_xml: '', descricao_xml: '' }, vazio),
    ).not.toThrow()
  })
})

describe('montarIndice', () => {
  it('ignora registro sem fornecedor ou sem sku', () => {
    const idx = montarIndice(
      [
        { fornecedor: '', codigo_xml: '1', descricao_xml: 'a', sku: 's1' },
        { fornecedor: 'f1', codigo_xml: '2', descricao_xml: 'b', sku: '' },
        { fornecedor: 'f1', codigo_xml: '3', descricao_xml: 'c', sku: 's3' },
      ],
      'codigo',
    )
    expect(Object.keys(idx)).toEqual(['f1|3'])
  })

  it('índice de descrição normaliza o texto', () => {
    const idx = montarIndice(
      [{ fornecedor: 'f1', codigo_xml: '', descricao_xml: 'TOMATE ITALIANO', sku: 's1' }],
      'descricao',
    )
    expect(idx['f1|tomate italiano']).toBe('s1')
  })
})
