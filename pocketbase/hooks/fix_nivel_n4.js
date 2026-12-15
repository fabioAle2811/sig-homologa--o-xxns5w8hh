// Server-side route: GET /backend/v1/fix-nivel-n4
// Endpoint de correção one-time: define nivel = 4 para todos os registros em "plano_contas_itens"
// que possuem origem_tipo igual a "produto" ou "insumo" e que estavam com nivel diferente de 4.
// Idempotente: acionado manualmente via HTTP GET.

routerAdd('GET', '/backend/v1/fix-nivel-n4', (e) => {
  try {
    let totalProcessed = 0
    let totalUpdated = 0
    let totalSkipped = 0
    let totalFailed = 0
    const errors = []

    const perPage = 500
    let page = 1

    // Buscar registros onde origem_tipo é não-vazio (origem_tipo != '' && origem_tipo != null)
    // paginando com perPage 500 até retornar menos de 500.
    // Ordenação consistente por id para estabilidade na paginação.
    while (true) {
      let batch = []
      try {
        batch = $app.findRecordsByFilter(
          'plano_contas_itens',
          "origem_tipo != '' && origem_tipo != null",
          'id',
          perPage,
          (page - 1) * perPage,
        )
      } catch (errBatch) {
        console.error(
          '[fix-nivel-n4] Erro ao buscar lote de registros (pagina ' + page + '):',
          errBatch,
        )
        const batchErrMsg =
          errBatch && errBatch.message
            ? errBatch.message
            : typeof errBatch === 'string'
              ? errBatch
              : 'Erro ao buscar lote'
        errors.push('Página ' + page + ': ' + batchErrMsg)
        break
      }

      if (!batch || batch.length === 0) {
        break
      }

      for (let i = 0; i < batch.length; i++) {
        const record = batch[i]
        const recId = record.id
        const origemTipo = record.getString('origem_tipo') || ''
        const nivelAtual = Number(record.get('nivel'))

        // Considerar registros que tenham origem_tipo igual a "produto" ou "insumo"
        if (origemTipo !== 'produto' && origemTipo !== 'insumo') {
          continue
        }

        totalProcessed++

        if (nivelAtual === 4) {
          totalSkipped++
          continue
        }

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
            '[fix-nivel-n4] Falha ao atualizar nivel do registro id=' + recId + ':',
            updateErr,
          )
          errors.push('Registro ' + recId + ': ' + errMsg)
        }
      }

      if (batch.length < perPage) {
        break
      }
      page++
    }

    return e.json(200, {
      totalProcessed: totalProcessed,
      totalUpdated: totalUpdated,
      totalSkipped: totalSkipped,
      totalFailed: totalFailed,
      errors: errors,
    })
  } catch (fatalErr) {
    console.error('[fix-nivel-n4 fatal error]', fatalErr)
    return e.json(500, {
      error: 'Erro interno inesperado ao executar a correção de nível N4.',
    })
  }
})
