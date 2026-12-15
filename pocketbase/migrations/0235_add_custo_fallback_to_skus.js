migrate(
  (app) => {
    const skus = app.findCollectionByNameOrId('skus')
    if (!skus.fields.getByName('custo_fallback')) {
      skus.fields.add(
        new BoolField({
          name: 'custo_fallback',
          required: false,
        }),
      )
      app.save(skus)
    }
  },
  (app) => {
    const skus = app.findCollectionByNameOrId('skus')
    const field = skus.fields.getByName('custo_fallback')
    if (field) {
      skus.fields.removeByName('custo_fallback')
      app.save(skus)
    }
  },
)
