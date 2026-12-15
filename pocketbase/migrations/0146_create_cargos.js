/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // 1. Cria a collection Base 'cargos' com o mesmo padrão de campos e regras de 'documentos_padrao'
    let col
    try {
      col = app.findCollectionByNameOrId('cargos')
    } catch (_) {
      col = new Collection({
        name: 'cargos',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != ""',
        deleteRule: '@request.auth.id != ""',
        fields: [
          {
            name: 'nome',
            type: 'text',
            required: true,
          },
          {
            name: 'ativo',
            type: 'bool',
            required: false,
          },
          {
            name: 'ordem',
            type: 'number',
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
      })
      app.save(col)
    }
    // A coleção é criada VAZIA (sem seed); o usuário vai importar a lista via CSV no painel Skip Cloud.
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('cargos')
      app.delete(col)
    } catch (_) {}
  },
)
