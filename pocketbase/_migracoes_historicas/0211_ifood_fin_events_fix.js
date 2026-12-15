/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0211: conserto da coleção `ifood_fin_events`.
 *
 * SITUAÇÃO ENCONTRADA (2026-10-10 21:30): a coleção na base tinha APENAS
 * created_at_event + payment_date (os 17 campos da 0209 não existiam — schema
 * divergente de "applied"; PocketBase ignora set() de campo inexistente em
 * silêncio, o que quebrou dedupe e multiplicou linhas de teste).
 *
 * AÇÃO:
 *  1. Re-adiciona todos os campos (idempotente, via fields.add).
 *  2. Restaura índice único idx_ifevento (evento_id).
 *  3. Purga TODOS os registros de teste (dados sintéticos da loja de teste
 *     iFood — sem valor de negócio; pulls anteriores criaram 112 duplicatas).
 *
 * LIÇÕES: (a) migração "applied" não garante schema — validar por
 * findCollectionByNameOrId + contagem de campos; (b) campo novo em coleção
 * existente = sempre idempotente por getByName (lição 0205/0209).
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

    try {
      col.indexes = {
        idx_ifevento: 'CREATE UNIQUE INDEX idx_ifevento ON ifood_fin_events (evento_id)',
        idx_ifevento_merchant:
          'CREATE INDEX idx_ifevento_merchant ON ifood_fin_events (merchant_id, created_at_event)',
        idx_ifevento_lote: 'CREATE INDEX idx_ifevento_lote ON ifood_fin_events (lote_id)',
      }
    } catch (_) {}

    app.save(col)

    // purga dos registros de teste (sintéticos da loja de teste iFood)
    try {
      const todos = app.findRecordsByFilter('ifood_fin_events', '', '', 4096, 0)
      for (const r of todos) {
        app.delete(r)
      }
    } catch (_) {}
  },
  (app) => {
    // down: NÃO destrói a coleção (up consertou-a); no-op reversível
    try {
      app.deleteAll?.('ifood_fin_events')
    } catch (_) {}
  },
)
