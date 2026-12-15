migrate(
  (app) => {
    const collection = new Collection({
      name: 'tipos_favorecido',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        { name: 'nome', type: 'text', required: true },
        { name: 'descricao', type: 'text' },
        {
          name: 'cor',
          type: 'select',
          required: true,
          values: ['Verde', 'Azul', 'Roxo', 'Laranja', 'Vermelho', 'Cinza', 'Amarelo', 'Rosa'],
          maxSelect: 1,
        },
        { name: 'ordem', type: 'number' },
        { name: 'ativo', type: 'bool' },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_tipos_favorecido_nome ON tipos_favorecido (nome)'],
    })
    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('tipos_favorecido')
    app.delete(collection)
  },
)
