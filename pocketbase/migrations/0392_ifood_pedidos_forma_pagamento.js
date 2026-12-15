/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0392: alarga `ifood_pedidos.forma_pagamento` para 200 chars.
 *
 * MOTIVO (09/11): pedidos com pagamento DIVIDIDO trazem a lista de formas
 * concatenada pelo próprio relatório, ex.:
 *   "Pgto via APP  - Débito (Mastercard Maestro), Pgto via APP - Carteira Digital (Mastercard)"
 * = 89 chars. O campo nasceu com max 80 e 3 pedidos de out/26 falharam no import.
 * Truncar perderia informação da forma de pagamento (que decide `pago_online`);
 * alargar preserva o dado real.
 *
 * Idempotente: rodar de novo com o campo já em 200 é no-op.
 */

migrate(
  (app) => {
    const LOG = '[ifood_pedidos_0392]'
    const col = app.findCollectionByNameOrId('ifood_pedidos')
    const campo = col.fields.getByName('forma_pagamento')
    if (!campo) {
      console.log(LOG + ' campo forma_pagamento não existe — no-op')
      return
    }
    const atual = campo.max
    if (atual >= 200) {
      console.log(LOG + ' forma_pagamento já tem max=' + atual + ' — no-op')
      return
    }
    campo.max = 200
    app.save(col)
    console.log(LOG + ' forma_pagamento: max ' + atual + ' -> 200')
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_pedidos')
      const campo = col.fields.getByName('forma_pagamento')
      if (campo) {
        campo.max = 80
        app.save(col)
      }
    } catch (_) {}
  },
)
