/// <reference path="../pb_data/types.d.ts" />

// Atualiza as rules list e view da coleção 'lancamentos' para escopo por filial:
// Usuário não-Admin só vê registros cujo campo 'filial' esteja na lista de filiais do próprio usuário.
// Admin mantém acesso total. As regras create, update e delete permanecem intactas.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')

    const listAndViewRule =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.filial ?= filial)"

    col.listRule = listAndViewRule
    col.viewRule = listAndViewRule

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      col.listRule = "@request.auth.id != ''"
      col.viewRule = "@request.auth.id != ''"
      app.save(col)
    } catch (_) {}
  },
)
