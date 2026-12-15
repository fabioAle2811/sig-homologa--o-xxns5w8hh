/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0140: Aposenta a coleção `tipos_lancamento`.
 *
 * Bloqueia o acesso à API definindo listRule/viewRule/createRule/updateRule/deleteRule como null,
 * preservando o histórico de dados na tabela sem dropar a coleção.
 * Na reversão (down), restaura as regras para "@request.auth.id != ''".
 * Idempotente com blocos try/catch.
 */
migrate(
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('tipos_lancamento')
      col.listRule = null
      col.viewRule = null
      col.createRule = null
      col.updateRule = null
      col.deleteRule = null
      app.save(col)
    } catch (_) {}
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('tipos_lancamento')
      col.listRule = "@request.auth.id != ''"
      col.viewRule = "@request.auth.id != ''"
      col.createRule = "@request.auth.id != ''"
      col.updateRule = "@request.auth.id != ''"
      col.deleteRule = "@request.auth.id != ''"
      app.save(col)
    } catch (_) {}
  },
)
