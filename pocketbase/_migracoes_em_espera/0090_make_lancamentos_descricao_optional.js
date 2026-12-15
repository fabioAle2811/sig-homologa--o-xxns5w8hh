/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // 1. Tornar o campo descricao OPCIONAL (required: false)
    const descField = lancamentosCol.fields.getByName('descricao')
    if (descField) {
      descField.required = false
    }

    app.save(lancamentosCol)

    // 2. Executar SQL bruto caso haja restrição NOT NULL a nível de banco (SQLite/PocketBase idempotente)
    try {
      app.db().newQuery('ALTER TABLE lancamentos ALTER COLUMN descricao DROP NOT NULL').execute()
    } catch (_) {}
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      const descField = lancamentosCol.fields.getByName('descricao')
      if (descField) {
        descField.required = true
      }
      app.save(lancamentosCol)
    } catch (_) {}
  },
)
