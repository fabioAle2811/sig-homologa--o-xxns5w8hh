/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('movimentos_extrato')
    } catch (_) {
      const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

      col = new Collection({
        name: 'movimentos_extrato',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: '@request.auth.id != ""',
        updateRule: '@request.auth.id != ""',
        deleteRule: '@request.auth.id != ""',
        fields: [
          {
            name: 'conta',
            type: 'relation',
            required: true,
            collectionId: contasPagamentoCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'data',
            type: 'date',
            required: true,
          },
          {
            name: 'valor',
            type: 'number',
            required: true,
          },
          {
            name: 'tipo',
            type: 'select',
            required: true,
            values: ['Credito', 'Debito'],
            maxSelect: 1,
          },
          {
            name: 'descricao',
            type: 'text',
            required: false,
          },
          {
            name: 'num_documento',
            type: 'text',
            required: false,
          },
          {
            name: 'origem',
            type: 'select',
            required: false,
            values: ['OFX', 'CSV', 'XLSX'],
            maxSelect: 1,
          },
          {
            name: 'hash',
            type: 'text',
            required: false,
          },
          {
            name: 'conciliado_com',
            type: 'relation',
            required: false,
            collectionId: lancamentosCol.id,
            cascadeDelete: false,
            maxSelect: 1,
          },
          {
            name: 'importado_em',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'import_batch_id',
            type: 'text',
            required: false,
          },
          {
            name: 'created',
            type: 'autodate',
            onCreate: true,
            onUpdate: false,
          },
          {
            name: 'updated',
            type: 'autodate',
            onCreate: true,
            onUpdate: true,
          },
        ],
        indexes: ['CREATE UNIQUE INDEX idx_movimentos_extrato_hash ON movimentos_extrato (hash)'],
      })

      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('movimentos_extrato')
      app.delete(col)
    } catch (_) {}
  },
)
