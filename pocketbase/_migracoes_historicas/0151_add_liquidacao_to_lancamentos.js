/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')

    if (!col.fields.getByName('liquidado')) {
      col.fields.add(
        new BoolField({
          name: 'liquidado',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('data_liquidacao')) {
      col.fields.add(
        new DateField({
          name: 'data_liquidacao',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (col.fields.getByName('liquidado')) {
        col.fields.removeByName('liquidado')
      }
      if (col.fields.getByName('data_liquidacao')) {
        col.fields.removeByName('data_liquidacao')
      }
      app.save(col)
    } catch (_) {}
  },
)
