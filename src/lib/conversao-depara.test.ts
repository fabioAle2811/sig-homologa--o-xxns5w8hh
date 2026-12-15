import { describe, it, expect } from 'vitest'
import {
  calcularFatorDaNota,
  normalizarFatorEntrada,
  converterQuantidade,
  haDivergencia,
  descreverConversao,
  normalizarDescricao,
} from './conversao-depara'

/**
 * Estes testes existem porque a conversão de unidade é a única parte do
 * de-para que mexe em QUANTIDADE de estoque. Errar aqui significa custo médio
 * errado, e custo médio errado não aparece na tela: aparece no DRE do mês
 * seguinte, sem rastro.
 *
 * Os casos vieram de notas reais e de defeitos que já aconteceram.
 */

describe('calcularFatorDaNota — o que a NF-e declara', () => {
  it('KG tributado em KG não converte (fator 1)', () => {
    // Gorgonzola comprada em KG e tributada em KG.
    const r = calcularFatorDaNota(3.08, 3.08)
    expect(r.fator).toBe(1)
    expect(r.direcao).toBe('multiplicar')
    expect(r.declarado).toBe(true)
  })

  it('1 CAIXA de 15 UNIDADES dá fator 15 multiplicando', () => {
    // qCom=1 CX, qTrib=15 UN: a nota já declarou a conversão.
    const r = calcularFatorDaNota(1, 15)
    expect(r.fator).toBe(15)
    expect(r.direcao).toBe('multiplicar')
    expect(r.declarado).toBe(true)
  })

  it('unidade de compra MENOR que a tributável inverte e divide', () => {
    // qCom=12 UN, qTrib=1 CX: o fator fica 12 e a inversão vai na direção,
    // para o número na tela continuar legível (convenção ABC71/Senior).
    const r = calcularFatorDaNota(12, 1)
    expect(r.fator).toBe(12)
    expect(r.direcao).toBe('dividir')
    expect(r.declarado).toBe(true)
  })

  it('nota SEM uTrib não inventa conversão', () => {
    // Notas antigas não trazem qTrib. O retorno é 1 e declarado=false: quem
    // consome não pode gravar esse 1 como se fosse conversão real.
    const r = calcularFatorDaNota(4, 0)
    expect(r.fator).toBe(1)
    expect(r.direcao).toBe('multiplicar')
    expect(r.declarado).toBe(false)
  })

  it('quantidade de compra zero não lança nem divide por zero', () => {
    expect(() => calcularFatorDaNota(0, 15)).not.toThrow()
    expect(calcularFatorDaNota(0, 15).declarado).toBe(false)
  })

  it('razão absurda é tratada como dado inválido, não como conversão', () => {
    // 1 milhão de unidades tributáveis para 1 de compra é lixo de XML.
    const r = calcularFatorDaNota(1, 5000000)
    expect(r.declarado).toBe(false)
    expect(r.fator).toBe(1)
  })

  it('arredonda a razão a 4 casas, sem dízima infinita', () => {
    // 3 / 7 = 0.4285714... -> inverte para 7/3 = 2.3333
    const r = calcularFatorDaNota(3, 7)
    expect(r.fator).toBe(2.3333)
    expect(r.declarado).toBe(true)
  })
})

describe('normalizarFatorEntrada — o que o usuário digita', () => {
  it('fator 12 digitado fica 12 multiplicando', () => {
    const r = normalizarFatorEntrada(12)
    expect(r.fator).toBe(12)
    expect(r.direcao).toBe('multiplicar')
    expect(r.declarado).toBe(true)
  })

  it('fator 0,0833 digitado vira 12 dividindo', () => {
    // Quem pensa "1 unidade = 0,0833 caixa" não deve ver uma dízima na tela.
    const r = normalizarFatorEntrada(0.0833)
    expect(r.fator).toBe(12.0048)
    expect(r.direcao).toBe('dividir')
  })

  it('entrada vazia ou inválida não vira conversão', () => {
    expect(normalizarFatorEntrada(null).declarado).toBe(false)
    expect(normalizarFatorEntrada(undefined).declarado).toBe(false)
    expect(normalizarFatorEntrada('abc').declarado).toBe(false)
    expect(normalizarFatorEntrada(0).declarado).toBe(false)
    expect(normalizarFatorEntrada(-5).declarado).toBe(false)
  })

  it('aceita string numérica (vem de planilha)', () => {
    expect(normalizarFatorEntrada('15').fator).toBe(15)
  })
})

