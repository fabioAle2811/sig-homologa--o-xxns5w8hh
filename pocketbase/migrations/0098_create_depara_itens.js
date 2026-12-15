migrate(
  (app) => {
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')
    const skusCol = app.findCollectionByNameOrId('skus')

    const collection = new Collection({
      name: 'depara_itens',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'fornecedor',
          type: 'relation',
          required: true,
          collectionId: fornecedoresCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'codigo_xml',
          type: 'text',
          required: false,
        },
        {
          name: 'descricao_xml',
          type: 'text',
          required: false,
        },
        {
          name: 'sku',
          type: 'relation',
          required: true,
          collectionId: skusCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'unidade_xml',
          type: 'text',
          required: false,
        },
        {
          name: 'fator_conversao',
          type: 'number',
          required: false,
        },
        {
          name: 'confianca',
          type: 'select',
          required: false,
          values: ['auto', 'manual'],
          maxSelect: 1,
        },
        {
          name: 'usos',
          type: 'number',
          required: false,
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
        'CREATE INDEX idx_depara_itens_fornecedor ON depara_itens (fornecedor)',
        'CREATE INDEX idx_depara_itens_codigo_xml ON depara_itens (codigo_xml)',
        'CREATE INDEX idx_depara_itens_sku ON depara_itens (sku)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('depara_itens')
      app.delete(collection)
    } catch (_) {}
  },
)
