/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0363:
 * Criação da coleção de snapshot 'snapshot_recalculo_estoque' para registrar o estado prévio
 * de itens (skus/produtos) e das suas movimentações antes de qualquer recálculo de saldo.
 */
migrate(
  (app) => {
    console.log('[recalculo_estoque] Criando coleção de snapshot snapshot_recalculo_estoque...')

    let snapCol = null
    try {
      snapCol = app.findCollectionByNameOrId('snapshot_recalculo_estoque')
    } catch (_) {
      snapCol = null
    }

    if (!snapCol) {
      snapCol = new Collection({
        name: 'snapshot_recalculo_estoque',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
        fields: [
          {
            name: 'tipo_registro',
            type: 'select',
            values: ['item', 'movimentacao'],
            required: true,
          },
          { name: 'item_tipo', type: 'select', values: ['sku', 'produto'], required: true },
          { name: 'item_id', type: 'text', required: true },
          { name: 'item_codigo', type: 'text' },
          { name: 'item_nome', type: 'text' },
          { name: 'estoque_atual_anterior', type: 'number' },
          { name: 'movimento_id', type: 'text' },
          { name: 'dados_completos', type: 'json' },
          { name: 'motivo', type: 'text' },
        ],
      })
      app.save(snapCol)
      console.log('[recalculo_estoque] Coleção snapshot_recalculo_estoque criada com sucesso.')
    } else {
      console.log('[recalculo_estoque] Coleção snapshot_recalculo_estoque já existe.')
    }
  },
  (app) => {
    try {
      const snapCol = app.findCollectionByNameOrId('snapshot_recalculo_estoque')
      if (snapCol) {
        app.delete(snapCol)
      }
    } catch (_) {}
  },
)
