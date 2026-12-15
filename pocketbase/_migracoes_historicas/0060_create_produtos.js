migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
    const fornecedoresCol = app.findCollectionByNameOrId('fornecedores')

    const collection = new Collection({
      name: 'produtos',
      type: 'base',
      listRule: "@request.auth.id != '' && (ativo = true || @request.auth.role = 'Admin')",
      viewRule: "@request.auth.id != '' && (ativo = true || @request.auth.role = 'Admin')",
      createRule:
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'Gestor')",
      updateRule:
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'Gestor')",
      deleteRule: null,
      fields: [
        {
          name: 'codigo',
          type: 'number',
          required: true,
        },
        {
          name: 'nome',
          type: 'text',
          required: true,
          max: 120,
        },
        {
          name: 'filial_id',
          type: 'relation',
          required: true,
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'plano_conta_pai',
          type: 'relation',
          required: true,
          collectionId: planoContasCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Producao', 'Revenda', 'Composto'],
          maxSelect: 1,
        },
        {
          name: 'preco_venda',
          type: 'number',
          required: true,
        },
        {
          name: 'categoria',
          type: 'text',
          required: false,
          max: 60,
        },
        {
          name: 'ativo',
          type: 'bool',
          required: false,
        },
        {
          name: 'descricao',
          type: 'text',
          required: false,
        },
        {
          name: 'fornecedor',
          type: 'relation',
          required: false,
          collectionId: fornecedoresCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'custo_compra',
          type: 'number',
          required: false,
        },
        {
          name: 'unidade_compra',
          type: 'text',
          required: false,
          max: 20,
        },
        {
          name: 'origem',
          type: 'select',
          required: false,
          values: ['Interno', 'Externo', 'Transferencia'],
          maxSelect: 1,
        },
        {
          name: 'filial_origem_id',
          type: 'relation',
          required: false,
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          maxSelect: 1,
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
        'CREATE UNIQUE INDEX idx_produtos_codigo ON produtos (codigo)',
        'CREATE INDEX idx_produtos_filial_id ON produtos (filial_id)',
        'CREATE INDEX idx_produtos_plano_conta_pai ON produtos (plano_conta_pai)',
        'CREATE INDEX idx_produtos_tipo ON produtos (tipo)',
        'CREATE INDEX idx_produtos_ativo ON produtos (ativo)',
        'CREATE INDEX idx_produtos_categoria ON produtos (categoria)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('produtos')
      app.delete(collection)
    } catch (_) {}
  },
)
