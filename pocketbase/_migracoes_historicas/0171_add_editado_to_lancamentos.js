migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('editado')) {
      col.fields.add(
        new BoolField({
          name: 'editado',
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    const field = col.fields.getByName('editado')
    if (field) {
      col.fields.removeByName('editado')
      app.save(col)
    }
  },
)
