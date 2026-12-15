/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // 1. Nova base collection: rateio_padrao
    const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    const rateioCol = new Collection({
      name: 'rateio_padrao',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: "@request.auth.id != ''",
      deleteRule: "@request.auth.id != ''",
      fields: [
        {
          name: 'id',
          type: 'text',
          primaryKey: true,
          autogeneratePattern: '[a-z0-9]{15}',
        },
        {
          name: 'conta',
          type: 'relation',
          required: true,
          collectionId: planoContasCol.id,
          cascadeDelete: false,
          maxSelect: 1,
        },
        {
          name: 'filial',
          type: 'text',
          required: true,
        },
        {
          name: 'percentual',
          type: 'number',
          required: false,
          min: 0,
          max: 100,
        },
      ],
      indexes: [],
    })
    app.save(rateioCol)

    // 2. Novos campos opcionais em lancamentos:
    // - is_rateio_master (bool, default false)
    // - origem_rateio (relation para lancamentos mesmo, single, opcional)
    lancamentosCol.fields.add(
      new BoolField({
        name: 'is_rateio_master',
        required: false,
      }),
    )

    lancamentosCol.fields.add(
      new RelationField({
        name: 'origem_rateio',
        required: false,
        collectionId: lancamentosCol.id,
        cascadeDelete: false,
        maxSelect: 1,
      }),
    )

    app.save(lancamentosCol)
  },
  (app) => {
    try {
      const rateioCol = app.findCollectionByNameOrId('rateio_padrao')
      if (rateioCol) {
        app.delete(rateioCol)
      }
    } catch (_) {}

    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      if (lancamentosCol) {
        lancamentosCol.fields.removeByName('is_rateio_master')
        lancamentosCol.fields.removeByName('origem_rateio')
        app.save(lancamentosCol)
      }
    } catch (_) {}
  },
)
