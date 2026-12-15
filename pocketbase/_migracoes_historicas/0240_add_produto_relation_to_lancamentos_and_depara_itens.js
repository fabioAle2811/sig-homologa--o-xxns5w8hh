migrate(
  (app) => {
    const lancamentosCollection = app.findCollectionByNameOrId('lancamentos')
    const deparaItensCollection = app.findCollectionByNameOrId('depara_itens')
    const produtosCollection = app.findCollectionByNameOrId('produtos')

    // 1. Campo 'produto' na coleção 'lancamentos'
    if (!lancamentosCollection.fields.getByName('produto')) {
      lancamentosCollection.fields.add(
        new RelationField({
          name: 'produto',
          collectionId: produtosCollection.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(lancamentosCollection)
    }

    // 2. Campo 'produto' na coleção 'depara_itens'
    if (!deparaItensCollection.fields.getByName('produto')) {
      deparaItensCollection.fields.add(
        new RelationField({
          name: 'produto',
          collectionId: produtosCollection.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(deparaItensCollection)
    }
  },
  (app) => {
    const lancamentosCollection = app.findCollectionByNameOrId('lancamentos')
    const deparaItensCollection = app.findCollectionByNameOrId('depara_itens')

    const fieldLanc = lancamentosCollection.fields.getByName('produto')
    if (fieldLanc) {
      lancamentosCollection.fields.removeByName('produto')
      app.save(lancamentosCollection)
    }

    const fieldDepara = deparaItensCollection.fields.getByName('produto')
    if (fieldDepara) {
      deparaItensCollection.fields.removeByName('produto')
      app.save(deparaItensCollection)
    }
  },
)
