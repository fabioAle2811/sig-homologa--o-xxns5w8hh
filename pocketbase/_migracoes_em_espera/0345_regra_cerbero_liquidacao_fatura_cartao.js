// pocketbase/migrations/0345_regra_cerbero_liquidacao_fatura_cartao.js
// Reino de Hades — regra NOVA (cenário 1 de faturas, decisão do Fábio 31/10/2026).
//
// A cerca histórica do liquidar_lancamento.js ("cartão não liquida lançamentos")
// era um guard SEM lei registrada. Com o cenário 1 aprovado, a lei passa a ser:
// a fatura de cartão de crédito é uma CONTA (contas_pagamento tipo "Cartao Credito")
// e liquidar uma despesa nela é o fluxo legítimo — o dinheiro real sai pela
// transferência banco→cartão. Cartao Debito segue bloqueado.
//
// Seed idempotente por modulo+titulo (padrão do Reino de Hades).

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')
    const seeds = [
      {
        modulo: 'Lancamentos',
        titulo: 'Liquidação em fatura de cartão de crédito (cenário 1)',
        regra:
          'DADO um lançamento de despesa com conta_pagamento = conta de cartão de crédito (contas_pagamento.tipo = "Cartao Credito"), ' +
          'QUANDO o usuário liquida o lançamento (individual ou em lote) com conta_liquidacao = a própria conta do cartão, ' +
          'ENTÃO a liquidação é permitida e grava liquidado = true, data_liquidacao, valor_liquidacao e liquidacao_id compartilhado — ' +
          'a fatura vira a dívida e o pagamento real é a transferência banco→cartão (transferencia_id), que concilia na conta corrente de origem. ' +
          'EXCEÇÕES: conta_liquidacao de tipo "Cartao Debito" continua bloqueada (400 "Conta de cartao de debito nao pode liquidar lancamentos"); ' +
          'lançamento inativo não liquida (regra Cerbero 0299); lançamento conciliado exige desconciliação prévia; ' +
          'ajustes de multa/juros/taxas/desconto continuam gerando lançamentos derivados tipo_origem = "ajuste_liquidacao".',
        status: 'Ativa',
        origem: 'v0.0.1510',
        filial: '',
      },
    ]
    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          {
            modulo: seed.modulo,
            titulo: seed.titulo,
          },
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
    for (const seed of [
      { modulo: 'Lancamentos', titulo: 'Liquidação em fatura de cartão de crédito (cenário 1)' },
    ]) {
      try {
        const record = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          {
            modulo: seed.modulo,
            titulo: seed.titulo,
          },
        )
        if (record) app.delete(record)
      } catch (_) {}
    }
  },
)
