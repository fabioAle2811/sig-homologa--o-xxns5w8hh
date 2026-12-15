// Endpoints customizados para o motor de recorrência "Sempre":
// 1. POST /backend/v1/lancamentos/recorrencia/reativar-serie
//    - Reativa todos os registros vivos da série (ativo=true em todos os irmãos que estão com ativo=false).
//    - Executa o backfill de parcelas faltantes até o mês corrente (se houver meses a cobrir).
// 2. GET /backend/v1/lancamentos/recorrencia/varredura-orfas
//    - Varre todas as séries da base e retorna:
//      a) orfas_recuperadas: origem inativa, mas com ao menos um irmão ativo (cobertas pelo cron corrigido)
//      b) orfas_encerradas: todos os irmãos inativos (permanecem mudas até decisão do usuário)
//      c) ativas_regulares: séries normais ativas
//
// Regras JSVM do PocketBase:
// - Nenhuma função auxiliar no escopo top-level; tudo inline no callback do routerAdd.
// - Tratamento com try/catch e autenticação via e.auth.
// - Atomicidade com $app.runInTransaction para escrita.
// - Respostas em Português (PT-BR).

routerAdd('POST', '/backend/v1/lancamentos/recorrencia/reativar-serie', (e) => {
  if (!e.auth) {
    return e.json(401, { error: 'Não autorizado' })
  }

  try {
    const info = e.requestInfo()
    const body = info && info.body ? info.body : {}
    const rawRecorrenciaId = String(body.recorrencia_id || '').trim()
    const rawLancamentoId = String(body.lancamento_id || body.id || '').trim()

    if (!rawRecorrenciaId && !rawLancamentoId) {
      return e.json(400, {
        error: 'É necessário informar recorrencia_id ou lancamento_id da série.',
      })
    }

    let targetRecorrenciaId = rawRecorrenciaId

    // Se passou lancamento_id mas não recorrencia_id, busca o lançamento para descobrir recorrencia_id
    if (!targetRecorrenciaId && rawLancamentoId) {
      let lancRec = null
      try {
        lancRec = $app.findRecordById('lancamentos', rawLancamentoId)
      } catch (_) {
        lancRec = null
      }
      if (!lancRec) {
        return e.json(404, { error: 'Lançamento não encontrado com o id fornecido.' })
      }
      targetRecorrenciaId = (lancRec.getString('recorrencia_id') || '').trim()
      if (!targetRecorrenciaId) {
        // Registro individual sem recorrencia_id: pode ser a origem não batizada ou avulso
        targetRecorrenciaId = 'single_' + lancRec.id
      }
    }

    // Buscar todos os irmãos vivos da série
    let seriesRecords = []
    if (targetRecorrenciaId.indexOf('single_') === 0) {
      const singleId = targetRecorrenciaId.replace('single_', '')
      try {
        const r = $app.findRecordById('lancamentos', singleId)
        if (r) {
          seriesRecords.push(r)
        }
      } catch (_) {}
    } else {
      const batchSize = 200
      let page = 0
      while (true) {
        const batch = $app.findRecordsByFilter(
          'lancamentos',
          'recorrencia_id = {:rId}',
          'vencimento',
          batchSize,
          page * batchSize,
          { rId: targetRecorrenciaId },
        )
        if (!batch || batch.length === 0) {
          break
        }
        for (let i = 0; i < batch.length; i++) {
          seriesRecords.push(batch[i])
        }
        if (batch.length < batchSize) {
          break
        }
        page++
      }
    }

    if (seriesRecords.length === 0) {
      return e.json(404, {
        error: 'Nenhum lançamento encontrado para a série especificada.',
        recorrencia_id: targetRecorrenciaId,
      })
    }

    // 1. Reativar todos os irmãos inativos (ativo = false -> true)
    let totalReativados = 0
    const col = $app.findCollectionByNameOrId('lancamentos')

    // Fábio 08/11: reativar a série LIMPA a flag encerrada_em (a série volta a
    // ser gerada pelo cron). A flag é da série: mesmo valor em todos os irmãos.
    {
      let limparamEncerrada = 0
      for (let i = 0; i < seriesRecords.length; i++) {
        const irm = seriesRecords[i]
        if ((irm.getString('encerrada_em') || '').trim()) {
          irm.set('encerrada_em', null)
          $app.save(irm)
          limparamEncerrada++
        }
      }
      if (limparamEncerrada > 0) {
        console.log(
          '[recorrencia-endpoints] encerrada_em limpa em ' +
            limparamEncerrada +
            ' registro(s) da série ' +
            targetRecorrenciaId,
        )
      }
    }

    // 2. Identificar ocorrência mais recente por vencimento e registro base para cópia
    let latestRec = seriesRecords[0]
    let latestYmd = 0
    let baseRec = seriesRecords[0]

    for (let i = 0; i < seriesRecords.length; i++) {
      const cur = seriesRecords[i]
      const vStr = (cur.getString('vencimento') || '').trim()
      if (!vStr) {
        continue
      }
      const vPart = vStr.split(' ')[0].split('T')[0]
      const vParts = vPart.split('-')
      if (vParts.length >= 3) {
        const vy = parseInt(vParts[0], 10)
        const vm = parseInt(vParts[1], 10)
        const vd = parseInt(vParts[2], 10)
        if (!isNaN(vy) && !isNaN(vm) && !isNaN(vd)) {
          const ymd = vy * 10000 + vm * 100 + vd
          if (ymd > latestYmd) {
            latestYmd = ymd
            latestRec = cur
          }
        }
      }
    }

    // Data de hoje em UTC
    const now = new Date()
    const currentYear = now.getUTCFullYear()
    const currentMonth = now.getUTCMonth() + 1 // 1-12
    const currentDay = now.getUTCDate()
    const todayYmd = currentYear * 10000 + currentMonth * 100 + currentDay

    // Identificar recorrencia_id definitivo da série
    let recIdToUse = (baseRec.getString('recorrencia_id') || '').trim()
    if (!recIdToUse) {
      recIdToUse = $security.randomString(20)
    }

    // Calcular meses faltantes até o mês corrente (inclusive)
    const targetMonths = []
    const latestVencStr = (latestRec.getString('vencimento') || '').trim()
    let lYear = 0
    let lMonth = 0
    let lDay = 1

    if (latestVencStr) {
      const lPart = latestVencStr.split(' ')[0].split('T')[0]
      const lParts = lPart.split('-')
      if (lParts.length >= 3) {
        lYear = parseInt(lParts[0], 10)
        lMonth = parseInt(lParts[1], 10)
        lDay = parseInt(lParts[2], 10)
      }
    }

    if (latestYmd > 0 && latestYmd < todayYmd && lYear > 0 && lMonth > 0) {
      let iterYear = lYear
      let iterMonth = lMonth + 1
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
    }

    // Dados base para cópia
    const origData = baseRec.getString('data')
    const origDataCompetencia = baseRec.getString('data_competencia')
    const origValor = baseRec.getFloat('valor')
    const origTipo = baseRec.getString('tipo')
    const origNatureza = baseRec.getString('natureza')
    const origTipoMov = baseRec.getString('tipo_mov')
    const origDescricao = baseRec.getString('descricao')
    const origDocumento = baseRec.getString('documento')
    const origChaveAcesso = baseRec.getString('chave_acesso')
    const origConta = baseRec.getString('conta')
    const origFavorecido = baseRec.getString('favorecido')
    const origContaPagamento = baseRec.getString('conta_pagamento')
    const origUnidadeMedida = baseRec.getString('unidade_medida')
    const origConferenteId = baseRec.getString('conferente_id')
    const origQtd = baseRec.getFloat('qtd')
    const origPesoTotal = baseRec.getFloat('peso_total')
    const origValorUnit = baseRec.getFloat('valor_unit')
    const origValorPesoKg = baseRec.getFloat('valor_peso_kg')
    const origDestino = baseRec.getString('destino')
    const origFilial = baseRec.getString('filial')
    const origTipoPgto = baseRec.getString('tipo_pgto')

    let totalGerados = 0
    const parcelasGeradas = []

    $app.runInTransaction((txApp) => {
      // (a) Reativar registros inativos existentes
      for (let i = 0; i < seriesRecords.length; i++) {
        const r = seriesRecords[i]
        let changed = false
        if (r.getBool('ativo') !== true && r.get('ativo') !== true) {
          r.set('ativo', true)
          changed = true
          totalReativados++
        }
        if (!(r.getString('recorrencia_id') || '').trim()) {
          r.set('recorrencia_id', recIdToUse)
          changed = true
        }
        if ((r.getString('recorrencia') || '').trim() !== 'Sempre') {
          r.set('recorrencia', 'Sempre')
          changed = true
        }
        if (changed) {
          txApp.save(r)
        }
      }

      // (b) Gerar parcelas faltantes até o mês corrente
      for (let i = 0; i < targetMonths.length; i++) {
        const ym = targetMonths[i]
        const y = ym.year
        const m = ym.month

        // Avanço mensal independente com clamp ao último dia válido do mês alvo
        // Cada data avança um mês calendário a partir do seu próprio valor anterior (passo = i + 1)
        const step = i + 1

        // 1. Avançar vencimento a partir de lYear, lMonth, lDay
        let targetVencMonth = lMonth + step
        let targetVencYear = lYear
        while (targetVencMonth > 12) {
          targetVencMonth -= 12
          targetVencYear++
        }
        const lastDayVenc = new Date(Date.UTC(targetVencYear, targetVencMonth, 0)).getUTCDate()
        const clampedVencDay = lDay > lastDayVenc ? lastDayVenc : lDay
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
        newRec.set('recorrencia_id', recIdToUse)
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
        totalGerados++
        parcelasGeradas.push({
          id: newRec.id,
          vencimento: newVencimento,
          competencia: newDataCompetencia || '',
          valor: origValor,
        })
      }
    })

    return e.json(200, {
      sucesso: true,
      mensagem:
        'Série reativada com sucesso. ' +
        totalReativados +
        ' registro(s) reativado(s) e ' +
        totalGerados +
        ' parcela(s) gerada(s) até o mês corrente.',
      recorrencia_id: recIdToUse,
      registros_reativados: totalReativados,
      parcelas_geradas_count: totalGerados,
      parcelas_geradas: parcelasGeradas,
      total_registros_serie: seriesRecords.length + totalGerados,
    })
  } catch (err) {
    console.error('[reativar-serie] Erro ao reativar série:', err)
    return e.json(500, {
      error: 'Falha ao reativar série de recorrência: ' + String(err),
    })
  }
})

