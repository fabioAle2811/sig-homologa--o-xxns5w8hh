// 1733000014_ifood_fin_settlements
//
// Item 3 da prontidão Financial iFood (11/12/2026).
//
// Família SETTLEMENTS do Financial v3 — o repasse que o iFood agenda e paga.
//
// ESTRUTURA MEDIDA NA API (2025-08-01..03, merchant TEST):
//   { beginDate, endDate, balance: 122.01, merchantId,
//     settlements: [ { startDateCalculation, endDateCalculation,
//       closingItems: [
//         { id, type:"REPASSE", amount:122.01, status:"SCHEDULED",
//           transactionId, paymentDate, accountDetails{banco,ag,cc,dig,doc},
//           originDetails:[ {id,type:"SALDO POSITIVO",amount:139,status,idSaldo},
//                           {id,type:"SALDO NEGATIVO",amount:-16.99,...} ] },
//         { id:<mesmo id da origem>, type:"SALDO POSITIVO", amount:139, ... },
//         { id:<mesmo id da origem>, type:"SALDO NEGATIVO", amount:-16.99, ... }
//       ] } ] }
//
// ⚠️ A ARMADILHA (medida): somar TODOS os closingItems dá 244,02 = o DOBRO do
// balance (122,01). Os originDetails do REPASSE são os MESMOS saldos que
// aparecem como itens de topo — a mesma grana decomposta, não dinheiro novo.
// Só os componentes type=REPASSE são candidatos a vínculo bancário
// (Blueprint: "somente componentes REPASSE elegíveis entram como candidatos
// de vínculo bancário").
//
// Por isso cada linha guarda `e_repasse` (bool): somar é trivial e a armadilha
// não pode acontecer por descuido.
//
// IDs repetidos entre REGISTRO_RECEBIVEIS e RENEGOCIADA são legítimos — por
// isso a chave única inclui o tipo, e NÃO existe chave global de título.

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('ifood_fin_settlements')
    } catch (_) {
      col = null
    }
    if (col) {
      // já existe: nada a fazer (idempotente)
      return
    }

    const filiais = app.findCollectionByNameOrId('filiais')

    const nova = new Collection({
      name: 'ifood_fin_settlements',
      type: 'base',
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        // identidade do componente
        { name: 'settlement_key', type: 'text', required: true, max: 120 },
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
        { name: 'e_repasse', type: 'bool' },
        { name: 'valor', type: 'number' },
        { name: 'status', type: 'text', max: 40 },
        { name: 'transaction_id', type: 'text', max: 64 },
        // datas
        { name: 'data_pagamento', type: 'text', max: 10 },
        { name: 'calculo_inicio', type: 'text', max: 10 },
        { name: 'calculo_fim', type: 'text', max: 10 },
        // conta de destino (o "banco" do repasse)
        { name: 'banco', type: 'text', max: 80 },
        { name: 'banco_codigo', type: 'text', max: 10 },
        { name: 'agencia', type: 'text', max: 20 },
        { name: 'conta', type: 'text', max: 30 },
        { name: 'conta_digito', type: 'text', max: 5 },
        { name: 'documento', type: 'text', max: 20 },
        // linhagem: o REPASSE pai e as origens
        { name: 'repasse_id', type: 'text', max: 64 },
        { name: 'id_saldo', type: 'text', max: 40 },
        { name: 'origens', type: 'json', maxSize: 4000 },
        // evidência e controle
        { name: 'balance_periodo', type: 'number' },
        { name: 'bruto', type: 'json', maxSize: 6000 },
        { name: 'lote_id', type: 'text', max: 64 },
        { name: 'ativo', type: 'bool' },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_ifstl_key ON ifood_fin_settlements (settlement_key)',
        'CREATE INDEX idx_ifstl_merchant ON ifood_fin_settlements (merchant_id, data_pagamento)',
        'CREATE INDEX idx_ifstl_repasse ON ifood_fin_settlements (e_repasse, data_pagamento)',
      ],
    })
    app.save(nova)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_fin_settlements')
      app.delete(col)
    } catch (_) {}
  },
)
