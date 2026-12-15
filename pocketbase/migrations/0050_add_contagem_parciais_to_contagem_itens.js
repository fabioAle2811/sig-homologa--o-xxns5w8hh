migrate(
  (app) => {
    const contagemItensCol = app.findCollectionByNameOrId('contagem_itens')

    if (!contagemItensCol.fields.getByName('contagem_parciais')) {
      contagemItensCol.fields.add(
        new JSONField({
          name: 'contagem_parciais',
          required: false,
        }),
      )
      app.save(contagemItensCol)
    }
  },
  (app) => {
    try {
      const contagemItensCol = app.findCollectionByNameOrId('contagem_itens')
      if (contagemItensCol.fields.getByName('contagem_parciais')) {
        contagemItensCol.fields.removeByName('contagem_parciais')
        app.save(contagemItensCol)
      }
    } catch (_) {}
  },
)
