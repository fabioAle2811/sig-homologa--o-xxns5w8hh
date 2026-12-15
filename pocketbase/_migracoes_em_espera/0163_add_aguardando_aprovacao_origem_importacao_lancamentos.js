// 0163: adiciona campos aguardando_aprovacao e origem_importacao em lancamentos
// para suporte à fila de conferência e importação automática de NF-e XML.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col.fields.getByName('aguardando_aprovacao')) {
      col.fields.add(new BoolField({ name: 'aguardando_aprovacao' }))
    }
    if (!col.fields.getByName('origem_importacao')) {
      col.fields.add(new TextField({ name: 'origem_importacao' }))
    }
    app.save(col)

    // Histórico: tudo que já existe não está aguardando aprovação
    app
      .db()
      .newQuery(
        'UPDATE lancamentos SET aguardando_aprovacao = FALSE WHERE aguardando_aprovacao IS NULL',
      )
      .execute()
  },
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    col.fields.removeByName('aguardando_aprovacao')
    col.fields.removeByName('origem_importacao')
    app.save(col)
  },
)
