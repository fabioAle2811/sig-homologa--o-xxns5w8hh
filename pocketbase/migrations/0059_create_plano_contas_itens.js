migrate(
  (app) => {
    // 1. Criar a coleção plano_contas_itens (Base)
    const collection = new Collection({
      name: 'plano_contas_itens',
      type: 'base',
      listRule: "@request.auth.id != '' && (ativo = true || @request.auth.role = 'Admin')",
      viewRule: "@request.auth.id != '' && (ativo = true || @request.auth.role = 'Admin')",
      createRule: "@request.auth.id != '' && @request.auth.role = 'Admin'",
      updateRule: "@request.auth.id != '' && @request.auth.role = 'Admin'",
      deleteRule: null,
      fields: [
        {
          name: 'chave_contabil',
          type: 'number',
          required: true,
        },
        {
          name: 'chave_nome',
          type: 'text',
          required: true,
          max: 60,
        },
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
          name: 'nivel',
          type: 'number',
          required: true,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Sintetica'],
          maxSelect: 1,
        },
        {
          name: 'natureza',
          type: 'text',
          required: true,
        },
        {
          name: 'grupo',
          type: 'text',
          required: true,
          max: 60,
        },
        {
          name: 'conta_pai_codigo',
          type: 'number',
          required: false,
        },
        {
          name: 'conta_pai_nome',
          type: 'text',
          required: false,
          max: 120,
        },
        {
          name: 'ordem',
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
        'CREATE UNIQUE INDEX idx_plano_contas_codigo ON plano_contas_itens (codigo)',
        'CREATE INDEX idx_plano_contas_chave_contabil ON plano_contas_itens (chave_contabil)',
        'CREATE INDEX idx_plano_contas_nivel ON plano_contas_itens (nivel)',
      ],
    })

    app.save(collection)

    // Adiciona o campo de relação autorreferencial conta_pai e o seu índice
    const savedCollection = app.findCollectionByNameOrId('plano_contas_itens')
    if (!savedCollection.fields.getByName('conta_pai')) {
      savedCollection.fields.add(
        new RelationField({
          name: 'conta_pai',
          collectionId: savedCollection.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
    }
    savedCollection.addIndex('idx_plano_contas_conta_pai', false, 'conta_pai', '')
    app.save(savedCollection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('plano_contas_itens')
      app.delete(collection)
    } catch (_) {}
  },
)
