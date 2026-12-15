/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0471 — SUBSTITUÍDA pela 0472.
 *
 * Testou duas formas de ler a filial do usuário em regra. Resultado:
 *
 *   A) @collection.users.filial ?~ filiais.nome      -> FUNCIONA (313 de 366)
 *   B) filiais.nome ?= @collection.users.filial      -> NÃO funciona (0)
 *
 * A forma A virou a regra definitiva na 0472. Esta migração fica como NO-OP
 * para não disputar a regra com a 0472 na ordem de aplicação.
 */

migrate(
  (app) => {
    // intencionalmente vazio — a regra correta está na 0472
  },
  (app) => {
    // intencionalmente vazio
  },
)
