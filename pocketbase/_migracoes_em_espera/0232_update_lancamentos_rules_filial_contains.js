/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0232: Atualização da regra listRule e viewRule de lancamentos para usar operador ?~ com @collection.users
 *
 * O campo users.filial é um multi-select armazenado internamente como array JSON: ["Santo Disco", "Spazio", "BSide"].
 * O campo lancamentos.filial é um select simples de texto: "Spazio".
 * No PocketBase, ao fazer join com @collection.users, a expressão:
 *   @collection.users.id ?= @request.auth.id && @collection.users.filial ?~ filial
 * avalia se o valor simples de lancamentos.filial está contido no array JSON de filiais do usuário,
 * garantindo que não-Admin veja exatamente os lançamentos de suas filiais atribuídas.
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')

    const listAndViewRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || (@collection.users.id ?= @request.auth.id && @collection.users.filial ?~ filial))"

    col.listRule = listAndViewRule
    col.viewRule = listAndViewRule

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      const previousRule =
        "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial)"
      col.listRule = previousRule
      col.viewRule = previousRule
      app.save(col)
    } catch (_) {}
  },
)
