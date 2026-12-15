/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    if (!lancamentosCol.fields.getByName('chave_acesso')) {
      lancamentosCol.fields.add(
        new TextField({
          name: 'chave_acesso',
          required: false,
          max: 44,
        }),
      )
      app.save(lancamentosCol)
    }
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      if (lancamentosCol.fields.getByName('chave_acesso')) {
        lancamentosCol.fields.removeByName('chave_acesso')
        app.save(lancamentosCol)
      }
    } catch (_) {}
  },
)
