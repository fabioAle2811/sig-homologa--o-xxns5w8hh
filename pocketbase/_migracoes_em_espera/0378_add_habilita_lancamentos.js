/// <reference path="../pb_data/types.d.ts" />

// Passo 1: Adicionar à coleção plano_contas_itens o campo bool habilita_lancamentos (required false)
// e backfill de todo registro existente com habilita_lancamentos = true.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas_itens')

    if (!col.fields.getByName('habilita_lancamentos')) {
      col.fields.add(new BoolField({ name: 'habilita_lancamentos', required: false }))
      app.save(col)
    }

    const records = app.findRecordsByFilter('plano_contas_itens', '', '', 0, 0)
    let backfillCount = 0

    for (const rec of records) {
      rec.set('habilita_lancamentos', true)
      app.save(rec)
      backfillCount++
    }

    console.log(
      '[0378_add_habilita_lancamentos] total de registros backfillados com habilita_lancamentos=true: ' +
        backfillCount,
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('plano_contas_itens')
      if (col.fields.getByName('habilita_lancamentos')) {
        col.fields.removeByName('habilita_lancamentos')
        app.save(col)
      }
    } catch (_) {}
  },
)
