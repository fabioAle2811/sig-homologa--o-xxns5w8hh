/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    if (!lancamentosCol.fields.getByName('mogo_erro_motivo')) {
      lancamentosCol.fields.add(
        new TextField({
          name: 'mogo_erro_motivo',
          required: false,
        }),
      )
      app.save(lancamentosCol)
    }
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      if (lancamentosCol.fields.getByName('mogo_erro_motivo')) {
        lancamentosCol.fields.removeByName('mogo_erro_motivo')
        app.save(lancamentosCol)
      }
    } catch (_) {}
  },
)
