/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // 1. natureza: Select, values Debito and Credito, required, default Debito
    if (!lancamentosCol.fields.getByName('natureza')) {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'natureza',
          required: true,
          values: ['Debito', 'Credito'],
          maxSelect: 1,
        }),
      )
    }

    app.save(lancamentosCol)
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      if (lancamentosCol.fields.getByName('natureza')) {
        lancamentosCol.fields.removeByName('natureza')
      }
      app.save(lancamentosCol)
    } catch (_) {}
  },
)
