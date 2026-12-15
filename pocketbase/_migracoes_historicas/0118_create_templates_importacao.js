migrate(
  (app) => {
    const collection = new Collection({
      name: 'templates_importacao',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'chave_emitente', type: 'text', required: true },
        { name: 'tipo_documento', type: 'text', required: true },
        { name: 'assinatura_layout', type: 'text', required: true },
        { name: 'campos', type: 'json', required: true },
        { name: 'uso_count', type: 'number', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE INDEX idx_templates_importacao_chave_tipo ON templates_importacao (chave_emitente, tipo_documento)',
        'CREATE INDEX idx_templates_importacao_updated ON templates_importacao (updated DESC)',
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('templates_importacao')
      app.delete(collection)
    } catch (_) {}
  },
)
