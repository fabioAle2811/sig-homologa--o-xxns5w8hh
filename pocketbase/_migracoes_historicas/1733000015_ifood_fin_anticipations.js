// 1733000015_ifood_fin_anticipations
//
// Item 4 da prontidão Financial iFood (11/12/2026).
//
// Família ANTICIPATIONS — antecipação de recebíveis (planos D+1 / D+7).
//
// CONTRATO MEDIDO (11/12/2026, doc + sonda na API):
//   GET /financial/v3.0/merchants/{merchantId}/anticipations
//   - Exige AO MENOS UM par de datas, senão 400
//     ("At least one date range must be provided (calculation or payment)"):
//       beginCalculationDate + endCalculationDate   (período de apuração)
//       beginAnticipatedPaymentDate + endAnticipatedPaymentDate (pgto antecipado)
//     ⚠️ o nome é `beginAnticipatedPaymentDate`, NÃO `beginPaymentDate`
//        (esse dá 400).
//   - A resposta usa a chave **`settlements`** (não `anticipations`):
//       { beginDate, endDate, balance, merchantId, settlements: [] }
//     com `balance: 0` e lista vazia quando não há antecipação.
//
// ⚠️ REGRA DA HOMOLOGAÇÃO: **lista vazia NÃO é zero financeiro.** O Blueprint
// é explícito: "Não interpretar 404, indisponibilidade, arquivo arquivado,
// ausência de permissão ou fila vazia como zero financeiro ou histórico
// completo". Por isso a resposta grava `cobertura` = 'sem antecipacoes' e
// `balance` separado, e a rota devolve os dois — quem lê sabe que a consulta
// funcionou e não achou título, em vez de supor que o dado existe e é 0.

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('ifood_fin_anticipations')
    } catch (_) {
      col = null
    }
    if (col) return

    const filiais = app.findCollectionByNameOrId('filiais')

    const nova = new Collection({
      name: 'ifood_fin_anticipations',
      type: 'base',
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        { name: 'anticipation_key', type: 'text', required: true, max: 120 },
        { name: 'merchant_id', type: 'text', required: true, max: 64 },
        {
          name: 'filial',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: filiais.id,
          cascadeDelete: false,
        },
        { name: 'item_id', type: 'text', max: 64 },
        { name: 'tipo', type: 'text', max: 40 },
        { name: 'valor', type: 'number' },
        { name: 'status', type: 'text', max: 40 },
        { name: 'transaction_id', type: 'text', max: 64 },
        { name: 'data_pagamento', type: 'text', max: 10 },
        { name: 'data_antecipada', type: 'text', max: 10 },
        { name: 'calculo_inicio', type: 'text', max: 10 },
        { name: 'calculo_fim', type: 'text', max: 10 },
        // custo da antecipação
        { name: 'taxa_antecipacao', type: 'number' },
        { name: 'valor_bruto', type: 'number' },
        // conta
        { name: 'banco', type: 'text', max: 80 },
        { name: 'banco_codigo', type: 'text', max: 10 },
        { name: 'agencia', type: 'text', max: 20 },
        { name: 'conta', type: 'text', max: 30 },
        { name: 'conta_digito', type: 'text', max: 5 },
        { name: 'documento', type: 'text', max: 20 },
        { name: 'origens', type: 'json', maxSize: 4000 },
        // controle
        { name: 'balance_periodo', type: 'number' },
        { name: 'cobertura', type: 'text', max: 40 },
        { name: 'bruto', type: 'json', maxSize: 6000 },
        { name: 'lote_id', type: 'text', max: 64 },
        { name: 'ativo', type: 'bool' },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_ifant_key ON ifood_fin_anticipations (anticipation_key)',
        'CREATE INDEX idx_ifant_merchant ON ifood_fin_anticipations (merchant_id, data_pagamento)',
      ],
    })
    app.save(nova)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_fin_anticipations')
      app.delete(col)
    } catch (_) {}
  },
)
