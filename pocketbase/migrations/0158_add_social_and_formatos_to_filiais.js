/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('filiais')

    if (!col.fields.getByName('instagram')) {
      col.fields.add(
        new TextField({
          name: 'instagram',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('facebook')) {
      col.fields.add(
        new TextField({
          name: 'facebook',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('formatos_atendimento')) {
      col.fields.add(
        new JSONField({
          name: 'formatos_atendimento',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('filiais')
      const fieldsToRemove = ['instagram', 'facebook', 'formatos_atendimento']
      for (let f of fieldsToRemove) {
        if (col.fields.getByName(f)) {
          col.fields.removeByName(f)
        }
      }
      app.save(col)
    } catch (_) {}
  },
)
