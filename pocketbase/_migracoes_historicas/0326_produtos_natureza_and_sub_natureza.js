/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('produtos')

    const naturezasCollection = app.findCollectionByNameOrId('naturezas')
    const subNaturezasCollection = app.findCollectionByNameOrId('sub_naturezas')

    if (!collection.fields.getByName('natureza')) {
      collection.fields.add(
        new RelationField({
          name: 'natureza',
          required: false,
          collectionId: naturezasCollection.id,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }

    if (!collection.fields.getByName('sub_natureza')) {
      collection.fields.add(
        new RelationField({
          name: 'sub_natureza',
          required: false,
          collectionId: subNaturezasCollection.id,
          cascadeDelete: false,
          maxSelect: 1,
        }),
      )
    }

    // Create index idx_produtos_natureza over natureza if it does not already exist
    const existingIndexes = collection.indexes || []
    const hasIndex = existingIndexes.some((idx) => idx.includes('idx_produtos_natureza'))
    if (!hasIndex) {
      existingIndexes.push('CREATE INDEX `idx_produtos_natureza` ON `produtos` (`natureza`)')
      collection.indexes = existingIndexes
    }

    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('produtos')

    const naturezaField = collection.fields.getByName('natureza')
    if (naturezaField) {
      collection.fields.removeById(naturezaField.id)
    }

    const subNaturezaField = collection.fields.getByName('sub_natureza')
    if (subNaturezaField) {
      collection.fields.removeById(subNaturezaField.id)
    }

    collection.indexes = (collection.indexes || []).filter(
      (idx) => !idx.includes('idx_produtos_natureza'),
    )

    app.save(collection)
  },
)
