/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('depara_itens')

    if (!col.fields.getByName('conta')) {
      col.fields.add(
        new TextField({
          name: 'conta',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('depara_itens')
      if (col.fields.getByName('conta')) {
        col.fields.removeByName('conta')
        app.save(col)
      }
    } catch (_) {}
  },
)
