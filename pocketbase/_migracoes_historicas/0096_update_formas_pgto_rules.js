/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('formas_pgto')
    col.listRule = '@request.auth.id != ""'
    col.viewRule = '@request.auth.id != ""'
    col.createRule = '@request.auth.id != ""'
    col.updateRule = '@request.auth.id != ""'
    col.deleteRule = '@request.auth.id != ""'
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('formas_pgto')
      col.listRule = '@request.auth.id != ""'
      col.viewRule = '@request.auth.id != ""'
      col.createRule = null
      col.updateRule = null
      col.deleteRule = null
      app.save(col)
    } catch (_) {}
  },
)
