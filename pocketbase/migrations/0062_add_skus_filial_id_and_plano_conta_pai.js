migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
    const skusCol = app.findCollectionByNameOrId('skus')

    if (!skusCol.fields.getByName('filial_id')) {
      skusCol.fields.add(
        new RelationField({
          name: 'filial_id',
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
    }

    if (!skusCol.fields.getByName('plano_conta_pai')) {
      skusCol.fields.add(
        new RelationField({
          name: 'plano_conta_pai',
          collectionId: planoContasCol.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
    }

    skusCol.addIndex('idx_skus_filial_id', false, 'filial_id', '')
    skusCol.addIndex('idx_skus_plano_conta_pai', false, 'plano_conta_pai', '')

    app.save(skusCol)
  },
  (app) => {
    try {
      const skusCol = app.findCollectionByNameOrId('skus')
      if (skusCol.fields.getByName('filial_id')) {
        skusCol.fields.removeByName('filial_id')
      }
      if (skusCol.fields.getByName('plano_conta_pai')) {
        skusCol.fields.removeByName('plano_conta_pai')
      }
      try {
        skusCol.removeIndex('idx_skus_filial_id')
      } catch (_) {}
      try {
        skusCol.removeIndex('idx_skus_plano_conta_pai')
      } catch (_) {}
      app.save(skusCol)
    } catch (_) {}
  },
)
