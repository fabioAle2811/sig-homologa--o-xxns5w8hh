// parcelasLote — miolo de cálculo da grade de parcelas e das validações do lançamento em
// lote. Onda 3d-1, 19/12/2026: extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento — cada corpo é o original, sem alteração; o contexto chega por parâmetro com
// os mesmos nomes. Funções sem estado próprio: o LancamentoLote continua dono dos efeitos e
// as chama nos mesmos lugares. Testes: src/components/lancamento-lote-parcelas.test.ts.
import type { GridLine, HeaderState } from './tipos'
import { type ComputedParcela, calculateCreditCardParcelaVencimento } from '@/lib/cartao-vencimento'
import { avaliarDataAtipica } from '@/lib/data-atipica'
import { aplicarAncorasDeVencimento } from '@/lib/parcelas-vencimento'
import React from 'react'

export type ParcelaEditavel = {
  id?: string
  numero: number
  vencimento: string
  data_competencia: string
  valor: number
  edited?: boolean
}

export interface CtxSincronizarParcelasEditaveis {
  defaultCompetencia: string
  header: HeaderState
  installmentCascade: ComputedParcela[]
  isCartaoCredito: boolean
  isCreationFlow: boolean
  isCredito: boolean
  manuallyDatedParcelas: Set<number>
  manuallyEditedParcelas: Set<number>
  manuallyValuedParcelas: Set<number>
  manuallyVctoParcelas: Set<number>
  matchedConta: {
    id: string
    nome: string
    tipo: string
    dia_vencimento?: number
    dia_fechamento?: number
    filiais?: string[]
  }
  montaComoCriacao: boolean
  vctoGravadoRef: React.RefObject<{ tipo: string; conta: string; data: string }>
}

