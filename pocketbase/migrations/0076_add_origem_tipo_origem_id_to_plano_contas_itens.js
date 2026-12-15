/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas_itens')

    // Campo 1: origem_tipo — Select, opções ["produto", "insumo", "manual"]. Opcional. Default "manual".
    if (!col.fields.getByName('origem_tipo')) {
      col.fields.add(
        new SelectField({
          name: 'origem_tipo',
          required: false,
          values: ['produto', 'insumo', 'manual'],
          maxSelect: 1,
        }),
      )
    }

    // Campo 2: origem_id — Text, opcional.
    if (!col.fields.getByName('origem_id')) {
      col.fields.add(
        new TextField({
          name: 'origem_id',
          required: false,
        }),
      )
    }

    app.save(col)

    // Garantir default "manual" para registros existentes com origem_tipo nulo ou vazio
    app
      .db()
      .newQuery(`
      UPDATE plano_contas_itens
      SET origem_tipo = 'manual'
      WHERE origem_tipo IS NULL OR origem_tipo = ''
    `)
      .execute()
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('plano_contas_itens')
      if (col.fields.getByName('origem_tipo')) {
        col.fields.removeByName('origem_tipo')
      }
      if (col.fields.getByName('origem_id')) {
        col.fields.removeByName('origem_id')
      }
      app.save(col)
    } catch (_) {}
  },
)
