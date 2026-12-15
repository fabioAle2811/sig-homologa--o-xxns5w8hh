// Server-side route: GET /backend/v1/fix-nivel-n4-estruturais
// Endpoint de correção one-off: define nivel = 4 para registros estruturais em "plano_contas_itens"
// que possuem tipo = 'Analitica' e nivel = 3 cujo pai também possui nivel = 3.
// Idempotente: acionado manualmente via HTTP GET.

routerAdd('GET', '/backend/v1/fix-nivel-n4-estruturais', (e) => {
  try {
    let totalProcessed = 0
    let totalUpdated = 0
    let totalSkipped = 0
    let totalFailed = 0
    const errors = []

    const perPage = 500
    let page = 1
    const allRecords = []

    // 2.a. Buscar TODOS os registros de plano_contas_itens com ativo = true, paginando
    // (page 1, perPage 500, repetir até retornar menos que 500), acumulando num array único.
    while (true) {
      let batch = []
      try {
        batch = $app.findRecordsByFilter(
          'plano_contas_itens',
          'ativo = true',
          'id',
          perPage,
          (page - 1) * perPage,
        )
      } catch (errBatch) {
        console.error(
          '[fix-nivel-n4-estruturais] Erro ao buscar lote de registros (página ' + page + '):',
          errBatch,
        )
        const batchErrMsg =
          errBatch && errBatch.message
            ? errBatch.message
            : typeof errBatch === 'string'
              ? errBatch
              : 'Erro ao buscar lote'
        errors.push('Página ' + page + ': ' + batchErrMsg)
        return e.json(500, {
          error:
            'Erro interno ao buscar registros de plano de contas (página ' +
            page +
            '): ' +
            batchErrMsg,
        })
      }

      if (!batch || batch.length === 0) {
        break
      }

      for (let i = 0; i < batch.length; i++) {
        allRecords.push(batch[i])
      }

      if (batch.length < perPage) {
        break
      }
      page++
    }

    // 2.b. Construir um mapa id→registro para resolução de pais.
    const recordMap = {}
    for (let i = 0; i < allRecords.length; i++) {
      const rec = allRecords[i]
      recordMap[rec.id] = rec
    }

    // 2.c. Para cada registro com nivel === 3 E tipo === "Analitica":
    //   - Ler conta_pai (ID do pai).
    //   - Se o pai existe no mapa E pai.nivel === 3: atualizar o registro para nivel = 4 (incrementar contador de updated).
    //   - Se o pai não existe OU pai.nivel !== 3: pular (é N3 legítimo; incrementar skipped).
    //   - Se o registro já tem nivel 4: pular (incrementar skipped).
    for (let i = 0; i < allRecords.length; i++) {
      const record = allRecords[i]
      const recId = record.id
      const nivelAtual = Number(record.get('nivel'))
      const tipoAtual = record.getString('tipo') || ''

      totalProcessed++

      if (nivelAtual === 4) {
        totalSkipped++
        continue
      }

      if (nivelAtual === 3 && tipoAtual === 'Analitica') {
        const contaPaiId = record.getString('conta_pai') || ''
        const paiRecord = contaPaiId ? recordMap[contaPaiId] : null

        if (paiRecord && Number(paiRecord.get('nivel')) === 3) {
          // Pai existe e é N3 -> filho deve ser N4
          try {
            record.set('nivel', 4)
            $app.save(record)
            totalUpdated++
          } catch (updateErr) {
            totalFailed++
            const errMsg =
              updateErr && updateErr.message
                ? updateErr.message
                : typeof updateErr === 'string'
                  ? updateErr
                  : 'Erro desconhecido ao atualizar registro'
            console.error(
              '[fix-nivel-n4-estruturais] Falha ao atualizar nivel do registro id=' + recId + ':',
              updateErr,
            )
            errors.push(recId + ': ' + errMsg)
          }
        } else {
          // Pai não existe ou pai.nivel !== 3: é N3 legítimo
          totalSkipped++
        }
      } else {
        totalSkipped++
      }
    }

    // 3. Resposta HTTP 200 JSON
    return e.json(200, {
      totalProcessed: totalProcessed,
      totalUpdated: totalUpdated,
      totalSkipped: totalSkipped,
      totalFailed: totalFailed,
      errors: errors,
    })
  } catch (fatalErr) {
    console.error('[fix-nivel-n4-estruturais fatal error]', fatalErr)
    const fatalMsg =
      fatalErr && fatalErr.message
        ? fatalErr.message
        : typeof fatalErr === 'string'
          ? fatalErr
          : 'Erro interno inesperado'
    return e.json(500, {
      error:
        'Erro interno inesperado ao executar a correção de nível N4 de registros estruturais: ' +
        fatalMsg,
    })
  }
})
