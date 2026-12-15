import { describe, expect, it } from 'vitest'
import { distribuicaoTaxasLote, round2 } from './liquidacao-lote'

describe('distribuicaoTaxasLote', () => {
  // Cenário Giro INSS real (lote liq_1ss4cdt5mmeuyj1): 2 débitos, MAGNITUDE
  // positiva gravada no banco, natureza Debito — o sinal do fluxo (−R$) é
  // derivado do sinal do lote pelo chamador, nunca pela lib.
  const itensInss = [
    { id: 'a', valor: 391.72, natureza: 'Debito', tipo: 'Debito' },
    { id: 'b', valor: 391.72, natureza: 'Debito', tipo: 'Debito' },
  ]

  it('taxa do lote cai inteira no primeiro item (cenário Giro INSS: 2 débitos + juros 0,01)', () => {
    const result = distribuicaoTaxasLote(itensInss, {
      multa: 0,
      juros: 0.01,
      outras_taxas: 0,
      desconto: 0,
    })
    expect(result).toEqual([
      { id: 'a', multa: 0, juros: 0.01, outras_taxas: 0, desconto: 0 },
      { id: 'b', multa: 0, juros: 0, outras_taxas: 0, desconto: 0 },
    ])
    // juros AUMENTAM a magnitude paga: 391,72 + 0,01 + 391,72 = 783,45 pago
    const magnitude = result.reduce((acc, r, i) => {
      return acc + (itensInss[i].valor + r.multa + r.juros + r.outras_taxas - r.desconto)
    }, 0)
    expect(round2(magnitude)).toBe(783.45)
    // Fluxo assinado (débito sai do caixa): mesmo cálculo do modal (flowSign),
    // o juros aumentou a dívida em 0,01 — e não diminuiu.
    const somaAssinada = round2(-1 * magnitude)
    expect(somaAssinada).toBe(-783.45)
  })

  it('soma das taxas distribuídas sempre igual às taxas informadas (multi-taxa, 3 itens)', () => {
    const items = [
      { id: 'x', valor: -100, natureza: 'Debito', tipo: 'Debito' },
      { id: 'y', valor: 50, natureza: 'Credito', tipo: 'Credito' },
      { id: 'z', valor: -200.5, natureza: '', tipo: 'Debito' },
    ]
    const result = distribuicaoTaxasLote(items, {
      multa: 1.1,
      juros: 0.02,
      outras_taxas: 0.03,
      desconto: 0.5,
    })
    const soma = result.reduce(
      (acc, r) => ({
        multa: round2(acc.multa + r.multa),
        juros: round2(acc.juros + r.juros),
        outras_taxas: round2(acc.outras_taxas + r.outras_taxas),
        desconto: round2(acc.desconto + r.desconto),
      }),
      { multa: 0, juros: 0, outras_taxas: 0, desconto: 0 },
    )
    expect(soma).toEqual({ multa: 1.1, juros: 0.02, outras_taxas: 0.03, desconto: 0.5 })
  })

  it('lote unitário mantém o comportamento da liquidação individual', () => {
    const result = distribuicaoTaxasLote(
      [{ id: 'a', valor: 391.72, natureza: 'Debito', tipo: 'Debito' }],
      { multa: 0, juros: 0.01, outras_taxas: 0, desconto: 0 },
    )
    expect(result).toEqual([{ id: 'a', multa: 0, juros: 0.01, outras_taxas: 0, desconto: 0 }])
  })

  it('respeita a ordem de entrada (primeiro id recebido carrega as taxas)', () => {
    const result = distribuicaoTaxasLote(
      [
        { id: 'p2', valor: 500, natureza: 'Debito', tipo: 'Debito' },
        { id: 'p1', valor: 283.44, natureza: 'Debito', tipo: 'Debito' },
      ],
      { multa: 0, juros: 0.01, outras_taxas: 0, desconto: 0 },
    )
    expect(result[0]).toEqual({
      id: 'p2',
      multa: 0,
      juros: 0.01,
      outras_taxas: 0,
      desconto: 0,
    })
  })
})
