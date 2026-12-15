/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // 1. MODIFICAÇÃO 1 — coleção existente "plano_contas_itens": adicionar "habilita_compromissos" (Bool, opcional, default false)
    const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
    if (!planoContasCol.fields.getByName('habilita_compromissos')) {
      planoContasCol.fields.add(
        new BoolField({
          name: 'habilita_compromissos',
          required: false,
        }),
      )
      app.save(planoContasCol)
    }

    // Garantir que todos os registros existentes em plano_contas_itens fiquem com habilita_compromissos = false (ou 0 no SQLite) se nulos
    app
      .db()
      .newQuery(`
      UPDATE plano_contas_itens
      SET habilita_compromissos = 0
      WHERE habilita_compromissos IS NULL
    `)
      .execute()

    // 2. MODIFICAÇÃO 2 — coleção existente "compromissos": adicionar "plano_conta_id" (Relation para "plano_contas_itens", single, opcional, cascadeDelete false)
    const compromissosCol = app.findCollectionByNameOrId('compromissos')
    if (!compromissosCol.fields.getByName('plano_conta_id')) {
      compromissosCol.fields.add(
        new RelationField({
          name: 'plano_conta_id',
          collectionId: planoContasCol.id,
          cascadeDelete: false,
          maxSelect: 1,
          required: false,
        }),
      )
      app.save(compromissosCol)
    }

    // Registros existentes em compromissos devem ficar com plano_conta_id = null
    app
      .db()
      .newQuery(`
      UPDATE compromissos
      SET plano_conta_id = NULL
      WHERE plano_conta_id IS NOT NULL AND plano_conta_id = ''
    `)
      .execute()
  },
  (app) => {
    try {
      const planoContasCol = app.findCollectionByNameOrId('plano_contas_itens')
      if (planoContasCol.fields.getByName('habilita_compromissos')) {
        planoContasCol.fields.removeByName('habilita_compromissos')
        app.save(planoContasCol)
      }
    } catch (_) {}

    try {
      const compromissosCol = app.findCollectionByNameOrId('compromissos')
      if (compromissosCol.fields.getByName('plano_conta_id')) {
        compromissosCol.fields.removeByName('plano_conta_id')
        app.save(compromissosCol)
      }
    } catch (_) {}
  },
)
