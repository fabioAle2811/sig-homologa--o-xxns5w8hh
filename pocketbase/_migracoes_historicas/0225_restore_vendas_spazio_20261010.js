migrate(
  (app) => {
    // 1. Resolver conta de liquidação "Santander"
    let contaLiquidacaoId = ''
    try {
      const contaRecord = app.findFirstRecordByFilter('contas_pagamento', "nome ~ 'Santander'")
      if (contaRecord) {
        contaLiquidacaoId = contaRecord.id
      }
    } catch (err) {
      throw new Error(
        'Migracao 0225 abortada: Nenhuma conta contendo "Santander" encontrada em contas_pagamento (' +
          err +
          ')',
      )
    }

    if (!contaLiquidacaoId) {
      throw new Error('Migracao 0225 abortada: Conta Santander nao encontrada em contas_pagamento.')
    }

    // 2. Localizar registros com os critérios exatos
    // Idempotência: caso já tenham sido migrados para o lote, filtramos apenas lote_id vazio ou nulo
    const filter =
      "created >= '2026-10-13 22:39:20' && " +
      "created <= '2026-10-13 22:39:26' && " +
      "conta_pagamento = 'dfyiv842aljq1ug' && " +
      "vencimento >= '2026-10-13 00:00:00' && " +
      "vencimento <= '2026-10-13 23:59:59' && " +
      'liquidado = false && ' +
      "(lote_id = '' || lote_id = null)"

    const records = app.findRecordsByFilter('lancamentos', filter, '', 50)

    // Se todos os 13 já tiverem sido atualizados anteriormente (ex: reexecução pontual)
    if (records.length === 0) {
      // Verificar se já estão restaurados
      const alreadyRestoredFilter =
        "created >= '2026-10-13 22:39:20' && " +
        "created <= '2026-10-13 22:39:26' && " +
        "lote_id = 'banco-vendas-spazio-2026-10-10' && " +
        "liquidacao_id = 'liq_bvs102026pix001'"
      const alreadyRestored = app.findRecordsByFilter('lancamentos', alreadyRestoredFilter, '', 50)
      if (alreadyRestored.length === 13) {
        console.log('Migracao 0225: Os 13 registros ja foram restaurados previamente.')
        return
      }
    }

    if (records.length !== 13) {
      const foundIds = records.map((r) => r.id).join(', ')
      throw new Error(
        'Migracao 0225 abortada: contagem de registros esperada era 13, mas foram encontrados ' +
          records.length +
          '. IDs encontrados: [' +
          foundIds +
          ']',
      )
    }

    const expectedIds = [
      '6610xlo562qxzqv',
      '7nvao1wd4zm8wyf',
      '0sormxhin99upef',
      '1fxefn5tyhmesc5',
      '4v9la8posqtckg5',
      'qektvl547je7v02',
      'gldpvvafwx5kpsw',
      'thvd7adzn1azrtj',
      'cki1hwyr8xv699m',
      's1y1c2eaem9hwqe',
      'f9nqnbsyczakdgv',
      'u4bw3finr5rwr7i',
      'jo80pk5j8japybq',
    ]

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      if (expectedIds.indexOf(rec.id) === -1) {
        throw new Error('Migracao 0225 abortada: registro inesperado encontrado ' + rec.id)
      }
    }

    // 3. Atualizar cada registro
    const targetLoteId = 'banco-vendas-spazio-2026-10-10'
    const targetLiquidacaoId = 'liq_bvs102026pix001'
    const targetDataLiquidacao = '2026-10-13 00:00:00.000Z'

    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      const valor = rec.get('valor') || 0

      rec.set('lote_id', targetLoteId)
      rec.set('liquidado', true)
      rec.set('data_liquidacao', targetDataLiquidacao)
      rec.set('conta_liquidacao', contaLiquidacaoId)
      rec.set('liquidacao_id', targetLiquidacaoId)
      rec.set('valor_liquidacao', valor)

      app.save(rec)
    }

    console.log(
      'Migracao 0225 concluida com sucesso. 13 registros restaurados para o lote ' + targetLoteId,
    )
  },
  (app) => {
    // Reversão: desfaz liquidação e lote dos 13 registros identificados
    const targetIds = [
      '6610xlo562qxzqv',
      '7nvao1wd4zm8wyf',
      '0sormxhin99upef',
      '1fxefn5tyhmesc5',
      '4v9la8posqtckg5',
      'qektvl547je7v02',
      'gldpvvafwx5kpsw',
      'thvd7adzn1azrtj',
      'cki1hwyr8xv699m',
      's1y1c2eaem9hwqe',
      'f9nqnbsyczakdgv',
      'u4bw3finr5rwr7i',
      'jo80pk5j8japybq',
    ]

    for (let i = 0; i < targetIds.length; i++) {
      const id = targetIds[i]
      try {
        const rec = app.findRecordById('lancamentos', id)
        if (
          rec &&
          rec.get('liquidacao_id') === 'liq_bvs102026pix001' &&
          rec.get('lote_id') === 'banco-vendas-spazio-2026-10-10'
        ) {
          rec.set('lote_id', null)
          rec.set('liquidado', false)
          rec.set('data_liquidacao', null)
          rec.set('conta_liquidacao', null)
          rec.set('liquidacao_id', '')
          rec.set('valor_liquidacao', 0)
          app.save(rec)
        }
      } catch (err) {
        console.log('Erro ao reverter registro ' + id + ':', err)
      }
    }
  },
)
