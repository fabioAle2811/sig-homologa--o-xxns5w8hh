migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('print')) {
      col.fields.add(
        new FileField({
          name: 'print',
          maxSize: 5242880,
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(col)
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    const field = col.fields.getByName('print')
    if (field) {
      col.fields.removeByName('print')
      app.save(col)
    }
  },
)
