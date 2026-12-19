// Tabela item x parcela que fecha nas duas somas (18/12/2026).
// Caso real: NF 161241 — 5 itens, parcelas digitadas 335,71 x 3 gravavam
// 335,72 / 335,72 / 335,69 porque o salvar arredondava item a item.
import { describe, expect, it } from 'vitest'
import { montarTabelaItensParcelas } from './lancamento-lote/utilitarios'

const c = (v: number) => Math.round(v * 100)
const somaLinha = (t: number[][], i: number) => t[i].reduce((a, b) => a + c(b), 0)
const somaColuna = (t: number[][], j: number) => t.reduce((a, l) => a + c(l[j]), 0)

function confere(itens: number[], parcelas: number[]) {
  const t = montarTabelaItensParcelas(itens, parcelas)
  expect(t).not.toBeNull()
  const tab = t as number[][]
  const totalItens = itens.reduce((a, b) => a + c(b), 0)
  const totalParc = parcelas.reduce((a, b) => a + c(b), 0)
  itens.forEach((v, i) => expect(somaLinha(tab, i)).toBe(c(v)))
  parcelas.forEach((v, j) => {
    const alvo = j === parcelas.length - 1 ? c(v) + (totalItens - totalParc) : c(v)
    expect(somaColuna(tab, j)).toBe(alvo)
  })
  // nenhuma célula a mais de 1 centavo da proporção exata
  itens.forEach((vi, i) =>
    parcelas.forEach((_, j) => {
      const exato =
        (c(vi) *
          (j === parcelas.length - 1
            ? c(parcelas[j]) + (totalItens - totalParc)
            : c(parcelas[j]))) /
        totalItens
      expect(Math.abs(c(tab[i][j]) - exato)).toBeLessThan(1)
    }),
  )
  return tab
}

describe('montarTabelaItensParcelas', () => {
  it('NF 161241: 5 itens, 335,71 x 3 — colunas fecham em 335,71', () => {
    const tab = confere([174.26, 190.04, 213.11, 350.64, 79.08], [335.71, 335.71, 335.71])
    expect([0, 1, 2].map((j) => somaColuna(tab, j) / 100)).toEqual([335.71, 335.71, 335.71])
  })

  it('parcelas desiguais (boletos diferentes) fecham nas duas somas', () => {
    confere([100, 200, 0.07], [50.02, 120.03, 130.02])
  })

  it('um item só reproduz as parcelas', () => {
    const tab = confere([300], [100, 100, 100])
    expect(tab).toEqual([[100, 100, 100]])
  })

  it('diferença de 1 centavo (tolerância) vai para a última parcela', () => {
    confere([10, 20], [10, 10, 10.01])
  })

  it('sem base devolve null', () => {
    expect(montarTabelaItensParcelas([10], [0, 0])).toBeNull()
    expect(montarTabelaItensParcelas([], [10])).toBeNull()
  })

  it('casos sorteados: sempre fecha nas duas somas', () => {
    let semente = 7
    const rnd = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648
    for (let k = 0; k < 300; k++) {
      const nI = 1 + Math.floor(rnd() * 8)
      const nP = 1 + Math.floor(rnd() * 12)
      const itens = Array.from({ length: nI }, () => Math.round(rnd() * 100000) / 100)
      const total = itens.reduce((a, b) => a + c(b), 0)
      if (total === 0) continue
      const pesos = Array.from({ length: nP }, () => 0.2 + rnd())
      const sp = pesos.reduce((a, b) => a + b, 0)
      const parc = pesos.map((p) => Math.floor((total * p) / sp))
      parc[nP - 1] += total - parc.reduce((a, b) => a + b, 0)
      confere(
        itens,
        parc.map((p) => p / 100),
      )
    }
  })
})
