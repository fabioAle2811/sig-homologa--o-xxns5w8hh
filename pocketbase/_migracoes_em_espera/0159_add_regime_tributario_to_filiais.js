/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('filiais')

    if (!col.fields.getByName('regime_tributario')) {
      col.fields.add(
        new SelectField({
          name: 'regime_tributario',
          required: false,
          values: ['Simples Nacional', 'Lucro Presumido', 'Lucro Real', 'MEI', 'Isento'],
          maxSelect: 1,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('filiais')
      if (col.fields.getByName('regime_tributario')) {
        col.fields.removeByName('regime_tributario')
      }
      app.save(col)
    } catch (_) {}
  },
)
