/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0173: Add motivo_rejeicao and lancamento_id fields to movimentacoes_caixa
 *
 * Requirements:
 * - motivo_rejeicao: Text, optional (required only at UI level when rejecting)
 * - lancamento_id: Text, optional (stores id of created financial lancamento upon approval)
 * - Preserve all existing fields, rules, relations and indexes intact.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('movimentacoes_caixa')

    if (!col.fields.getByName('motivo_rejeicao')) {
      col.fields.add(
        new TextField({
          name: 'motivo_rejeicao',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('lancamento_id')) {
      col.fields.add(
        new TextField({
          name: 'lancamento_id',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('movimentacoes_caixa')
      if (col.fields.getByName('motivo_rejeicao')) {
        col.fields.removeByName('motivo_rejeicao')
      }
      if (col.fields.getByName('lancamento_id')) {
        col.fields.removeByName('lancamento_id')
      }
      app.save(col)
    } catch (_) {}
  },
)
