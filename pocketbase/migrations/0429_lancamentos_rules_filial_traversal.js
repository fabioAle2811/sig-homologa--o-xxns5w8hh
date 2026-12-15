/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0429: API rules list/view de lancamentos por traversal filial → filiais.nome
 *
 * A regra anterior comparava `@collection.users.filial ?~ filial` (nomes do usuário contra o ID
 * da filial do lançamento), que nunca casava para não-Admin.
 * Nova regra: Admin vê tudo; demais usuários veem lançamentos cuja filial.nome está em users.filial.
 * "Spazio" (nome no cadastro do usuário) casa com a filial "Spazio Santo Disco".
 *
 * Idempotente: define a mesma regra em repetições. No-op se a coleção não existir.
 */

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('lancamentos')
    } catch (_) {
      col = null
    }
    if (!col) return

    const rule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial.nome || (@request.auth.filial ?= 'Spazio' && filial.nome ~ 'Spazio'))"
    col.listRule = rule
    col.viewRule = rule
    app.save(col)
  },
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('lancamentos')
    } catch (_) {
      col = null
    }
    if (!col) return

    const rule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || (@collection.users.id ?= @request.auth.id && @collection.users.filial ?~ filial))"
    col.listRule = rule
    col.viewRule = rule
    app.save(col)
  },
)
