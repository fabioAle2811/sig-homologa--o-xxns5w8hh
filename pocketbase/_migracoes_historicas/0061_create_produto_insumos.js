migrate(
  (app) => {
    const produtosCol = app.findCollectionByNameOrId('produtos')
    const skusCol = app.findCollectionByNameOrId('skus')

    const collection = new Collection({
      name: 'produto_insumos',
      type: 'base',
      listRule:
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || produto_id.filial_id.nome = @request.auth.filial)",
      viewRule:
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || produto_id.filial_id.nome = @request.auth.filial)",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'Gestor')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'Gestor')",
      deleteRule: "@request.auth.id != '' && @request.auth.role = 'Admin'",
      fields: [
        {
          name: 'produto_id',
          type: 'relation',
          required: true,
          collectionId: produtosCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'item_tipo',
          type: 'select',
          required: true,
          values: ['sku', 'produto'],
          maxSelect: 1,
        },
        {
          name: 'sku_id',
          type: 'relation',
          required: false,
          collectionId: skusCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'produto_componente_id',
          type: 'relation',
          required: false,
          collectionId: produtosCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'quantidade',
          type: 'number',
          required: true,
        },
        {
          name: 'unidade',
          type: 'text',
          required: false,
          max: 20,
        },
        {
          name: 'ordem',
          type: 'number',
          required: false,
        },
        {
          name: 'observacao',
          type: 'text',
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
        'CREATE INDEX idx_produto_insumos_produto_id ON produto_insumos (produto_id)',
        'CREATE INDEX idx_produto_insumos_sku_id ON produto_insumos (sku_id)',
        'CREATE INDEX idx_produto_insumos_produto_componente_id ON produto_insumos (produto_componente_id)',
        'CREATE INDEX idx_produto_insumos_item_tipo ON produto_insumos (item_tipo)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('produto_insumos')
      app.delete(collection)
    } catch (_) {}
  },
)
