migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    if (!col.fields.getByName('indicador_ie')) {
      col.fields.add(
        new TextField({
          name: 'indicador_ie',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('inscricao_suframa')) {
      col.fields.add(
        new TextField({
          name: 'inscricao_suframa',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    if (col.fields.getByName('indicador_ie')) {
      col.fields.removeByName('indicador_ie')
    }

    if (col.fields.getByName('inscricao_suframa')) {
      col.fields.removeByName('inscricao_suframa')
    }

    app.save(col)
  },
)
