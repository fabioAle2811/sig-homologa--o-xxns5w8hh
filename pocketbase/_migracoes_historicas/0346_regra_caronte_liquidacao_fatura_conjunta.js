// pocketbase/migrations/0346_regra_caronte_liquidacao_fatura_conjunta.js
// Reino de Hades — padrão CARONTE (revisão de regra, decisão do Fábio 01/11/2026).
//
// A regra 0345 permitia liquidação individual na fatura de cartão. O Fábio
// refinou: itens NÃO liquidam individualmente — a fatura é a unidade de
// liquidação (fatura inteira ou amortização por seleção, sempre em conjunto).
//
// STEP 1: revoga a 0345 (status → 'Revogada', sem delete).
// STEP 2: cria a regra revisada citando a linhagem.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    // STEP 1 — revogar a antiga
    let outdated = null
    try {
      outdated = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Lancamentos',
          titulo: 'Liquidação em fatura de cartão de crédito (cenário 1)',
        },
      )
    } catch (_) {
      outdated = null
    }
    if (outdated && outdated.get('status') !== 'Revogada') {
      outdated.set('status', 'Revogada')
      app.save(outdated)
    }

    // STEP 2 — criar a revisada (idempotente)
    const seeds = [
      {
        modulo: 'Lancamentos',
        titulo: 'Liquidação em fatura de cartão é sempre conjunta',
        regra:
          'DADO um lançamento de despesa com conta_pagamento = conta de cartão de crédito (contas_pagamento.tipo = "Cartao Credito"), ' +
          'QUANDO o usuário liquida com conta_liquidacao = a própria conta do cartão, ' +
          'ENTÃO a liquidação é SEMPRE conjunta: individual (id único) é bloqueada com 400 "Fatura de cartao nao liquida item individualmente — use Liquidar fatura ou selecao na tela /faturas"; ' +
          'em lote (ids[]) é permitida e EXIGE que todos os itens sejam do MESMO cartão (400 "Liquidação de fatura exige que todos os itens sejam do mesmo cartao de credito") — ' +
          'fatura inteira ou amortização por seleção na tela /faturas. ' +
          'O pagamento real continua sendo a transferência banco→cartão (transferencia_id), que concilia na conta corrente de origem. ' +
          'EXCEÇÕES: conta_liquidacao tipo "Cartao Debito" segue bloqueada; lançamento inativo não liquida (Cerbero 0299); ' +
          'conciliado exige desconciliação prévia; ajustes geram derivados tipo_origem = "ajuste_liquidacao".',
        status: 'Ativa',
        origem: 'v0.0.1522, revisão Caronte da regra v0.0.1510 (mig 0345)',
        filial: '',
      },
    ]
    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
      } catch (_) {
        existing = null
      }
      if (!existing) {
        const record = new Record(col, {
          modulo: seed.modulo,
          titulo: seed.titulo,
          regra: seed.regra,
          status: seed.status,
          origem: seed.origem,
          filial: seed.filial,
        })
        app.save(record)
      }
    }
  },
  (app) => {
    // down: remover a revisada + restaurar a antiga
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Lancamentos',
          titulo: 'Liquidação em fatura de cartão é sempre conjunta',
        },
      )
      if (record) app.delete(record)
    } catch (_) {}
    try {
      const outdated = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: 'Lancamentos',
          titulo: 'Liquidação em fatura de cartão de crédito (cenário 1)',
        },
      )
      if (outdated) {
        outdated.set('status', 'Ativa')
        app.save(outdated)
      }
    } catch (_) {}
  },
)
