// Valor digitado na linha da parcela quando o lote tem vários itens (18/12/2026).
// Caso real: NF 161241 (Wine Bodegas W2W, 5 itens x 3 parcelas). Trocar a parcela
// de 335,72 para 335,71 fazia a linha virar 613,34: o valor ia inteiro para o
// registro do 1º item e os outros quatro mantinham a sua parte.
import { describe, expect, it } from 'vitest'
import { repartirValorDaParcela } from './lancamento-lote/utilitarios'

const soma = (v: number[]) => Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100

describe('repartirValorDaParcela', () => {
  it('NF 161241: 335,72 -> 335,71 fecha exato e muda no máximo 1 centavo por item', () => {
    const atuais = [58.09, 63.35, 71.04, 116.88, 26.36] // soma 335,72
    expect(soma(atuais)).toBe(335.72)
    const novos = repartirValorDaParcela(atuais, 335.71)
    expect(soma(novos)).toBe(335.71)
    novos.forEach((v, i) => expect(Math.abs(v - atuais[i])).toBeLessThanOrEqual(0.0100001))
  })

  it('mantém a proporção entre os itens', () => {
    const novos = repartirValorDaParcela([100, 300], 200)
    expect(novos).toEqual([50, 150])
  })

  it('centavo que sobra vai para quem tem o maior resto, e a soma fecha', () => {
    const novos = repartirValorDaParcela([1, 1, 1], 100)
    expect(soma(novos)).toBe(100)
    expect(novos.sort()).toEqual([33.33, 33.33, 33.34])
  })

  it('sem base (tudo zero) reparte em partes iguais', () => {
    expect(repartirValorDaParcela([0, 0], 10)).toEqual([5, 5])
  })

  it('apagar o campo zera todos os itens da parcela', () => {
    expect(repartirValorDaParcela([58.09, 63.35], 0)).toEqual([0, 0])
  })

  it('um item só recebe o valor inteiro', () => {
    expect(repartirValorDaParcela([12.34], 99.99)).toEqual([99.99])
  })

  it('nenhum item devolve lista vazia', () => {
    expect(repartirValorDaParcela([], 50)).toEqual([])
  })
})
