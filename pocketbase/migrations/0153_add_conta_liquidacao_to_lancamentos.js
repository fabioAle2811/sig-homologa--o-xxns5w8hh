/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    const contasCol = app.findCollectionByNameOrId('contas_pagamento')

    if (!col.fields.getByName('conta_liquidacao')) {
      col.fields.add(
        new RelationField({
          name: 'conta_liquidacao',
          collectionId: contasCol.id,
          required: false,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (col.fields.getByName('conta_liquidacao')) {
        col.fields.removeByName('conta_liquidacao')
      }
      app.save(col)
    } catch (_) {}
  },
)
