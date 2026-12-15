/// <reference path="../types.d.ts" />

migrate(
  (app) => {
    // Limpa os nomes legados do campo planos_contas em todos os registros de fornecedores,
    // definindo-o como array vazio [].
    app
      .db()
      .newQuery(
        "UPDATE fornecedores SET planos_contas = '[]' WHERE planos_contas IS NOT NULL AND planos_contas != '[]'",
      )
      .execute()
  },
  (app) => {
    // Reversão não restaura dados legados descartados intencionalmente.
  },
)
