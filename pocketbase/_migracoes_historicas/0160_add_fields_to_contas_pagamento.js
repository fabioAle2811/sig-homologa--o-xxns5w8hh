/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('contas_pagamento')

    if (!col.fields.getByName('digito')) {
      col.fields.add(
        new TextField({
          name: 'digito',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('titular')) {
      col.fields.add(
        new TextField({
          name: 'titular',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('chaves_pix')) {
      col.fields.add(
        new JSONField({
          name: 'chaves_pix',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('integracao_bancaria')) {
      col.fields.add(
        new SelectField({
          name: 'integracao_bancaria',
          required: false,
          values: ['Nenhuma', 'F360', 'Mogo'],
          maxSelect: 1,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('contas_pagamento')
      const fieldsToRemove = ['digito', 'titular', 'chaves_pix', 'integracao_bancaria']
      for (const f of fieldsToRemove) {
        if (col.fields.getByName(f)) {
          col.fields.removeByName(f)
        }
      }
      app.save(col)
    } catch (_) {}
  },
)
