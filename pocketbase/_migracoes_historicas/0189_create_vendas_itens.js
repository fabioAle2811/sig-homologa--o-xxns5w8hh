/// <reference path="../pb_data/types.d.ts" />
// Migração 0189 — CRM enriquecimento: coleção `vendas_itens`.
// 1 linha por ITEM de pedido (fonte: rel 24 pizzas/sabores + rel 120 entregas
// + rel 17 itens c/ obs do Mogo). Enriquece o histórico do cliente e prepara
// CMV por produto no futuro.
// Idempotência: índice único (lote_id, numero_pedido, produto, sabores).
migrate(
  (app) => {
    // ---- cria a coleção (guard: pode já existir em re-run)
    let col = null
    try {
      col = app.findCollectionByNameOrId('vendas_itens')
    } catch (_) {
      col = new Collection({
        name: 'vendas_itens',
        type: 'base',
        listRule: 'id != ""',
        viewRule: 'id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
      })
      col.fields.add(new Field({ type: 'text', name: 'filial', required: true, max: 40 }))
      col.fields.add(new Field({ type: 'date', name: 'data', required: true }))
      col.fields.add(new Field({ type: 'text', name: 'numero_pedido', max: 20 }))
      col.fields.add(new Field({ type: 'text', name: 'cliente', max: 200 }))
      col.fields.add(new Field({ type: 'text', name: 'cliente_norm', max: 200 }))
      col.fields.add(new Field({ type: 'text', name: 'produto', max: 200 }))
      col.fields.add(new Field({ type: 'number', name: 'quantidade' }))
      col.fields.add(new Field({ type: 'number', name: 'valor' }))
      col.fields.add(new Field({ type: 'text', name: 'sabores', max: 200 }))
      col.fields.add(new Field({ type: 'text', name: 'grupo', max: 100 }))
      col.fields.add(new Field({ type: 'text', name: 'observacao', max: 500 }))
      col.fields.add(new Field({ type: 'text', name: 'entregador', max: 100 }))
      col.fields.add(new Field({ type: 'text', name: 'hora_entrega', max: 10 }))
      col.fields.add(new Field({ type: 'number', name: 'duracao_min' }))
      col.fields.add(new Field({ type: 'text', name: 'origem', max: 20 })) // rel24 | rel120 | rel17
      col.fields.add(new Field({ type: 'text', name: 'lote_id', max: 100 }))
      col.indexes = [
        'CREATE UNIQUE INDEX idx_vendas_itens_lote ON vendas_itens (lote_id, numero_pedido, produto, sabores)',
        'CREATE INDEX idx_vendas_itens_np ON vendas_itens (numero_pedido)',
        'CREATE INDEX idx_vendas_itens_cnorm ON vendas_itens (cliente_norm)',
        'CREATE INDEX idx_vendas_itens_data ON vendas_itens (data)',
      ]
      app.save(col)
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('vendas_itens')
      app.delete(col)
    } catch (_) {
      // já não existe
    }
  },
)
