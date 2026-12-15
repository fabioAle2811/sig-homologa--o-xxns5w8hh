/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    const listAndViewRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || user = @request.auth.id)"
    const adminOnlyRule = "@request.auth.id != '' && @request.auth.role = 'Admin'"

    const collection = new Collection({
      name: 'permissoes',
      type: 'base',
      listRule: listAndViewRule,
      viewRule: listAndViewRule,
      createRule: adminOnlyRule,
      updateRule: adminOnlyRule,
      deleteRule: adminOnlyRule,
      fields: [
        {
          name: 'user',
          type: 'relation',
          required: true,
          collectionId: usersCol.id,
          cascadeDelete: true,
          maxSelect: 1,
        },
        {
          name: 'modulo',
          type: 'select',
          required: true,
          values: [
            'financeiro',
            'administracao_central',
            'estoque',
            'consumo_diario',
            'caixa_diario',
            'entregadores',
          ],
          maxSelect: 1,
        },
        {
          name: 'nivel',
          type: 'select',
          required: true,
          values: ['sem_acesso', 'consulta', 'edicao', 'admin'],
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
        'CREATE INDEX idx_permissoes_user ON permissoes (user)',
        'CREATE UNIQUE INDEX idx_permissoes_user_modulo ON permissoes (user, modulo)',
      ],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('permissoes')
      app.delete(collection)
    } catch (_) {}
  },
)
