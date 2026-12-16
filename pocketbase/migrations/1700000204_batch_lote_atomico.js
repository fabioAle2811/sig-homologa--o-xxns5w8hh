/// <reference path="../pb_data/types.d.ts" />
// Gravação atômica do lote de lançamentos (15/12/2026).
// O modal grava o lote inteiro numa única requisição de batch (uma transação).
// Um lote de 48 itens × 2 parcelas já passa de 90 registros, e os hooks de
// lançamentos (custo móvel, NF) deixam cada operação mais lenta. Só AUMENTA os
// limites: nunca reduz um valor que já esteja maior.
migrate(
  (app) => {
    const settings = app.settings()
    settings.batch.enabled = true
    if (!(settings.batch.maxRequests >= 300)) settings.batch.maxRequests = 300
    if (!(settings.batch.timeout >= 30)) settings.batch.timeout = 30
    app.save(settings)
    console.log(
      '[batch_lote_atomico] enabled=' +
        settings.batch.enabled +
        ' maxRequests=' +
        settings.batch.maxRequests +
        ' timeout=' +
        settings.batch.timeout,
    )
  },
  (app) => {
    // Sem reversão: baixar o limite quebraria lotes já em uso.
  },
)
