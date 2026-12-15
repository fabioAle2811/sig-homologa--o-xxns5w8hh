// Cron diário para motor de recorrência "Sempre" da coleção "lancamentos"
// Executa diariamente às 03:00 (expressão "0 3 * * *").
//
// Regras JSVM do PocketBase:
// - Nenhuma função top-level referenciada dentro do callback (tudo inline).
// - try/catch de ponta a ponta.
// - $app.findRecordsByFilter para leitura, $app.runInTransaction para escrita.
// - record.set + $app.save (ou txApp.save) para cada nova ocorrência.
// - Logs com prefixo [recorrencia-cron]. Não usar setTimeout/setInterval.

cronAdd('recorrencia_cron', '0 3 * * *', () => {
  const startTime = new Date()
  let seriesDevidas = 0
  let seriesProcessadas = 0
  let parcelasCriadas = 0
  let parcelasEsperadas = 0
  const seriesComErro = []

  function registrarExecucao(status, mensagemErro) {
    try {
      const endTime = new Date()
      const duracaoMs = endTime.getTime() - startTime.getTime()
      const colCron = $app.findCollectionByNameOrId('cron_execucoes')
      const rec = new Record(colCron)
      rec.set('job', 'recorrencia_cron')
      rec.set('iniciado_em', startTime.toISOString().replace('T', ' ').replace('Z', ''))
      rec.set('finalizado_em', endTime.toISOString().replace('T', ' ').replace('Z', ''))
      rec.set('status', status)
      rec.set('series_processadas', seriesProcessadas)
      rec.set('series_devidas', seriesDevidas)
      rec.set('parcelas_criadas', parcelasCriadas)
      rec.set('parcelas_esperadas', parcelasEsperadas)
      if (seriesComErro.length > 0) {
        rec.set('series_com_erro', seriesComErro)
      }
      if (mensagemErro) {
        rec.set('mensagem_erro', String(mensagemErro))
      }
      rec.set('duracao_ms', duracaoMs)
      $app.save(rec)
    } catch (saveExecErr) {
      console.error(
        '[recorrencia-cron] Falha ao registrar execucao em cron_execucoes:',
        saveExecErr,
      )
    }
  }

  try {
    console.log('[recorrencia-cron] Iniciando verificacao diaria de recorrencias Sempre...')

    // Resolução prévia das filiais por ID antes do loop (comparando case-insensitively contra Santo Disco, Spazio e BSide)
    let filiaisRecords = []
    try {
      filiaisRecords = $app.findRecordsByFilter('filiais', '', '', 0, 0) || []
    } catch (errFiliais) {
      console.log('[recorrencia-cron] Erro ao carregar filiais: ' + String(errFiliais))
      throw errFiliais
    }

    const filialIdMap = {}
    for (let fIdx = 0; fIdx < filiaisRecords.length; fIdx++) {
      const fRec = filiaisRecords[fIdx]
      const fId = String(fRec.id || '').trim()
      const fNome = String(fRec.getString('nome') || '')
        .trim()
        .toLowerCase()
      const fFantasia = String(fRec.getString('nome_fantasia') || '')
        .trim()
        .toLowerCase()

      if (!fId) continue

      if (fNome.indexOf('spazio') !== -1 || fFantasia.indexOf('spazio') !== -1) {
        filialIdMap['spazio'] = fId
      } else if (fNome.indexOf('santo disco') !== -1 || fFantasia.indexOf('santo disco') !== -1) {
        filialIdMap['santo disco'] = fId
      } else if (fNome.indexOf('bside') !== -1 || fFantasia.indexOf('bside') !== -1) {
        filialIdMap['bside'] = fId
      }
    }

    // Validar se as filiais legadas puderam ser resolvidas
    const requiredLabels = ['Santo Disco', 'Spazio', 'BSide']
    for (let rIdx = 0; rIdx < requiredLabels.length; rIdx++) {
      const label = requiredLabels[rIdx]
      const key = label.toLowerCase()
      if (!filialIdMap[key]) {
        const filialMsg =
          '[recorrencia-cron] Não foi possível resolver o ID da filial "' +
          label +
          '". Abortando execução.'
        console.log(filialMsg)
        throw new Error(filialMsg)
      }
    }

    // Helper interno para resolver o ID canônico da filial a partir de ID ou label legado
    function resolveFilialId(val) {
      if (!val) return ''
      const raw = String(val).trim()
      if (!raw) return ''
      // Se já for um ID existente em filiaisRecords
      for (let i = 0; i < filiaisRecords.length; i++) {
        if (filiaisRecords[i].id === raw) {
          return raw
        }
      }
      const lower = raw.toLowerCase()
      if (lower.indexOf('spazio') !== -1) return filialIdMap['spazio'] || ''
      if (lower.indexOf('santo disco') !== -1) return filialIdMap['santo disco'] || ''
      if (lower.indexOf('bside') !== -1) return filialIdMap['bside'] || ''
      return ''
    }

    // 1. Buscar todos os lancamentos com recorrencia == "Sempre" (independentemente de ativo)
    // Paginar com batches para garantir leitura completa de forma defensiva.
    // O motor agora considera a série ativa se QUALQUER irmão estiver ativo (ativo = true).
    // Séries em que TODOS os irmãos estão inativos continuam mudas (série encerrada).
    const allRecords = []
    let page = 0
    const batchSize = 200

    while (true) {
      const batch = $app.findRecordsByFilter(
        'lancamentos',
        "recorrencia = 'Sempre'",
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

    if (allRecords.length === 0) {
      console.log('[recorrencia-cron] Nenhum lancamento com recorrencia Sempre encontrado.')
      registrarExecucao('ok', null)
      return
    }

    // 2. Agrupar registros por recorrencia_id
    // Séries sem recorrencia_id usam o ID do próprio registro como fallback para identificar a série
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

    // Data de hoje em UTC
    const now = new Date()
    const currentYear = now.getUTCFullYear()
    const currentMonth = now.getUTCMonth() + 1 // 1-12
    const currentDay = now.getUTCDate()
    const todayYmd = currentYear * 10000 + currentMonth * 100 + currentDay

    let totalCreated = 0
    const col = $app.findCollectionByNameOrId('lancamentos')

    // 3. Iterar cada série agrupada por recorrencia_id
    const seriesKeys = Object.keys(seriesMap)
    for (let k = 0; k < seriesKeys.length; k++) {
      const seriesKey = seriesKeys[k]
      const recs = seriesMap[seriesKey]
      if (!recs || recs.length === 0) {
        continue
      }

      // Regra: Uma série só é considerada ativa se QUALQUER irmão dela tiver ativo == true.
      // Se TODOS os registros da série estiverem inativos (ativo == false), a série está encerrada e permanece muda.
      let hasAnyActive = false
      for (let i = 0; i < recs.length; i++) {
        if (recs[i].getBool('ativo') === true || recs[i].get('ativo') === true) {
          hasAnyActive = true
          break
        }
      }

      if (!hasAnyActive) {
        // Série com todos os irmãos inativos: permanece muda
        continue
      }

      // Fábio 30/10: séries do rateio multi-favorecido (is_rateio_master) NUNCA são
      // clonadas pelo motor — o rateio é modalidade ABORTADA (veredito 20/10) e o
      // master clonado criaria R$ 4.192 fantasma/mês no DRE (a "bomba" prevista na
      // auditoria). O clone do rateio, se um dia voltar, é responsabilidade própria dele.
      {
        let isRateio = false
        for (let i = 0; i < recs.length; i++) {
          if (recs[i].get('is_rateio_master') === true) {
            isRateio = true
            break
          }
        }
        if (isRateio) {
          continue
        }
      }

      // Fábio 08/11: flag encerrada_em — série encerrada NÃO gera novas ocorrências,
      // mas o histórico permanece ativo=true e segue no DRE. A flag é da série
      // (mesmo valor em todos os irmãos); basta um irmão trazê-la para parar a série.
      {
        let encerrada = false
        for (let i = 0; i < recs.length; i++) {
          const enc = String(recs[i].getString('encerrada_em') || '').trim()
          if (enc) {
            encerrada = true
            break
          }
        }
        if (encerrada) {
          continue
        }
      }

      // Encontrar a ocorrência mais recente por vencimento (dentre todas as ocorrências existentes da série para evitar duplicação)
      // e identificar o registro base para cópia de dados cadastrais (preferindo irmão ativo)
      let latestRec = recs[0]
      let latestYmd = 0
      let baseRec = recs[0] // para copiar dados

      // Priorizar um irmão ativo como baseRec, caso o primeiro seja inativo
      for (let i = 0; i < recs.length; i++) {
        if (recs[i].getBool('ativo') === true || recs[i].get('ativo') === true) {
          baseRec = recs[i]
          break
        }
      }

      for (let i = 0; i < recs.length; i++) {
        const cur = recs[i]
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

      const latestVencStr = (latestRec.getString('vencimento') || '').trim()
      if (!latestVencStr) {
        continue
      }

      const lPart = latestVencStr.split(' ')[0].split('T')[0]
      const lParts = lPart.split('-')
      if (lParts.length < 3) {
        continue
      }

      const lYear = parseInt(lParts[0], 10)
      const lMonth = parseInt(lParts[1], 10)
      const lDay = parseInt(lParts[2], 10)
      if (isNaN(lYear) || isNaN(lMonth) || isNaN(lDay)) {
        continue
      }

      // Verificar se o vencimento da última ocorrência é anterior a hoje
      if (latestYmd >= todayYmd) {
        // Já está em dia ou no futuro
        continue
      }

      // Determinar o dia base da série
      // Se a série tem recorrencia_id já preenchido, usamos ele; se não, usamos o gerado
      let recIdToUse = (baseRec.getString('recorrencia_id') || '').trim()
      if (!recIdToUse) {
        recIdToUse = $security.randomString(20)
        baseRec.set('recorrencia_id', recIdToUse)
        try {
          $app.save(baseRec)
        } catch (_) {}
      }

      // Calcular todas as ocorrências faltantes do mês seguinte ao da última até o mês corrente, ambos inclusive
      const targetMonths = []
      let iterYear = lYear
      let iterMonth = lMonth + 1
      if (iterMonth > 12) {
        iterMonth = 1
        iterYear++
      }

      // Fábio 30/10: janela estendida até MÊS CORRENTE + 1 — cria antecipadamente a
      // ocorrência do mês seguinte (Enel venc 05/11 nasce em 01/10, e não em 01/11).
      // Dedupe estrutural preservado: targetMonths parte do mês seguinte à ÚLTIMA
      // ocorrência da série, então nada é recriado (inclui as criadas manualmente).
      while (
        iterYear < currentYear ||
        (iterYear === currentYear && iterMonth <= currentMonth + 1)
      ) {
        targetMonths.push({ year: iterYear, month: iterMonth })
        iterMonth++
        if (iterMonth > 12) {
          iterMonth = 1
          iterYear++
        }
      }

      if (targetMonths.length === 0) {
        continue
      }

      // Esta série é devida (tem pelo menos uma ocorrência a gerar)
      seriesDevidas++
      parcelasEsperadas += targetMonths.length

      // Hardening de filial (STEP 5): quando a filial de origem for vazia ou não puder ser resolvida para um ID válido
      const origFilial = (baseRec.getString('filial') || '').trim()
      const resolvedOrigFilial = resolveFilialId(origFilial)

      if (!origFilial || !resolvedOrigFilial) {
        console.log(
          '[recorrencia-cron] Série ' +
            recIdToUse +
            ' ignorada: registro de origem com filial em branco ou não resolvida.',
        )
        seriesComErro.push({
          series_id: recIdToUse,
          motivo: 'Filial de origem em branco ou inválida',
        })
        continue
      }

      // Envolver o processamento por série para que a falha de uma série não aborte as demais (STEP 4)
      try {
        // Dados para cópia da origem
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
        const origTipoPgto = baseRec.getString('tipo_pgto')

        // Criar ocorrências faltantes em transação
        $app.runInTransaction((txApp) => {
          for (let i = 0; i < targetMonths.length; i++) {
            const ym = targetMonths[i]
            const y = ym.year
            const m = ym.month

            // Avanço mensal independente com clamp ao último dia válido do mês alvo
            // Cada data avança um mês calendário a partir do seu próprio valor anterior (passo = i + 1)
            const step = i + 1

            // 1. Avançar vencimento a partir de latestVencStr (lYear, lMonth, lDay)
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

            // 2. Avançar data a partir de origData (ou latestRec data)
            const latestDataStr = (latestRec.getString('data') || origData || '').trim()
            let newData = latestDataStr
            if (latestDataStr) {
              const dataPart = latestDataStr.split(' ')[0].split('T')[0]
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

            // 3. Avançar data_competencia a partir de latestRec data_competencia (ou origDataCompetencia)
            const latestCompStr = (
              latestRec.getString('data_competencia') ||
              origDataCompetencia ||
              ''
            ).trim()
            let newDataCompetencia = latestCompStr
            if (latestCompStr) {
              const compPart = latestCompStr.split(' ')[0].split('T')[0]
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
            newRec.set('filial', resolvedOrigFilial)
            newRec.set('tipo_pgto', origTipoPgto)

            try {
              txApp.save(newRec)
              parcelasCriadas++
            } catch (recSaveErr) {
              console.log(
                '[recorrencia-cron] Falha ao salvar registro recorrencia_id=' +
                  recIdToUse +
                  ', filial=' +
                  resolvedOrigFilial +
                  ': ' +
                  String(recSaveErr),
              )
              throw recSaveErr
            }
          }
        })

        seriesProcessadas++
        console.log(
          '[recorrencia-cron] Geradas ' +
            targetMonths.length +
            ' ocorrencias para recorrencia_id=' +
            recIdToUse +
            ' cobrindo catch-up ate mes ' +
            currentMonth +
            '/' +
            currentYear,
        )
      } catch (seriesErr) {
        console.error(
          '[recorrencia-cron] Falha ao processar serie recorrencia_id=' +
            recIdToUse +
            ': ' +
            String(seriesErr),
        )
        seriesComErro.push({
          series_id: recIdToUse,
          erro: String(seriesErr),
        })
      }
    }

    console.log('[recorrencia-cron] Concluido. Total de ocorrencias criadas: ' + parcelasCriadas)

    const finalStatus = seriesComErro.length > 0 ? 'parcial' : 'ok'
    registrarExecucao(finalStatus, null)
  } catch (err) {
    console.error('[recorrencia-cron] Erro inesperado na execucao do cron:', err)
    registrarExecucao('erro', err && err.message ? err.message : String(err))
    throw err
  }
})
