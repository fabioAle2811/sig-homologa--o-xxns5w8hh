/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')
    const filiaisCol = app.findCollectionByNameOrId('filiais')

    const existingField = contasPagamentoCol.fields.getByName('filiais')
    if (existingField) {
      existingField.maxSelect = 999
    } else {
      contasPagamentoCol.fields.add(
        new RelationField({
          name: 'filiais',
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 999,
        }),
      )
    }

    app.save(contasPagamentoCol)

    // Normalizar registros existentes para formato array
    const allContas = app.findRecordsByFilter('contas_pagamento', '1=1', 'created', 0, 0)
    for (const record of allContas) {
      const raw = record.get('filiais')
      let filiaisList = []
      if (Array.isArray(raw)) {
        filiaisList = raw.filter((id) => typeof id === 'string' && id.trim() !== '')
      } else if (typeof raw === 'string' && raw.trim() !== '') {
        const trimmed = raw.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed)) {
              filiaisList = parsed.filter((id) => typeof id === 'string' && id.trim() !== '')
            } else {
              filiaisList = [trimmed]
            }
          } catch (_) {
            filiaisList = [trimmed]
          }
        } else {
          filiaisList = [trimmed]
        }
      }
      record.set('filiais', filiaisList)
      app.save(record)
    }
  },
  (app) => {
    try {
      const contasPagamentoCol = app.findCollectionByNameOrId('contas_pagamento')
      const existingField = contasPagamentoCol.fields.getByName('filiais')
      if (existingField) {
        existingField.maxSelect = 1
        app.save(contasPagamentoCol)
      }
    } catch (_) {}
  },
)
