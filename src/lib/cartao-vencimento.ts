// Helper para somar dias a uma data ISO YYYY-MM-DD mantendo consistência de fuso local
function addDaysToDateString(baseDateStr: string, days: number): string {
  const [yearStr, monthStr, dayStr] = baseDateStr.slice(0, 10).split('-')
  const y = parseInt(yearStr, 10)
  const m = parseInt(monthStr, 10) - 1
  const d = parseInt(dayStr, 10)
  const date = new Date(y, m, d)
  date.setDate(date.getDate() + days)
  const resYear = date.getFullYear()
  const resMonth = String(date.getMonth() + 1).padStart(2, '0')
  const resDay = String(date.getDate()).padStart(2, '0')
  return `${resYear}-${resMonth}-${resDay}`
}

export interface RawContaPagamentoItem {
  id: string
  nome: string
  tipo: string
  dia_vencimento?: number
  dia_fechamento?: number
  filiais?: string[]
}

export interface InstallmentCascadeParams {
  recorrencia: string
  num_parcelas: string | number
  primeiro_vencimento: string
  intervalo_dias: string | number
  parcelas_xml?: Array<{
    numero?: string
    vencimento?: string
    valor?: number
  }>
  tipo?: string
  conta_pagamento?: string
  rawContasPagamento?: RawContaPagamentoItem[]
}

export interface InstallmentLineInput {
  valor_total_num?: number
  vencimento?: string
}

export interface ComputedParcela {
  parcela_atual: number
  num_parcelas: number
  valor: number
  vencimento: string | null
}

/**
 * Adds months to an ISO date (YYYY-MM-DD), keeping the same day of month
 * clamped to the last day of the target month (like Excel EDATE).
 */
export function addMonthsClamped(baseDateStr: string, monthsToAdd: number): string {
  if (!baseDateStr) return ''
  const cleanIso = baseDateStr.slice(0, 10)
  const parts = cleanIso.split('-')
  if (parts.length !== 3) return cleanIso

  const y = parseInt(parts[0], 10)
  const m = parseInt(parts[1], 10) // 1-12
  const d = parseInt(parts[2], 10)
  if (isNaN(y) || isNaN(m) || isNaN(d)) return cleanIso

  if (monthsToAdd === 0) return `${parts[0]}-${parts[1]}-${parts[2]}`

  const targetTotalMonths = m - 1 + monthsToAdd
  const targetYear = y + Math.floor(targetTotalMonths / 12)
  const targetMonthIndex = ((targetTotalMonths % 12) + 12) % 12
  const targetMonth = targetMonthIndex + 1

  const maxDays = new Date(targetYear, targetMonth, 0).getDate()
  const finalDay = Math.min(Math.max(d, 1), maxDays)

  const finalYearStr = String(targetYear)
  const finalMonthStr = String(targetMonth).padStart(2, '0')
  const finalDayStr = String(finalDay).padStart(2, '0')

  return `${finalYearStr}-${finalMonthStr}-${finalDayStr}`
}

/**
 * Auto-calculate Data Vcto for credit card purchases based on absolute closing day
 * (dia_fechamento) and absolute due day (dia_vencimento).
 * Rule:
 * - Term 1 (invoice closing month): 1 if purchase day > closing day, else 0.
 * - Term 2 (due month relative to closing): 1 if due day < closing day, else 0.
 * - Total months to add = Term 1 + Term 2.
 * Handles month boundaries, year rollover, and month end overflow (e.g., Feb 28/29, 30-day months).
 */
