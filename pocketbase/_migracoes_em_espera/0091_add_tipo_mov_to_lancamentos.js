/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // 1. tipo_mov: Select, optional — options: "Gera XML", "Nao Gera XML". Default: "Nao Gera XML"
    const existingField = lancamentosCol.fields.getByName('tipo_mov')
    if (!existingField) {
      lancamentosCol.fields.add(
        new SelectField({
          name: 'tipo_mov',
          required: false,
          values: ['Gera XML', 'Nao Gera XML'],
          maxSelect: 1,
        }),
      )
      app.save(lancamentosCol)
    } else {
      // Ensure values contain both "Gera XML" and "Nao Gera XML"
      const curValues = Array.isArray(existingField.values) ? existingField.values : []
      let updated = false
      if (!curValues.includes('Gera XML')) {
        curValues.push('Gera XML')
        updated = true
      }
      if (!curValues.includes('Nao Gera XML')) {
        curValues.push('Nao Gera XML')
        updated = true
      }
      if (updated) {
        existingField.values = curValues
        app.save(lancamentosCol)
      }
    }

    // Atualizar registros com valor antigo ou nulo para o default "Nao Gera XML"
    try {
      app
        .db()
        .newQuery(`
          UPDATE lancamentos
          SET tipo_mov = 'Nao Gera XML'
          WHERE tipo_mov IS NULL OR tipo_mov = ''
        `)
        .execute()
    } catch (_) {}
  },
  (app) => {
    // Idempotent rollback
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      const existingField = lancamentosCol.fields.getByName('tipo_mov')
      if (existingField) {
        // Keep or revert to previous values if needed, or leave as is
        app.save(lancamentosCol)
      }
    } catch (_) {}
  },
)
