import { describe, it, expect } from 'vitest'
import { parseCustoValor, calcularCustoLiquido, calcularCustoIngrediente } from './ficha-tecnica-fc'

describe('Cálculo de Fator de Correção (FC) na Ficha Técnica', () => {
  describe('parseCustoValor', () => {
    it('faz parse de valores numéricos', () => {
      expect(parseCustoValor(110)).toBe(110)
      expect(parseCustoValor(110.5)).toBe(110.5)
      expect(parseCustoValor(0)).toBe(0)
      expect(parseCustoValor(null)).toBe(0)
      expect(parseCustoValor(undefined)).toBe(0)
    })

    it('faz parse de strings formatadas em moeda/número pt-BR', () => {
      expect(parseCustoValor('110,00')).toBe(110)
      expect(parseCustoValor('R$ 110,00')).toBe(110)
      expect(parseCustoValor('1.150,50')).toBe(1150.5)
      expect(parseCustoValor('110.50')).toBe(110.5)
      expect(parseCustoValor('')).toBe(0)
    })
  })

  describe('calcularCustoLiquido', () => {
    it('aplica FC 28 sobre custo 110 resultando em 152,78 (exemplo validado pelo usuário)', () => {
      // 110 / (1 - 0.28) = 110 / 0.72 = 152.77777777777777...
      const result = calcularCustoLiquido(110, 28)
      expect(result).toBeCloseTo(152.78, 2)
      expect(Number(result.toFixed(2))).toBe(152.78)
    })

    it('retorna custo bruto se FC for vazio, null, undefined ou 0', () => {
      expect(calcularCustoLiquido(110, null)).toBe(110)
      expect(calcularCustoLiquido(110, undefined)).toBe(110)
      expect(calcularCustoLiquido(110, '')).toBe(110)
      expect(calcularCustoLiquido(110, 0)).toBe(110)
      expect(calcularCustoLiquido(110, '0')).toBe(110)
    })

    it('suporta custo unitário formatado como string pt-BR ("R$ 110,00")', () => {
      const result = calcularCustoLiquido('R$ 110,00', 28)
      expect(result).toBeCloseTo(152.78, 2)
    })

    it('trata FC como string com vírgula ("28,5")', () => {
      // 100 / (1 - 0.285) = 100 / 0.715 = 139.86
      const result = calcularCustoLiquido(100, '28,5')
      expect(result).toBeCloseTo(139.86, 2)
    })

    it('protege contra FC >= 100% ou valores negativos', () => {
      expect(calcularCustoLiquido(100, 100)).toBe(100)
      expect(calcularCustoLiquido(100, 110)).toBe(100)
      expect(calcularCustoLiquido(100, -10)).toBe(100)
    })
  })

  describe('calcularCustoIngrediente', () => {
    it('Parmegiana Spazio: 0,3 kg × 152,78 = R$ 45,83', () => {
      // 0.3 * (110 / 0.72) = 0.3 * 152.77777... = 45.833333333333336
      const custoTotal = calcularCustoIngrediente(0.3, 110, 28)
      expect(custoTotal).toBeCloseTo(45.83, 2)
      expect(Number(custoTotal.toFixed(2))).toBe(45.83)
    })

    it('sem FC: quantidade × custo bruto', () => {
      const custoTotal = calcularCustoIngrediente(2, 50, 0)
      expect(custoTotal).toBe(100)
    })
  })
})