export function calculateCreditCardVencimento(
  purchaseDateIso: string,
  diaVencimento: number,
  diaFechamento: number,
): { iso: string; display: string } | null {
  if (!purchaseDateIso || !diaVencimento || isNaN(diaVencimento)) {
    return null
  }
  const cleanIso = purchaseDateIso.slice(0, 10)
  const parts = cleanIso.split('-')
  if (parts.length !== 3) return null

  const pYear = parseInt(parts[0], 10)
  const pMonth = parseInt(parts[1], 10) // 1 to 12
  const pDay = parseInt(parts[2], 10)

  if (isNaN(pYear) || isNaN(pMonth) || isNaN(pDay)) return null

  const safeDiaFechamento =
    typeof diaFechamento === 'number' && !isNaN(diaFechamento) ? diaFechamento : 0

  // Regra composta de duas decisões independentes:
  // Termo 1: 1 se dia da compra > dia de fechamento, senão 0 (fatura fecha no mês seguinte)
  // Termo 2: 1 se dia de vencimento < dia de fechamento, senão 0 (vencimento cai no mês seguinte ao fechamento)
  const purchaseAfterClosing = safeDiaFechamento > 0 && pDay > safeDiaFechamento ? 1 : 0
  const dueBeforeClosing = safeDiaFechamento > 0 && diaVencimento < safeDiaFechamento ? 1 : 0
  const monthsToAdd = purchaseAfterClosing + dueBeforeClosing

  // Month in JS Date: 0-indexed. pMonth - 1 is purchase month index.
  // Target month index: (pMonth - 1) + monthsToAdd
  const targetTotalMonths = pMonth - 1 + monthsToAdd
  const targetYear = pYear + Math.floor(targetTotalMonths / 12)
  const targetMonthIndex = ((targetTotalMonths % 12) + 12) % 12
  const targetMonth = targetMonthIndex + 1 // 1-12

  // Handle month boundary: clamp diaVencimento to max days in target month
  const maxDaysInTargetMonth = new Date(targetYear, targetMonth, 0).getDate()
  const finalDay = Math.min(Math.max(diaVencimento, 1), maxDaysInTargetMonth)

  const finalYearStr = String(targetYear)
  const finalMonthStr = String(targetMonth).padStart(2, '0')
  const finalDayStr = String(finalDay).padStart(2, '0')

  const iso = `${finalYearStr}-${finalMonthStr}-${finalDayStr}`
  const display = `${finalDayStr}/${finalMonthStr}/${finalYearStr}`

  return { iso, display }
}

/**
 * Calculates due date for subsequent installments (p >= 2) of a credit card purchase.
 * Given base installment 1 date (YYYY-MM-DD) and the card's dia_vencimento,
 * advances (p - 1) months from installment 1's month and sets the day to dia_vencimento
 * (clamped to the last valid day of that month).
 */
export function calculateCreditCardParcelaVencimento(
  primeiraParcelaIso: string,
  diaVencimento: number,
  parcelaIndex: number, // p >= 1 (1 = primeira parcela, 2 = 1 mês depois, etc.)
): string {
  if (!primeiraParcelaIso) return ''
  if (parcelaIndex <= 1) return primeiraParcelaIso.slice(0, 10)

  const cleanIso = primeiraParcelaIso.slice(0, 10)
  const parts = cleanIso.split('-')
  if (parts.length !== 3) return cleanIso

  const pYear = parseInt(parts[0], 10)
  const pMonth = parseInt(parts[1], 10) // 1 to 12
  if (isNaN(pYear) || isNaN(pMonth)) return cleanIso

  const monthsToAdd = parcelaIndex - 1
  const targetTotalMonths = pMonth - 1 + monthsToAdd
  const targetYear = pYear + Math.floor(targetTotalMonths / 12)
  const targetMonthIndex = ((targetTotalMonths % 12) + 12) % 12
  const targetMonth = targetMonthIndex + 1

  const maxDaysInTargetMonth = new Date(targetYear, targetMonth, 0).getDate()
  const finalDay = Math.min(Math.max(diaVencimento, 1), maxDaysInTargetMonth)

  const finalYearStr = String(targetYear)
  const finalMonthStr = String(targetMonth).padStart(2, '0')
  const finalDayStr = String(finalDay).padStart(2, '0')

  return `${finalYearStr}-${finalMonthStr}-${finalDayStr}`
}

/**
 * Re-anchors and recalculates following installments starting from an edited installment index.
 * Parcela `editedIndex` keeps its new `newDateIso`.
 * Installments before `editedIndex` are preserved unchanged.
 * Installments after `editedIndex` are recomputed in chain from `newDateIso` using monthly steps
 * when interval is 30 (clamped to month end), or fixed day intervals otherwise.
 */
export function recalculateFollowingInstallments<
  T extends { vencimento: string | null; edited?: boolean; data_competencia?: string | null },
>(items: T[], editedIndex: number, newDateIso: string, intervaloDias: number | string): T[] {
  const result = [...items]
  if (editedIndex < 0 || editedIndex >= result.length) return result

  result[editedIndex] = {
    ...result[editedIndex],
    vencimento: newDateIso,
    edited: true,
  }

  const inter =
    typeof intervaloDias === 'number' ? intervaloDias : parseInt(String(intervaloDias || '30'), 10)

  for (let followIdx = editedIndex + 1; followIdx < result.length; followIdx++) {
    const step = followIdx - editedIndex
    const nextVenc =
      inter === 30
        ? addMonthsClamped(newDateIso, step)
        : addDaysToDateString(newDateIso, step * inter)

    result[followIdx] = {
      ...result[followIdx],
      vencimento: nextVenc,
      edited: true,
    }
  }

  return result
}

