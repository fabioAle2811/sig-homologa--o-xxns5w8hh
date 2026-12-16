/**
 * Utilitários para conciliação agregada N→1
 * Permite encontrar grupos de lançamentos cuja soma equivale ao valor de um movimento do extrato.
 */

export interface ItemConciliacaoLancamento {
  id: string
  valor: number
  tipo: string // 'Debito' | 'Credito'
  data: string // YYYY-MM-DD
  data_liquidacao?: string
  liquidacao_id?: string | null
  tipo_origem?: string | null
  valor_liquidacao?: number | null
}

export interface ItemConciliacaoMovimento {
  id: string
  valor: number
  tipo: string // 'Debito' | 'Credito'
  data: string // YYYY-MM-DD
}

export interface GrupoConciliacaoNpara1 {
  movimentoId: string
  lancamentoId: string // id do lançamento principal (maior valor)
  lancamentoIds: string[] // todos os lançamentos do grupo
  isSuggestion: boolean
  isGroup: boolean
}

// Sentinela para conciliação SEM movimento de extrato (fatura de cartão):
// o grupo de lançamentos do sistema (crédito + débito que se anulam) é
// conciliado contra NENHUM movimento bancário — o extrato ainda não foi
// importado. O par usa este movimentoId fictício e o chamador decide o que
// fazer com ele (aqui: endpoint conciliar-sem-extrato).
export const SEM_MOVIMENTO_SENTINELA = '__sem_movimento__'

/**
 * VALOR QUE CIRCULA NO BANCO (16/12/2026) — a mesma regra do servidor
 * (conciliar_movimento.js), do painel da Conciliação e da regra do Hades "Grupos por
 * liquidacao_id somam saldo líquido assinado": valor_liquidacao quando > 0, senão |valor|;
 * "Ajuste de liquidação" (tipo_origem = ajuste_liquidacao) vale 0 — o dinheiro já está
 * no valor_liquidacao do título. Antes as passadas 0, 2, 3 e 4 casavam pelo valor de
 * FACE: um título liquidado com desconto/acréscimo nunca fechava com o extrato (caso
 * Mútuo10112025SD, 22/10/2026: 56.333,60 de face x 56.333,55 no banco).
 */
export function valorQueCircula(l: {
  valor?: number | null
  valor_liquidacao?: number | null
  tipo_origem?: string | null
}): number {
  const origem = typeof l.tipo_origem === 'string' ? l.tipo_origem.trim().toLowerCase() : ''
  if (origem === 'ajuste_liquidacao') return 0
  const vl = Number(l.valor_liquidacao || 0)
  return vl > 0 ? Math.abs(vl) : Math.abs(Number(l.valor || 0))
}

export function parseDateOnly(val: string | null | undefined): Date | null {
  if (!val) return null
  const cleaned = val.slice(0, 10)
  const parts = cleaned.split('-')
  if (parts.length !== 3) return null
  const year = parseInt(parts[0], 10)
  const month = parseInt(parts[1], 10) - 1
  const day = parseInt(parts[2], 10)
  if (isNaN(year) || isNaN(month) || isNaN(day)) return null
  return new Date(year, month, day)
}

export function getDaysDiff(d1Str: string, d2Str: string): number {
  const d1 = parseDateOnly(d1Str)
  const d2 = parseDateOnly(d2Str)
  if (!d1 || !d2) return 999
  const diffTime = Math.abs(d2.getTime() - d1.getTime())
  return Math.round(diffTime / (1000 * 60 * 60 * 24))
}

/**
 * Encontra pares 1:1 e grupos agregados N→1 entre lançamentos e movimentos selecionados.
 * Prioridades:
 * 1. Pares 1:1 por valor exato (centavos)
 * 2. Grupos N→1 com soma exata (tolerância ±0,01) e proximidade de data (<= 3 dias)
 * 3. Fallback se 1 movimento e N lançamentos selecionados com soma conferindo
 * 4. Fallback se 1 lançamento e 1 movimento selecionados
 * 8. Conciliação sem movimento de extrato (N lançamentos que se anulam, zero movimentos)
 */
