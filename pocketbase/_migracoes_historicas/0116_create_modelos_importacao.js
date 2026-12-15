migrate(
  (app) => {
    const collection = new Collection({
      name: 'modelos_importacao',
      type: 'base',
      listRule: null,
      viewRule: null,
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'hash_documento', type: 'text', required: true },
        { name: 'chave_emitente', type: 'text', required: false },
        { name: 'tipo_documento', type: 'text', required: true },
        { name: 'envelope_json', type: 'json', required: true },
        { name: 'validado', type: 'bool', required: false },
        { name: 'uso_count', type: 'number', required: true },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_modelos_importacao_hash ON modelos_importacao (hash_documento)',
        'CREATE INDEX idx_modelos_importacao_updated ON modelos_importacao (updated DESC)',
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('modelos_importacao')
      app.delete(collection)
    } catch (_) {}
  },
)