/**
 * Pure function to calculate installment cascade distribution.
 * Distributes line total according to XML duplicatas or manual recurrence (Mais de uma vez),
 * handling credit card monthly calendar dates or standard interval days.
 */
export function calculateInstallmentCascade(
  headerData: InstallmentCascadeParams,
  line: InstallmentLineInput,
  resolvedVencimento?: string | null,
): ComputedParcela[] {
  const lineTotal = line.valor_total_num || 0
  const result: ComputedParcela[] = []

  if (headerData.parcelas_xml && headerData.parcelas_xml.length > 0) {
    const duplicatas = headerData.parcelas_xml
    const numDuplicatas = duplicatas.length
    const sumDuplicataValores = duplicatas.reduce((acc, d) => acc + (Number(d.valor) || 0), 0)

    let sumPreviousParcelas = 0

    for (let p = 1; p <= numDuplicatas; p++) {
      const dup = duplicatas[p - 1]
      let valParcela = 0

      if (p === numDuplicatas) {
        valParcela = Math.round((lineTotal - sumPreviousParcelas) * 100) / 100
      } else {
        const dupValor = Number(dup?.valor) || 0
        if (sumDuplicataValores > 0) {
          valParcela = Math.round(((lineTotal * dupValor) / sumDuplicataValores) * 100) / 100
        } else {
          valParcela = Math.round((lineTotal / numDuplicatas) * 100) / 100
        }
        sumPreviousParcelas = Math.round((sumPreviousParcelas + valParcela) * 100) / 100
      }

      result.push({
        parcela_atual: p,
        num_parcelas: numDuplicatas,
        valor: valParcela,
        vencimento: dup?.vencimento || resolvedVencimento || headerData.primeiro_vencimento || null,
      })
    }
  } else if (headerData.recorrencia === 'Mais de uma vez') {
    const numP =
      typeof headerData.num_parcelas === 'number'
        ? headerData.num_parcelas
        : parseInt(headerData.num_parcelas || '1', 10)
    const intervalo =
      typeof headerData.intervalo_dias === 'number'
        ? headerData.intervalo_dias
        : parseInt(headerData.intervalo_dias || '30', 10)

    // Parcela distribution: (numP - 1) parcelas with floor, last parcela gets difference
    const baseParcela = Math.floor((lineTotal * 100) / numP) / 100
    let sumPrevious = 0

    // Se a linha tem vencimento especificado, usa-o como base para as parcelas; caso contrário usa header.primeiro_vencimento
    const startVenc = resolvedVencimento || headerData.primeiro_vencimento

    // Verificar se cartão de crédito com dia_vencimento > 0 para cálculo mensal por calendário
    const tipoNorm = (headerData.tipo || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
    const isCreditoForma = tipoNorm === 'credito' || tipoNorm.includes('credito')

    const matchedConta = headerData.rawContasPagamento?.find(
      (c) => c.id === headerData.conta_pagamento,
    )
    const isCartaoCreditoConta = matchedConta?.tipo === 'Cartao Credito'
    const diaVencConta =
      typeof matchedConta?.dia_vencimento === 'number' && !isNaN(matchedConta.dia_vencimento)
        ? matchedConta.dia_vencimento
        : 0
    const isCreditCardMonthly = isCreditoForma && isCartaoCreditoConta && diaVencConta > 0

    for (let p = 1; p <= numP; p++) {
      let valParcela = baseParcela
      if (p === numP) {
        valParcela = Math.round((lineTotal - sumPrevious) * 100) / 100
      } else {
        sumPrevious = Math.round((sumPrevious + valParcela) * 100) / 100
      }

      const venc = isCreditCardMonthly
        ? calculateCreditCardParcelaVencimento(startVenc, diaVencConta, p)
        : intervalo === 30
          ? addMonthsClamped(startVenc, p - 1)
          : addDaysToDateString(startVenc, (p - 1) * intervalo)

      result.push({
        parcela_atual: p,
        num_parcelas: numP,
        valor: valParcela,
        vencimento: venc,
      })
    }
  }

  return result
}
