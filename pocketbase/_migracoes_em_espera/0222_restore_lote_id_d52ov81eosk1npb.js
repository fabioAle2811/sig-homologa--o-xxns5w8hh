migrate(
  (app) => {
    try {
      const record = app.findRecordById('lancamentos', 'd52ov81eosk1npb')
      const currentLoteId = record.get('lote_id')
      if (!currentLoteId || String(currentLoteId).trim() === '') {
        record.set('lote_id', 'banco-vendas-spazio-2026-10-10')
        app.save(record)
      }
    } catch (err) {
      // Se o registro não for encontrado ou já tiver o valor, prossegue de forma idempotente
      console.log('Migration 0222: registro d52ov81eosk1npb não encontrado ou já atualizado:', err)
    }
  },
  (app) => {
    try {
      const record = app.findRecordById('lancamentos', 'd52ov81eosk1npb')
      if (record.get('lote_id') === 'banco-vendas-spazio-2026-10-10') {
        record.set('lote_id', null)
        app.save(record)
      }
    } catch (err) {
      // noop
    }
  },
)
