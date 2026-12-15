/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')

    if (!contasPagamentoCol.fields.getByName('padrao')) {
      contasPagamentoCol.fields.add(
        new BoolField({
          name: 'padrao',
          required: false,
        }),
      )
      app.save(contasPagamentoCol)
    }

    // Garantir que registros existentes fiquem com padrao = 0 (false) se nulos
    app
      .db()
      .newQuery(`
        UPDATE contas_pagamento
        SET padrao = 0
        WHERE padrao IS NULL
      `)
      .execute()
  },
  (app) => {
    try {
      const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')
      if (contasPagamentoCol.fields.getByName('padrao')) {
        contasPagamentoCol.fields.removeByName('padrao')
        app.save(contasPagamentoCol)
      }
    } catch (_) {}
  },
)
