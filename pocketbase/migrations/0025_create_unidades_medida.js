migrate(
  (app) => {
    const collection = new Collection({
      name: 'unidades_medida',
      type: 'base',
      listRule: '',
      viewRule: '',
      createRule: '',
      updateRule: '',
      deleteRule: '',
      fields: [
        { name: 'sigla', type: 'text', required: true },
        { name: 'descricao', type: 'text', required: true },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    })
    app.save(collection)
  },
  (app) => {
    try {
      const collection = app.findCollectionByNameOrId('unidades_medida')
      app.delete(collection)
    } catch (_) {}
  },
)
