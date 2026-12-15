// pocketbase/migrations/0245_create_clientes_alias.js
migrate(
  (app) => {
    try {
      const colFornecedores = app.findCollectionByNameOrId('fornecedores')

      const collection = new Collection({
        name: 'clientes_alias',
        type: 'base',
        listRule: "@request.auth.id != ''",
        viewRule: "@request.auth.id != ''",
        createRule: "@request.auth.id != ''",
        updateRule: "@request.auth.id != ''",
        deleteRule: "@request.auth.id != ''",
        fields: [
          {
            name: 'alias',
            type: 'text',
            required: true,
          },
          {
            name: 'alias_norm',
            type: 'text',
            required: true,
          },
          {
            name: 'favorecido',
            type: 'relation',
            required: true,
            collectionId: colFornecedores.id,
            maxSelect: 1,
            cascadeDelete: false,
          },
          {
            name: 'filial',
            type: 'select',
            maxSelect: 1,
            values: ['Santo Disco', 'Spazio', 'BSide'],
          },
          {
            name: 'origem',
            type: 'text',
          },
          {
            name: 'ativo',
            type: 'bool',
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
        indexes: [],
      })

      app.save(collection)
      console.log('Migration 0245: Coleção clientes_alias criada com sucesso.')
    } catch (err) {
      console.log('Migration 0245 erro:', err)
      throw err
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('clientes_alias')
      if (col) app.delete(col)
    } catch (e) {
      console.log('Migration 0245 down erro:', e)
    }
  },
)
