/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')

    if (!filiaisCol.fields.getByName('conta_padrao')) {
      filiaisCol.fields.add(
        new RelationField({
          name: 'conta_padrao',
          collectionId: contasPagamentoCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
      app.save(filiaisCol)
    }
  },
  (app) => {
    try {
      const filiaisCol = app.findCollectionByNameOrId('filiais')
      if (filiaisCol.fields.getByName('conta_padrao')) {
        filiaisCol.fields.removeByName('conta_padrao')
        app.save(filiaisCol)
      }
    } catch (_) {}
  },
)
