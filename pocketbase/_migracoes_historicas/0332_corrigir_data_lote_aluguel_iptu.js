/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('lancamentos')

    const ids = [
      // Linha Aluguel (R$ 5.132,40 cada)
      'mci4c50li0ycbag',
      'zgq4jo9c6nsyob5',
      'vtg32y1kbvv6esn',
      '1slprfuomtydoot',
      'vjr6bhgwmth6t9d',
      'q40d8b2xm6hy8j4',
      'zs5nqh9ks41ybyk',
      'dgleuha8f2u2971',
      'cr3mgof8r534u43',
      'xidr2pjbbsx951p',
      '6k4v8whohu1bswd',
      '3f2afd7x00pip5t',
      // Linha IPTU (R$ 319,60 cada)
      'ciwm0txlx8kjiim',
      'p7n96jdwir1hy6x',
      'jx44dxkd7vt4ume',
      'eqrl7io9j3ki3j0',
      '9nl6i1no16uxbur',
      '86xtvgoyw1d0l9x',
      '5pgpfcdeu2vygf1',
      'niy10md10bd1wjn',
      'zxwc5pejm9t0cw8',
      'e994lzgv7sk6kqk',
      'wank7ap48qgszah',
      '3d7wsd2y1gxku48',
    ]

    const targetDate = '2026-10-10 00:00:00.000Z'

    let updatedCount = 0
    let skippedCount = 0
    let missingCount = 0

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      try {
        const record = app.findRecordById(collection, id)
        const currentVal = record.getString('data')

        // Idempotência: pula se já estiver na data alvo
        if (currentVal.indexOf('2026-10-10') === 0) {
          skippedCount++
          continue
        }

        record.set('data', targetDate)
        app.save(record)
        updatedCount++
      } catch (e) {
        // Se um registro não for encontrado ou falhar individualmente, não quebra a migration
        missingCount++
        console.log('[0332_corrigir_data_lote_aluguel_iptu] registro id=' + id + ' erro: ' + e)
      }
    }

    console.log(
      '[0332_corrigir_data_lote_aluguel_iptu] Concluído: atualizados=' +
        updatedCount +
        ', ignorados=' +
        skippedCount +
        ', faltantes=' +
        missingCount,
    )
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('lancamentos')

    const ids = [
      'mci4c50li0ycbag',
      'zgq4jo9c6nsyob5',
      'vtg32y1kbvv6esn',
      '1slprfuomtydoot',
      'vjr6bhgwmth6t9d',
      'q40d8b2xm6hy8j4',
      'zs5nqh9ks41ybyk',
      'dgleuha8f2u2971',
      'cr3mgof8r534u43',
      'xidr2pjbbsx951p',
      '6k4v8whohu1bswd',
      '3f2afd7x00pip5t',
      'ciwm0txlx8kjiim',
      'p7n96jdwir1hy6x',
      'jx44dxkd7vt4ume',
      'eqrl7io9j3ki3j0',
      '9nl6i1no16uxbur',
      '86xtvgoyw1d0l9x',
      '5pgpfcdeu2vygf1',
      'niy10md10bd1wjn',
      'zxwc5pejm9t0cw8',
      'e994lzgv7sk6kqk',
      'wank7ap48qgszah',
      '3d7wsd2y1gxku48',
    ]

    const rollbackDate = '2026-01-10 00:00:00.000Z'

    for (let i = 0; i < ids.length; i++) {
      const id = ids[i]
      try {
        const record = app.findRecordById(collection, id)
        record.set('data', rollbackDate)
        app.save(record)
      } catch (e) {
        // Ignora erro no rollback
      }
    }
  },
)
