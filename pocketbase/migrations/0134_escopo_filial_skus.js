/// <reference path="../pb_data/types.d.ts" />

// Atualiza as rules list e view da coleção 'skus' para escopo por filial:
// Usuário não-Admin só vê registros cuja relation filial_id resolva para uma das filiais do usuário (@request.auth.filial ?= filial_id.nome).
// Admin mantém acesso total. As regras create, update e delete permanecem intactas.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('skus')

    const listAndViewRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial_id.nome)"

    col.listRule = listAndViewRule
    col.viewRule = listAndViewRule

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('skus')
      col.listRule = "@request.auth.id != ''"
      col.viewRule = "@request.auth.id != ''"
      app.save(col)
    } catch (_) {}
  },
)