export function sincronizarParcelasEditaveis(
  prev: ParcelaEditavel[],
  ctx: CtxSincronizarParcelasEditaveis,
): ParcelaEditavel[] {
  const {
    defaultCompetencia,
    header,
    installmentCascade,
    isCartaoCredito,
    isCreationFlow,
    isCredito,
    manuallyDatedParcelas,
    manuallyEditedParcelas,
    manuallyValuedParcelas,
    manuallyVctoParcelas,
    matchedConta,
    montaComoCriacao,
    vctoGravadoRef,
  } = ctx
  let baseList: typeof prev
  if (!montaComoCriacao) {
    if (prev.length === 0) return prev

    // 13/11/2026 — BUG: em EDIÇÃO a quantidade de parcelas não mudava.
    // Editando um rascunho com 1 parcela e pondo "N° parcelas = 3", o grid
    // continuava mostrando PARCELAS (1): este ramo preservava `prev` e NUNCA
    // olhava `installmentCascade` — a cascata era calculada, aparecia no painel
    // como referência e era descartada.
    // Correção: quando o usuário pede MAIS parcelas do que existem, as
    // adicionais nascem da cascata. As existentes seguem preservadas, com
    // suas edições manuais, então nada do que já está na tela muda.
    if (installmentCascade.length > prev.length) {
      const preservadas = prev.map((item) => ({
        ...item,
        data_competencia: item.data_competencia ?? defaultCompetencia,
      }))
      const novas = installmentCascade.slice(prev.length).map((computed, offset) => {
        const idx = prev.length + offset
        const editada = manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)
        const anterior = prev[idx]
        return {
          numero: computed.parcela_atual,
          vencimento: editada && anterior ? anterior.vencimento : computed.vencimento,
          data_competencia:
            editada && anterior
              ? (anterior.data_competencia ?? defaultCompetencia)
              : defaultCompetencia,
          valor: editada && anterior ? anterior.valor : computed.valor,
          edited: editada,
        }
      })
      return [...preservadas, ...novas]
    }

    // FIX 11/11/2026: o espelhamento cego do Vcto do cabeçalho em TODAS as parcelas
    // era o que apagava o vencimento digitado no modo EDIÇÃO (a marcação usada aqui
    // não incluía quem digitou vencimento). Agora: sem âncora digitada, a grade
    // preserva o vencimento que veio do banco; com âncora, a cascata parte dela.
    const vencimentosPorAncora =
      manuallyVctoParcelas.size > 0
        ? aplicarAncorasDeVencimento({
            total: prev.length,
            vencimentoCabecalho: header.vencimento_lote,
            intervaloDias: header.intervalo_dias,
            atuais: prev.map((p) => p.vencimento),
            ancoras: manuallyVctoParcelas,
          })
        : null
    baseList = prev.map((item, idx) => {
      const vencAncorado = vencimentosPorAncora ? vencimentosPorAncora[idx] : null
      return {
        ...item,
        ...(vencAncorado ? { vencimento: vencAncorado } : {}),
        data_competencia: item.data_competencia ?? defaultCompetencia,
      }
    })
  } else if (manuallyEditedParcelas.size > 0 && prev.length === installmentCascade.length) {
    baseList = prev.map((item, idx) => {
      const computed = installmentCascade[idx]
      if (manuallyEditedParcelas.has(idx)) {
        if (manuallyValuedParcelas.has(idx)) return item
        return {
          ...item,
          numero: computed ? computed.parcela_atual : item.numero,
          valor: computed ? computed.valor : item.valor,
        }
      }
      return {
        ...item,
        numero: computed ? computed.parcela_atual : item.numero,
        valor: computed ? computed.valor : item.valor,
        data_competencia: item.data_competencia ?? defaultCompetencia,
      }
    })
  } else {
    baseList = installmentCascade.map((computed, idx) => {
      if ((manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)) && prev[idx]) {
        return {
          numero: computed.parcela_atual,
          vencimento: prev[idx].vencimento,
          data_competencia: prev[idx].data_competencia ?? defaultCompetencia,
          valor: prev[idx].valor,
          edited: true,
        }
      }
      return {
        numero: computed.parcela_atual,
        vencimento: computed.vencimento,
        data_competencia: prev[idx]?.data_competencia ?? defaultCompetencia,
        valor: computed.valor,
        edited: false,
      }
    })
  }

  // Se for cartão de crédito e tiver vencimento de lote no header, aplicar regra de vencimento às parcelas (competência permanece inalterada)
  if (
    (isCreationFlow || !vctoGravadoRef.current) &&
    isCredito &&
    isCartaoCredito &&
    header.vencimento_lote &&
    matchedConta?.dia_vencimento &&
    baseList.length > 0
  ) {
    const diaVencConta = matchedConta.dia_vencimento
    const baseVencIso = header.vencimento_lote
    baseList = baseList.map((item, idx) => {
      const isManuallyEdited = manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)
      if (isManuallyEdited) {
        return item
      }

      const parcelaNumero = item.numero || idx + 1
      const newVenc =
        idx === 0
          ? baseVencIso
          : calculateCreditCardParcelaVencimento(baseVencIso, diaVencConta, parcelaNumero)

      return {
        ...item,
        vencimento: newVenc,
        data_competencia: item.data_competencia ?? defaultCompetencia,
      }
    })
  }

  return baseList
}

export interface CtxRecalcularParcelasEditaveis {
  batchTotal: number
  defaultCompetencia: string
  freshCascade: ComputedParcela[]
  header: HeaderState
  manuallyDatedParcelas: Set<number>
  manuallyEditedParcelas: Set<number>
  manuallyValuedParcelas: Set<number>
  manuallyVctoParcelas: Set<number>
  setHasPreservedManualEdits: React.Dispatch<React.SetStateAction<boolean>>
}

