migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('lancamentos')
    const skusCollection = app.findCollectionByNameOrId('skus')

    if (!collection.fields.getByName('sku')) {
      collection.fields.add(
        new RelationField({
          name: 'sku',
          collectionId: skusCollection.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(collection)
    }
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('lancamentos')
    const field = collection.fields.getByName('sku')
    if (field) {
      collection.fields.removeByName('sku')
      app.save(collection)
    }
  },
)
