/// <reference path="../pb_data/types.d.ts" />

// =============================================================================
// 0487 — MARCAÇÃO DE CMV NO ITEM DE VENDA
//
// PEDIDO (Fábio, 10/12/2026): "criar uma marcação em itens vendidos se não
// houver conexão correspondente na DRE".
//
// O QUE É: cada linha de `vendas_itens` passa a dizer, de forma explícita, se
// ela consegue virar custo na DRE. Sem isso, a DRE simplesmente não conta a
// linha e ninguém sabe que ela ficou de fora — o erro fica invisível.
//
// CRITÉRIO (binário e auditável):
//   ok          — todos os sabores da linha chegaram a um produto COM ficha técnica
//   sem_ft      — chegou ao produto, mas o produto ainda não tem ficha técnica
//   sem_produto — o nome/sabor não casa com nenhum produto do catálogo
//   nao_cmv     — a linha não é custo (taxa de entrega, taxa de serviço, ajuste)
//
// COMPLEMENTOS:
//   cmv_cobertura — 0 a 100: quanto das frações da linha está coberto por FT.
//                   Uma pizza 1/2 com FT e 1/2 sem FT vale 50.
//   cmv_detalhe   — quais sabores faltaram, em texto, para virar fila de trabalho.
//
// RUNTIME (v0.36): callback recebe `app`; coleção existente usa `col.fields`.
// =============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('vendas_itens')

    if (!col.fields.getByName('cmv_status')) {
      col.fields.add(
        new SelectField({
          name: 'cmv_status',
          required: false,
          maxSelect: 1,
          values: ['ok', 'sem_ft', 'sem_produto', 'nao_cmv'],
        }),
      )
    }

    if (!col.fields.getByName('cmv_cobertura')) {
      col.fields.add(
        new NumberField({
          name: 'cmv_cobertura',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('cmv_detalhe')) {
      col.fields.add(
        new TextField({
          name: 'cmv_detalhe',
          required: false,
          max: 300,
        }),
      )
    }

    app.save(col)

    // Índice para a fila: o que falta, do maior valor para o menor.
    // Criado por SQL porque o índice composto envolve um select.
    try {
      app
        .db()
        .newQuery(
          'CREATE INDEX IF NOT EXISTS idx_vendas_itens_cmv ON vendas_itens (cmv_status, valor)',
        )
        .execute()
    } catch (err) {
      console.log('[0487] índice cmv não criado: ' + String(err))
    }
  },

  (app) => {
    const col = app.findCollectionByNameOrId('vendas_itens')
    if (col.fields.getByName('cmv_status')) col.fields.removeByName('cmv_status')
    if (col.fields.getByName('cmv_cobertura')) col.fields.removeByName('cmv_cobertura')
    if (col.fields.getByName('cmv_detalhe')) col.fields.removeByName('cmv_detalhe')
    app.save(col)
  },
)
