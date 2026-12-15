migrate(
  (app) => {
    const categoriasId = app.findCollectionByNameOrId('categorias').id

    const collection = new Collection({
      name: 'subgrupos',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'nome', type: 'text', required: true },
        {
          name: 'categoria',
          type: 'relation',
          required: true,
          collectionId: categoriasId,
          cascadeDelete: true,
          maxSelect: 1,
        },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('subgrupos')
      app.delete(collection)
    } catch (_) {}
  },
)
