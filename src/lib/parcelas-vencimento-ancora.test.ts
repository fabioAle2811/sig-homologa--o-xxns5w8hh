import { describe, expect, it } from 'vitest'
import { aplicarAncorasDeVencimento } from './parcelas-vencimento'

// Parcela 1 digitada não pode voltar para o Vcto do cabeçalho (17/12/2026).
describe('aplicarAncorasDeVencimento — âncora na 1ª parcela', () => {
  it('mantém a data digitada na parcela 1 e cascata a partir dela', () => {
    expect(
      aplicarAncorasDeVencimento({
        total: 3,
        vencimentoCabecalho: '2026-12-02',
        intervaloDias: 30,
        atuais: ['2026-12-15', '2027-01-15', '2027-02-15'],
        ancoras: [0],
      }),
    ).toEqual(['2026-12-15', '2027-01-15', '2027-02-15'])
  })

  it('parcelas 1, 2 e 3 digitadas (boletos diferentes da NF) ficam como digitadas', () => {
    expect(
      aplicarAncorasDeVencimento({
        total: 3,
        vencimentoCabecalho: '2026-12-02',
        intervaloDias: 30,
        atuais: ['2026-12-15', '2026-12-29', '2027-01-13'],
        ancoras: [0, 1, 2],
      }),
    ).toEqual(['2026-12-15', '2026-12-29', '2027-01-13'])
  })

  it('sem âncora, a corrente ainda parte do Vcto do cabeçalho', () => {
    expect(
      aplicarAncorasDeVencimento({
        total: 2,
        vencimentoCabecalho: '2026-12-02',
        intervaloDias: 30,
        atuais: ['2026-12-20', '2027-01-20'],
        ancoras: [],
      }),
    ).toEqual(['2026-12-02', '2027-01-02'])
  })

  it('âncora na parcela 2 preserva a parcela 1 como está', () => {
    expect(
      aplicarAncorasDeVencimento({
        total: 3,
        vencimentoCabecalho: '2026-12-02',
        intervaloDias: 30,
        atuais: ['2026-12-02', '2026-12-29', '2027-01-29'],
        ancoras: [1],
      }),
    ).toEqual(['2026-12-02', '2026-12-29', '2027-01-29'])
  })
})