export function recalcularParcelasEditaveis(
  prev: ParcelaEditavel[],
  ctx: CtxRecalcularParcelasEditaveis,
): ParcelaEditavel[] {
  const {
    batchTotal,
    defaultCompetencia,
    freshCascade,
    header,
    manuallyDatedParcelas,
    manuallyEditedParcelas,
    manuallyValuedParcelas,
    manuallyVctoParcelas,
    setHasPreservedManualEdits,
  } = ctx
  const idByNumero = new Map<number, string>()
  const prevByNumero = new Map<number, (typeof prev)[number]>()
  for (const p of prev) {
    if (p.id) {
      idByNumero.set(p.numero, p.id)
    }
    prevByNumero.set(p.numero, p)
  }

  const totalInstallments = freshCascade.length
  let hasAnyManualPreserved = false

  // 1. Identificar parcelas com valor manual vs aberto
  let manualSum = 0
  const openIndices: number[] = []

  for (let idx = 0; idx < totalInstallments; idx++) {
    const isManualValued = manuallyValuedParcelas.has(idx)
    const isManualDated = manuallyDatedParcelas.has(idx)
    if (isManualValued || isManualDated) {
      hasAnyManualPreserved = true
    }

    if (isManualValued) {
      const computed = freshCascade[idx]
      const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
      const typedVal = existingItem?.valor ?? computed.valor
      manualSum += typedVal
    } else {
      openIndices.push(idx)
    }
  }

  setHasPreservedManualEdits(hasAnyManualPreserved)

  // 2. Calcular valores redistribuídos para parcelas abertas
  const allocatedValues: number[] = new Array(totalInstallments).fill(0)

  if (openIndices.length === 0) {
    // Todas as parcelas foram valoradas manualmente
    for (let idx = 0; idx < totalInstallments; idx++) {
      const computed = freshCascade[idx]
      const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
      allocatedValues[idx] = existingItem?.valor ?? computed.valor
    }
  } else {
    // Há parcelas abertas: distribuir o restante igualmente
    const remainingAmount = Math.round((batchTotal - manualSum) * 100) / 100
    const openCount = openIndices.length
    const baseCents = Math.floor((remainingAmount * 100) / openCount)
    const baseVal = baseCents / 100
    const sumBase = (baseCents * openCount) / 100
    const centsRemainder = Math.round((remainingAmount - sumBase) * 100) / 100

    for (let k = 0; k < openCount; k++) {
      const openIdx = openIndices[k]
      if (k === openCount - 1) {
        // Última parcela aberta recebe o resto de centavos
        allocatedValues[openIdx] = Math.round((baseVal + centsRemainder) * 100) / 100
      } else {
        allocatedValues[openIdx] = baseVal
      }
    }

    for (let idx = 0; idx < totalInstallments; idx++) {
      if (manuallyValuedParcelas.has(idx)) {
        const computed = freshCascade[idx]
        const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
        allocatedValues[idx] = existingItem?.valor ?? computed.valor
      }
    }
  }

  // 3. Montar grade final respeitando vencimento e competência
  const vencimentosPorAncora =
    manuallyVctoParcelas.size > 0
      ? aplicarAncorasDeVencimento({
          total: freshCascade.length,
          vencimentoCabecalho: header.vencimento_lote,
          intervaloDias: header.intervalo_dias,
          atuais: prev.map((p) => p.vencimento),
          ancoras: manuallyVctoParcelas,
        })
      : null
  return freshCascade.map((computed, idx) => {
    const isManualValued = manuallyValuedParcelas.has(idx)
    const isManualDated = manuallyDatedParcelas.has(idx)
    const isAnyManual = isManualValued || isManualDated || manuallyEditedParcelas.has(idx)
    const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]

    // Competência: se marcada como digitada manualmente ou já preenchida na grade, mantém a digitada; senão default do cabeçalho. NUNCA vencimento.
    const compValue =
      existingItem?.data_competencia && existingItem.data_competencia.trim() !== ''
        ? existingItem.data_competencia
        : defaultCompetencia

    // FIX 11/11/2026: o vencimento tem UM dono — a âncora digitada. Antes o
    // Recalcular só preservava vencimento de parcela com valor/competência
    // digitados, então quem digitava a data e clicava Recalcular perdia tudo.
    const vencValue = vencimentosPorAncora
      ? (vencimentosPorAncora[idx] ?? computed.vencimento)
      : (isManualValued || isManualDated) && existingItem?.vencimento
        ? existingItem.vencimento
        : computed.vencimento

    return {
      id: idByNumero.get(computed.parcela_atual),
      numero: computed.parcela_atual,
      vencimento: vencValue,
      data_competencia: compValue,
      valor: allocatedValues[idx],
      edited: isAnyManual,
    }
  })
}

