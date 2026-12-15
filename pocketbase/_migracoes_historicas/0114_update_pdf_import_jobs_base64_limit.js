migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('pdf_import_jobs')
    const field = col.fields.getByName('pdf_base64')
    if (field) {
      field.max = 600000
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('pdf_import_jobs')
      const field = col.fields.getByName('pdf_base64')
      if (field) {
        field.max = 15000000
        app.save(col)
      }
    } catch (_) {}
  },
)
