/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0209: coleção `ifood_fin_events` — camada Financial API oficial
 * do iFood (merchant-api.ifood.com.br/financial/v3.0).
 *
 * Espelha o CSV da conta iFood (extrato da virtual): 1 linha por EVENTO
 * financeiro (crédito/débito), dedupe por `evento_id`.
 *
 * LIÇÃO 0205/0206 (aplicada): criar a coleção SEM depender do array fields
 * do construtor — campos adicionados via col.fields.add (objetos planos),
 * idempotente por getByName.
 */

migrate(
  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('ifood_fin_events')
    } catch (_) {
      col = null
    }
    if (!col) {
      col = new Collection({
        name: 'ifood_fin_events',
        type: 'base',
        listRule: '@request.auth.id != ""',
        viewRule: '@request.auth.id != ""',
        createRule: null,
        updateRule: null,
        deleteRule: null,
      })
      app.save(col)
      col = app.findCollectionByNameOrId('ifood_fin_events')
    }

    const campos = [
      { name: 'evento_id', type: 'text', required: true, max: 64 },
      { name: 'merchant_id', type: 'text', required: true, max: 64 },
      {
        name: 'filial',
        type: 'select',
        required: true,
        maxSelect: 1,
        values: ['Santo Disco', 'Spazio', 'BSide'],
      },
      {
        name: 'direcao',
        type: 'select',
        required: true,
        maxSelect: 1,
        values: ['CREDIT', 'DEBIT'],
      },
      { name: 'amount', type: 'number', required: true },
      { name: 'category_id', type: 'text', max: 64 },
      { name: 'category_name', type: 'text', max: 120 },
      { name: 'description', type: 'text', max: 300 },
      { name: 'created_at_event', type: 'date' },
      { name: 'payment_date', type: 'date' },
      { name: 'competencia', type: 'text', max: 7 },
      { name: 'order_id', type: 'text', max: 64 },
      { name: 'impacto_repasse', type: 'text', max: 8 },
      { name: 'bruto', type: 'json', maxSize: 4000 },
      { name: 'lote_id', type: 'text', max: 64 },
      { name: 'conciliado', type: 'bool' },
      { name: 'ativo', type: 'bool' },
    ]
    for (const f of campos) {
      try {
        col.fields.getByName(f.name)
      } catch (_) {
        col.fields.add(f)
      }
    }

    // índices (idempotente: sobrescreve o mapa)
    try {
      col.indexes = {
        idx_ifevento: 'CREATE UNIQUE INDEX idx_ifevento ON ifood_fin_events (evento_id)',
        idx_ifevento_merchant:
          'CREATE INDEX idx_ifevento_merchant ON ifood_fin_events (merchant_id, created_at_event)',
        idx_ifevento_lote: 'CREATE INDEX idx_ifevento_lote ON ifood_fin_events (lote_id)',
      }
    } catch (_) {}

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('ifood_fin_events')
      app.delete(col)
    } catch (_) {}
  },
)
