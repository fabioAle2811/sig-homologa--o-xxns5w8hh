import { describe, expect, it } from 'vitest'
import {
  conferirPayloadsContraGrade,
  formatarReais,
  mensagemDivergenciaParcelas,
  toleranciaPara,
} from './parcelamento-guard'

const parcela = (conta: string, valor: number) => ({ conta, valor })
const linha = (conta: string, valorTotal: number, descricao?: string) => ({
  conta,
  valorTotal,
  descricao,
})

describe('conferirPayloadsContraGrade — regime NOVO (parte por parcela)', () => {
  it('RECUSA o caso que gerou o defeito: R$ 117,90 contra 4x7,37', () => {
    const grade = [linha('c1', 117.9, 'Mercado Livre')]
    const r = conferirPayloadsContraGrade(
      [parcela('c1', 7.37), parcela('c1', 7.37), parcela('c1', 7.37), parcela('c1', 7.38)],
      grade,
    )
    expect(r).toHaveLength(1)
    expect(r[0].valorTotal).toBe(117.9)
    expect(r[0].somaParcelas).toBe(29.49)
    expect(r[0].diferenca).toBe(-88.41)
    expect(r[0].fator).toBe(0.25)
  })

  it('aceita quando as parcelas fecham o total', () => {
    const grade = [linha('c1', 117.9, 'Mercado Livre')]
    const r = conferirPayloadsContraGrade(
      [parcela('c1', 29.47), parcela('c1', 29.47), parcela('c1', 29.47), parcela('c1', 29.49)],
      grade,
    )
    expect(r).toEqual([])
  })

  it('aceita o arredondamento legítimo de 2 centavos (caso real do 128939ec)', () => {
    const grade = [linha('c1', 269.58)]
    const r = conferirPayloadsContraGrade(
      [
        parcela('c1', 44.95),
        parcela('c1', 44.93),
        parcela('c1', 44.93),
        parcela('c1', 44.93),
        parcela('c1', 44.93),
        parcela('c1', 44.93),
      ],
      grade,
    )
    expect(r).toEqual([])
  })

  it('RECUSA quando a soma é múltipla do total', () => {
    const r = conferirPayloadsContraGrade(
      [parcela('c1', 200), parcela('c1', 200)],
      [linha('c1', 100)],
    )
    expect(r).toHaveLength(1)
    expect(r[0].fator).toBe(4)
  })
})

describe('conferirPayloadsContraGrade — regime LEGADO (total repetido)', () => {
  it('NÃO barra o lote antigo, em que cada parcela repete o total', () => {
    const r = conferirPayloadsContraGrade(
      [parcela('c1', 300), parcela('c1', 300), parcela('c1', 300)],
      [linha('c1', 300)],
    )
    expect(r).toEqual([])
  })
})

describe('conferirPayloadsContraGrade — casos que não opina', () => {
  it('ignora compra à vista (uma parcela)', () => {
    expect(conferirPayloadsContraGrade([parcela('c1', 250)], [linha('c1', 250)])).toEqual([])
  })

  it('ignora conta sem total na grade', () => {
    expect(conferirPayloadsContraGrade([parcela('cx', 7.37), parcela('cx', 7.37)], [])).toEqual([])
  })

  it('ignora linha sem valor', () => {
    expect(
      conferirPayloadsContraGrade([parcela('c1', 10), parcela('c1', 10)], [linha('c1', 0)]),
    ).toEqual([])
  })

  it('separa por conta: barra uma e libera a outra', () => {
    const r = conferirPayloadsContraGrade(
      [
        parcela('c1', 7.37),
        parcela('c1', 7.37),
        parcela('c1', 7.37),
        parcela('c1', 7.38),
        parcela('c2', 100),
        parcela('c2', 100),
        parcela('c2', 100),
        parcela('c2', 100),
      ],
      [linha('c1', 117.9, 'ML'), linha('c2', 400, 'Outro')],
    )
    expect(r).toHaveLength(1)
    expect(r[0].valorTotal).toBe(117.9)
  })
})

describe('toleranciaPara', () => {
  it('tem piso de 5 centavos', () => {
    expect(toleranciaPara(10)).toBeCloseTo(0.05, 6)
  })

  it('cresce proporcionalmente em lote grande', () => {
    expect(toleranciaPara(143979.99)).toBeCloseTo(287.96, 2)
  })
})

describe('formatarReais', () => {
  it('usa espaço comum, nunca o não-quebrável do toLocaleString', () => {
    expect(formatarReais(117.9)).toBe('R$ 117,90')
    expect(formatarReais(117.9)).not.toContain('\u00a0')
  })

  it('usa ponto de milhar e vírgula decimal', () => {
    expect(formatarReais(1234.5)).toBe('R$ 1.234,50')
    expect(formatarReais(0.59)).toBe('R$ 0,59')
  })
})

describe('mensagemDivergenciaParcelas', () => {
  it('traz os números e o quanto falta', () => {
    const msg = mensagemDivergenciaParcelas([
      {
        rotulo: 'Mercado Livre',
        valorTotal: 117.9,
        somaParcelas: 29.49,
        diferenca: -88.41,
        fator: 0.25,
      },
    ])
    expect(msg).toContain('Mercado Livre')
    expect(msg).toContain('R$ 29,49')
    expect(msg).toContain('R$ 117,90')
    expect(msg).toContain('faltam')
  })

  it('diz "sobram" quando a soma passa do total', () => {
    const msg = mensagemDivergenciaParcelas([
      { rotulo: 'X', valorTotal: 50, somaParcelas: 200, diferenca: 150, fator: 4 },
    ])
    expect(msg).toContain('sobram')
  })

  it('é vazia sem divergência', () => {
    expect(mensagemDivergenciaParcelas([])).toBe('')
  })
})
