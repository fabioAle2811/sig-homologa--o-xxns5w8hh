// Migração 0437: coleção `saldos_conta` — saldo do extrato por conta.
//
// O F360 (via Pluggy) NÃO expõe saldo em nenhum endpoint (provado 18/10:
// listagem, detalhe e extrato sem campo de saldo). A API de Saldo/Extrato do
// Sicredi traz saldoAtual + saldo após cada movimento — o script
// scripts/sicredi_extrato_pull.py grava aqui, e o painel de Conciliação lê.
//
// Estrutura mínima: 1 linha por conta (upsert por conta), com o saldo atual da
// API e o saldo do último movimento do extrato (fonte dupla p/ conferência).
migrate(
  // UP: só cria se ainda não existir (findCollectionByNameOrId LANÇA quando
  // não acha — por isso o try/catch; sem ele a migração falha com
  // "sql: no rows in result set").
  (app) => {
    try {
      app.findCollectionByNameOrId('saldos_conta')
      return // já existe: idempotente
    } catch (_) {
      // não existe — segue para criar
    }

    const collection = new Collection({
      name: 'saldos_conta',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'conta',
          type: 'relation',
          required: true,
          maxSelect: 1,
          collectionId: 'pbc_2380140680',
          cascadeDelete: false,
        },
        { name: 'saldo_atual', type: 'number', required: false },
        { name: 'saldo_conta_corrente', type: 'number', required: false },
        { name: 'saldo_retido', type: 'number', required: false },
        { name: 'saldo_bloqueio_judicial', type: 'number', required: false },
        { name: 'limite_cheque_especial', type: 'number', required: false },
        { name: 'saldo_ultimo_movimento', type: 'number', required: false },
        { name: 'data_ultimo_movimento', type: 'text', required: false },
        { name: 'saldo_anterior_periodo', type: 'number', required: false },
        { name: 'consultado_em', type: 'text', required: false },
        { name: 'fonte', type: 'text', required: false },
      ],
      indexes: ['CREATE UNIQUE INDEX idx_saldos_conta_conta ON saldos_conta (conta)'],
    })
    app.save(collection)
  },
)
