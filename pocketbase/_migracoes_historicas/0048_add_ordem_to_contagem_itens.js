migrate(
  (app) => {
    const contagemItensCol = app.findCollectionByNameOrId('contagem_itens')

    if (!contagemItensCol.fields.getByName('ordem')) {
      contagemItensCol.fields.add(
        new NumberField({
          name: 'ordem',
          required: false,
        }),
      )
      app.save(contagemItensCol)
    }
  },
  (app) => {
    try {
      const contagemItensCol = app.findCollectionByNameOrId('contagem_itens')
      if (contagemItensCol.fields.getByName('ordem')) {
        contagemItensCol.fields.removeByName('ordem')
        app.save(contagemItensCol)
      }
    } catch (_) {}
  },
)
