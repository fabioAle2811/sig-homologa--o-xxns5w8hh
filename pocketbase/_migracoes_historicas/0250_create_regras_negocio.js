migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    const collection = new Collection({
      name: 'regras_negocio',
      type: 'base',
      listRule: lancamentosCol.listRule,
      viewRule: lancamentosCol.viewRule,
      createRule: lancamentosCol.createRule,
      updateRule: lancamentosCol.updateRule,
      deleteRule: lancamentosCol.deleteRule,
      fields: [
        {
          name: 'modulo',
          type: 'text',
          required: true,
        },
        {
          name: 'titulo',
          type: 'text',
          required: true,
        },
        {
          name: 'regra',
          type: 'text',
          required: true,
        },
        {
          name: 'status',
          type: 'select',
          required: true,
          values: ['Ativa', 'Em revisão', 'Revogada'],
          maxSelect: 1,
        },
        {
          name: 'origem',
          type: 'text',
          required: false,
        },
        {
          name: 'filial',
          type: 'select',
          required: false,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        },
        {
          name: 'criado_em',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        },
        {
          name: 'atualizado_em',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        },
        {
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        },
        {
          name: 'updated',
          type: 'autodate',
          onCreate: true,
          onUpdate: true,
        },
      ],
      indexes: ['CREATE INDEX idx_regras_negocio_modulo ON regras_negocio (modulo)'],
    })

    app.save(collection)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('regras_negocio')
      app.delete(col)
    } catch (_) {}
  },
)
