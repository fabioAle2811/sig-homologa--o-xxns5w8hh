/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0213: conserto DEFINITIVO da coleção `ifood_fin_events`.
 *
 * CAUSA-RAIZ dos erros anteriores: fields.getByName retorna NULL (não lança)
 * para campo inexistente — guard try/catch NUNCA chamava o add (mesma lição
 * da mig 0196). Guard correto = teste FALSY.
 * + fields.add exige CONSTRUTORES TIPADOS (objeto plano é ignorado).
 * + indexes é ARRAY de strings.
 * + coleção base exige autodate created/updated (sort dá 400 sem eles).
 *
 * ORDEM IMPORTA: purga dos registros ANTES do índice único.
 * Registros existentes = lixo de teste sintético (loja de teste iFood).
 */

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_events')

    // 1. purga ANTES de tudo
    try {
      const todos = app.findRecordsByFilter('ifood_fin_events', '', '', 4096, 0)
      for (const r of todos) {
        app.delete(r)
      }
    } catch (_) {}

    // 2. campos com CONSTRUTORES TIPADOS — guard FALSY (getByName → null)
    const add = (f) => {
      let ex = null
      try {
        ex = col.fields.getByName(f.name)
      } catch (_) {
        ex = null
      }
      if (!ex) {
        col.fields.add(f)
      }
    }
    add(new TextField({ name: 'evento_id', required: true, max: 64 }))
    add(new TextField({ name: 'merchant_id', required: true, max: 64 }))
    add(
      new SelectField({
        name: 'filial',
        required: true,
        maxSelect: 1,
        values: ['Santo Disco', 'Spazio', 'BSide'],
      }),
    )
    add(
      new SelectField({
        name: 'direcao',
        required: true,
        maxSelect: 1,
        values: ['CREDIT', 'DEBIT'],
      }),
    )
    add(new NumberField({ name: 'amount', required: true }))
    add(new TextField({ name: 'category_id', max: 64 }))
    add(new TextField({ name: 'category_name', max: 120 }))
    add(new TextField({ name: 'description', max: 300 }))
    add(new DateField({ name: 'created_at_event' }))
    add(new DateField({ name: 'payment_date' }))
    add(new TextField({ name: 'competencia', max: 7 }))
    add(new TextField({ name: 'order_id', max: 64 }))
    add(new TextField({ name: 'impacto_repasse', max: 8 }))
    add(new JSONField({ name: 'bruto', maxSize: 4000 }))
    add(new TextField({ name: 'lote_id', max: 64 }))
    add(new BoolField({ name: 'conciliado' }))
    add(new BoolField({ name: 'ativo' }))
    // 3. autodate OBRIGATÓRIO em coleção base (CRITICAL do guia)
    add(new AutodateField({ name: 'created', onCreate: true, onUpdate: false }))
    add(new AutodateField({ name: 'updated', onCreate: true, onUpdate: true }))

    // 4. índices = ARRAY de strings
    const idx = [
      'CREATE UNIQUE INDEX idx_ifevento ON ifood_fin_events (evento_id)',
      'CREATE INDEX idx_ifevento_merchant ON ifood_fin_events (merchant_id, created_at_event)',
      'CREATE INDEX idx_ifevento_lote ON ifood_fin_events (lote_id)',
    ]
    try {
      col.indexes = idx
    } catch (_) {
      try {
        col.set('indexes', idx)
      } catch (_) {}
    }

    app.save(col)
  },
  (app) => {
    // down: mantém a coleção (up consertou-a); no-op
    try {
      app.findCollectionByNameOrId('ifood_fin_events')
    } catch (_) {}
  },
)
