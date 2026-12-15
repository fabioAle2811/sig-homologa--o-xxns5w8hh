migrate(
  (app) => {
    const contagensCol = app.findCollectionByNameOrId('contagens')

    const collection = new Collection({
      name: 'contagem_links',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'contagem',
          type: 'relation',
          required: true,
          collectionId: contagensCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'token',
          type: 'text',
          required: true,
        },
        {
          name: 'ativo',
          type: 'bool',
          required: false,
        },
        {
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        },
        {
          name: 'updated',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_contagem_links_token ON contagem_links (token)',
        'CREATE INDEX idx_contagem_links_contagem ON contagem_links (contagem)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('contagem_links')
      app.delete(collection)
    } catch (_) {}
  },
)
