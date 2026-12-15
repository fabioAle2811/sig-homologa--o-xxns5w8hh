/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // 1. recorrencia_id: Text, opcional
    if (!lancamentosCol.fields.getByName('recorrencia_id')) {
      lancamentosCol.fields.add(
        new TextField({
          name: 'recorrencia_id',
          required: false,
        }),
      )
    }

    // 2. ativo: Bool, default true (required: false para aceitar false)
    if (!lancamentosCol.fields.getByName('ativo')) {
      lancamentosCol.fields.add(
        new BoolField({
          name: 'ativo',
          required: false,
        }),
      )
    }

    // 3. Índice em recorrencia_id
    lancamentosCol.addIndex('idx_lancamentos_recorrencia_id', false, 'recorrencia_id', '')

    app.save(lancamentosCol)

    // Atualizar default de ativo = 1 (true) para registros existentes
    // Em SQLite / PocketBase, BoolField armazena como inteiro 1 (true) ou 0 (false)
    app
      .db()
      .newQuery(`
        UPDATE lancamentos
        SET ativo = 1
        WHERE ativo IS NULL OR ativo = 0
      `)
      .execute()
  },
  (app) => {
    try {
      const lancamentosCol = app.findCollectionByNameOrId('lancamentos')
      lancamentosCol.removeIndex('idx_lancamentos_recorrencia_id')

      const fieldsToRemove = ['recorrencia_id', 'ativo']
      for (const field of fieldsToRemove) {
        if (lancamentosCol.fields.getByName(field)) {
          lancamentosCol.fields.removeByName(field)
        }
      }

      app.save(lancamentosCol)
    } catch (_) {}
  },
)
