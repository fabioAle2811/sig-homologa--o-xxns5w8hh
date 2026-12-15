migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('transferencia_id')) {
      col.fields.add(
        new TextField({
          name: 'transferencia_id',
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      const field = col.fields.getByName('transferencia_id')
      if (field) {
        col.fields.removeByName('transferencia_id')
        app.save(col)
      }
    } catch (_) {}
  },
)
