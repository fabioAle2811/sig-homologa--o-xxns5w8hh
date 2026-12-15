// Hook AFTER-create na coleção "lancamentos"
// Trata o motor de recorrência "Sempre" para lançamentos criados com recorrencia == "Sempre".
//
// Regras JSVM do PocketBase:
// - Toda a lógica auxiliar deve viver inline no callback (nenhuma função auxiliar top-level pode ser referenciada dentro do callback).
// - Atomicidade com $app.runInTransaction.
// - Logs com prefixo [lancamentos-recorrencia].

onRecordCreate((e) => {
  // Executa e.next() primeiro para que o registro de origem seja criado e validado
  const nextRes = e.next()

  try {
    const rec = e.record
    if (!rec) {
      return nextRes
    }

    const recorrencia = (rec.getString('recorrencia') || '').trim()
    if (recorrencia !== 'Sempre') {
      return nextRes
    }

    // GUARDA ANTI-RECURSÃO:
    // O backfill de ocorrências só deve rodar quando o registro CRIADO NÃO traz recorrencia_id
    // (ou seja, é a origem de uma série nova). Ocorrências geradas pelo motor já nascem com
    // recorrencia_id preenchido -> devem pular o motor inteiro para evitar cascata exponencial.
    let recId = (rec.getString('recorrencia_id') || '').trim()
    if (recId) {
      return nextRes
    }

    // Fábio 08/11: série encerrada (encerrada_em) não gera ocorrências — o backfill
    // de origem nova respeita a mesma flag do cron. Série nova nunca traz a flag.
    if ((rec.getString('encerrada_em') || '').trim()) {
      console.log(
        '[lancamentos-recorrencia] Lancamento id=' +
          rec.id +
          ' pertence a série encerrada (encerrada_em). Nenhuma ocorrencia gerada.',
      )
      return nextRes
    }

    // 1. Garantir recorrencia_id na origem e que ativo seja definido
    let needUpdateOrigin = false

    recId = $security.randomString(20)
    rec.set('recorrencia_id', recId)
    needUpdateOrigin = true

    // Se ativo não estiver definido (false ou null/undefined), garantir true por padrão na origem
    const ativoVal = rec.get('ativo')
    if (ativoVal === null || ativoVal === undefined || ativoVal === '') {
      rec.set('ativo', true)
      needUpdateOrigin = true
    }

    if (needUpdateOrigin) {
      $app.save(rec)
    }

    const vencimentoStr = (rec.getString('vencimento') || '').trim()
    if (!vencimentoStr) {
      console.log(
        '[lancamentos-recorrencia] Lancamento id=' +
          rec.id +
          ' com recorrencia Sempre mas sem vencimento. Nenhuma ocorrencia gerada.',
      )
      return nextRes
    }

    // Interpretar vencimento como data UTC (YYYY-MM-DD...)
    const datePart = vencimentoStr.split(' ')[0].split('T')[0]
    const parts = datePart.split('-')
    if (parts.length < 3) {
      console.log(
        '[lancamentos-recorrencia] Lancamento id=' +
          rec.id +
          ' formato de vencimento invalido: ' +
          vencimentoStr,
      )
      return nextRes
    }

    const startYear = parseInt(parts[0], 10)
    const startMonth = parseInt(parts[1], 10) // 1-12
    const startDay = parseInt(parts[2], 10)

    if (isNaN(startYear) || isNaN(startMonth) || isNaN(startDay)) {
      console.log(
        '[lancamentos-recorrencia] Lancamento id=' +
          rec.id +
          ' erro de parse na data: ' +
          vencimentoStr,
      )
      return nextRes
    }

    // Data atual em UTC
    const now = new Date()
    const currentYear = now.getUTCFullYear()
    const currentMonth = now.getUTCMonth() + 1 // 1-12

    // Determinar se o vencimento está no passado/mês corrente ou futuro
    const isFutureMonth =
      startYear > currentYear || (startYear === currentYear && startMonth > currentMonth)

    // O registro de origem JÁ É a ocorrência do vencimento original (startYear, startMonth).
    // Se o vencimento está em mês futuro: gerar APENAS a ocorrência do vencimento; a série começa ali (a origem já é ela).
    // Se o vencimento está no passado ou no mês corrente: backfill gerando UMA ocorrência para cada mês seguinte até o mês corrente (inclusive).
    if (isFutureMonth) {
      console.log(
        '[lancamentos-recorrencia] Lancamento id=' +
          rec.id +
          ' vencimento em mes futuro (' +
          startYear +
          '-' +
          startMonth +
          '). Origem preservada como ocorrencia do vencimento.',
      )
      return nextRes
    }

    // Calcular meses a gerar: de (startYear, startMonth + 1) até (currentYear, currentMonth)
    const targetMonths = []
    let iterYear = startYear
    let iterMonth = startMonth + 1
    if (iterMonth > 12) {
      iterMonth = 1
      iterYear++
    }

    while (iterYear < currentYear || (iterYear === currentYear && iterMonth <= currentMonth)) {
      targetMonths.push({ year: iterYear, month: iterMonth })
      iterMonth++
      if (iterMonth > 12) {
        iterMonth = 1
        iterYear++
      }
    }

    if (targetMonths.length === 0) {
      console.log(
        '[lancamentos-recorrencia] Lancamento id=' +
          rec.id +
          ' vencimento no mes corrente (' +
          startYear +
          '-' +
          startMonth +
          '). Origem ja e a ocorrencia deste mes.',
      )
      return nextRes
    }

    // Buscar collection para instanciar novos records
    const col = $app.findCollectionByNameOrId('lancamentos')

    // Extrair campos da origem para clonagem
    const origData = rec.getString('data')
    const origDataCompetencia = rec.getString('data_competencia')
    const origValor = rec.getFloat('valor')
    const origTipo = rec.getString('tipo')
    const origNatureza = rec.getString('natureza')
    const origTipoMov = rec.getString('tipo_mov')
    const origDescricao = rec.getString('descricao')
    const origDocumento = rec.getString('documento')
    const origChaveAcesso = rec.getString('chave_acesso')
    const origConta = rec.getString('conta')
    const origFavorecido = rec.getString('favorecido')
    const origContaPagamento = rec.getString('conta_pagamento')
    const origUnidadeMedida = rec.getString('unidade_medida')
    const origConferenteId = rec.getString('conferente_id')
    const origQtd = rec.getFloat('qtd')
    const origPesoTotal = rec.getFloat('peso_total')
    const origValorUnit = rec.getFloat('valor_unit')
    const origValorPesoKg = rec.getFloat('valor_peso_kg')
    const origDestino = rec.getString('destino')
    const origFilial = rec.getString('filial')
    const origTipoPgto = rec.getString('tipo_pgto')

    // Gerar em transação atômica
    $app.runInTransaction((txApp) => {
      for (let i = 0; i < targetMonths.length; i++) {
        const ym = targetMonths[i]
        const y = ym.year
        const m = ym.month

        // Avanço mensal independente com clamp ao último dia válido do mês alvo
        // Cada data avança um mês calendário a partir do seu próprio valor anterior (passo = i + 1)
        const step = i + 1

        // 1. Avançar vencimento a partir de startYear, startMonth, startDay
        let targetVencMonth = startMonth + step
        let targetVencYear = startYear
        while (targetVencMonth > 12) {
          targetVencMonth -= 12
          targetVencYear++
        }
        const lastDayVenc = new Date(Date.UTC(targetVencYear, targetVencMonth, 0)).getUTCDate()
        const clampedVencDay = startDay > lastDayVenc ? lastDayVenc : startDay
        const vmStr = targetVencMonth < 10 ? '0' + targetVencMonth : '' + targetVencMonth
        const vdStr = clampedVencDay < 10 ? '0' + clampedVencDay : '' + clampedVencDay
        const newVencimento = targetVencYear + '-' + vmStr + '-' + vdStr + ' 00:00:00.000Z'

        // 2. Avançar data a partir de origData
        let newData = origData
        if (origData) {
          const dataPart = origData.split(' ')[0].split('T')[0]
          const dataParts = dataPart.split('-')
          if (dataParts.length >= 3) {
            const dYear = parseInt(dataParts[0], 10)
            const dMonth = parseInt(dataParts[1], 10)
            const dDay = parseInt(dataParts[2], 10)
            if (!isNaN(dYear) && !isNaN(dMonth) && !isNaN(dDay)) {
              let targetDataMonth = dMonth + step
              let targetDataYear = dYear
              while (targetDataMonth > 12) {
                targetDataMonth -= 12
                targetDataYear++
              }
              const lastDayData = new Date(
                Date.UTC(targetDataYear, targetDataMonth, 0),
              ).getUTCDate()
              const clampedDataDay = dDay > lastDayData ? lastDayData : dDay
              const dmStr = targetDataMonth < 10 ? '0' + targetDataMonth : '' + targetDataMonth
              const ddStr = clampedDataDay < 10 ? '0' + clampedDataDay : '' + clampedDataDay
              newData = targetDataYear + '-' + dmStr + '-' + ddStr + ' 00:00:00.000Z'
            }
          }
        }

        // 3. Avançar data_competencia a partir de origDataCompetencia
        let newDataCompetencia = origDataCompetencia
        if (origDataCompetencia) {
          const compPart = origDataCompetencia.split(' ')[0].split('T')[0]
          const compParts = compPart.split('-')
          if (compParts.length >= 3) {
            const cYear = parseInt(compParts[0], 10)
            const cMonth = parseInt(compParts[1], 10)
            const cDay = parseInt(compParts[2], 10)
            if (!isNaN(cYear) && !isNaN(cMonth) && !isNaN(cDay)) {
              let targetCompMonth = cMonth + step
              let targetCompYear = cYear
              while (targetCompMonth > 12) {
                targetCompMonth -= 12
                targetCompYear++
              }
              const lastDayComp = new Date(
                Date.UTC(targetCompYear, targetCompMonth, 0),
              ).getUTCDate()
              const clampedCompDay = cDay > lastDayComp ? lastDayComp : cDay
              const cmStr = targetCompMonth < 10 ? '0' + targetCompMonth : '' + targetCompMonth
              const cdStr = clampedCompDay < 10 ? '0' + clampedCompDay : '' + clampedCompDay
              newDataCompetencia = targetCompYear + '-' + cmStr + '-' + cdStr + ' 00:00:00.000Z'
            }
          }
        }

        const newRec = new Record(col)
        newRec.set('recorrencia_id', recId)
        newRec.set('recorrencia', 'Sempre')
        newRec.set('ativo', true)
        newRec.set('vencimento', newVencimento)
        if (newData) {
          newRec.set('data', newData)
        }
        if (newDataCompetencia) {
          newRec.set('data_competencia', newDataCompetencia)
        }
        newRec.set('valor', origValor)
        newRec.set('tipo', origTipo)
        newRec.set('natureza', origNatureza)
        newRec.set('tipo_mov', origTipoMov)
        newRec.set('descricao', origDescricao)
        newRec.set('documento', origDocumento)
        newRec.set('chave_acesso', origChaveAcesso)
        newRec.set('conta', origConta)
        newRec.set('favorecido', origFavorecido)
        newRec.set('conta_pagamento', origContaPagamento)
        newRec.set('unidade_medida', origUnidadeMedida)
        newRec.set('conferente_id', origConferenteId)
        newRec.set('qtd', origQtd)
        newRec.set('peso_total', origPesoTotal)
        newRec.set('valor_unit', origValorUnit)
        newRec.set('valor_peso_kg', origValorPesoKg)
        newRec.set('destino', origDestino)
        newRec.set('filial', origFilial)
        newRec.set('tipo_pgto', origTipoPgto)

        txApp.save(newRec)
      }
    })

    console.log(
      '[lancamentos-recorrencia] Geradas ' +
        targetMonths.length +
        ' ocorrencias para recorrencia_id=' +
        recId +
        ' a partir da origem id=' +
        rec.id,
    )
  } catch (err) {
    console.error('[lancamentos-recorrencia] Erro ao processar recorrencia:', err)
  }

  return nextRes
}, 'lancamentos')
