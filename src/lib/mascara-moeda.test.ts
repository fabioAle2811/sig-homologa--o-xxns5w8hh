import { describe, it, expect } from 'vitest'
import {
  digitsToCurrencyString,
  formatCurrencyValue,
  parseCurrencyInput,
  digitsToQuantity3Decimals,
  formatQuantity3Decimals,
  parseQuantity3Decimals,
} from './mascara-moeda'

describe('mascara-moeda', () => {
  it('digitsToCurrencyString formata dígitos progressivos em pt-BR', () => {
    expect(digitsToCurrencyString('')).toBe('')
    expect(digitsToCurrencyString('1')).toBe('0,01')
    expect(digitsToCurrencyString('12')).toBe('0,12')
    expect(digitsToCurrencyString('132')).toBe('1,32')
    expect(digitsToCurrencyString('1320')).toBe('13,20')
    expect(digitsToCurrencyString('13200')).toBe('132,00')
    expect(digitsToCurrencyString('1320000')).toBe('13.200,00')
    expect(digitsToCurrencyString('1320000', true)).toBe('R$ 13.200,00')
  })

  it('digitsToCurrencyString ignora caracteres não numéricos', () => {
    expect(digitsToCurrencyString('abc')).toBe('')
    expect(digitsToCurrencyString('13.200,00')).toBe('13.200,00')
  })

  it('formatCurrencyValue formata números float em pt-BR', () => {
    expect(formatCurrencyValue(null)).toBe('')
    expect(formatCurrencyValue(undefined)).toBe('')
    expect(formatCurrencyValue(13200)).toBe('13.200,00')
    expect(formatCurrencyValue(13200.5)).toBe('13.200,50')
  })

  it('parseCurrencyInput extrai float correto', () => {
    expect(parseCurrencyInput('')).toBeNull()
    expect(parseCurrencyInput(null)).toBeNull()
    expect(parseCurrencyInput('13.200,00')).toBe(13200)
    expect(parseCurrencyInput('R$ 13.200,00')).toBe(13200)
    expect(parseCurrencyInput('1.320,50')).toBe(1320.5)
    expect(parseCurrencyInput('0,01')).toBe(0.01)
  })

  it('digitsToQuantity3Decimals formata dígitos direita -> esquerda com 3 casas decimais', () => {
    expect(digitsToQuantity3Decimals('').formatted).toBe('')
    expect(digitsToQuantity3Decimals('1').formatted).toBe('0,001')
    expect(digitsToQuantity3Decimals('16').formatted).toBe('0,016')
    expect(digitsToQuantity3Decimals('160').formatted).toBe('0,160')
    expect(digitsToQuantity3Decimals('1600').formatted).toBe('1,600')
    expect(digitsToQuantity3Decimals('1600').num).toBe(1.6)
    expect(digitsToQuantity3Decimals('1600000').formatted).toBe('1.600,000')
    expect(digitsToQuantity3Decimals('1600000').num).toBe(1600)
  })

  it('formatQuantity3Decimals formata float com 3 casas decimais', () => {
    expect(formatQuantity3Decimals(null)).toBe('')
    expect(formatQuantity3Decimals(undefined)).toBe('')
    expect(formatQuantity3Decimals(0.16)).toBe('0,160')
    expect(formatQuantity3Decimals(1.6)).toBe('1,600')
    expect(formatQuantity3Decimals(1234.5)).toBe('1.234,500')
  })

  it('parseQuantity3Decimals extrai float de string com 3 casas decimais', () => {
    expect(parseQuantity3Decimals('')).toBeNull()
    expect(parseQuantity3Decimals('0,160')).toBe(0.16)
    expect(parseQuantity3Decimals('1,600')).toBe(1.6)
    expect(parseQuantity3Decimals('1.234,500')).toBe(1234.5)
  })
})
