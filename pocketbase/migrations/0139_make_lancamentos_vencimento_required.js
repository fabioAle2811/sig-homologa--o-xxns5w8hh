/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0139: Torna o campo `vencimento` obrigatório (required: true)
 * na coleção `lancamentos`.
 *
 * Conforme especificação:
 * - Apenas altera o schema da coleção marcando required: true no campo `vencimento`.
 * - NÃO preenche nem altera os dados existentes dos registros antigos.
 * - Idempotente na aplicação e reversão.
 */
migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
    const vencField = lancamentosCol.fields.getByName('vencimento')
    if (vencField) {
      vencField.required = true
      app.save(lancamentosCol)
    }
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      const vencField = lancamentosCol.fields.getByName('vencimento')
      if (vencField) {
        vencField.required = false
        app.save(lancamentosCol)
      }
    } catch (_) {}
  },
)
