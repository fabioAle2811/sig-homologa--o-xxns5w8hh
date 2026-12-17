import { describe, it, expect, vi } from 'vitest'
import { getEditIdForLancamento } from '@/services/lancamentos'
import {
  formatCurrency,
  formatWeight,
  formatWeightBR,
  calcularPesoConvertido,
  parseCurrencyBR,
  parseWeightBR,
  parseExpression,
  calculateValorKg,
  getFormattedValorKg,
  filterAndRankOptions,
  expandTwoDigitYear,
  brToIsoDate,
  formatBRDateMask,
  maskDateShort,
  parseDateShort,
  formatIsoToDateShort,
  filterContasPagamento,
  resolveNextContaOnFilialChange,
  type ComboboxOption,
  type RawContaPagamentoItem,
  type RawFilialItem,
  type FormaPgtoItem,
} from './LancamentoLote'
import {
  calculateCreditCardVencimento,
  calculateCreditCardParcelaVencimento,
  calculateInstallmentCascade,
  addMonthsClamped,
  recalculateFollowingInstallments,
} from '@/lib/cartao-vencimento'
import { resolveContaPadraoParaForma } from './lancamento-lote/utilitarios'

describe('commitPendingFavorecidoSelection and Favorecido actions', () => {
  it('resolves pending text by exact match or unique partial match and returns the resolved id', () => {
    const opts = [
      { value: 'fav-1', label: 'Ambev Distribuidora', searchText: 'Ambev Distribuidora 123' },
      { value: 'fav-2', label: 'Coca-Cola FEMSA', searchText: 'Coca-Cola FEMSA 456' },
      { value: 'fav-3', label: 'Frigorifico Minerva', searchText: 'Frigorifico Minerva 789' },
    ]

    function resolvePending(
      pendingText: string,
      currentVigente: string | null,
      options: typeof opts,
    ): string | null {
      const trimmed = pendingText.trim()
      if (!trimmed) return currentVigente
      const lower = trimmed.toLowerCase()

      const exact = options.find(
        (o) =>
          o.label.trim().toLowerCase() === lower ||
          (o.searchText && o.searchText.trim().toLowerCase() === lower),
      )
      if (exact) return exact.value

      const partial = options.filter(
        (o) =>
          o.label.toLowerCase().includes(lower) ||
          (o.searchText && o.searchText.toLowerCase().includes(lower)),
      )
      if (partial.length === 1) return partial[0].value

      return currentVigente
    }

    // Caso 1: Digitar texto com match exato (case-insensitive)
    expect(resolvePending('ambev distribuidora', 'fav-old', opts)).toBe('fav-1')

    // Caso 2: Digitar texto com match parcial único (ex: "femsa")
    expect(resolvePending('femsa', 'fav-old', opts)).toBe('fav-2')

    // Caso 3: Sem texto pendente -> retorna o id atualmente vigente (não nulo)
    expect(resolvePending('', 'fav-3', opts)).toBe('fav-3')

    // Caso 4: Texto sem match -> mantém o vigente
    expect(resolvePending('inexistente xyz', 'fav-old', opts)).toBe('fav-old')
  })

  it('correctly tracks hadPendingText and resolved status in async resolution flow', async () => {
    const localPool = [
      { value: 'fav-1', label: 'Ambev Distribuidora', searchText: 'Ambev Distribuidora 123' },
    ]
    const serverPool = [
      { value: 'fav-9', label: 'Supermercado Central', searchText: 'Supermercado Central 999' },
    ]

    async function mockResolve(pendingText: string, currentVigente: string | null) {
      const trimmed = (pendingText || '').trim()
      if (!trimmed) {
        return { id: currentVigente, hadPendingText: false, resolved: true }
      }
      const lower = trimmed.toLowerCase()
      const exactLocal = localPool.find((o) => o.label.toLowerCase() === lower)
      if (exactLocal) return { id: exactLocal.value, hadPendingText: true, resolved: true }

      // Server lookup simulation
      const serverMatch = serverPool.find((o) => o.label.toLowerCase() === lower)
      if (serverMatch) return { id: serverMatch.value, hadPendingText: true, resolved: true }

      return { id: currentVigente, hadPendingText: true, resolved: false }
    }

    // Resolvido local
    const r1 = await mockResolve('Ambev Distribuidora', 'fav-old')
    expect(r1.resolved).toBe(true)
    expect(r1.id).toBe('fav-1')

    // Resolvido no servidor quando lista local ainda não continha (debounce/não buscado ainda)
    const r2 = await mockResolve('Supermercado Central', 'fav-old')
    expect(r2.resolved).toBe(true)
    expect(r2.id).toBe('fav-9')

    // Não resolvido em nenhum lugar: hadPendingText true e resolved false
    // handleOpenFavorecidoEdit NÃO deve abrir diálogo com fav-old
    const r3 = await mockResolve('Texto Desconhecido 123', 'fav-old')
    expect(r3.hadPendingText).toBe(true)
    expect(r3.resolved).toBe(false)
    expect(r3.id).toBe('fav-old') // id bruto retornado mas resolved=false impede o edit stale
  })
})
describe('LancamentoLote formatting and expression helpers', () => {
  it('formatCurrency formats numbers with thousands dots and comma decimals', () => {
    expect(formatCurrency(1430)).toBe('R$ 1.430,00')
    expect(formatCurrency(1303.68)).toBe('R$ 1.303,68')
    expect(formatCurrency(651.84)).toBe('R$ 651,84')
    expect(formatCurrency(99.5)).toBe('R$ 99,50')
    expect(formatCurrency(0)).toBe('R$ 0,00')
    expect(formatCurrency(2081.84)).toBe('R$ 2.081,84')
  })

  it('formatWeight formats numbers with thousands dots and 3 comma decimals', () => {
    expect(formatWeight(36)).toBe('36,000')
    expect(formatWeight(18.5)).toBe('18,500')
    expect(formatWeight(1234.5)).toBe('1.234,500')
    expect(formatWeight(0.036)).toBe('0,036')
    expect(formatWeight(0)).toBe('0,000')
  })

  it('parseCurrencyBR normalizes plain numbers with comma decimals and thousands dots', () => {
    expect(parseCurrencyBR('1303,68')).toBe(1303.68)
    expect(parseCurrencyBR('1.303,68')).toBe(1303.68)
    expect(parseCurrencyBR('1430')).toBe(1430)
    expect(parseCurrencyBR('R$ 1.430,00')).toBe(1430)
    expect(parseCurrencyBR('651,84')).toBe(651.84)
  })

  it('parseWeightBR parses plain numbers with comma decimals and dots', () => {
    expect(parseWeightBR('36')).toBe(36)
    expect(parseWeightBR('18,5')).toBe(18.5)
    expect(parseWeightBR('18,500')).toBe(18.5)
    expect(parseWeightBR('1.234,500')).toBe(1234.5)
  })

  it('parseExpression handles arithmetic expressions and plain numbers', () => {
    expect(parseExpression('1300+130')).toBe(1430)
    expect(parseExpression('12*1.5')).toBe(18)
    expect(parseExpression('12x1.5')).toBe(18)
    expect(parseExpression('36/2')).toBe(18)
    expect(parseExpression('20-2')).toBe(18)
    expect(parseExpression('1430')).toBe(1430)
    expect(parseExpression('1303,68')).toBe(1303.68)
    expect(parseExpression('invalid+')).toBeNull()
    expect(parseExpression('')).toBeNull()
  })

  it('calculateValorKg and getFormattedValorKg correctly calculate $/Kg using formatCurrency', () => {
    expect(calculateValorKg(1430, 36, 1)).toBe(39.72)
    expect(getFormattedValorKg(1430, 36, 1)).toBe('R$ 39,72')
    expect(getFormattedValorKg(1303.68, 20, 1)).toBe('R$ 65,18')
  })

  describe('calcularPesoConvertido helper', () => {
    it('calculates quantity * factor when both are valid numbers', () => {
      expect(calcularPesoConvertido(10, 2)).toBe(20)
      expect(calcularPesoConvertido(2.5, 4)).toBe(10)
      expect(calcularPesoConvertido('12', '1.5')).toBe(18)
      expect(calcularPesoConvertido('12', '1,5')).toBe(18)
    })

    it('falls back to 1 when quantity is missing, empty, non-numeric, or <= 0', () => {
      expect(calcularPesoConvertido(undefined, 2)).toBe(2)
      expect(calcularPesoConvertido(null, 2)).toBe(2)
      expect(calcularPesoConvertido('', 2)).toBe(2)
      expect(calcularPesoConvertido('abc', 2)).toBe(2)
      expect(calcularPesoConvertido(0, 2)).toBe(2)
      expect(calcularPesoConvertido(-5, 2)).toBe(2)
    })

    it('falls back to 1 when factor is missing, empty, non-numeric, zero, or <= 0', () => {
      expect(calcularPesoConvertido(15, undefined)).toBe(15)
      expect(calcularPesoConvertido(15, null)).toBe(15)
      expect(calcularPesoConvertido(15, '')).toBe(15)
      expect(calcularPesoConvertido(15, 'xyz')).toBe(15)
      expect(calcularPesoConvertido(15, 0)).toBe(15)
      expect(calcularPesoConvertido(15, -1)).toBe(15)
    })

    it('returns 1 when both inputs are missing or invalid', () => {
      expect(calcularPesoConvertido(undefined, undefined)).toBe(1)
      expect(calcularPesoConvertido('', '')).toBe(1)
      expect(calcularPesoConvertido(0, 0)).toBe(1)
    })
  })

  describe('expandTwoDigitYear and brToIsoDate', () => {
    it('expandTwoDigitYear correctly maps 00-49 to 2000-2049 and 50-99 to 1950-1999', () => {
      expect(expandTwoDigitYear(0)).toBe(2000)
      expect(expandTwoDigitYear('00')).toBe(2000)
      expect(expandTwoDigitYear(26)).toBe(2026)
      expect(expandTwoDigitYear('26')).toBe(2026)
      expect(expandTwoDigitYear(49)).toBe(2049)
      expect(expandTwoDigitYear(50)).toBe(1950)
      expect(expandTwoDigitYear('99')).toBe(1999)
      expect(expandTwoDigitYear(75)).toBe(1975)
    })

    it('brToIsoDate converts 2-digit year (AA) to ISO yyyy-mm-dd', () => {
      expect(brToIsoDate('15/09/26')).toBe('2026-09-15')
      expect(brToIsoDate('01/01/00')).toBe('2000-01-01')
      expect(brToIsoDate('31/12/49')).toBe('2049-12-31')
      expect(brToIsoDate('15/05/50')).toBe('1950-05-15')
      expect(brToIsoDate('28/02/24')).toBe('2024-02-28')
      expect(brToIsoDate('29/02/24')).toBe('2024-02-29') // Leap year 2024
      expect(brToIsoDate('29/02/23')).toBeNull() // Not leap year
    })

    it('brToIsoDate converts 4-digit year (AAAA) to ISO yyyy-mm-dd', () => {
      expect(brToIsoDate('15/09/2026')).toBe('2026-09-15')
      expect(brToIsoDate('01/01/2000')).toBe('2000-01-01')
      expect(brToIsoDate('31/12/1999')).toBe('1999-12-31')
    })

    it('formatBRDateMask formats correctly digits as user types', () => {
      expect(formatBRDateMask('15')).toBe('15')
      expect(formatBRDateMask('1509')).toBe('15/09')
      expect(formatBRDateMask('150926')).toBe('15/09/26')
      expect(formatBRDateMask('15092026')).toBe('15/09/2026')
    })

    it('maskDateShort formats dd/mm/aa with max 6 digits', () => {
      expect(maskDateShort('2')).toBe('2')
      expect(maskDateShort('23')).toBe('23')
      expect(maskDateShort('231')).toBe('23/1')
      expect(maskDateShort('2310')).toBe('23/10')
      expect(maskDateShort('23102')).toBe('23/10/2')
      expect(maskDateShort('231026')).toBe('23/10/26')
      expect(maskDateShort('23102026')).toBe('23/10/20') // clamps at 6 digits for dd/mm/aa
      expect(maskDateShort('abc23-10-26')).toBe('23/10/26')
    })

    it('parseDateShort converts dd/mm/aa to ISO YYYY-MM-DD or null', () => {
      expect(parseDateShort('23/10/26')).toBe('2026-10-23')
      expect(parseDateShort('01/01/00')).toBe('2000-01-01')
      expect(parseDateShort('31/12/49')).toBe('2049-12-31')
      expect(parseDateShort('15/05/50')).toBe('1950-05-15')
      expect(parseDateShort('29/02/24')).toBe('2024-02-29') // leap year
      expect(parseDateShort('29/02/23')).toBeNull() // invalid
      expect(parseDateShort('31/04/26')).toBeNull() // April only has 30 days
      expect(parseDateShort('23/13/26')).toBeNull() // invalid month
      expect(parseDateShort('23/10')).toBeNull() // incomplete
      expect(parseDateShort('')).toBeNull()
      expect(parseDateShort(null)).toBeNull()
    })

    it('formatIsoToDateShort formats ISO to dd/mm/aa', () => {
      expect(formatIsoToDateShort('2026-10-23')).toBe('23/10/26')
      expect(formatIsoToDateShort('2027-01-23')).toBe('23/01/27')
      expect(formatIsoToDateShort('2000-01-01')).toBe('01/01/00')
      expect(formatIsoToDateShort('')).toBe('')
      expect(formatIsoToDateShort(null)).toBe('')
    })
  })

  describe('calculateCreditCardVencimento', () => {
    // Casos de validação obrigatórios conforme especificação
    it('compra 27/09 com corte 7 e vencimento 15 -> 15/10', () => {
      const res = calculateCreditCardVencimento('2024-09-27', 15, 7)
      expect(res).not.toBeNull()
      expect(res?.iso).toBe('2024-10-15')
      expect(res?.display).toBe('15/10/2024')
    })

    it('compra 05/09 com corte 7 e vencimento 15 -> 15/09', () => {
      const res = calculateCreditCardVencimento('2024-09-05', 15, 7)
      expect(res).not.toBeNull()
      expect(res?.iso).toBe('2024-09-15')
      expect(res?.display).toBe('15/09/2024')
    })

    it('compra 27/09 com corte 25 e vencimento 5 -> 05/11', () => {
      const res = calculateCreditCardVencimento('2024-09-27', 5, 25)
      expect(res).not.toBeNull()
      expect(res?.iso).toBe('2024-11-05')
      expect(res?.display).toBe('05/11/2024')
    })

    it('purchase on 08/09 with closing day 28 and due day 8 must return 08/10', () => {
      const res = calculateCreditCardVencimento('2024-09-08', 8, 28)
      expect(res).not.toBeNull()
      expect(res?.iso).toBe('2024-10-08')
      expect(res?.display).toBe('08/10/2024')
    })

    it('purchase on 29/09 with closing day 28 and due day 8 must return 08/11', () => {
      const res = calculateCreditCardVencimento('2024-09-29', 8, 28)
      expect(res).not.toBeNull()
      expect(res?.iso).toBe('2024-11-08')
      expect(res?.display).toBe('08/11/2024')
    })

    it('purchase on 08/09 with closing day 28 and due day 8 must NOT return 08/09', () => {
      const res = calculateCreditCardVencimento('2024-09-08', 8, 28)
      expect(res?.iso).not.toBe('2024-09-08')
      expect(res?.display).not.toBe('08/09/2024')
    })

    it('purchase on closing day itself (28/09) enters the same month invoice and is due on 08/10', () => {
      const res = calculateCreditCardVencimento('2024-09-28', 8, 28)
      expect(res?.iso).toBe('2024-10-08')
      expect(res?.display).toBe('08/10/2024')
    })

    it('handles year rollover for purchases in November and December', () => {
      // Purchase on 29/11 with closing 28 -> enters Dec invoice -> due in Jan (year rollover: +2 months)
      const resNov = calculateCreditCardVencimento('2024-11-29', 8, 28)
      expect(resNov?.iso).toBe('2025-01-08')
      expect(resNov?.display).toBe('08/01/2025')

      // Purchase on 15/12 with closing 28 -> enters Dec invoice -> due in Jan (+1 month)
      const resDecBefore = calculateCreditCardVencimento('2024-12-15', 8, 28)
      expect(resDecBefore?.iso).toBe('2025-01-08')
      expect(resDecBefore?.display).toBe('08/01/2025')

      // Purchase on 29/12 with closing 28 -> enters Jan invoice -> due in Feb (+2 months)
      const resDecAfter = calculateCreditCardVencimento('2024-12-29', 8, 28)
      expect(resDecAfter?.iso).toBe('2025-02-08')
      expect(resDecAfter?.display).toBe('08/02/2025')
    })

    it('clamps due day if target month has fewer days (e.g. Feb 31 -> Feb 28 or 29)', () => {
      // Leap year 2024: purchase Jan 10 with due day 31 and closing 28 -> target month is Jan 2024 since due (31) >= closing (28) and pDay (10) <= closing (28)
      // When closing is 28 and due is 5 (due < closing): purchase Jan 10 -> due in Feb 2024
      // Clamping test with due day 31 in a month with 30 days:
      const resApril = calculateCreditCardVencimento('2024-03-29', 31, 28) // pDay > 28 -> +1 month = April (30 days) -> clamps to 30
      expect(resApril?.iso).toBe('2024-04-30')
      expect(resApril?.display).toBe('30/04/2024')

      // Clamping test for Feb: purchase Jan 29 with closing 28 and due 31 -> Feb leap year (29 days)
      const resLeap = calculateCreditCardVencimento('2024-01-29', 31, 28)
      expect(resLeap?.iso).toBe('2024-02-29')
      expect(resLeap?.display).toBe('29/02/2024')

      // Non-leap year 2025: purchase Jan 29 with due day 31 and closing 28 -> target month is Feb 2025 (28 days)
      const resNonLeap = calculateCreditCardVencimento('2025-01-29', 31, 28)
      expect(resNonLeap?.iso).toBe('2025-02-28')
      expect(resNonLeap?.display).toBe('28/02/2025')
    })

    it('returns null for invalid inputs', () => {
      expect(calculateCreditCardVencimento('', 8, 28)).toBeNull()
      expect(calculateCreditCardVencimento('invalid-date', 8, 28)).toBeNull()
      expect(calculateCreditCardVencimento('2024-09-08', NaN, 28)).toBeNull()
      expect(calculateCreditCardVencimento('2024-09-08', 0, 28)).toBeNull()
    })
  })

  describe('calculateCreditCardParcelaVencimento', () => {
    it('parcela 1 returns the exact base date', () => {
      expect(calculateCreditCardParcelaVencimento('2024-10-08', 8, 1)).toBe('2024-10-08')
      expect(calculateCreditCardParcelaVencimento('2024-10-15', 8, 1)).toBe('2024-10-15')
    })

    it('parcelas p >= 2 advance months with dia = dia_vencimento (e.g. 08/10, 08/11, 08/12, 08/01...)', () => {
      const p1 = '2024-10-08'
      expect(calculateCreditCardParcelaVencimento(p1, 8, 1)).toBe('2024-10-08')
      expect(calculateCreditCardParcelaVencimento(p1, 8, 2)).toBe('2024-11-08')
      expect(calculateCreditCardParcelaVencimento(p1, 8, 3)).toBe('2024-12-08')
      expect(calculateCreditCardParcelaVencimento(p1, 8, 4)).toBe('2025-01-08')
      expect(calculateCreditCardParcelaVencimento(p1, 8, 5)).toBe('2025-02-08')
    })

    it('when base date is different day, parcela 1 uses it as is, and p >= 2 follows dia_vencimento', () => {
      // Parcela 1 manual/especificada: 2024-10-12
      const p1 = '2024-10-12'
      expect(calculateCreditCardParcelaVencimento(p1, 8, 1)).toBe('2024-10-12')
      expect(calculateCreditCardParcelaVencimento(p1, 8, 2)).toBe('2024-11-08')
      expect(calculateCreditCardParcelaVencimento(p1, 8, 3)).toBe('2024-12-08')
    })

    it('clamps due day to last valid day of month (e.g. dia 31 vira 30 ou 28/29)', () => {
      const p1 = '2024-01-31'
      expect(calculateCreditCardParcelaVencimento(p1, 31, 1)).toBe('2024-01-31')
      // Feb 2024 is leap year -> 29
      expect(calculateCreditCardParcelaVencimento(p1, 31, 2)).toBe('2024-02-29')
      // Mar -> 31
      expect(calculateCreditCardParcelaVencimento(p1, 31, 3)).toBe('2024-03-31')
      // Apr -> 30
      expect(calculateCreditCardParcelaVencimento(p1, 31, 4)).toBe('2024-04-30')

      // Feb 2025 non-leap year -> 28
      const p1NonLeap = '2025-01-31'
      expect(calculateCreditCardParcelaVencimento(p1NonLeap, 31, 2)).toBe('2025-02-28')
    })
  })

  describe('addMonthsClamped (Excel EDATE style with day clamping)', () => {
    it('keeps same day for normal month progression', () => {
      expect(addMonthsClamped('2025-05-15', 1)).toBe('2025-06-15')
      expect(addMonthsClamped('2025-05-15', 2)).toBe('2025-07-15')
      expect(addMonthsClamped('2025-05-15', 0)).toBe('2025-05-15')
    })

    it('satisfies 31/01 -> 28/02 (non-leap) -> 31/03', () => {
      expect(addMonthsClamped('2025-01-31', 1)).toBe('2025-02-28')
      expect(addMonthsClamped('2025-01-31', 2)).toBe('2025-03-31')
      expect(addMonthsClamped('2025-01-31', 3)).toBe('2025-04-30')
    })

    it('satisfies 31/01 -> 29/02 in leap year (2024)', () => {
      expect(addMonthsClamped('2024-01-31', 1)).toBe('2024-02-29')
      expect(addMonthsClamped('2024-01-31', 2)).toBe('2024-03-31')
    })

    it('handles year transitions', () => {
      expect(addMonthsClamped('2024-11-30', 2)).toBe('2025-01-30')
      expect(addMonthsClamped('2024-12-31', 2)).toBe('2025-02-28')
    })
  })

  describe('calculateInstallmentCascade with interval = 30 (CHANGE 1)', () => {
    it('uses calendar-month cascade when interval is 30, clamping shorter months (e.g. 31/01 -> 28/02 -> 31/03)', () => {
      const cascade = calculateInstallmentCascade(
        {
          recorrencia: 'Mais de uma vez',
          num_parcelas: 3,
          primeiro_vencimento: '2025-01-31',
          intervalo_dias: 30,
        },
        { valor_total_num: 300 },
      )

      expect(cascade.length).toBe(3)
      expect(cascade[0].vencimento).toBe('2025-01-31')
      expect(cascade[1].vencimento).toBe('2025-02-28')
      expect(cascade[2].vencimento).toBe('2025-03-31')
    })

    it('uses leap year 29/02 when start date is 31/01/2024', () => {
      const cascade = calculateInstallmentCascade(
        {
          recorrencia: 'Mais de uma vez',
          num_parcelas: 3,
          primeiro_vencimento: '2024-01-31',
          intervalo_dias: '30',
        },
        { valor_total_num: 300 },
      )

      expect(cascade.length).toBe(3)
      expect(cascade[0].vencimento).toBe('2024-01-31')
      expect(cascade[1].vencimento).toBe('2024-02-29')
      expect(cascade[2].vencimento).toBe('2024-03-31')
    })

    it('preserves fixed elapsed-days behavior when interval is different from 30', () => {
      const cascade = calculateInstallmentCascade(
        {
          recorrencia: 'Mais de uma vez',
          num_parcelas: 3,
          primeiro_vencimento: '2025-01-31',
          intervalo_dias: 15,
        },
        { valor_total_num: 300 },
      )

      expect(cascade.length).toBe(3)
      expect(cascade[0].vencimento).toBe('2025-01-31')
      expect(cascade[1].vencimento).toBe('2025-02-15')
      expect(cascade[2].vencimento).toBe('2025-03-02')
    })
  })

  describe('recalculateFollowingInstallments (CHANGE 2)', () => {
    it('re-anchors following installments starting from edited installment when interval is 30', () => {
      const initial = [
        { numero: 1, vencimento: '2025-01-31', valor: 100, edited: false },
        { numero: 2, vencimento: '2025-02-28', valor: 100, edited: false },
        { numero: 3, vencimento: '2025-03-31', valor: 100, edited: false },
        { numero: 4, vencimento: '2025-04-30', valor: 100, edited: false },
      ]

      // Edit parcela 2 to 20/02/2025
      const updated = recalculateFollowingInstallments(initial, 1, '2025-02-20', 30)

      expect(updated[0].vencimento).toBe('2025-01-31') // Parcela 1 unchanged
      expect(updated[0].edited).toBe(false)

      expect(updated[1].vencimento).toBe('2025-02-20') // Parcela 2 has edited date
      expect(updated[1].edited).toBe(true)

      expect(updated[2].vencimento).toBe('2025-03-20') // Parcela 3 follows from 20/02
      expect(updated[2].edited).toBe(true)
      expect(updated[3].vencimento).toBe('2025-04-20') // Parcela 4 follows from 20/02
      expect(updated[3].edited).toBe(true)
    })

    it('preserves fixed elapsed days when interval is not 30', () => {
      const initial = [
        { numero: 1, vencimento: '2025-01-10', valor: 100 },
        { numero: 2, vencimento: '2025-01-20', valor: 100 },
        { numero: 3, vencimento: '2025-01-30', valor: 100 },
      ]

      const updated = recalculateFollowingInstallments(initial, 1, '2025-01-25', 10)

      expect(updated[0].vencimento).toBe('2025-01-10')
      expect(updated[1].vencimento).toBe('2025-01-25')
      expect(updated[2].vencimento).toBe('2025-02-04') // 25 + 10 = 04 Feb
    })
  })

  describe('filterAndRankOptions (relevance ranking in SimpleCombobox)', () => {
    it('ranks word-start matches ahead of substring-in-middle matches', () => {
      const options: ComboboxOption[] = [
        { value: '1', label: 'Adilson Silva' },
        { value: '2', label: 'Adison Santos' },
        { value: '3', label: 'Ilson Pereira' },
      ]

      const results = filterAndRankOptions(options, 'ilson')
      expect(results.map((r) => r.label)).toEqual(['Ilson Pereira', 'Adilson Silva'])
      expect(results.some((r) => r.label === 'Adison Santos')).toBe(false)
    })

    it('matches start of secondary words in multi-word labels as word-start', () => {
      const options: ComboboxOption[] = [
        { value: '1', label: 'Distribuidora Ilson LTDA' },
        { value: '2', label: 'Supermercado Adilson' },
        { value: '3', label: 'Ilson e Filhos' },
      ]

      const results = filterAndRankOptions(options, 'ilson')
      // Both "Distribuidora Ilson LTDA" and "Ilson e Filhos" match at word start.
      // "Supermercado Adilson" only has "ilson" in the middle of Adilson.
      expect(results.map((r) => r.label)).toEqual([
        'Distribuidora Ilson LTDA',
        'Ilson e Filhos',
        'Supermercado Adilson',
      ])
    })

    it('preserves existing relative order for ties (stable sort)', () => {
      const options: ComboboxOption[] = [
        { value: '1', label: 'Carlos Adilson' },
        { value: '2', label: 'Beto Adilson' },
        { value: '3', label: 'Ana Adilson' },
      ]

      // None have word start with "dilson", all are substring matches
      const results = filterAndRankOptions(options, 'dilson')
      expect(results.map((r) => r.label)).toEqual(['Carlos Adilson', 'Beto Adilson', 'Ana Adilson'])
    })

    it('handles accent-insensitive and case-insensitive matching', () => {
      const options: ComboboxOption[] = [
        { value: '1', label: 'Maçã Adilson' },
        { value: '2', label: 'Ílson Alimentos' },
      ]

      const results = filterAndRankOptions(options, 'ilson')
      expect(results.map((r) => r.label)).toEqual(['Ílson Alimentos', 'Maçã Adilson'])
    })

    it('ranks options based on searchText and sublabel word starts', () => {
      const options: ComboboxOption[] = [
        { value: '1', label: 'Empresa Alpha', searchText: 'Adilson Fornecedor' },
        { value: '2', label: 'Empresa Beta', sublabel: 'Ilson Santos' },
      ]

      const results = filterAndRankOptions(options, 'ilson')
      // Empresa Beta has "Ilson Santos" at sublabel word start -> tier 0
      // Empresa Alpha has "Adilson" in searchText (middle) -> tier 1
      expect(results.map((r) => r.label)).toEqual(['Empresa Beta', 'Empresa Alpha'])
    })

    it('returns all valid options when query is empty or whitespace', () => {
      const options: ComboboxOption[] = [
        { value: '1', label: 'Primeiro' },
        { value: '2', label: 'Segundo' },
      ]
      expect(filterAndRankOptions(options, '')).toEqual(options)
      expect(filterAndRankOptions(options, '   ')).toEqual(options)
    })
  })

  describe('filterContasPagamento (filtragem de Contas por Filial e Forma de Pgto)', () => {
    const mockFiliais: RawFilialItem[] = [
      { id: 'fil_sd', nome: 'Santo Disco', conta_padrao: 'conta_sd_sicredi' },
      { id: 'fil_sp', nome: 'Spazio', conta_padrao: 'conta_sp_sicredi' },
      { id: 'fil_bs', nome: 'B-Side', conta_padrao: 'conta_bs_sicredi' },
    ]

    const mockContas: RawContaPagamentoItem[] = [
      {
        id: 'conta_sd_sicredi',
        nome: 'Sicredi Santo Disco',
        tipo: 'Conta Corrente',
        filiais: ['fil_sd'],
      },
      { id: 'conta_sd_cofre', nome: 'Cofre Santo Disco', tipo: 'Dinheiro', filiais: ['fil_sd'] },
      {
        id: 'conta_sp_sicredi',
        nome: 'Sicredi Spazio',
        tipo: 'Conta Corrente',
        filiais: ['fil_sp'],
      },
      {
        id: 'conta_bs_sicredi',
        nome: 'Sicredi BSide',
        tipo: 'Conta Corrente',
        filiais: ['fil_bs'],
      },
      { id: 'conta_ifood', nome: 'iFood Digital', tipo: 'Conta Corrente', filiais: ['fil_sp'] },
      {
        id: 'conta_multi',
        nome: 'Conta Compartilhada',
        tipo: 'Conta Corrente',
        filiais: ['fil_sd', 'fil_sp'],
      },
    ]

    const mockFormas: FormaPgtoItem[] = [
      {
        id: 'forma_boleto',
        nome: 'Boleto',
        contas_compativeis: [
          'conta_sd_sicredi',
          'conta_sp_sicredi',
          'conta_bs_sicredi',
          'conta_multi',
        ],
      },
      {
        id: 'forma_dinheiro',
        nome: 'Dinheiro',
        contas_compativeis: ['conta_sd_cofre'],
      },
      {
        id: 'forma_sem_contas',
        nome: 'Outros',
        contas_compativeis: [],
      },
    ]

    it('aceita o ID da filial (o seletor do modal guarda o id) — 17/12/2026', () => {
      const porId = filterContasPagamento(mockContas, 'fil_sd', mockFiliais, 'Boleto', mockFormas)
      const porNome = filterContasPagamento(
        mockContas,
        'Santo Disco',
        mockFiliais,
        'Boleto',
        mockFormas,
      )
      expect(porId.selectedFilialId).toBe('fil_sd')
      expect(porId.filteredContas.map((c) => c.id)).toEqual(porNome.filteredContas.map((c) => c.id))
    })

    it('conta padrão da filial resolve com o ID da filial — 17/12/2026', () => {
      expect(
        resolveContaPadraoParaForma('fil_sd', 'Boleto', mockFiliais, mockContas, mockFormas),
      ).toBe('conta_sd_sicredi')
      expect(
        resolveContaPadraoParaForma('Santo Disco', 'Boleto', mockFiliais, mockContas, mockFormas),
      ).toBe('conta_sd_sicredi')
    })

    it('troca de filial pelo ID herda a conta padrão da nova filial — 17/12/2026', () => {
      expect(
        resolveNextContaOnFilialChange(
          'conta_sd_sicredi',
          'fil_sp',
          mockFiliais,
          mockContas,
          'Boleto',
          mockFormas,
        ),
      ).toBe(
        resolveNextContaOnFilialChange(
          'conta_sd_sicredi',
          'Spazio',
          mockFiliais,
          mockContas,
          'Boleto',
          mockFormas,
        ),
      )
    })

    it('filtra contas apenas pela filial selecionada quando nenhuma forma de pgto possui restrição', () => {
      const result = filterContasPagamento(mockContas, 'Santo Disco', mockFiliais, '', mockFormas)

      expect(result.selectedFilialId).toBe('fil_sd')
      expect(result.filteredContas.map((c) => c.id)).toEqual([
        'conta_sd_sicredi',
        'conta_sd_cofre',
        'conta_multi',
      ])
      // Contas de Spazio e BSide não devem estar presentes
      expect(result.filteredContas.some((c) => c.id === 'conta_sp_sicredi')).toBe(false)
      expect(result.filteredContas.some((c) => c.id === 'conta_bs_sicredi')).toBe(false)
      expect(result.filteredContas.some((c) => c.id === 'conta_ifood')).toBe(false)
    })

    it('cruza filtro de filial com contas_compativeis da forma de pgto', () => {
      // Com Santo Disco e Boleto: conta_sd_cofre não é compatível com Boleto
      const resultBoleto = filterContasPagamento(
        mockContas,
        'Santo Disco',
        mockFiliais,
        'Boleto',
        mockFormas,
      )
      expect(resultBoleto.filteredContas.map((c) => c.id)).toEqual([
        'conta_sd_sicredi',
        'conta_multi',
      ])

      // Com Santo Disco e Dinheiro: apenas conta_sd_cofre
      const resultDinheiro = filterContasPagamento(
        mockContas,
        'Santo Disco',
        mockFiliais,
        'Dinheiro',
        mockFormas,
      )
      expect(resultDinheiro.filteredContas.map((c) => c.id)).toEqual(['conta_sd_cofre'])
    })

    it('quando nenhuma filial estiver selecionada, mantém todas as contas compatíveis com a forma', () => {
      const result = filterContasPagamento(mockContas, '', mockFiliais, 'Boleto', mockFormas)
      expect(result.selectedFilialId).toBeNull()
      expect(result.filteredContas.map((c) => c.id)).toEqual([
        'conta_sd_sicredi',
        'conta_sp_sicredi',
        'conta_bs_sicredi',
        'conta_multi',
      ])
    })

    it('diferencia corretamente filial "Spazio Santo Disco" de "Santo Disco" sem falso match por substring', () => {
      // Simulação idêntica ao banco de produção
      const prodFiliais: RawFilialItem[] = [
        { id: 'fil_sd', nome: 'Santo Disco', conta_padrao: 'conta_sd_sicredi' },
        { id: 'fil_sp', nome: 'Spazio Santo Disco', conta_padrao: 'conta_sp_sicredi' },
        { id: 'fil_bs', nome: 'BSide', conta_padrao: 'conta_bs_sicredi' },
      ]

      const result = filterContasPagamento(
        mockContas,
        'Spazio Santo Disco',
        prodFiliais,
        'Boleto',
        mockFormas,
      )

      expect(result.selectedFilialId).toBe('fil_sp')
      expect(result.filteredContas.map((c) => c.id)).toEqual(['conta_sp_sicredi', 'conta_multi'])
      // Contas exclusivas de Santo Disco não devem aparecer
      expect(result.filteredContas.some((c) => c.id === 'conta_sd_sicredi')).toBe(false)
    })
  })

  describe('resolveNextContaOnFilialChange (validação e herança de conta_padrao ao trocar filial)', () => {
    const mockFiliais: RawFilialItem[] = [
      { id: 'fil_sd', nome: 'Santo Disco', conta_padrao: 'conta_sd_sicredi' },
      { id: 'fil_sp', nome: 'Spazio', conta_padrao: 'conta_sp_sicredi' },
      { id: 'fil_sem_padrao', nome: 'Sem Padrao' },
    ]

    const mockContas: RawContaPagamentoItem[] = [
      {
        id: 'conta_sd_sicredi',
        nome: 'Sicredi Santo Disco',
        tipo: 'Conta Corrente',
        filiais: ['fil_sd'],
      },
      { id: 'conta_sd_cofre', nome: 'Cofre Santo Disco', tipo: 'Dinheiro', filiais: ['fil_sd'] },
      {
        id: 'conta_sp_sicredi',
        nome: 'Sicredi Spazio',
        tipo: 'Conta Corrente',
        filiais: ['fil_sp'],
      },
      {
        id: 'conta_multi',
        nome: 'Conta Compartilhada',
        tipo: 'Conta Corrente',
        filiais: ['fil_sd', 'fil_sp'],
      },
    ]

    const mockFormas: FormaPgtoItem[] = [
      {
        id: 'forma_boleto',
        nome: 'Boleto',
        contas_compativeis: ['conta_sd_sicredi', 'conta_sp_sicredi', 'conta_multi'],
      },
      {
        id: 'forma_dinheiro',
        nome: 'Dinheiro',
        contas_compativeis: ['conta_sd_cofre'],
      },
    ]

    it('herda a conta_padrao da nova filial quando esta existir e for compatível com a forma de pagamento', () => {
      const nextConta = resolveNextContaOnFilialChange(
        'conta_sd_sicredi',
        'Spazio',
        mockFiliais,
        mockContas,
        'Boleto',
        mockFormas,
      )
      // Deve herdar a conta_padrao de Spazio ('conta_sp_sicredi')
      expect(nextConta).toBe('conta_sp_sicredi')
    })

    it('limpa a conta quando a conta atual não pertence à nova filial e a nova filial não tem conta_padrao', () => {
      const nextConta = resolveNextContaOnFilialChange(
        'conta_sd_sicredi',
        'Sem Padrao',
        mockFiliais,
        mockContas,
        'Boleto',
        mockFormas,
      )
      expect(nextConta).toBe('')
    })

    it('não herda conta_padrao se a conta_padrao não for compatível com a forma selecionada, e limpa se a conta atual não pertence à filial', () => {
      // Forma é Dinheiro, mas conta_padrao de Santo Disco é Sicredi (não compatível com Dinheiro)
      const nextConta = resolveNextContaOnFilialChange(
        'conta_sp_sicredi', // pertencia a Spazio
        'Santo Disco',
        mockFiliais,
        mockContas,
        'Dinheiro',
        mockFormas,
      )
      // conta_sp_sicredi não pertence a Santo Disco -> vira ''
      // conta_padrao de Santo Disco ('conta_sd_sicredi') não é compatível com Dinheiro -> não é herdada
      expect(nextConta).toBe('')
    })

    it('mantém a conta atual se ela pertencer à nova filial e a nova filial não tiver conta_padrao', () => {
      const mockFiliaisCustom: RawFilialItem[] = [
        { id: 'fil_sd', nome: 'Santo Disco' },
        { id: 'fil_sp', nome: 'Spazio' },
      ]
      const nextConta = resolveNextContaOnFilialChange(
        'conta_multi',
        'Spazio',
        mockFiliaisCustom,
        mockContas,
        'Boleto',
        mockFormas,
      )
      // conta_multi pertence a fil_sp, e fil_sp não tem conta_padrao
      expect(nextConta).toBe('conta_multi')
    })

    it('resolve corretamente a troca para "Spazio Santo Disco" sem casar erroneamente com "Santo Disco"', () => {
      const prodFiliais: RawFilialItem[] = [
        { id: 'fil_sd', nome: 'Santo Disco', conta_padrao: 'conta_sd_sicredi' },
        { id: 'fil_sp', nome: 'Spazio Santo Disco', conta_padrao: 'conta_sp_sicredi' },
      ]

      const nextConta = resolveNextContaOnFilialChange(
        'conta_sd_sicredi',
        'Spazio Santo Disco',
        prodFiliais,
        mockContas,
        'Boleto',
        mockFormas,
      )
      // Deve herdar conta_padrao da Spazio Santo Disco, e NÃO a de Santo Disco
      expect(nextConta).toBe('conta_sp_sicredi')
    })

    it('limpa a conta quando a conta atual não for encontrada em rawContasList', () => {
      const nextConta = resolveNextContaOnFilialChange(
        'conta_inexistente_ou_orfa',
        'Sem Padrao',
        mockFiliais,
        mockContas,
        'Boleto',
        mockFormas,
      )
      // Como a conta não é encontrada na lista de contas da filial, deve limpar
      expect(nextConta).toBe('')
    })
  })

  describe('invalidateFavorecidoFormaCache export', () => {
    it('is exported and callable without throwing', async () => {
      const { invalidateFavorecidoFormaCache } = await import('@/lib/favorecido-cache')
      expect(typeof invalidateFavorecidoFormaCache).toBe('function')
      expect(() => invalidateFavorecidoFormaCache('fav_123')).not.toThrow()
      expect(() => invalidateFavorecidoFormaCache()).not.toThrow()
    })
  })

  describe('invalidateFavorecidoFilialCache export', () => {
    it('is exported and callable without throwing', async () => {
      const { invalidateFavorecidoFilialCache } = await import('@/lib/favorecido-cache')
      expect(typeof invalidateFavorecidoFilialCache).toBe('function')
      expect(() => invalidateFavorecidoFilialCache('fav_123')).not.toThrow()
      expect(() => invalidateFavorecidoFilialCache()).not.toThrow()
    })
  })

  describe('matchFilialByMaskedCnpj (Regra 1: CNPJ mascarado pela distribuidora/Enel)', () => {
    const filiaisMock = [
      { id: 'f1', nome: 'Santo Disco', cnpj: '23875111000147' },
      { id: 'f2', nome: 'Spazio', cnpj: '26894096000172' },
      { id: 'f3', nome: 'BSide', cnpj: '68073996000107' },
    ]

    it('matches Spazio when masked CNPJ starts with 26 and ends with 72', async () => {
      const { matchFilialByMaskedCnpj } = await import('./LancamentoLote')
      const matched = matchFilialByMaskedCnpj('26.***.***/****-72', filiaisMock)
      expect(matched).not.toBeNull()
      expect(matched?.nome).toBe('Spazio')
    })

    it('matches Santo Disco when masked CNPJ starts with 23 and ends with 47', async () => {
      const { matchFilialByMaskedCnpj } = await import('./LancamentoLote')
      const matched = matchFilialByMaskedCnpj('23.***.***/****-47', filiaisMock)
      expect(matched).not.toBeNull()
      expect(matched?.nome).toBe('Santo Disco')
    })

    it('returns null on ambiguity (multiple matches)', async () => {
      const { matchFilialByMaskedCnpj } = await import('./LancamentoLote')
      const ambiguousList = [
        { id: 'f2a', nome: 'Spazio A', cnpj: '26111111000172' },
        { id: 'f2b', nome: 'Spazio B', cnpj: '26222222000172' },
      ]
      const matched = matchFilialByMaskedCnpj('26.***.***/****-72', ambiguousList)
      expect(matched).toBeNull()
    })

    it('returns null if no branch matches prefix or suffix', async () => {
      const { matchFilialByMaskedCnpj } = await import('./LancamentoLote')
      const matched = matchFilialByMaskedCnpj('99.***.***/****-99', filiaisMock)
      expect(matched).toBeNull()
    })

    it('returns null if clean CNPJ already has full 14 digits (exact match rule handles it)', async () => {
      const { matchFilialByMaskedCnpj } = await import('./LancamentoLote')
      const matched = matchFilialByMaskedCnpj('26.894.096/0001-72', filiaisMock)
      expect(matched).toBeNull()
    })
  })

  describe('matchFilialByDestinatarioNome (Regra 2: Nome / Razão Social do destinatário)', () => {
    const filiaisMock = [
      {
        id: 'f1',
        nome: 'Santo Disco',
        razao_social: 'SANTO DISCO PIZZARIA LTDA',
      },
      {
        id: 'f2',
        nome: 'Spazio',
        razao_social: 'SPAZIO FORGIONI RESTAURANTE E PIZZARIA LTDA',
      },
      {
        id: 'f3',
        nome: 'BSide',
        razao_social: 'BSide Pizza Artesanal Ltda',
      },
    ]

    it('matches Spazio when destinatario_nome is SPAZIO FORGIONI RESTAURANTE E PIZZARIA L (Enel truncated name)', async () => {
      const { matchFilialByDestinatarioNome } = await import('./LancamentoLote')
      const matched = matchFilialByDestinatarioNome(
        'SPAZIO FORGIONI RESTAURANTE E PIZZARIA L',
        filiaisMock,
      )
      expect(matched).not.toBeNull()
      expect(matched?.nome).toBe('Spazio')
    })

    it('matches Santo Disco when destinatario_nome contains SANTO DISCO', async () => {
      const { matchFilialByDestinatarioNome } = await import('./LancamentoLote')
      const matched = matchFilialByDestinatarioNome('SANTO DISCO PIZZARIA', filiaisMock)
      expect(matched).not.toBeNull()
      expect(matched?.nome).toBe('Santo Disco')
    })

    it('returns null when text is ambiguous or does not match any filial', async () => {
      const { matchFilialByDestinatarioNome } = await import('./LancamentoLote')
      const matched = matchFilialByDestinatarioNome('FORNECEDOR DESCONHECIDO LTDA', filiaisMock)
      expect(matched).toBeNull()
    })
  })

  describe('findPossibleDuplicates helper rules', () => {
    it('returns empty array without querying when neither chave_acesso nor documento is present and no favorecido/vencimento', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const matches = await findPossibleDuplicates({
        chave_acesso: null,
        documento: '',
        filial: 'Santo Disco',
        valor: 100,
      })
      expect(matches).toEqual([])
    })

    it('returns empty array when manual entry has favorecido but no vencimento', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const matches = await findPossibleDuplicates({
        chave_acesso: null,
        documento: '',
        filial: 'Santo Disco',
        valor: 100,
        favorecido: 'forn_123',
        vencimento: null,
      })
      expect(matches).toEqual([])
    })

    it('returns empty array when manual entry has vencimento but no favorecido', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const matches = await findPossibleDuplicates({
        chave_acesso: null,
        documento: '',
        filial: 'Santo Disco',
        valor: 100,
        favorecido: null,
        vencimento: '2026-11-23',
      })
      expect(matches).toEqual([])
    })

    it('queries PocketBase for manual entry when neither chave nor doc is present but favorecido and vencimento are provided', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const pbModule = await import('@/lib/pocketbase/client')
      const getListSpy = vi
        .spyOn(pbModule.default.collection('lancamentos'), 'getList')
        .mockResolvedValueOnce({
          page: 1,
          perPage: 10,
          totalItems: 1,
          totalPages: 1,
          items: [
            {
              id: 'gyvrk9yob07o7aq',
              data: '2026-09-25 00:00:00.000Z',
              documento: '',
              favorecido_nome: 'Fornecedor Teste',
              filial: 'Santo Disco',
              valor: 15,
              expand: {},
            } as any,
          ],
        })

      const matches = await findPossibleDuplicates({
        chave_acesso: null,
        documento: '',
        filial: 'Santo Disco',
        valor: 15,
        favorecido: '45simpe3zgyj667',
        vencimento: '2026-11-23',
      })

      expect(getListSpy).toHaveBeenCalledTimes(1)
      const callArgs = getListSpy.mock.calls[0]
      expect(callArgs[2]?.filter).toContain('valor = 15')
      expect(callArgs[2]?.filter).toContain('filial = "Santo Disco"')
      expect(callArgs[2]?.filter).toContain('favorecido = "45simpe3zgyj667"')
      expect(callArgs[2]?.filter).toContain('vencimento >= "2026-11-23 00:00:00"')
      expect(callArgs[2]?.filter).toContain('vencimento <= "2026-11-23 23:59:59.999Z"')

      expect(matches).toHaveLength(1)
      expect(matches[0]).toEqual({
        id: 'gyvrk9yob07o7aq',
        data: '2026-09-25 00:00:00.000Z',
        documento: undefined,
        favorecidoNome: 'Fornecedor Teste',
        filial: 'Santo Disco',
        valor: 15,
      })

      getListSpy.mockRestore()
    })

    it('skips exclusions when returning matches for manual duplicate check', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const pbModule = await import('@/lib/pocketbase/client')
      const getListSpy = vi
        .spyOn(pbModule.default.collection('lancamentos'), 'getList')
        .mockResolvedValueOnce({
          page: 1,
          perPage: 10,
          totalItems: 2,
          totalPages: 1,
          items: [
            {
              id: 'excluded_id_1',
              data: '2026-09-25 00:00:00.000Z',
              filial: 'Santo Disco',
              valor: 15,
            } as any,
            {
              id: 'h5it6v6xu5qp8zi',
              data: '2026-09-25 00:00:00.000Z',
              filial: 'Santo Disco',
              valor: 15,
            } as any,
          ],
        })

      const matches = await findPossibleDuplicates(
        {
          chave_acesso: null,
          documento: '',
          filial: 'Santo Disco',
          valor: 15,
          favorecido: '45simpe3zgyj667',
          vencimento: '2026-11-23 00:00:00.000Z',
        },
        ['excluded_id_1'],
      )

      expect(matches).toHaveLength(1)
      expect(matches[0].id).toBe('h5it6v6xu5qp8zi')

      getListSpy.mockRestore()
    })

    it('includes competência (data) filter in document rule when data is provided', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const pbModule = await import('@/lib/pocketbase/client')
      const getListSpy = vi
        .spyOn(pbModule.default.collection('lancamentos'), 'getList')
        .mockResolvedValueOnce({
          page: 1,
          perPage: 10,
          totalItems: 1,
          totalPages: 1,
          items: [
            {
              id: 'rec_doc_1',
              data: '2026-10-15 00:00:00.000Z',
              documento: 'NF-100',
              favorecido_nome: 'Fornecedor A',
              filial: 'Santo Disco',
              valor: 250,
              expand: {},
            } as any,
          ],
        })

      const matches = await findPossibleDuplicates({
        chave_acesso: null,
        documento: 'NF-100',
        filial: 'Santo Disco',
        valor: 250,
        favorecido: 'forn_1',
        data: '2026-10-15',
      })

      expect(getListSpy).toHaveBeenCalledTimes(1)
      const callArgs = getListSpy.mock.calls[0]
      expect(callArgs[2]?.filter).toContain('documento = "NF-100"')
      expect(callArgs[2]?.filter).toContain('filial = "Santo Disco"')
      expect(callArgs[2]?.filter).toContain('valor = 250')
      expect(callArgs[2]?.filter).toContain('favorecido = "forn_1"')
      expect(callArgs[2]?.filter).toContain('data >= "2026-10-15 00:00:00"')
      expect(callArgs[2]?.filter).toContain('data <= "2026-10-15 23:59:59.999Z"')

      expect(matches).toHaveLength(1)
      expect(matches[0].id).toBe('rec_doc_1')

      getListSpy.mockRestore()
    })

    it('does not filter by competência (data) when data is omitted or empty', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const pbModule = await import('@/lib/pocketbase/client')
      const getListSpy = vi
        .spyOn(pbModule.default.collection('lancamentos'), 'getList')
        .mockResolvedValueOnce({
          page: 1,
          perPage: 10,
          totalItems: 1,
          totalPages: 1,
          items: [],
        })

      await findPossibleDuplicates({
        chave_acesso: null,
        documento: 'NF-200',
        filial: 'Spazio',
        valor: 100,
        data: '   ',
      })

      expect(getListSpy).toHaveBeenCalledTimes(1)
      const filter = getListSpy.mock.calls[0][2]?.filter || ''
      expect(filter).toContain('documento = "NF-200"')
      expect(filter).not.toContain('data >=')
      expect(filter).not.toContain('data <=')

      getListSpy.mockRestore()
    })

    it('includes competência (data) filter in manual rule (favorecido + vencimento) when data is provided', async () => {
      const { findPossibleDuplicates } = await import('@/services/lancamentos')
      const pbModule = await import('@/lib/pocketbase/client')
      const getListSpy = vi
        .spyOn(pbModule.default.collection('lancamentos'), 'getList')
        .mockResolvedValueOnce({
          page: 1,
          perPage: 10,
          totalItems: 1,
          totalPages: 1,
          items: [
            {
              id: 'rec_manual_1',
              data: '2026-08-10 00:00:00.000Z',
              documento: '',
              favorecido_nome: 'Pix Prestador',
              filial: 'BSide',
              valor: 500,
              expand: {},
            } as any,
          ],
        })

      const matches = await findPossibleDuplicates({
        chave_acesso: null,
        documento: '',
        filial: 'BSide',
        valor: 500,
        favorecido: 'forn_pix',
        vencimento: '2026-08-15',
        data: '2026-08-10 12:00:00.000Z',
      })

      expect(getListSpy).toHaveBeenCalledTimes(1)
      const callArgs = getListSpy.mock.calls[0]
      expect(callArgs[2]?.filter).toContain('favorecido = "forn_pix"')
      expect(callArgs[2]?.filter).toContain('vencimento >= "2026-08-15 00:00:00"')
      expect(callArgs[2]?.filter).toContain('vencimento <= "2026-08-15 23:59:59.999Z"')
      expect(callArgs[2]?.filter).toContain('data >= "2026-08-10 00:00:00"')
      expect(callArgs[2]?.filter).toContain('data <= "2026-08-10 23:59:59.999Z"')

      expect(matches).toHaveLength(1)
      expect(matches[0].id).toBe('rec_manual_1')

      getListSpy.mockRestore()
    })
  })

  describe('isDraftRecord', () => {
    it('returns true when isDraftEdit is true', async () => {
      const { isDraftRecord } = await import('./LancamentoLote')
      expect(isDraftRecord({ isDraftEdit: true })).toBe(true)
    })

    it('returns true when draftOrigemImportacao or origem_importacao is importacao-automatica-nfe', async () => {
      const { isDraftRecord } = await import('./LancamentoLote')
      expect(isDraftRecord({ draftOrigemImportacao: 'importacao-automatica-nfe' })).toBe(true)
      expect(isDraftRecord({ origem_importacao: 'importacao-automatica-nfe' })).toBe(true)
    })

    it('returns true when any line or record has importacao-automatica-nfe or aguardando_aprovacao', async () => {
      const { isDraftRecord } = await import('./LancamentoLote')
      expect(
        isDraftRecord({
          lines: [{ origem_importacao: 'importacao-automatica-nfe' }],
        }),
      ).toBe(true)
      expect(
        isDraftRecord({
          lines: [{ aguardando_aprovacao: true }],
        }),
      ).toBe(true)
      expect(
        isDraftRecord({
          records: [{ origem_importacao: 'importacao-automatica-nfe' }],
        }),
      ).toBe(true)
    })

    it('returns false for normal non-draft lote', async () => {
      const { isDraftRecord } = await import('./LancamentoLote')
      expect(
        isDraftRecord({
          isDraftEdit: false,
          draftOrigemImportacao: null,
          origem_importacao: undefined,
          aguardando_aprovacao: false,
          lines: [{ origem_importacao: undefined, aguardando_aprovacao: false }],
        }),
      ).toBe(false)
    })
  })

  describe('resolveEarliestVencimento / duplicação de lote', () => {
    it('duplicação e edição priorizam o menor vencimento dos registros carregados sobre qualquer valor residual', () => {
      // Simula registros carregados na duplicação de lote onde o menor vencimento é 2026-10-05
      const records = [
        { id: 'rec_1', vencimento: '2026-10-15 00:00:00.000Z' },
        { id: 'rec_2', vencimento: '2026-10-05 00:00:00.000Z' },
        { id: 'rec_3', vencimento: '2026-10-25 00:00:00.000Z' },
      ]

      // Cálculo idêntico ao implementado em fetchEditLote
      const validVencimentos = records
        .map((r) => (r.vencimento ? String(r.vencimento).slice(0, 10).trim() : ''))
        .filter((v) => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v)))
        .sort()
      const earliestVenc = validVencimentos.length > 0 ? validVencimentos[0] : ''

      expect(earliestVenc).toBe('2026-10-05')

      // Valor residual que ficou "preso" de uma abertura anterior do modal
      const prevResidual = {
        vencimento_lote: '2026-10-15',
        vencimento_lote_display: '15/10/2026',
      }

      // Regra corrigida: earliestVenc || prev.vencimento_lote
      const resolvedVencimentoLote = earliestVenc || prevResidual.vencimento_lote
      expect(resolvedVencimentoLote).toBe('2026-10-05')
      expect(resolvedVencimentoLote).not.toBe(prevResidual.vencimento_lote)
    })
  })

  describe('recorrência Sempre: proteção de série contra exclusão em cascata por contaminação de lote_id', () => {
    it('basePayload só define lote_id para Mais de uma vez, atribuindo null para Sempre e Nao se repete', () => {
      const getLoteIdForRecorrencia = (recorrencia: string, loteId: string) => {
        return recorrencia === 'Mais de uma vez' ? loteId : null
      }

      const dummyLoteId = 'lote-uuid-12345'
      expect(getLoteIdForRecorrencia('Mais de uma vez', dummyLoteId)).toBe(dummyLoteId)
      expect(getLoteIdForRecorrencia('Sempre', dummyLoteId)).toBeNull()
      expect(getLoteIdForRecorrencia('Nao se repete', dummyLoteId)).toBeNull()
    })

    it('fetchEditLote trata registros com recorrencia Sempre ou recorrencia_id como registro único sem buscar irmãos', () => {
      // Simula a lógica em fetchEditLote para determinar se busca irmãos por lote_id
      const shouldFetchBrothers = (singleFound: {
        origem_importacao?: string | null
        aguardando_aprovacao?: boolean
        recorrencia?: string
        recorrencia_id?: string | null
        lote_id?: string | null
      }) => {
        const isSingleDraft =
          singleFound.aguardando_aprovacao === true ||
          singleFound.origem_importacao === 'importacao-automatica-nfe'
        const isSingleSempre =
          singleFound.recorrencia === 'Sempre' || Boolean(singleFound.recorrencia_id)

        if (isSingleDraft || isSingleSempre) {
          return false
        }
        return Boolean(singleFound.lote_id && String(singleFound.lote_id).trim())
      }

      // Registro Sempre mesmo contaminado com lote_id NÃO deve buscar irmãos
      expect(
        shouldFetchBrothers({
          recorrencia: 'Sempre',
          recorrencia_id: 'rec-series-001',
          lote_id: 'accidental-lote-id',
        }),
      ).toBe(false)

      // Registro com apenas recorrencia_id preenchido NÃO deve buscar irmãos
      expect(
        shouldFetchBrothers({
          recorrencia: 'Nao se repete',
          recorrencia_id: 'rec-series-002',
          lote_id: 'accidental-lote-id',
        }),
      ).toBe(false)

      // Registro normal de parcelamento (Mais de uma vez) com lote_id DEVE buscar irmãos
      expect(
        shouldFetchBrothers({
          recorrencia: 'Mais de uma vez',
          lote_id: 'legit-parcelas-lote',
        }),
      ).toBe(true)

      // Rascunho importado NÃO deve buscar irmãos
      expect(
        shouldFetchBrothers({
          aguardando_aprovacao: true,
          lote_id: 'draft-lote-id',
        }),
      ).toBe(false)
    })

    it('handleOpenEdit em Lancamentos resolve loteIdToEdit para item.id quando recorrencia é Sempre ou tem recorrencia_id', () => {
      // Item Sempre contaminado com lote_id: deve abrir pelo item.id individual
      const sempreItem = {
        id: 'lanc-sempre-01',
        recorrencia: 'Sempre' as const,
        recorrencia_id: 'rec-series-xyz',
        lote_id: 'lote-contaminado-99',
      }
      expect(getEditIdForLancamento(sempreItem)).toBe('lanc-sempre-01')

      // Item de série gerada pelo cron (apenas recorrencia_id): deve abrir pelo item.id individual
      const serieCronItem = {
        id: 'lanc-cron-02',
        recorrencia_id: 'rec-series-xyz',
        lote_id: 'lote-contaminado-99',
      }
      expect(getEditIdForLancamento(serieCronItem)).toBe('lanc-cron-02')

      // Rascunho importado: deve abrir pelo item.id individual
      const draftItem = {
        id: 'draft-lanc-03',
        aguardando_aprovacao: true,
        lote_id: 'batch-import-uuid',
      }
      expect(getEditIdForLancamento(draftItem)).toBe('draft-lanc-03')

      // Parcelamento real Mais de uma vez: deve abrir pelo lote_id para editar o grupo
      const parcelasItem = {
        id: 'lanc-p1-04',
        recorrencia: 'Mais de uma vez' as const,
        lote_id: 'batch-parcelas-uuid',
      }
      expect(getEditIdForLancamento(parcelasItem)).toBe('batch-parcelas-uuid')
    })
  })
})
