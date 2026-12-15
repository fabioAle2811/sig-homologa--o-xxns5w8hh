/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0325:
 * Torna o campo preco_venda opcional (required: false) na coleção produtos,
 * permitindo cadastro e edição de produtos com preço de venda 0,00 ou não preenchido.
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('produtos')
    const field = col.fields.getByName('preco_venda')
    if (field) {
      field.required = false
    }
    app.save(col)

    try {
      app.db().newQuery('ALTER TABLE produtos ALTER COLUMN preco_venda DROP NOT NULL').execute()
    } catch (_) {}
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('produtos')
      const field = col.fields.getByName('preco_venda')
      if (field) {
        field.required = true
      }
      app.save(col)
    } catch (_) {}
  },
)
