/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0228: Correção das regras listRule e viewRule de lancamentos para suporte a users.filial multi-select.
 *
 * Problema anterior:
 * A regra "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial)"
 * comparava o multi-select do usuário (@request.auth.filial) com o select simples do lançamento (filial).
 * No PocketBase, essa expressão não casa o multi-select da auth com o valor simples do registro corrente,
 * fazendo com que list e view retornem vazio (0 itens) para usuários não-Admin que têm filiais atribuídas.
 *
 * Solução:
 * Utilizar join via @collection.users:
 * "@request.auth.id != '' && (@request.auth.role = 'Admin' || (@collection.users.id ?= @request.auth.id && @collection.users.filial ?= filial))"
 * O join com @collection.users permite que PocketBase expanda a lista de filiais do usuário logado
 * e compare com o campo filial do lançamento usando o operador '?='.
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
