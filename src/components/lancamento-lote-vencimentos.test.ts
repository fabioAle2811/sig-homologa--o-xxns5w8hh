import { describe, expect, it } from 'vitest'
import { vencimentosDaGradePeloVcto } from './lancamento-lote/utilitarios'

// Vcto do cabeçalho refaz a grade (16/12/2026): parcela 1 = Vcto, as seguintes
// pela fatura do cartão ou pelo intervalo do lote.
describe('vencimentosDaGradePeloVcto', () => {
  it('cartão: parcelas seguem a fatura, mês a mês no dia do cartão', () => {
    expect(vencimentosDaGradePeloVcto([1, 2, 3], '2027-02-15', 30, 15)).toEqual([
      '2027-02-15',
      '2027-03-15',
      '2027-04-15',
    ])
  })

  it('edição: uma entrada por registro (item x parcela), mesma data por número', () => {
    expect(vencimentosDaGradePeloVcto([1, 1, 2, 2, 3, 3], '2027-02-15', 30, 15)).toEqual([
      '2027-02-15',
      '2027-02-15',
      '2027-03-15',
      '2027-03-15',
      '2027-04-15',
      '2027-04-15',
    ])
  })

  it('boleto com intervalo de 30: passo mensal com fim de mês ajustado', () => {
    expect(vencimentosDaGradePeloVcto([1, 2, 3], '2027-01-31', 30, null)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
    ])
  })

  it('boleto com intervalo de 7 dias', () => {
    expect(vencimentosDaGradePeloVcto([1, 2, 3], '2027-01-15', 7, null)).toEqual([
      '2027-01-15',
      '2027-01-22',
      '2027-01-29',
    ])
  })

  it('nunca repete o Vcto em todas as parcelas (defeito de 16/12/2026)', () => {
    const datas = vencimentosDaGradePeloVcto([1, 2, 3], '2027-02-15', 30, 15)
    expect(new Set(datas).size).toBe(3)
  })
})
