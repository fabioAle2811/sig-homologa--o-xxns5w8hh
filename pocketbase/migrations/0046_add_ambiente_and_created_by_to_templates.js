migrate(
  (app) => {
    const templatesCol = app.findCollectionByNameOrId('templates')
    const ambientesCol = app.findCollectionByNameOrId('ambientes')
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')

    // 1. Add fields to templates collection
    if (!templatesCol.fields.getByName('ambienteId')) {
      templatesCol.fields.add(
        new RelationField({
          name: 'ambienteId',
          type: 'relation',
          required: false,
          collectionId: ambientesCol.id,
          maxSelect: 1,
        }),
      )
    }

    if (!templatesCol.fields.getByName('createdBy')) {
      templatesCol.fields.add(
        new RelationField({
          name: 'createdBy',
          type: 'relation',
          required: false,
          collectionId: usersCol.id,
          maxSelect: 1,
        }),
      )
    }

    app.save(templatesCol)

    // 2. Data migration:
    // For each existing template record: find template_itens with the same templateId.
    // If they all share the same ambienteId value, set the template's ambienteId to that shared value.
    // If template_itens have mixed ambienteId values or all are null, leave the template's ambienteId as null.
    // For createdBy: leave null for existing records.
    try {
      const allTemplates = app.findRecordsByFilter('templates', 'id != ""', '', 0, 0)

      for (let i = 0; i < allTemplates.length; i++) {
        const tmpl = allTemplates[i]
        const templateId = tmpl.id
        const itens = app.findRecordsByFilter(
          'template_itens',
          "templateId = '" + templateId + "'",
          '',
          0,
          0,
        )

        if (itens.length > 0) {
          const firstAmbiente = itens[0].getString('ambienteId')
          let allSame = true

          for (let j = 0; j < itens.length; j++) {
            const itemAmb = itens[j].getString('ambienteId')
            if (itemAmb !== firstAmbiente) {
              allSame = false
              break
            }
          }

          if (allSame && firstAmbiente) {
            tmpl.set('ambienteId', firstAmbiente)
            app.save(tmpl)
          }
        }
      }
    } catch (e) {
      console.log('Error during templates data backfill:', e)
    }
  },
  (app) => {
    const templatesCol = app.findCollectionByNameOrId('templates')
    const ambField = templatesCol.fields.getByName('ambienteId')
    if (ambField) {
      templatesCol.fields.removeByName('ambienteId')
    }
    const createdByField = templatesCol.fields.getByName('createdBy')
    if (createdByField) {
      templatesCol.fields.removeByName('createdBy')
    }
    app.save(templatesCol)
  },
)
