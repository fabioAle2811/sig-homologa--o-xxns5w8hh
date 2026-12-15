/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0210: coleção `ifood_token_cache` — cache do token OAuth do app
 * de teste iFood (client_credentials). 1 registro: token + expires_at.
 *
 * REGRA (requisito de homologação iFood): NUNCA regenerar token antes de
 * expirar — rate limit bloqueia o app. Cache com folga de 2 min.
 *
 * Sem regras de acesso (null) — só superuser/hook lê (token é segredo).
 * LIÇÃO 0205/0206 (aplicada): campos via col.fields.add, idempotente.
 */

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('ifood_token_cache')
    } catch (_) {
      col = null
    }
    if (!col) {
      col = new Collection({
        name: 'ifood_token_cache',
        type: 'base',
        listRule: null,
        viewRule: null,
        createRule: null,
        updateRule: null,
        deleteRule: null,
      })
      app.save(col)
      col = app.findCollectionByNameOrId('ifood_token_cache')
    }

    const campos = [
      { name: 'token', type: 'text', max: 2000 },
      { name: 'expires_at', type: 'date' },
    ]
    for (const f of campos) {
      try {
        col.fields.getByName(f.name)
      } catch (_) {
        col.fields.add(f)
      }
    }
    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_token_cache')
      app.delete(col)
    } catch (_) {}
  },
)
