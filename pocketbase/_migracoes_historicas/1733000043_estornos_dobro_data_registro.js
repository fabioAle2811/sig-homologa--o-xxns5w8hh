/// <reference path="../pb_data/types.d.ts" />

// 1733000043_estornos_dobro_data_registro.js
// Os estornos da 1733000042 foram gravados sem hooks e ficaram com created/updated vazios
// (o campo autodate não aceita set). Preenche com o momento da correção (15/12/2026 18:40 UTC),
// só nesses estornos. Roda em banco vazio (UPDATE sem linhas). Down: no-op.

migrate(
  (app) => {
    try {
      app
        .db()
        .newQuery(
          "UPDATE movimentacoes_estoque SET created = '2026-12-15 18:40:00.000Z', updated = '2026-12-15 18:40:00.000Z' " +
            "WHERE (created = '' OR created IS NULL) AND tipo = 'estorno' AND origem = 'venda' AND documento LIKE 'estorno_%'",
        )
        .execute()
    } catch (err) {
      console.log('[1733000043] não aplicado: ' + String(err))
    }
  },
  (app) => {},
)
