/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0470 — SUBSTITUÍDA pela 0472.
 *
 * Foi escrita como diagnóstico para isolar por que o seletor da ficha técnica
 * não enxergava os itens. A conclusão (registrada na 0472) é que
 * `@request.auth.filial` não carrega campos customizados do usuário, então
 * nenhuma regra escrita assim funcionou para não-Admin.
 *
 * Esta migração fica como NO-OP no upgrade e não altera regra nenhuma: a regra
 * definitiva vive na 0472. Rodar o rollback dela também não toca em regra.
 */

migrate(
  (app) => {
    // intencionalmente vazio — a regra correta está na 0472
  },
  (app) => {
    // intencionalmente vazio
  },
)
