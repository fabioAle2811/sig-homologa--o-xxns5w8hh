/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0197: campo "hora" na coleção vendas (hora do REGISTRO do pedido).
 *
 * A 0196 foi marcada como aplicada na 0.0.850 com guarda que fazia return
 * incondicional (try/getByName/return — sem throw o return sempre roda) e
 * nunca adicionou o campo. Migração aplicada não re-executa → esta 0197
 * adiciona de fato, com o padrão EXATO da 0191 (guarda por falsy).
 *
 * Fonte: rel 58 (coluna "emis" = emissão hh:mm do pagamento) na captura;
 * rel 117 (horaPag) como evidência de conferência; iFood = hora do pedido no APP.
 * Text "HH:MM". Histórico nasce vazio; backfill do rel 117 (cron 06:00).
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    if (!col.fields.getByName('hora')) {
      col.fields.add(
        new TextField({
          name: 'hora',
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('vendas')
      const f = col.fields.getByName('hora')
      if (f) {
        col.fields.remove(f)
        app.save(col)
      }
    } catch (_) {}
  },
)
