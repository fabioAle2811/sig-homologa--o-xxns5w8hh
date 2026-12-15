// pocketbase/migrations/0248_backfill_data_competencia_geral.js
migrate(
  (app) => {
    try {
      console.log('Migration 0248: Iniciando backfill de data_competencia em lancamentos vazios...')

      let totalAtualizados = 0
      let hasMore = true
      const batchSize = 500

      while (hasMore) {
        // Seleciona registros com data_competencia vazio ou nulo
        const records = app.findRecordsByFilter(
          'lancamentos',
          'data_competencia = "" || data_competencia = null',
          '',
          batchSize,
          0,
        )

        if (!records || records.length === 0) {
          hasMore = false
          break
        }

        let updatedInThisBatch = 0

        for (let i = 0; i < records.length; i++) {
          const rec = records[i]
          const dataCabecalho = rec.get('data')
          const vencimento = rec.get('vencimento')

          // Regra 4: gravar data_competencia = campo data (Data do Cabeçalho); fallback vencimento quando data não existir.
          const competencia = dataCabecalho || vencimento

          if (competencia) {
            rec.set('data_competencia', competencia)
            app.save(rec)
            totalAtualizados++
            updatedInThisBatch++
          }
        }

        // Se o batch retornou menos que batchSize ou nenhum registro pôde ser atualizado, evita loop infinito
        if (records.length < batchSize || updatedInThisBatch === 0) {
          hasMore = false
        }
      }

      console.log('Migration 0248 concluída. Total de lançamentos atualizados:', totalAtualizados)
    } catch (err) {
      console.log('Migration 0248 erro:', err)
      throw err
    }
  },
  (app) => {
    // Revert opcional / no-op para migrações de backfill de dados históricos
    console.log('Migration 0248 down: no-op')
  },
)
