/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const conferentesCol = app.findCollectionByNameOrId('conferentes')
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')

    if (!conferentesCol.fields.getByName('fornecedor_id')) {
      conferentesCol.fields.add(
        new RelationField({
          name: 'fornecedor_id',
          collectionId: fornecedoresCol.id,
          required: false,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
      app.save(conferentesCol)
    }
  },
  (app) => {
    try {
      const conferentesCol = app.findCollectionByNameOrId('conferentes')
      if (conferentesCol.fields.getByName('fornecedor_id')) {
        conferentesCol.fields.removeByName('fornecedor_id')
        app.save(conferentesCol)
      }
    } catch (_) {}
  },
)
