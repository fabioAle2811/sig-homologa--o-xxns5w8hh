migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('conciliado_mov_id')) {
      col.fields.add(
        new TextField({
          name: 'conciliado_mov_id',
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      const field = col.fields.getByName('conciliado_mov_id')
      if (field) {
        col.fields.removeByName('conciliado_mov_id')
        app.save(col)
      }
    } catch (_) {}
  },
)
