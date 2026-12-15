/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
    const existingField = fornecedoresCol.fields.getByName('documento_padrao')

    if (existingField && existingField.type !== 'text') {
      fornecedoresCol.fields.removeByName('documento_padrao')
      fornecedoresCol.fields.add(
        new TextField({
          name: 'documento_padrao',
          required: false,
        }),
      )
      app.save(fornecedoresCol)
    }
  },
  (app) => {
    try {
      const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
      if (fornecedoresCol.fields.getByName('documento_padrao')) {
        fornecedoresCol.fields.removeByName('documento_padrao')
      }
      fornecedoresCol.fields.add(
        new SelectField({
          name: 'documento_padrao',
          values: ['Nota Fiscal', 'Recibo', 'RPA', 'Fatura', 'Holerite'],
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(fornecedoresCol)
    } catch (_) {}
  },
)
