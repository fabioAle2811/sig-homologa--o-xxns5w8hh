/// <reference path="../types.d.ts" />

migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('plano_contas_itens')

    // Nova regra de visualização:
    // Permite visualizar contas ativas OU qualquer conta se for Admin OU
    // contas referenciadas historicamente em lançamentos, compromissos, produtos ou skus.
    // A listRule permanece intacta (apenas contas ativas para não-Admin).
    const newViewRule =
      "@request.auth.id != '' && (" +
      'ativo = true || ' +
      "@request.auth.role = 'Admin' || " +
      "lancamentos_via_conta.id != '' || " +
      "compromissos_via_plano_conta_id.id != '' || " +
      "produtos_via_plano_conta_pai.id != '' || " +
      "skus_via_plano_conta_pai.id != ''" +
      ')'

    collection.viewRule = newViewRule
    app.save(collection)
  },
  (app) => {
    const collection = app.findCollectionByNameOrId('plano_contas_itens')

    // Reverte para a regra anterior definida na migration 0059
    collection.viewRule = "@request.auth.id != '' && (ativo = true || @request.auth.role = 'Admin')"
    app.save(collection)
  },
)
