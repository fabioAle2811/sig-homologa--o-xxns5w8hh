migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('modalidade')) {
      col.fields.add(
        new TextField({
          name: 'modalidade',
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    const f = col.fields.getByName('modalidade')
    if (f) {
      col.fields.removeByName('modalidade')
      app.save(col)
    }
  },
)
