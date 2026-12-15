/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    if (!col.fields.getByName('contato2')) {
      col.fields.add(
        new TextField({
          name: 'contato2',
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('fornecedores')
      if (col.fields.getByName('contato2')) {
        col.fields.removeByName('contato2')
        app.save(col)
      }
    } catch (_) {}
  },
)
