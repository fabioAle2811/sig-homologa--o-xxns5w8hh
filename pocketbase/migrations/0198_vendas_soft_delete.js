/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0198: soft delete na coleção vendas.
 *
 * ativo (bool, default true) + motivo_exclusao (text).
 * Regra de conduta: NADA apaga venda — inativa com motivo (cancelamento
 * julgado pela IA, erro de captura etc). O gate humano reativa na tela.
 * Histórico nasce ativo=true (default do campo cobre registros antigos).
 * Padrão de guarda 0191: getByName retorna null (falsy), não lança.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    let mudou = false
    if (!col.fields.getByName('ativo')) {
      col.fields.add(
        new BoolField({
          name: 'ativo',
          required: false,
        }),
      )
      mudou = true
    }
    if (!col.fields.getByName('motivo_exclusao')) {
      col.fields.add(
        new TextField({
          name: 'motivo_exclusao',
          required: false,
        }),
      )
      mudou = true
    }
    if (mudou) app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('vendas')
      let mudou = false
      const f1 = col.fields.getByName('motivo_exclusao')
      if (f1) {
        col.fields.remove(f1)
        mudou = true
      }
      const f2 = col.fields.getByName('ativo')
      if (f2) {
        col.fields.remove(f2)
        mudou = true
      }
      if (mudou) app.save(col)
    } catch (_) {}
  },
)
