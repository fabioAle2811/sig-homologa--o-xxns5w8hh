/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0196: campo "hora" na coleção vendas (hora do REGISTRO do pedido).
 *
 * Fonte: rel 58 (coluna "emis" = emissão hh:mm do pagamento) na captura;
 * rel 117 (horaPag) como evidência de conferência; iFood = hora do pedido no APP.
 * Serve pra conferência no site do iFood e cruzamento com relatórios.
 *
 * Text "HH:MM". Histórico nasce vazio; backfill do rel 117 (cron 06:00).
 * PADRÃO 0191: fields.getByName retorna NULL quando não existe (não lança) —
 * guarda por falsy, nunca por try/catch.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    if (col.fields.getByName('hora')) return // já existe
    col.fields.add(
      new TextField({
        name: 'hora',
        required: false,
      }),
    )
    app.save(col)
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
