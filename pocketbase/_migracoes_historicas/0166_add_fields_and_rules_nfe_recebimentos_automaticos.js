/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('nfe_recebimentos_automaticos')

    // 1. Adicionar campos opcionais: numero_nota, fornecedor, valor
    if (!col.fields.getByName('numero_nota')) {
      col.fields.add(
        new TextField({
          name: 'numero_nota',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('fornecedor')) {
      col.fields.add(
        new TextField({
          name: 'fornecedor',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('valor')) {
      col.fields.add(
        new NumberField({
          name: 'valor',
          required: false,
        }),
      )
    }

    // 2. Liberar leitura para usuários autenticados sem abrir escrita para o app
    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = null
    col.updateRule = null
    col.deleteRule = null

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('nfe_recebimentos_automaticos')
      if (col.fields.getByName('numero_nota')) {
        col.fields.removeByName('numero_nota')
      }
      if (col.fields.getByName('fornecedor')) {
        col.fields.removeByName('fornecedor')
      }
      if (col.fields.getByName('valor')) {
        col.fields.removeByName('valor')
      }
      col.listRule = null
      col.viewRule = null
      app.save(col)
    } catch (_) {}
  },
)
