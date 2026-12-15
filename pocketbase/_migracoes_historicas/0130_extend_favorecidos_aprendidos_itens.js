/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('favorecidos_aprendidos')

    if (!col.fields.getByName('conta_id')) {
      col.fields.add(
        new TextField({
          name: 'conta_id',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('conta_nome')) {
      col.fields.add(
        new TextField({
          name: 'conta_nome',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('unidade_medida')) {
      col.fields.add(
        new TextField({
          name: 'unidade_medida',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('favorecidos_aprendidos')
      const fieldsToRemove = ['conta_id', 'conta_nome', 'unidade_medida']
      for (const field of fieldsToRemove) {
        if (col.fields.getByName(field)) {
          col.fields.removeByName(field)
        }
      }
      app.save(col)
    } catch (_) {}
  },
)
