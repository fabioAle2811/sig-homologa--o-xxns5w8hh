/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // Corrige cache de modelos_importacao caso tenha sido degradado por reanalise com envelope vazio/zerado
    const corruptHashes = ['0650ba69956f223ee2b15dc7034434432eb0f9aafa9b8ad1d136ce74f5d0f4ec']

    for (let hIdx = 0; hIdx < corruptHashes.length; hIdx++) {
      const h = corruptHashes[hIdx]
      try {
        const records = app.findRecordsByFilter(
          'modelos_importacao',
          "hash_documento = '" + h.replace(/'/g, "\\'") + "'",
          '',
          1,
          0,
        )
        if (records && records.length > 0) {
          const rec = records[0]
          const env = rec.get('envelope_json')
          // Se o envelope atual tiver valor_total_nf zerado e descricao 'OUTRO'
          let isDegraded = false
          if (env && typeof env === 'object') {
            const vTotal = Number(env.valor_total_nf || 0)
            const it0 = Array.isArray(env.itens) && env.itens[0]
            if (
              vTotal === 0 &&
              (!env.emitente_nome || it0?.descricao === 'OUTRO' || it0?.descricao === 'CONSUMO')
            ) {
              isDegraded = true
            }
          }
          if (isDegraded) {
            // Deletar o registro de cache corrompido para que a reanalise use o fallback seguro
            app.delete(rec)
            console.log(
              '[migration 0155] Cache corrompido de modelos_importacao removido para hash:',
              h,
            )
          }
        }
      } catch (err) {
        console.warn('[migration 0155] Erro ao limpar cache corrompido:', err)
      }
    }
  },
  (app) => {},
)
