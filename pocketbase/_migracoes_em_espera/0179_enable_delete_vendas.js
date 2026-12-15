migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas')
    col.deleteRule = "@request.auth.id != ''"
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('vendas')
      col.deleteRule = null
      app.save(col)
    } catch (_) {}
  },
)