export interface CtxValidarPainelLote {
  header: HeaderState
  isVendasLote: boolean
  lines: GridLine[]
  montaComoCriacao: boolean
  resolveFilialIdFromLabel: (label: string) => string
  setCascadeFailed: React.Dispatch<React.SetStateAction<boolean>>
}

export function validarPainelLote(ctx: CtxValidarPainelLote): {
  isValid: boolean
  errors: string[]
  avisos: string[]
} {
  const {
    header,
    isVendasLote,
    lines,
    montaComoCriacao,
    resolveFilialIdFromLabel,
    setCascadeFailed,
  } = ctx
  if (!montaComoCriacao) return { isValid: true, errors: [], avisos: [] }
  try {
    const errs: string[] = []
    const avisos: string[] = []

    // 1. Header obrigatórios
    // Lotes de vendas (liq-recebiveis-/dre-vendas-/ifood-/banco-vendas-) não exigem Favorecido
    if (!isVendasLote) {
      const hasLineWithoutFav = lines.some((l) => !(l.favorecido && l.favorecido.trim()))
      const favMissing = hasLineWithoutFav && !header.favorecido.trim()
      if (favMissing) {
        errs.push('Favorecido é obrigatório')
      }
    }
    if (!header.data.trim()) {
      errs.push('Data é obrigatória')
    } else if (!isVendasLote) {
      // Data atípica (>180 dias): item consultivo (aviso não-bloqueante), não altera isValid
      const atipicaRes = avaliarDataAtipica(header.data)
      if (atipicaRes.isAtipica) {
        avisos.push(
          `Data atípica (${atipicaRes.dataBr || header.data}) — mais de 6 meses de distância de hoje. Confirme se é intencional.`,
        )
      }
    }
    if (!header.filial.trim()) {
      errs.push('Filial não selecionada')
    } else {
      const rawF = String(header.filial || '').trim()
      const resolvedCheck = resolveFilialIdFromLabel(rawF)
      if (!resolvedCheck) {
        errs.push(
          'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
        )
      }
    }
    if (!header.tipo.trim()) {
      errs.push('Tipo de pagamento é obrigatório')
    }
    if (!header.vencimento_lote || !header.vencimento_lote.trim()) {
      errs.push('Data de vencimento é obrigatória')
    }

    // 2. Parcelado (only when recorrencia is "Mais de uma vez")
    if (header.recorrencia === 'Mais de uma vez') {
      const numParcelas = parseInt(header.num_parcelas, 10)
      if (isNaN(numParcelas) || numParcelas < 2 || numParcelas > 60) {
        errs.push('Nº de parcelas entre 2 e 60')
      }
      if (!header.primeiro_vencimento.trim()) {
        errs.push('1º vencimento é obrigatório')
      }
      const intervaloDias = parseInt(header.intervalo_dias, 10)
      if (isNaN(intervaloDias) || intervaloDias < 1) {
        errs.push('Intervalo mínimo de 1 dia')
      }
    }

    // 3. Lines
    let missingContaCount = 0
    let missingValorCount = 0
    lines.forEach((l) => {
      if (!l.conta || !l.conta.trim()) {
        missingContaCount++
      }
      if (!l.valor_total_num || l.valor_total_num <= 0) {
        missingValorCount++
      }
    })

    if (missingContaCount > 0) {
      errs.push(
        missingContaCount === 1
          ? '1 item sem conta vinculada'
          : `${missingContaCount} itens sem conta vinculada`,
      )
    }
    if (missingValorCount > 0) {
      errs.push(
        missingValorCount === 1
          ? 'Informe o valor do item'
          : `Informe o valor dos itens (${missingValorCount} pendentes)`,
      )
    }

    return {
      isValid: errs.length === 0,
      errors: errs,
      avisos,
    }
  } catch (err) {
    console.error('[LancamentoLote] Erro ao calcular validações ao vivo:', err)
    setCascadeFailed(true)
    return { isValid: true, errors: [], avisos: [] }
  }
}
