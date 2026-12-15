migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('unidades_medida')

    // 1. Update PocketBase schema metadata: make descricao optional (required: false)
    const descField = col.fields.getByName('descricao')
    if (descField) {
      descField.required = false
    }

    // Ensure tipo field exists and is optional
    const tipoField = col.fields.getByName('tipo')
    if (tipoField) {
      tipoField.required = false
    }

    app.save(col)

    // 2. Execute raw SQL to drop NOT NULL constraint if present (idempotent / defensive)
    try {
      app
        .db()
        .newQuery('ALTER TABLE unidades_medida ALTER COLUMN descricao DROP NOT NULL')
        .execute()
    } catch (_) {}
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('unidades_medida')
      const descField = col.fields.getByName('descricao')
      if (descField) {
        descField.required = true
      }
      app.save(col)
    } catch (_) {}
  },
)