describe('converterQuantidade — quantidade, nunca custo', () => {
  it('multiplica quando a direção é multiplicar', () => {
    expect(converterQuantidade(2, 15, 'multiplicar')).toBe(30)
  })

  it('divide quando a direção é dividir', () => {
    expect(converterQuantidade(24, 12, 'dividir')).toBe(2)
  })

  it('fator 1 devolve a mesma quantidade', () => {
    expect(converterQuantidade(3.08, 1, 'multiplicar')).toBe(3.08)
  })

  it('quantidade zero devolve zero, sem erro', () => {
    expect(converterQuantidade(0, 15, 'multiplicar')).toBe(0)
  })

  it('fator inválido devolve a quantidade original (não zera estoque)', () => {
    // Se o fator vier quebrado, é mais seguro não converter do que zerar.
    expect(converterQuantidade(10, 0, 'multiplicar')).toBe(10)
    expect(converterQuantidade(10, -3, 'dividir')).toBe(10)
  })
})

describe('haDivergencia — quando pedir decisão ao dono', () => {
  it('12 contra 15 diverge', () => {
    expect(haDivergencia(12, 15)).toBe(true)
  })

  it('diferença de ponto flutuante não é divergência', () => {
    expect(haDivergencia(15, 15.00005)).toBe(false)
  })

  it('valores iguais não divergem', () => {
    expect(haDivergencia(15, 15)).toBe(false)
  })

  it('NaN não vira divergência falsa', () => {
    expect(haDivergencia(NaN, 15)).toBe(false)
  })
})

describe('descreverConversao — a conta que aparece na tela', () => {
  it('monta "1 CX × 15 = 15 UN"', () => {
    expect(
      descreverConversao({
        fator: 15,
        direcao: 'multiplicar',
        unidadeOrigem: 'CX',
        unidadeDestino: 'UN',
        quantidadeOrigem: 1,
        quantidadeDestino: 15,
      }),
    ).toBe('1 CX × 15 = 15 UN')
  })

  it('usa ÷ quando a direção é dividir', () => {
    expect(
      descreverConversao({
        fator: 12,
        direcao: 'dividir',
        unidadeOrigem: 'UN',
        unidadeDestino: 'CX',
        quantidadeOrigem: 12,
      }),
    ).toBe('12 UN ÷ 12 = 1 CX')
  })

  it('nunca escreve "?" — unidade faltante vira "sem unidade"', () => {
    // Este era o defeito da "Unid não identificada": de-para anterior à 0493
    // não tinha unidade_estoque e a conta saía com interrogação.
    const txt = descreverConversao({ fator: 12, direcao: 'multiplicar' })
    expect(txt).not.toContain('?')
    expect(txt).toContain('sem unidade')
  })

  it('sem fator devolve vazio (a tela mostra "sem dado")', () => {
    expect(descreverConversao({ fator: 0, direcao: 'multiplicar' })).toBe('')
  })

  it('calcula o destino quando ele não foi informado', () => {
    expect(
      descreverConversao({
        fator: 15,
        direcao: 'multiplicar',
        unidadeOrigem: 'CX',
        unidadeDestino: 'UN',
        quantidadeOrigem: 2,
      }),
    ).toBe('2 CX × 15 = 30 UN')
  })

  it('mostra decimal com vírgula, no padrão brasileiro', () => {
    const txt = descreverConversao({
      fator: 2.5,
      direcao: 'multiplicar',
      unidadeOrigem: 'CX',
      unidadeDestino: 'UN',
      quantidadeOrigem: 1,
    })
    expect(txt).toBe('1 CX × 2,5 = 2,5 UN')
  })
})

describe('normalizarDescricao — casar o mesmo item entre notas', () => {
  it('ignora acento, caixa e pontuação', () => {
    expect(normalizarDescricao('BATATA RÚSTICA MP')).toBe('batata rustica mp')
    expect(normalizarDescricao('batata rustica mp')).toBe('batata rustica mp')
  })

  it('colapsa espaços repetidos', () => {
    expect(normalizarDescricao('QUEIJO   MUSSARELA')).toBe('queijo mussarela')
  })

  it('null e undefined não lançam', () => {
    expect(normalizarDescricao(null)).toBe('')
    expect(normalizarDescricao(undefined)).toBe('')
  })
})
