migrate(
  (app) => {
    // 1. Adicionar campos estoque_atual e estoque_minimo em produtos
    const produtosCol = app.findCollectionByNameOrId('produtos')
    produtosCol.fields.add(
      new NumberField({
        name: 'estoque_atual',
        required: false,
      }),
    )
    produtosCol.fields.add(
      new NumberField({
        name: 'estoque_minimo',
        required: false,
      }),
    )
    app.save(produtosCol)

    // 2. Criar coleção movimentacoes_estoque
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const skusCol = app.findCollectionByNameOrId('skus')

    const movCol = new Collection({
      name: 'movimentacoes_estoque',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'item_tipo',
          type: 'select',
          required: true,
          values: ['sku', 'produto'],
          maxSelect: 1,
        },
        {
          name: 'item_sku',
          type: 'relation',
          required: false,
          collectionId: skusCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'item_produto',
          type: 'relation',
          required: false,
          collectionId: produtosCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['entrada', 'baixa', 'estorno', 'ajuste'],
          maxSelect: 1,
        },
        {
          name: 'quantidade',
          type: 'number',
          required: true,
        },
        {
          name: 'saldo_resultante',
          type: 'number',
          required: false,
        },
        {
          name: 'unidade',
          type: 'text',
          required: false,
        },
        {
          name: 'filial',
          type: 'relation',
          required: true,
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'data',
          type: 'date',
          required: true,
        },
        {
          name: 'observacao',
          type: 'text',
          required: false,
        },
        {
          name: 'origem',
          type: 'select',
          required: true,
          values: ['nfe', 'manual', 'inventario'],
          maxSelect: 1,
        },
        {
          name: 'documento',
          type: 'text',
          required: false,
        },
        {
          name: 'usuario',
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
        'CREATE INDEX idx_mov_estoque_item_sku ON movimentacoes_estoque (item_sku)',
        'CREATE INDEX idx_mov_estoque_item_produto ON movimentacoes_estoque (item_produto)',
        'CREATE INDEX idx_mov_estoque_filial ON movimentacoes_estoque (filial)',
        'CREATE INDEX idx_mov_estoque_data ON movimentacoes_estoque (data)',
        'CREATE INDEX idx_mov_estoque_item_filial_data ON movimentacoes_estoque (item_sku, filial, data)',
        'CREATE INDEX idx_mov_estoque_origem_doc ON movimentacoes_estoque (origem, documento)',
      ],
    })

    app.save(movCol)
  },
  (app) => {
    try {
      const movCol = app.findCollectionByNameOrId('movimentacoes_estoque')
      app.delete(movCol)
    } catch (_) {}

    try {
      const produtosCol = app.findCollectionByNameOrId('produtos')
      produtosCol.fields.removeByName('estoque_atual')
      produtosCol.fields.removeByName('estoque_minimo')
      app.save(produtosCol)
    } catch (_) {}
  },
)
