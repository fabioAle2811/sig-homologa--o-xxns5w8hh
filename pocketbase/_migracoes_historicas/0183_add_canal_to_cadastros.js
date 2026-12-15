/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0183: Adicionar tipo 'canal' na coleção 'cadastros' e semear registros de canal
 *
 * 1. Estender o campo select `tipo` da coleção `cadastros` para incluir a nova opção `canal`
 *    mantendo TODAS as opções existentes: 'tipo_operacao', 'modalidade', 'bandeira', 'canal'.
 * 2. Semear idempotente os registros de canal com ativo = true:
 *    - 'Mesa'
 *    - 'Balcão' (e 'Balcao' se aplicável, garantindo compatibilidade com o select de vendas)
 *    - 'Delivery'
 *    - 'Comanda'
 */

migrate(
  (app) => {
    let col
    try {
      col = app.findCollectionByNameOrId('cadastros')
    } catch (_) {
      return
    }

    // 1. Atualizar campo select 'tipo'
    const existingField = col.fields.getByName('tipo')
    const currentValues =
      existingField && Array.isArray(existingField.values)
        ? existingField.values.slice()
        : ['tipo_operacao', 'modalidade', 'bandeira']

    if (currentValues.indexOf('canal') === -1) {
      currentValues.push('canal')
    }

    if (existingField) {
      existingField.values = currentValues
      existingField.maxSelect = 1
      existingField.required = true
    } else {
      col.fields.add(
        new SelectField({
          name: 'tipo',
          required: true,
          values: currentValues,
          maxSelect: 1,
        }),
      )
    }

    app.save(col)

    // 2. Semear canais idempotente
    const targetCol = app.findCollectionByNameOrId('cadastros')
    const canalSeeds = ['Mesa', 'Balcão', 'Balcao', 'Delivery', 'Comanda']

    for (const nome of canalSeeds) {
      const existing = app.findRecordsByFilter(
        'cadastros',
        `tipo = 'canal' && nome = '${nome}'`,
        '',
        1,
        0,
      )

      if (!existing || existing.length === 0) {
        const record = new Record(targetCol)
        record.set('tipo', 'canal')
        record.set('nome', nome)
        record.set('ativo', true)
        app.save(record)
      }
    }
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('cadastros')

      // Remover registros semeados de canal
      const canalSeeds = ['Mesa', 'Balcão', 'Balcao', 'Delivery', 'Comanda']
      for (const nome of canalSeeds) {
        const records = app.findRecordsByFilter(
          'cadastros',
          `tipo = 'canal' && nome = '${nome}'`,
          '',
          10,
          0,
        )
        for (const r of records || []) {
          app.delete(r)
        }
      }

      // Reverter opções do select tipo
      const existingField = col.fields.getByName('tipo')
      if (existingField && Array.isArray(existingField.values)) {
        existingField.values = existingField.values.filter((v) => v !== 'canal')
        app.save(col)
      }
    } catch (_) {}
  },
)
