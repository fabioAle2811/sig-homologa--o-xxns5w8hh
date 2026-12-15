/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0211: ifood_fin_events — created_at_event/payment_date date→text.
 *
 * O pull real mostrou 28/28 upserts falhando: campos DATE do PocketBase são
 * rígidos (RFC3339 estrito) e a API iFood manda timestamps com offset.
 * Sem registros na coleção (0 criados) — troca é segura.
 *
 * PADRÃO PROVADO p/ fields.add em coleção EXISTENTE (mig 0208): CONSTRUTOR
 * (new TextField) — objeto plano aqui falha ("could not convert [object
 * Object] to core.Field").
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')
    for (const nome of ['created_at_event', 'payment_date']) {
      try {
        col.fields.removeByName(nome)
      } catch (_) {}
    }
    col.fields.add(new TextField({ name: 'created_at_event', max: 40 }))
    col.fields.add(new TextField({ name: 'payment_date', max: 40 }))
    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')
    for (const nome of ['created_at_event', 'payment_date']) {
      try {
        col.fields.removeByName(nome)
      } catch (_) {}
    }
    col.fields.add(new DateField({ name: 'created_at_event' }))
    col.fields.add(new DateField({ name: 'payment_date' }))
    app.save(col)
  },
)