routerAdd('GET', '/backend/v1/lancamentos/recorrencia/varredura-orfas', (e) => {
  if (!e.auth) {
    return e.json(401, { error: 'Não autorizado' })
  }

  try {
    // 1. Buscar todos os lançamentos com recorrencia == "Sempre" ou recorrencia_id preenchido
    const allRecords = []
    let page = 0
    const batchSize = 200

    while (true) {
      const batch = $app.findRecordsByFilter(
        'lancamentos',
        "recorrencia = 'Sempre' || recorrencia_id != ''",
        'vencimento',
        batchSize,
        page * batchSize,
      )
      if (!batch || batch.length === 0) {
        break
      }
      for (let i = 0; i < batch.length; i++) {
        allRecords.push(batch[i])
      }
      if (batch.length < batchSize) {
        break
      }
      page++
    }

    // 2. Agrupar por recorrencia_id
    const seriesMap = {}
    for (let i = 0; i < allRecords.length; i++) {
      const r = allRecords[i]
      let rId = (r.getString('recorrencia_id') || '').trim()
      if (!rId) {
        rId = 'single_' + r.id
      }
      if (!seriesMap[rId]) {
        seriesMap[rId] = []
      }
      seriesMap[rId].push(r)
    }

    // Caches para favorecido e plano de contas
    const favCache = {}
    const contaCache = {}

    function getFavName(favId) {
      if (!favId) return ''
      if (favCache[favId] !== undefined) return favCache[favId]
      try {
        const f = $app.findRecordById('fornecedores', favId)
        favCache[favId] = f ? String(f.getString('nome') || '').trim() : ''
      } catch (_) {
        favCache[favId] = ''
      }
      return favCache[favId]
    }

    function getContaNome(contaId) {
      if (!contaId) return ''
      if (contaCache[contaId] !== undefined) return contaCache[contaId]
      try {
        const c = $app.findRecordById('plano_contas_itens', contaId)
        if (c) {
          const cod = c.get('codigo') || ''
          const nome = String(c.getString('nome') || '').trim()
          contaCache[contaId] = cod ? cod + ' - ' + nome : nome
        } else {
          contaCache[contaId] = ''
        }
      } catch (_) {
        contaCache[contaId] = ''
      }
      return contaCache[contaId]
    }

    const orfasRecuperadas = [] // Origem inativa mas ao menos um irmão ativo (cobertas pelo cron corrigido)
    const orfasEncerradas = [] // Todos os irmãos inativos (permanecem mudas)
    const seriesAtivas = [] // Origem ativa e ao menos um irmão ativo (regulares)

    const seriesKeys = Object.keys(seriesMap)
    for (let k = 0; k < seriesKeys.length; k++) {
      const seriesKey = seriesKeys[k]
      const recs = seriesMap[seriesKey]
      if (!recs || recs.length === 0) {
        continue
      }

      // Ordenar por vencimento (mais antigo = origem)
      let originRec = recs[0]
      let originYmd = 99999999
      let latestRec = recs[0]
      let latestYmd = 0
      let activeCount = 0
      let inactiveCount = 0

      for (let i = 0; i < recs.length; i++) {
        const cur = recs[i]
        const isAtivo = cur.getBool('ativo') === true || cur.get('ativo') === true
        if (isAtivo) {
          activeCount++
        } else {
          inactiveCount++
        }

        const vStr = (cur.getString('vencimento') || '').trim()
        if (vStr) {
          const vPart = vStr.split(' ')[0].split('T')[0]
          const vParts = vPart.split('-')
          if (vParts.length >= 3) {
            const vy = parseInt(vParts[0], 10)
            const vm = parseInt(vParts[1], 10)
            const vd = parseInt(vParts[2], 10)
            if (!isNaN(vy) && !isNaN(vm) && !isNaN(vd)) {
              const ymd = vy * 10000 + vm * 100 + vd
              if (ymd < originYmd) {
                originYmd = ymd
                originRec = cur
              }
              if (ymd > latestYmd) {
                latestYmd = ymd
                latestRec = cur
              }
            }
          }
        }
      }

      const isOriginActive = originRec.getBool('ativo') === true || originRec.get('ativo') === true
      const hasAnyActive = activeCount > 0

      const favId = originRec.getString('favorecido') || latestRec.getString('favorecido') || ''
      const contaId = originRec.getString('conta') || latestRec.getString('conta') || ''
      const descricao = originRec.getString('descricao') || latestRec.getString('descricao') || ''

      const serieInfo = {
        recorrencia_id: seriesKey,
        total_lancamentos: recs.length,
        ativos_count: activeCount,
        inativos_count: inactiveCount,
        origem_id: originRec.id,
        origem_ativo: isOriginActive,
        origem_vencimento: originRec.getString('vencimento') || '',
        ultimo_vencimento: latestRec.getString('vencimento') || '',
        valor: originRec.getFloat('valor') || latestRec.getFloat('valor') || 0,
        favorecido_id: favId,
        favorecido_nome: getFavName(favId),
        conta_id: contaId,
        conta_nome: getContaNome(contaId),
        descricao: descricao,
        filial: originRec.getString('filial') || latestRec.getString('filial') || '',
      }

      if (!hasAnyActive) {
        orfasEncerradas.push(serieInfo)
      } else if (!isOriginActive && hasAnyActive) {
        orfasRecuperadas.push(serieInfo)
      } else {
        seriesAtivas.push(serieInfo)
      }
    }

    return e.json(200, {
      total_series: seriesKeys.length,
      resumo: {
        ativas_regulares: seriesAtivas.length,
        orfas_recuperadas_pelo_cron: orfasRecuperadas.length,
        orfas_totalmente_encerradas: orfasEncerradas.length,
      },
      orfas_recuperadas: orfasRecuperadas,
      orfas_encerradas: orfasEncerradas,
      series_ativas: seriesAtivas,
    })
  } catch (err) {
    console.error('[varredura-orfas] Erro ao varrer séries órfãs:', err)
    return e.json(500, {
      error: 'Falha ao executar varredura de séries órfãs: ' + String(err),
    })
  }
})
