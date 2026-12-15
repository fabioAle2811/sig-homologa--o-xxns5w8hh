/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('movimentos_extrato')

    if (!col.fields.getByName('conciliado_via')) {
      col.fields.add(
        new SelectField({
          name: 'conciliado_via',
          required: false,
          values: ['auto', 'manual'],
          maxSelect: 1,
        }),
      )
    }

    if (!col.fields.getByName('conciliado_por')) {
      col.fields.add(
        new TextField({
          name: 'conciliado_por',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('movimentos_extrato')
      if (col.fields.getByName('conciliado_via')) {
        col.fields.removeByName('conciliado_via')
      }
      if (col.fields.getByName('conciliado_por')) {
        col.fields.removeByName('conciliado_por')
      }
      app.save(col)
    } catch (_) {}
  },
)
