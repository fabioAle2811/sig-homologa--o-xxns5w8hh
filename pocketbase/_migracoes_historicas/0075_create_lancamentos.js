/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
    const compromissosCol = app.findCollectionByNameOrId('compromissos')

    // Regras de acesso: somente usuários autenticados (@request.auth.id != '')
    const authRule = "@request.auth.id != ''"

    const collection = new Collection({
      name: 'lancamentos',
      type: 'base',
      listRule: authRule,
      viewRule: authRule,
      createRule: authRule,
      updateRule: authRule,
      deleteRule: authRule,
      fields: [
        {
          name: 'data',
          type: 'date',
          required: true,
        },
        {
          name: 'conta',
          type: 'relation',
          required: true,
          collectionId: planoContasCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'filial',
          type: 'select',
          required: true,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        },
        {
          name: 'valor',
          type: 'number',
          required: true,
          min: 0.000001,
        },
        {
          name: 'tipo',
          type: 'select',
          required: true,
          values: ['Credito', 'Debito'],
          maxSelect: 1,
        },
        {
          name: 'descricao',
          type: 'text',
          required: true,
        },
        {
          name: 'documento',
          type: 'text',
          required: false,
        },
        {
          name: 'conciliado',
          type: 'bool',
          required: false,
        },
        {
          name: 'compromisso_id',
          type: 'relation',
          required: false,
          collectionId: compromissosCol.id,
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
        'CREATE INDEX idx_lancamentos_data ON lancamentos (data)',
        'CREATE INDEX idx_lancamentos_conta ON lancamentos (conta)',
        'CREATE INDEX idx_lancamentos_filial ON lancamentos (filial)',
        'CREATE INDEX idx_lancamentos_tipo ON lancamentos (tipo)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('lancamentos')
      app.delete(collection)
    } catch (_) {}
  },
)