export function encontrarParesEGruposConciliacao(
  selectedLancamentoIds: Set<string>,
  selectedMovimentoIds: Set<string>,
  lancamentos: ItemConciliacaoLancamento[],
  movimentos: ItemConciliacaoMovimento[],
  suggestions: Array<{ lancamentoId: string; movimentoId: string }> = [],
): GrupoConciliacaoNpara1[] {
  const pairs: GrupoConciliacaoNpara1[] = []
  const usedMovs = new Set<string>()
  const usedLancs = new Set<string>()

  // -1. Nova passada AGRUPADA por liquidacao_id (executada ANTES de todas as outras passadas):
  // Trata cada liquidacao_id como um título de negócio único e casa com o movimento bancário único que o pagou.
  // - Filtra lançamentos selecionados com liquidacao_id presente e não vazio.
  // - Agrupa por liquidacao_id; grupos de 1 único membro são ignorados nesta passada (seguem o fluxo normal posterior).
  // - Total do grupo = soma de valor_liquidacao (ou fallback valor) dos membros cujo tipo_origem é vazio/undefined/diferente de 'ajuste_liquidacao'.
  //   Membros com tipo_origem = 'ajuste_liquidacao' são excluídos da soma.
  // - Âncora de data = menor data_liquidacao (ou data) entre os membros do grupo.
  // - Busca movimentos bancários selecionados ainda não casados dentro da tolerância ±0,01 e data ±3 dias da âncora.
  // - Ao casar, todos os membros do grupo são marcados como resolvidos e uma sugestão/par agregado é emitido.
  const groupsByLiquidacao = new Map<string, ItemConciliacaoLancamento[]>()
  for (const l of lancamentos) {
    if (!selectedLancamentoIds.has(l.id)) continue
    const liqId = typeof l.liquidacao_id === 'string' ? l.liquidacao_id.trim() : ''
    if (!liqId) continue
    const current = groupsByLiquidacao.get(liqId) || []
    current.push(l)
    groupsByLiquidacao.set(liqId, current)
  }

  for (const [, groupMembers] of groupsByLiquidacao) {
    // Grupo com um único membro é pulado e se comporta exatamente como hoje
    if (groupMembers.length < 2) continue

    // Calcula o total do grupo: soma líquida com sinal de valor_liquidacao dos membros com tipo_origem != 'ajuste_liquidacao'
    // Cada membro contribui +valor_liquidacao quando tipo === 'Credito' e -valor_liquidacao quando tipo === 'Debito'
    const payingMembers = groupMembers.filter((m) => {
      const orig = typeof m.tipo_origem === 'string' ? m.tipo_origem.trim().toLowerCase() : ''
      return orig !== 'ajuste_liquidacao'
    })

    if (payingMembers.length === 0) continue

    const groupSignedSumCents = payingMembers.reduce((acc, m) => {
      const rawVal = valorQueCircula(m)
      const absCents = Math.round(Math.abs(Number(rawVal || 0)) * 100)
      return m.tipo === 'Credito' ? acc + absCents : acc - absCents
    }, 0)

    // Menor data_liquidacao (ou data) entre os membros do grupo como âncora de data
    let anchorDateStr = ''
    for (const m of groupMembers) {
      const mDate = m.data_liquidacao
        ? (m.data_liquidacao ?? '').slice(0, 10)
        : m.data
          ? (m.data ?? '').slice(0, 10)
          : ''
      if (mDate) {
        if (!anchorDateStr || mDate < anchorDateStr) {
          anchorDateStr = mDate
        }
      }
    }

    // Busca nos movimentos selecionados ainda não casados
    const availableMovs = movimentos.filter(
      (m) => selectedMovimentoIds.has(m.id) && !usedMovs.has(m.id),
    )

    let matchedMov: ItemConciliacaoMovimento | null = null
    for (const mov of availableMovs) {
      const absCents = Math.round(Math.abs(Number(mov.valor || 0)) * 100)
      const movSignedCents = mov.tipo === 'Credito' ? absCents : -absCents
      if (Math.abs(groupSignedSumCents - movSignedCents) <= 1) {
        const movDateStr = mov.data ? mov.data.slice(0, 10) : ''
        if (anchorDateStr && movDateStr && getDaysDiff(anchorDateStr, movDateStr) <= 3) {
          matchedMov = mov
          break
        }
      }
    }

    if (matchedMov) {
      // Ordena por maior valor para definir o lançamento principal
      const sortedByVal = [...groupMembers].sort((a, b) => {
        const valA = valorQueCircula(a)
        const valB = valorQueCircula(b)
        return Math.abs(Number(valB || 0)) - Math.abs(Number(valA || 0))
      })

      const principalLanc = sortedByVal[0]
      pairs.push({
        movimentoId: matchedMov.id,
        lancamentoId: principalLanc.id,
        lancamentoIds: groupMembers.map((m) => m.id),
        isSuggestion: false,
        isGroup: true,
      })

      usedMovs.add(matchedMov.id)
      for (const m of groupMembers) {
        usedLancs.add(m.id)
      }
    }
  }

  // -0.5. Nova passada AGRUPADA por liquidacao_id contra M movimentos selecionados (sinais iguais ou opostos):
  // Roda DEPOIS da passada agrupada existente (grupo contra 1 movimento) e ANTES das passadas de lançamento único/sugestões.
  // Cobre o caso em que os lançamentos selecionados formam um ou mais grupos pelo campo de texto liquidacao_id
  // e os movimentos bancários selecionados são mais de um, possivelmente com sinais opostos.
  // - Calcula o saldo líquido assinado dos lançamentos selecionados: cada membro contribui +valor_liquidacao quando Credito
  //   e -valor_liquidacao quando Debito; membros com tipo_origem = 'ajuste_liquidacao' são excluídos.
  // - Calcula o saldo líquido assinado dos movimentos bancários selecionados: +valor quando Credito, -valor quando Debito.
  // - Propor o match quando o saldo líquido dos lançamentos for igual ao dos movimentos (±0,01) e as datas dos movimentos
  //   estiverem dentro de 3 dias da âncora de data do grupo (menor data_liquidacao / data).
  // - Ao propor o match, gera um par para cada movimento apontando para o lançamento principal do grupo (maior valor),
  //   com lancamentoIds contendo todos os membros do grupo e isGroup: true, marcando membros e movimentos como usados.
  for (const [, groupMembers] of groupsByLiquidacao) {
    if (groupMembers.length < 2) continue

    // Verifica se algum membro já foi usado na passada anterior
    const unallocatedGroupMembers = groupMembers.filter((m) => !usedLancs.has(m.id))
    if (unallocatedGroupMembers.length < 2) continue

    // Membros pagantes (exclui ajuste_liquidacao)
    const payingMembers = unallocatedGroupMembers.filter((m) => {
      const orig = typeof m.tipo_origem === 'string' ? m.tipo_origem.trim().toLowerCase() : ''
      return orig !== 'ajuste_liquidacao'
    })
    if (payingMembers.length === 0) continue

    const groupSignedSumCents = payingMembers.reduce((acc, m) => {
      const rawVal = valorQueCircula(m)
      const absCents = Math.round(Math.abs(Number(rawVal || 0)) * 100)
      return m.tipo === 'Credito' ? acc + absCents : acc - absCents
    }, 0)

    // Âncora de data = menor data_liquidacao (ou data) entre os membros do grupo
    let anchorDateStr = ''
    for (const m of unallocatedGroupMembers) {
      const mDate = m.data_liquidacao
        ? (m.data_liquidacao ?? '').slice(0, 10)
        : m.data
          ? (m.data ?? '').slice(0, 10)
          : ''
      if (mDate) {
        if (!anchorDateStr || mDate < anchorDateStr) {
          anchorDateStr = mDate
        }
      }
    }

    // Movimentos bancários selecionados ainda não casados
    const availableMovs = movimentos.filter(
      (m) => selectedMovimentoIds.has(m.id) && !usedMovs.has(m.id),
    )

    // Esta passada é especificamente para mais de um movimento (M >= 2)
    if (availableMovs.length < 2) continue

    // Filtra movimentos dentro de ±3 dias da âncora de data do grupo
    const dateValidMovs = availableMovs.filter((m) => {
      const mDateStr = m.data ? m.data.slice(0, 10) : ''
      return anchorDateStr && mDateStr ? getDaysDiff(anchorDateStr, mDateStr) <= 3 : false
    })

    if (dateValidMovs.length < 2) continue

    // Calcula saldo líquido assinado dos movimentos candidatos
    // +valor quando tipo === 'Credito', -valor quando tipo === 'Debito'
    const movsSignedSumCents = dateValidMovs.reduce((acc, m) => {
      const absCents = Math.round(Math.abs(Number(m.valor || 0)) * 100)
      return m.tipo === 'Credito' ? acc + absCents : acc - absCents
    }, 0)

    // Propor o match quando o saldo líquido dos lançamentos for igual ao dos movimentos dentro de ±0,01 (1 centavo)
    if (Math.abs(groupSignedSumCents - movsSignedSumCents) <= 1) {
      const sortedByVal = [...unallocatedGroupMembers].sort((a, b) => {
        const valA = valorQueCircula(a)
        const valB = valorQueCircula(b)
        return Math.abs(Number(valB || 0)) - Math.abs(Number(valA || 0))
      })

      const principalLanc = sortedByVal[0]
      const groupLancIds = unallocatedGroupMembers.map((m) => m.id)

      for (const m of dateValidMovs) {
        pairs.push({
          movimentoId: m.id,
          lancamentoId: principalLanc.id,
          lancamentoIds: groupLancIds,
          isSuggestion: false,
          isGroup: true,
        })
        usedMovs.add(m.id)
      }

      for (const m of unallocatedGroupMembers) {
        usedLancs.add(m.id)
      }
    }
  }

  // 0. Estágio precoce de saldo líquido sobre a seleção inteira:
  // RODA ANTES DE TUDO (inclusive antes de sugestões 1:1 e do estágio 2).
  // Se o usuário selecionou exatamente 1 lançamento e 2 ou mais movimentos:
  // calcula o saldo líquido assinado de todos os movimentos selecionados válidos por data (±3 dias).
  // Se a diferença para o valor assinado do lançamento for <= 0,01, emite um par por movimento
  // apontando para o mesmo lançamento, marcando lançamento e movimentos como usados para impedir
  // que sugestões 1:1 pré-existentes ou o estágio 2 consumam o lançamento isoladamente casando
  // apenas com um movimento parcial (ex.: crédito de 2.250 pareando sozinho e deixando o débito de 4.500 pendente).
  if (selectedLancamentoIds.size === 1 && selectedMovimentoIds.size >= 2) {
    const singleLancId = Array.from(selectedLancamentoIds)[0]
    const singleLanc = lancamentos.find((l) => l.id === singleLancId)
    if (singleLanc) {
      const lancDateStr = singleLanc.data_liquidacao
        ? (singleLanc.data_liquidacao ?? '').slice(0, 10)
        : (singleLanc.data ?? '').slice(0, 10)

      const selectedMovsList = movimentos.filter((m) => selectedMovimentoIds.has(m.id))
      const dateValidMovs = selectedMovsList.filter((m) => {
        const mDateStr = m.data ? m.data.slice(0, 10) : ''
        return getDaysDiff(lancDateStr, mDateStr) <= 3
      })

      if (dateValidMovs.length >= 2) {
        const lancSignVal =
          singleLanc.tipo === 'Credito' ? valorQueCircula(singleLanc) : -valorQueCircula(singleLanc)

        const signedSumMovs = dateValidMovs.reduce((acc, m) => {
          const v = Math.abs(Number(m.valor || 0))
          return m.tipo === 'Credito' ? acc + v : acc - v
        }, 0)

        if (Math.abs(signedSumMovs - lancSignVal) <= 0.01) {
          for (const m of dateValidMovs) {
            pairs.push({
              lancamentoId: singleLanc.id,
              lancamentoIds: [singleLanc.id],
              movimentoId: m.id,
              isSuggestion: false,
              isGroup: false,
            })
            usedMovs.add(m.id)
          }
          usedLancs.add(singleLanc.id)
        }
      }
    }
  }

  // 1. Pares sugeridos diretos 1:1
  for (const pair of suggestions) {
    if (
      selectedLancamentoIds.has(pair.lancamentoId) &&
      selectedMovimentoIds.has(pair.movimentoId) &&
      !usedLancs.has(pair.lancamentoId) &&
      !usedMovs.has(pair.movimentoId)
    ) {
      pairs.push({
        lancamentoId: pair.lancamentoId,
        lancamentoIds: [pair.lancamentoId],
        movimentoId: pair.movimentoId,
        isSuggestion: true,
        isGroup: false,
      })
      usedLancs.add(pair.lancamentoId)
      usedMovs.add(pair.movimentoId)
    }
  }

  // 2. Emparelhamento 1:1 por valor exato entre sobrantes
  const remainingLancs = lancamentos.filter(
    (l) => selectedLancamentoIds.has(l.id) && !usedLancs.has(l.id),
  )
  const remainingMovs = movimentos.filter(
    (m) => selectedMovimentoIds.has(m.id) && !usedMovs.has(m.id),
  )

  for (const l of remainingLancs) {
    if (usedLancs.has(l.id)) continue
    const lVal = Math.round(valorQueCircula(l) * 100)
    const matchIndex = remainingMovs.findIndex(
      (m) => !usedMovs.has(m.id) && Math.round(Math.abs(Number(m.valor || 0)) * 100) === lVal,
    )
    if (matchIndex !== -1) {
      const m = remainingMovs[matchIndex]
      pairs.push({
        lancamentoId: l.id,
        lancamentoIds: [l.id],
        movimentoId: m.id,
        isSuggestion: false,
        isGroup: false,
      })
      usedLancs.add(l.id)
      usedMovs.add(m.id)
    }
  }

  // 3. Conciliação agregada N→1
  const unallocatedLancs = lancamentos.filter(
    (l) => selectedLancamentoIds.has(l.id) && !usedLancs.has(l.id),
  )
  const unallocatedMovs = movimentos.filter(
    (m) => selectedMovimentoIds.has(m.id) && !usedMovs.has(m.id),
  )

  if (unallocatedMovs.length > 0 && unallocatedLancs.length >= 2) {
    for (const mov of unallocatedMovs) {
      if (usedMovs.has(mov.id)) continue
      const movValCents = Math.round(Math.abs(Number(mov.valor || 0)) * 100)
      const movDateStr = mov.data ? mov.data.slice(0, 10) : ''
      const movTipo = mov.tipo

      const candidateLancs = unallocatedLancs.filter(
        (l) => !usedLancs.has(l.id) && (!movTipo || !l.tipo || l.tipo === movTipo),
      )

      if (candidateLancs.length < 2) continue

      const totalCandidatesValCents = candidateLancs.reduce(
        (acc, l) => acc + Math.round(valorQueCircula(l) * 100),
        0,
      )

      let bestSubset: ItemConciliacaoLancamento[] | null = null

      if (
        Math.abs(totalCandidatesValCents - movValCents) <= 1 &&
        candidateLancs.some((l) => {
          const lDate = l.data_liquidacao
            ? (l.data_liquidacao ?? '').slice(0, 10)
            : (l.data ?? '').slice(0, 10)
          return getDaysDiff(lDate, movDateStr) <= 3
        })
      ) {
        bestSubset = candidateLancs
      } else {
        const sortedCandidates = [...candidateLancs].sort(
          (a, b) => Math.abs(Number(b.valor || 0)) - Math.abs(Number(a.valor || 0)),
        )

        const maxGroupSize = Math.min(6, sortedCandidates.length)

        const findSubsetSum = (
          startIndex: number,
          currentSubset: ItemConciliacaoLancamento[],
          currentSumCents: number,
        ): ItemConciliacaoLancamento[] | null => {
          if (currentSubset.length >= 2) {
            if (Math.abs(currentSumCents - movValCents) <= 1) {
              const dateOk = currentSubset.some((l) => {
                const lDate = l.data_liquidacao
                  ? (l.data_liquidacao ?? '').slice(0, 10)
                  : (l.data ?? '').slice(0, 10)
                return getDaysDiff(lDate, movDateStr) <= 3
              })
              if (dateOk) return currentSubset
            }
          }

          if (currentSubset.length >= maxGroupSize) return null

          for (let i = startIndex; i < sortedCandidates.length; i++) {
            const item = sortedCandidates[i]
            const itemValCents = Math.round(valorQueCircula(item) * 100)
            if (currentSumCents + itemValCents > movValCents + 1) {
              continue
            }

            const res = findSubsetSum(
              i + 1,
              [...currentSubset, item],
              currentSumCents + itemValCents,
            )
            if (res) return res
          }

          return null
        }

        bestSubset = findSubsetSum(0, [], 0)
      }

      if (bestSubset && bestSubset.length >= 2) {
        const sortedByVal = [...bestSubset].sort(
          (a, b) => Math.abs(Number(b.valor || 0)) - Math.abs(Number(a.valor || 0)),
        )
        const principalLanc = sortedByVal[0]

        pairs.push({
          movimentoId: mov.id,
          lancamentoId: principalLanc.id,
          lancamentoIds: bestSubset.map((l) => l.id),
          isSuggestion: false,
          isGroup: true,
        })

        usedMovs.add(mov.id)
        for (const l of bestSubset) {
          usedLancs.add(l.id)
        }
      }
    }
  }

  // 4. Fallback se 1 movimento e N lançamentos selecionados
  if (pairs.length === 0 && selectedMovimentoIds.size === 1 && selectedLancamentoIds.size >= 2) {
    const singleMovId = Array.from(selectedMovimentoIds)[0]
    const mov = movimentos.find((m) => m.id === singleMovId)
    const selectedLancs = lancamentos.filter((l) => selectedLancamentoIds.has(l.id))

    if (mov && selectedLancs.length >= 2) {
      const sumLancs = selectedLancs.reduce((acc, l) => {
        const v = valorQueCircula(l)
        return l.tipo === 'Credito' ? acc + v : acc - v
      }, 0)
      const movSignVal =
        mov.tipo === 'Credito'
          ? Math.abs(Number(mov.valor || 0))
          : -Math.abs(Number(mov.valor || 0))

      if (Math.abs(sumLancs - movSignVal) <= 0.01) {
        const sortedByVal = [...selectedLancs].sort(
          (a, b) => Math.abs(Number(b.valor || 0)) - Math.abs(Number(a.valor || 0)),
        )
        pairs.push({
          movimentoId: mov.id,
          lancamentoId: sortedByVal[0].id,
          lancamentoIds: selectedLancs.map((l) => l.id),
          isSuggestion: false,
          isGroup: true,
        })
      }
    }
  }

  // 5. Fallback 1:1 se exatamente 1 de cada
  if (pairs.length === 0 && selectedLancamentoIds.size === 1 && selectedMovimentoIds.size === 1) {
    const lId = Array.from(selectedLancamentoIds)[0]
    const mId = Array.from(selectedMovimentoIds)[0]
    pairs.push({
      lancamentoId: lId,
      lancamentoIds: [lId],
      movimentoId: mId,
      isSuggestion: false,
      isGroup: false,
    })
  }

  // 6. Conciliação 1 lançamento para N movimentos
  // Se exatamente 1 lançamento e 2 ou mais movimentos permanecerem não alocados,
  // ou se 1 único lançamento foi selecionado com 2 ou mais movimentos e um estágio anterior
  // pareou o lançamento com apenas 1 dos movimentos deixando outros compatíveis não alocados:
  // criamos um par por movimento restante apontando para o mesmo lancamentoId.
  const remainingUnallocLancs = lancamentos.filter(
    (l) => selectedLancamentoIds.has(l.id) && !usedLancs.has(l.id),
  )
  const remainingUnallocMovs = movimentos.filter(
    (m) => selectedMovimentoIds.has(m.id) && !usedMovs.has(m.id),
  )

  let targetLanc: ItemConciliacaoLancamento | null = null
  let targetMovs: ItemConciliacaoMovimento[] = []

  if (remainingUnallocLancs.length === 1 && remainingUnallocMovs.length >= 2) {
    targetLanc = remainingUnallocLancs[0]
    targetMovs = remainingUnallocMovs
  } else if (
    selectedLancamentoIds.size === 1 &&
    selectedMovimentoIds.size >= 2 &&
    remainingUnallocMovs.length >= 1
  ) {
    const onlyLancId = Array.from(selectedLancamentoIds)[0]
    const foundLanc = lancamentos.find((l) => l.id === onlyLancId)
    if (foundLanc) {
      targetLanc = foundLanc
      targetMovs = remainingUnallocMovs
    }
  }

  if (targetLanc && targetMovs.length >= 1) {
    const lanc = targetLanc
    const lancValCents = Math.round(valorQueCircula(lanc) * 100)
    const lancDateStr = lanc.data_liquidacao
      ? (lanc.data_liquidacao ?? '').slice(0, 10)
      : (lanc.data ?? '').slice(0, 10)

    // Critérios do guard:
    // A data do movimento deve estar dentro de ±3 dias da data do lançamento.
    // O valor do movimento deve ser igual ao valor do lançamento OU a soma dos movimentos deve bater com o lançamento (±0,01).
    // Apenas movimentos que satisfazem o guard são pareados; os demais permanecem não alocados.
    const dateValidMovs = targetMovs.filter((m) => {
      const mDateStr = m.data ? m.data.slice(0, 10) : ''
      return getDaysDiff(lancDateStr, mDateStr) <= 3
    })

    // Caso A: movimentos com valor individual igual ao lançamento
    const equalValMovs = dateValidMovs.filter((m) => {
      const mValCents = Math.round(Math.abs(Number(m.valor || 0)) * 100)
      return mValCents === lancValCents
    })

    if (equalValMovs.length > 0) {
      for (const m of equalValMovs) {
        pairs.push({
          lancamentoId: lanc.id,
          lancamentoIds: [lanc.id],
          movimentoId: m.id,
          isSuggestion: false,
          isGroup: false,
        })
        usedMovs.add(m.id)
      }
      usedLancs.add(lanc.id)
    } else {
      // Caso B: soma dos movimentos equivale ao lançamento (±0,01)
      const sumCents = dateValidMovs.reduce(
        (acc, m) => acc + Math.round(Math.abs(Number(m.valor || 0)) * 100),
        0,
      )
      if (dateValidMovs.length >= 2 && Math.abs(sumCents - lancValCents) <= 1) {
        for (const m of dateValidMovs) {
          pairs.push({
            lancamentoId: lanc.id,
            lancamentoIds: [lanc.id],
            movimentoId: m.id,
            isSuggestion: false,
            isGroup: false,
          })
          usedMovs.add(m.id)
        }
        usedLancs.add(lanc.id)
      } else {
        // Caso C: reconciliação por saldo líquido com sinal (Crédito +, Débito -)
        // Se a soma líquida com sinal dos movimentos válidos por data estiver dentro de ±0,01 do
        // valor com sinal do lançamento, cria um par por movimento apontando para o mesmo lançamento.
        const lancSignVal = lanc.tipo === 'Credito' ? valorQueCircula(lanc) : -valorQueCircula(lanc)

        const signedSumMovs = dateValidMovs.reduce((acc, m) => {
          const v = Math.abs(Number(m.valor || 0))
          return m.tipo === 'Credito' ? acc + v : acc - v
        }, 0)

        if (dateValidMovs.length >= 1 && Math.abs(signedSumMovs - lancSignVal) <= 0.01) {
          for (const m of dateValidMovs) {
            pairs.push({
              lancamentoId: lanc.id,
              lancamentoIds: [lanc.id],
              movimentoId: m.id,
              isSuggestion: false,
              isGroup: false,
            })
            usedMovs.add(m.id)
          }
          usedLancs.add(lanc.id)
        }
      }
    }
  }

  // 6.5. Pares 1:1 com diferença de até 1 centavo (Fábio, 16/12/2026).
  // Caso real (Sicredi, 15/12): PIX R58-028 R$ 85,53 x extrato 85,52 e PIX R58-000
  // R$ 103,00 x extrato 103,01. A soma fecha (188,53), mas nenhum par é exato, e a
  // passada 7 mandava TODOS os lançamentos contra CADA movimento — o servidor
  // (conciliar_movimento.js) confere movimento a movimento e recusava 188,53 x 103,01.
  // Aqui: entre os restantes, casa 1:1 o par mais próximo (mesmo tipo, |dif| <= 1
  // centavo, data <= 3 dias), do menor para o maior desvio. Só roda sobre o que as
  // passadas anteriores não resolveram; o que sobrar ainda segue para a 7.
  {
    const restL = lancamentos.filter((l) => selectedLancamentoIds.has(l.id) && !usedLancs.has(l.id))
    const restM = movimentos.filter((m) => selectedMovimentoIds.has(m.id) && !usedMovs.has(m.id))
    if (restL.length >= 1 && restM.length >= 1 && !(restL.length === 1 && restM.length === 1)) {
      const candidatos: Array<{
        l: ItemConciliacaoLancamento
        m: ItemConciliacaoMovimento
        dif: number
        dias: number
      }> = []
      for (const l of restL) {
        const orig = typeof l.tipo_origem === 'string' ? l.tipo_origem.trim().toLowerCase() : ''
        if (orig === 'ajuste_liquidacao') continue
        const lCents = Math.round(Math.abs(valorQueCircula(l)) * 100)
        const lDate = l.data_liquidacao
          ? (l.data_liquidacao ?? '').slice(0, 10)
          : (l.data ?? '').slice(0, 10)
        for (const m of restM) {
          if (m.tipo && l.tipo && m.tipo !== l.tipo) continue
          const mCents = Math.round(Math.abs(Number(m.valor || 0)) * 100)
          const dif = Math.abs(lCents - mCents)
          if (dif > 1) continue
          const mDate = m.data ? m.data.slice(0, 10) : ''
          const dias = lDate && mDate ? getDaysDiff(lDate, mDate) : 999
          if (dias > 3) continue
          candidatos.push({ l, m, dif, dias })
        }
      }
      candidatos.sort((a, b) => a.dif - b.dif || a.dias - b.dias)
      for (const c of candidatos) {
        if (usedLancs.has(c.l.id) || usedMovs.has(c.m.id)) continue
        pairs.push({
          lancamentoId: c.l.id,
          lancamentoIds: [c.l.id],
          movimentoId: c.m.id,
          isSuggestion: false,
          isGroup: false,
        })
        usedLancs.add(c.l.id)
        usedMovs.add(c.m.id)
      }
    }
  }

  // 7. Passada final M lançamentos para N movimentos (M >= 2 e N >= 2)
  // Roda POR ÚLTIMO, sobre os lançamentos e movimentos restantes não emparelhados da seleção atual.
  // Dispara quando restam pelo menos 2 lançamentos e 2 movimentos, a soma líquida com sinal dos
  // lançamentos restantes equivale à soma líquida com sinal dos movimentos restantes (tolerância ±0,01)
  // e cada movimento restante respeita a tolerância de data de ±3 dias em relação às datas do lado do sistema.
  const finalRemainingLancs = lancamentos.filter(
    (l) => selectedLancamentoIds.has(l.id) && !usedLancs.has(l.id),
  )
  const finalRemainingMovs = movimentos.filter(
    (m) => selectedMovimentoIds.has(m.id) && !usedMovs.has(m.id),
  )

  if (finalRemainingLancs.length >= 2 && finalRemainingMovs.length >= 2) {
    // Membros pagantes: exclui tipo_origem === 'ajuste_liquidacao' caso presente
    const payingLancs = finalRemainingLancs.filter((l) => {
      const orig = typeof l.tipo_origem === 'string' ? l.tipo_origem.trim().toLowerCase() : ''
      return orig !== 'ajuste_liquidacao'
    })

    if (payingLancs.length >= 2) {
      const lancsSignedSumCents = payingLancs.reduce((acc, l) => {
        const rawVal = valorQueCircula(l)
        const absCents = Math.round(Math.abs(Number(rawVal || 0)) * 100)
        return l.tipo === 'Credito' ? acc + absCents : acc - absCents
      }, 0)

      const movsSignedSumCents = finalRemainingMovs.reduce((acc, m) => {
        const absCents = Math.round(Math.abs(Number(m.valor || 0)) * 100)
        return m.tipo === 'Credito' ? acc + absCents : acc - absCents
      }, 0)

      // Verifica tolerância de soma de ±0,01 (1 centavo)
      if (Math.abs(lancsSignedSumCents - movsSignedSumCents) <= 1) {
        // Tolerância de data: âncora de data do lado do sistema (menor data_liquidacao ou data)
        let anchorDateStr = ''
        for (const l of finalRemainingLancs) {
          const lDate = l.data_liquidacao
            ? (l.data_liquidacao ?? '').slice(0, 10)
            : l.data
              ? (l.data ?? '').slice(0, 10)
              : ''
          if (lDate) {
            if (!anchorDateStr || lDate < anchorDateStr) {
              anchorDateStr = lDate
            }
          }
        }

        // Todos os movimentos devem estar dentro de ±3 dias da âncora de data
        const allMovsDateValid =
          Boolean(anchorDateStr) &&
          finalRemainingMovs.every((m) => {
            const mDateStr = m.data ? m.data.slice(0, 10) : ''
            return mDateStr ? getDaysDiff(anchorDateStr, mDateStr) <= 3 : false
          })

        if (allMovsDateValid) {
          // Ordena lançamentos por maior valor para determinar o lançamento principal
          const sortedLancs = [...finalRemainingLancs].sort((a, b) => {
            const valA = valorQueCircula(a)
            const valB = valorQueCircula(b)
            return Math.abs(Number(valB || 0)) - Math.abs(Number(valA || 0))
          })

          const principalLanc = sortedLancs[0]
          const allLancIds = finalRemainingLancs.map((l) => l.id)

          // Emite um par por movimento carregando TODOS os lancamentoIds restantes
          for (const m of finalRemainingMovs) {
            pairs.push({
              movimentoId: m.id,
              lancamentoId: principalLanc.id,
              lancamentoIds: allLancIds,
              isSuggestion: false,
              isGroup: true,
            })
            usedMovs.add(m.id)
          }

          for (const l of finalRemainingLancs) {
            usedLancs.add(l.id)
          }
        }
      }
    }
  }

  // 8. Conciliação SEM movimento de extrato (fatura de cartão, Fábio 11/12):
  // N lançamentos selecionados (>= 2) contra ZERO movimentos de extrato.
  // Caso de uso: crédito e débito da fatura do cartão que se anulam — o usuário
  // precisa conciliá-los entre si antes de o extrato do cartão ser importado.
  // A soma líquida com sinal dos lançamentos (valor_liquidacao com fallback
  // para valor, excluindo ajuste_liquidacao) deve fechar em zero (±0,01):
  // é exatamente a condição "débito e crédito em apenas um dos lados".
  // Emite UM par com movimentoId sentinela — o chamador (Conciliacao.tsx)
  // reconhece o sentinela e usa o endpoint conciliar-sem-extrato.
  const lancsSemMovimento = lancamentos.filter(
    (l) => selectedLancamentoIds.has(l.id) && !usedLancs.has(l.id),
  )

  if (selectedMovimentoIds.size === 0 && lancsSemMovimento.length >= 2) {
    const payingSemMov = lancsSemMovimento.filter((l) => {
      const orig = typeof l.tipo_origem === 'string' ? l.tipo_origem.trim().toLowerCase() : ''
      return orig !== 'ajuste_liquidacao'
    })

    if (payingSemMov.length >= 2) {
      const signedSumSemMovCents = payingSemMov.reduce((acc, l) => {
        const rawVal = valorQueCircula(l)
        const absCents = Math.round(Math.abs(Number(rawVal || 0)) * 100)
        return l.tipo === 'Credito' ? acc + absCents : acc - absCents
      }, 0)

      if (Math.abs(signedSumSemMovCents) <= 1) {
        const sortedSemMov = [...payingSemMov].sort((a, b) => {
          const valA = valorQueCircula(a)
          const valB = valorQueCircula(b)
          return Math.abs(Number(valB || 0)) - Math.abs(Number(valA || 0))
        })

        pairs.push({
          movimentoId: SEM_MOVIMENTO_SENTINELA,
          lancamentoId: sortedSemMov[0].id,
          lancamentoIds: payingSemMov.map((l) => l.id),
          isSuggestion: false,
          isGroup: true,
        })

        for (const l of payingSemMov) {
          usedLancs.add(l.id)
        }
      }
    }
  }

  return pairs
}
