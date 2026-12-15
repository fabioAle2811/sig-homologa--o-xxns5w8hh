/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0409 — campos de apoio de REVENDA na conta N4.
 *
 * POR QUE ELES EXISTEM (medido em 11/11/2026 06:20, v0.0.1809):
 *   O guard do Tronco valida o dado de compra de um produto de revenda na conta
 *   N4 e precisa ENTREGAR esse dado à criação do produto, que acontece no
 *   after-create. `e.requestInfo()` NÃO devolve o body no after-create —
 *   o teste criou o produto com fornecedor='' e custo_compra=0 (o custo 25,50
 *   do payload se perdeu). Sem esses 3 campos o par conta+item não carrega o
 *   dado de compra entre o before e o after.
 *
 * ESCOPO: ESTRITAMENTE ADITIVO.
 *   - Três campos texto/número, todos OPCIONAIS.
 *   - NÃO toca em registro existente. Nenhuma conta atual é invalidada.
 *   - Idempotente: campo já existente = no-op.
 *
 * SEMÂNTICA: são campos de TRANSPORTE, não de cadastro.
 *   `revenda_fornecedor` / `revenda_custo` / `revenda_unidade` guardam o que o
 *   operador informou na criação da conta de revenda. O produto criado herda
 *   os valores; a fonte da verdade continua sendo o produto.
 *
 * ROLLBACK: remove os três campos (nenhum outro código depende deles fora do guard).
 */

migrate(
  (app) => {
    var LOG = '[mig 0409_add_revenda_transporte]'
    var col = app.findCollectionByNameOrId('plano_contas_itens')
    if (!col) {
      throw new Error(LOG + ' ABORTA: coleção plano_contas_itens nao encontrada')
    }

    var criados = []

    if (!col.fields.getByName('revenda_fornecedor')) {
      col.fields.add(
        new RelationField({
          name: 'revenda_fornecedor',
          required: false,
          maxSelect: 1,
          collectionId: (function () {
            try {
              return app.findCollectionByNameOrId('fornecedores').id
            } catch (_) {
              return ''
            }
          })(),
        }),
      )
      criados.push('revenda_fornecedor')
    }

    if (!col.fields.getByName('revenda_custo')) {
      col.fields.add(
        new NumberField({
          name: 'revenda_custo',
          required: false,
          min: 0,
        }),
      )
      criados.push('revenda_custo')
    }

    if (!col.fields.getByName('revenda_unidade')) {
      col.fields.add(
        new RelationField({
          name: 'revenda_unidade',
          required: false,
          maxSelect: 1,
          collectionId: (function () {
            try {
              return app.findCollectionByNameOrId('unidades_medida').id
            } catch (_) {
              return ''
            }
          })(),
        }),
      )
      criados.push('revenda_unidade')
    }

    if (criados.length === 0) {
      console.log(LOG + ' todos os campos ja existem — no-op')
      return
    }

    app.save(col)
    console.log(LOG + ' CONCLUIDO: criados ' + criados.join(', '))
  },
  (app) => {
    var LOG = '[mig 0409_add_revenda_transporte]'
    try {
      var col = app.findCollectionByNameOrId('plano_contas_itens')
      var nomes = ['revenda_fornecedor', 'revenda_custo', 'revenda_unidade']
      for (var i = 0; i < nomes.length; i++) {
        if (col.fields.getByName(nomes[i])) {
          col.fields.removeByName(nomes[i])
        }
      }
      app.save(col)
      console.log(LOG + ' down: campos removidos')
    } catch (err) {
      console.log(LOG + ' down: no-op (' + String(err) + ')')
    }
  },
)
