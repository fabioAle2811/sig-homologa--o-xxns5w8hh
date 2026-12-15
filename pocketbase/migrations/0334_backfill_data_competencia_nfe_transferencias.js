/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // Backfill idempotente de data_competencia em lancamentos:
    // Cerca 1 (Fence 1): NF-e de importação automática
    //   Filtro: origem_importacao = 'importacao-automatica-nfe' && (data_competencia = '' || data_competencia = null) && editado != true
    //   Ação: data_competencia = data
    //
    // Cerca 2 (Fence 2): Transferências
    //   Filtro: transferencia_id != '' && (data_competencia = '' || data_competencia = null) && editado != true
    //   Ação: data_competencia = data
    //
    // Fora de ambas as cercas:
    //   Contagem e identificação de registros com data_competencia vazia/nula que não pertencem à Cerca 1 nem à Cerca 2.
    //   Nenhum registro fora das cercas é alterado.

    console.log('[0334_backfill_data_competencia] Iniciando execução da migration...')

    // --- CERCA 1: NF-e importacao-automatica-nfe ---
    const filterCerca1 =
      'origem_importacao = "importacao-automatica-nfe" && (data_competencia = "" || data_competencia = null) && editado != true'
    const recordsCerca1 = app.findRecordsByFilter('lancamentos', filterCerca1, '', 500, 0) || []
    let atualizadosCerca1 = 0

    for (let i = 0; i < recordsCerca1.length; i++) {
      const rec = recordsCerca1[i]
      const dataHeader = rec.getString('data')

      if (!dataHeader) {
        console.log(
          '[0334_backfill_data_competencia] Cerca 1: registro sem data ignorado: id=' + rec.id,
        )
        continue
      }

      rec.set('data_competencia', dataHeader)
      app.save(rec)
      atualizadosCerca1++
      console.log(
        '[0334_backfill_data_competencia] Cerca 1 atualizado: id=' +
          rec.id +
          ', doc=' +
          rec.getString('documento') +
          ', comp=' +
          dataHeader,
      )
    }

    console.log(
      '[0334_backfill_data_competencia] Cerca 1 concluída: lidos=' +
        recordsCerca1.length +
        ', atualizados=' +
        atualizadosCerca1,
    )

    // --- CERCA 2: Transferências ---
    const filterCerca2 =
      'transferencia_id != "" && (data_competencia = "" || data_competencia = null) && editado != true'
    const recordsCerca2 = app.findRecordsByFilter('lancamentos', filterCerca2, '', 500, 0) || []
    let atualizadosCerca2 = 0

    for (let i = 0; i < recordsCerca2.length; i++) {
      const rec = recordsCerca2[i]
      const dataHeader = rec.getString('data')

      if (!dataHeader) {
        console.log(
          '[0334_backfill_data_competencia] Cerca 2: registro sem data ignorado: id=' + rec.id,
        )
        continue
      }

      rec.set('data_competencia', dataHeader)
      app.save(rec)
      atualizadosCerca2++
      console.log(
        '[0334_backfill_data_competencia] Cerca 2 atualizado: id=' +
          rec.id +
          ', transf_id=' +
          rec.getString('transferencia_id') +
          ', comp=' +
          dataHeader,
      )
    }

    console.log(
      '[0334_backfill_data_competencia] Cerca 2 concluída: lidos=' +
        recordsCerca2.length +
        ', atualizados=' +
        atualizadosCerca2,
    )

    // --- FORA DE AMBAS AS CERCAS ---
    // Buscar todos com data_competencia vazia ou nula e classificar em memória
    // para evitar limitações de sintaxe de negação em filtros compostos do PocketBase.
    const allEmptyComp =
      app.findRecordsByFilter(
        'lancamentos',
        'data_competencia = "" || data_competencia = null',
        '',
        500,
        0,
      ) || []

    const foraCercasIds = []

    for (let i = 0; i < allEmptyComp.length; i++) {
      const rec = allEmptyComp[i]
      const origem = rec.getString('origem_importacao')
      const transfId = rec.getString('transferencia_id')
      const editado = rec.getBool('editado')

      const isCerca1 = origem === 'importacao-automatica-nfe' && !editado
      const isCerca2 = transfId !== '' && !editado

      if (!isCerca1 && !isCerca2) {
        foraCercasIds.push(rec.id)
      }
    }

    const totalFora = foraCercasIds.length
    const exemplosFora = foraCercasIds.slice(0, 5)

    console.log(
      '[0334_backfill_data_competencia] Fora de ambas as cercas: total=' +
        totalFora +
        ', exemplos=[' +
        exemplosFora.join(', ') +
        '] (nenhum modificado)',
    )
  },
  (app) => {
    // Reversão no-op para preservar idempotência e integridade
    console.log('[0334_backfill_data_competencia] Reversão executada (no-op)')
  },
)
