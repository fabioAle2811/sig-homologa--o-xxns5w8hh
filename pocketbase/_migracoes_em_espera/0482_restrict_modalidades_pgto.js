/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0482 — restringe leitura de `modalidades_pgto` a usuários autenticados.
 *
 * Contexto: o diagnóstico de segurança "Métodos de pagamento visíveis sem login"
 * apontou que listRule e viewRule estavam vazias (acesso público).
 *
 * O QUE MUDA
 *   listRule : @request.auth.id != ''
 *   viewRule : @request.auth.id != ''
 *
 * O QUE NÃO MUDA
 *   createRule, updateRule, deleteRule e todos os campos permanecem como estão.
 *
 * Idempotente: definir as mesmas regras de novo não altera nada.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('modalidades_pgto')
    col.listRule = "@request.auth.id != ''"
    col.viewRule = "@request.auth.id != ''"
    app.save(col)
  },
  (_app) => {
    // Rollback no-op: não reabre a leitura pública de modalidades_pgto.
    console.log(
      '[0482_restrict_modalidades_pgto] Rollback executado (no-op, acesso mantido restrito).',
    )
  },
)
