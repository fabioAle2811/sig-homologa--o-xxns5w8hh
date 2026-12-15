migrate(
  (app) => {
    const templatesCol = app.findCollectionByNameOrId('templates')
    const usersCol = app.findCollectionByNameOrId('_pb_users_auth_')
    const ambientesCol = app.findCollectionByNameOrId('ambientes')

    // 1. Extend contagens collection
    const contagensCol = app.findCollectionByNameOrId('contagens')

    if (!contagensCol.fields.getByName('templateId')) {
      contagensCol.fields.add(
        new RelationField({
          name: 'templateId',
          collectionId: templatesCol.id,
          maxSelect: 1,
          required: false,
        }),
      )
    }

    if (!contagensCol.fields.getByName('contadorId')) {
      contagensCol.fields.add(
        new RelationField({
          name: 'contadorId',
          collectionId: usersCol.id,
          maxSelect: 1,
          required: false,
        }),
      )
    }

    if (!contagensCol.fields.getByName('dataContagem')) {
      contagensCol.fields.add(
        new DateField({
          name: 'dataContagem',
          required: false,
        }),
      )
    }

    if (!contagensCol.fields.getByName('gestorValidadorId')) {
      contagensCol.fields.add(
        new RelationField({
          name: 'gestorValidadorId',
          collectionId: usersCol.id,
          maxSelect: 1,
          required: false,
        }),
      )
    }

    if (!contagensCol.fields.getByName('dataValidacao')) {
      contagensCol.fields.add(
        new DateField({
          name: 'dataValidacao',
          required: false,
        }),
      )
    }

    if (!contagensCol.fields.getByName('ambienteCount')) {
      contagensCol.fields.add(
        new NumberField({
          name: 'ambienteCount',
          required: false,
        }),
      )
    }

    app.save(contagensCol)

    // 2. Extend contagem_itens collection
    const contagemItensCol = app.findCollectionByNameOrId('contagem_itens')

    if (!contagemItensCol.fields.getByName('ambienteId')) {
      contagemItensCol.fields.add(
        new RelationField({
          name: 'ambienteId',
          collectionId: ambientesCol.id,
          maxSelect: 1,
          required: false,
        }),
      )
    }

    app.save(contagemItensCol)
  },
  (app) => {
    try {
      const contagemItensCol = app.findCollectionByNameOrId('contagem_itens')
      const ambField = contagemItensCol.fields.getByName('ambienteId')
      if (ambField) {
        contagemItensCol.fields.removeByName('ambienteId')
        app.save(contagemItensCol)
      }
    } catch (_) {}

    try {
      const contagensCol = app.findCollectionByNameOrId('contagens')
      const fieldNames = [
        'templateId',
        'contadorId',
        'dataContagem',
        'gestorValidadorId',
        'dataValidacao',
        'ambienteCount',
      ]
      for (let i = 0; i < fieldNames.length; i++) {
        const fn = fieldNames[i]
        if (contagensCol.fields.getByName(fn)) {
          contagensCol.fields.removeByName(fn)
        }
      }
      app.save(contagensCol)
    } catch (_) {}
  },
)
