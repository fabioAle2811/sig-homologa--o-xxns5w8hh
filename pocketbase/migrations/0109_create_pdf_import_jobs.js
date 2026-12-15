migrate(
  (app) => {
    const collection = new Collection({
      name: 'pdf_import_jobs',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'pdf_base64', type: 'text', required: true },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['pending', 'processing', 'done', 'error'],
          maxSelect: 1,
        },
        { name: 'result', type: 'json' },
        { name: 'erro', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_pdf_import_jobs_status_created ON pdf_import_jobs (status, created ASC)',
        'CREATE INDEX idx_pdf_import_jobs_created ON pdf_import_jobs (created DESC)',
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('pdf_import_jobs')
      app.delete(collection)
    } catch (_) {}
  },
)
