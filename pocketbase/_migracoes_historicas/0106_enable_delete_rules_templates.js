migrate(
  (app) => {
    // 1. templates deleteRule
    const templatesCol = app.findCollectionByNameOrId('templates')
    templatesCol.deleteRule = "@request.auth.id != ''"
    app.save(templatesCol)

    // 2. template_itens deleteRule
    const templateItensCol = app.findCollectionByNameOrId('template_itens')
    templateItensCol.deleteRule = "@request.auth.id != ''"
    app.save(templateItensCol)
  },
  (app) => {
    try {
      const templatesCol = app.findCollectionByNameOrId('templates')
      templatesCol.deleteRule = null
      app.save(templatesCol)
    } catch (_) {}

    try {
      const templateItensCol = app.findCollectionByNameOrId('template_itens')
      templateItensCol.deleteRule = null
      app.save(templateItensCol)
    } catch (_) {}
  },
)
