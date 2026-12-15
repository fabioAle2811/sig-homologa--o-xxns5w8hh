/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')

    if (!col.fields.getByName('data_competencia')) {
      col.fields.add(
        new DateField({
          name: 'data_competencia',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (col.fields.getByName('data_competencia')) {
        col.fields.removeByName('data_competencia')
      }
      app.save(col)
    } catch (_) {}
  },
)
