/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('filiais')

    if (!col.fields.getByName('participacao_societaria')) {
      col.fields.add(
        new JSONField({
          name: 'participacao_societaria',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('filiais')
      if (col.fields.getByName('participacao_societaria')) {
        col.fields.removeByName('participacao_societaria')
        app.save(col)
      }
    } catch (_) {}
  },
)
