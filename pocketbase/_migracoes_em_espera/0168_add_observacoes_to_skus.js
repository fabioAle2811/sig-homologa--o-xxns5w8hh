/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('skus')

    if (!col.fields.getByName('observacoes')) {
      col.fields.add(
        new TextField({
          name: 'observacoes',
          required: false,
          max: 150,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('skus')
      if (col.fields.getByName('observacoes')) {
        col.fields.removeByName('observacoes')
        app.save(col)
      }
    } catch (_) {}
  },
)
