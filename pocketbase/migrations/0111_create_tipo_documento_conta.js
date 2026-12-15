migrate(
  (app) => {
    const collection = new Collection({
      name: 'tipo_documento_conta',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'tipoDocumento', type: 'text', required: true },
        { name: 'conta_codigo', type: 'text' },
        { name: 'conta_nome', type: 'text' },
        { name: 'descricao', type: 'text' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_tipo_documento_conta_tipo ON tipo_documento_conta (tipoDocumento)',
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('tipo_documento_conta')
      app.delete(collection)
    } catch (_) {}
  },
)
